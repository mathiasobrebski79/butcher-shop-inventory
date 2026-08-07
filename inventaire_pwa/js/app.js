/*
 * app.js — Le "chef d'orchestre" de l'app.
 * -----------------------------------------
 * Ce fichier ne connaît rien d'IndexedDB en détail (c'est le rôle de db.js)
 * ni des questions à poser (c'est le rôle de bots.js). Il se contente de
 * relier les deux : afficher les bons écrans, au bon moment, avec les
 * bonnes données.
 *
 * 4 écrans possibles (des balises <section class="view"> dans index.html) :
 *   - home   : accueil, liste des bots disponibles
 *   - wizard : saisie d'une pièce, question par question
 *   - review : récapitulatif d'une pièce avant validation
 *   - local  : liste des inventaires déjà enregistrés sur ce téléphone
 */

// --- état en mémoire de la session en cours (perdu si on ferme l'onglet,
//     mais les DONNÉES DÉJÀ VALIDÉES restent dans IndexedDB, elles) -------
let currentBot = null;         // le bot choisi (objet issu de BOTS)
let currentInventaire = null;  // l'inventaire en cours (objet IndexedDB)
let wizardStep = 0;            // index de la question affichée
let wizardData = {};           // réponses en cours de saisie pour l'item courant

// Raccourci pratique, utilisé partout ci-dessous.
const $ = (sel) => document.querySelector(sel);

const views = {
  home: $("#view-home"),
  wizard: $("#view-wizard"),
  review: $("#view-review"),
  local: $("#view-local"),
};

function showView(name) {
  Object.values(views).forEach((v) => (v.hidden = true));
  views[name].hidden = false;
}

/* ============================================================
 *  ÉCRAN D'ACCUEIL
 * ============================================================ */

function renderHome() {
  const container = $("#bot-tiles");
  container.innerHTML = "";
  BOTS.forEach((bot) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tile";
    btn.innerHTML = `
      <span class="tile-icon">${bot.icon}</span>
      <span>
        <div class="tile-title">Lancer un nouvel inventaire — ${bot.label}</div>
        <div class="tile-sub">${bot.steps.length} questions par pièce</div>
      </span>
    `;
    btn.addEventListener("click", avecGestionErreur(() => startInventaire(bot)));
    container.appendChild(btn);
  });

  $("#server-url").value = getServerUrl(); // sync.js
  refreshSyncPendingCount();
}

async function refreshSyncPendingCount() {
  const enAttente = await listerInventairesASynchroniser(); // sync.js
  const el = $("#sync-pending");
  el.textContent =
    enAttente.length === 0
      ? "Rien à synchroniser pour l'instant."
      : `${enAttente.length} inventaire(s) clôturé(s) en attente de synchronisation.`;
}

function saveServerUrl() {
  const val = $("#server-url").value;
  setServerUrl(val); // sync.js
  $("#server-url").value = getServerUrl(); // réaffiche la valeur nettoyée (sans "/" final)
  alert("Adresse enregistrée : " + (getServerUrl() || "(vide)"));
}

async function runSync() {
  const statusEl = $("#sync-status");
  const btn = $("#btn-sync-now");
  btn.disabled = true;
  btn.textContent = "Synchronisation en cours…";
  statusEl.hidden = false;
  statusEl.className = "sync-status";
  statusEl.textContent = "Démarrage…";

  const resultats = await synchroniserTout((partiels, total) => { // sync.js
    statusEl.textContent = `Envoi en cours… ${partiels.succes.length + partiels.echecs.length} / ${total}`;
  });

  btn.disabled = false;
  btn.textContent = "Synchroniser maintenant";

  if (resultats.echecs.length === 0) {
    statusEl.classList.add("ok");
    statusEl.textContent = resultats.succes.length === 0
      ? "Rien à synchroniser."
      : `${resultats.succes.length} inventaire(s) synchronisé(s) avec succès.`;
  } else {
    statusEl.classList.add("warn");
    statusEl.textContent =
      `${resultats.succes.length} réussi(s), ${resultats.echecs.length} échec(s). ` +
      `Ex : ${resultats.echecs[0].erreur}`;
  }

  refreshSyncPendingCount();
}

async function startInventaire(bot) {
  currentBot = bot;
  currentInventaire = await creerInventaire(bot.id); // fonction de db.js
  resetWizardItem();
  showView("wizard");
  updateInventaireToolbar();
  renderStep();
}

function updateInventaireToolbar() {
  $("#inventaire-label").textContent =
    `${currentBot.label} — démarré à ${new Date(currentInventaire.demarreLe).toLocaleTimeString("fr-FR")}`;
  refreshItemsCount();
}

async function refreshItemsCount() {
  const items = await listerItemsDeInventaire(currentInventaire.id); // db.js
  $("#items-count").textContent =
    items.length === 0 ? "Aucune pièce enregistrée pour l'instant" :
    `${items.length} pièce(s) enregistrée(s) dans cet inventaire`;
}

/* ============================================================
 *  WIZARD (questions successives pour UNE pièce)
 * ============================================================ */

function resetWizardItem() {
  wizardStep = 0;
  wizardData = {};
}

function currentSteps() {
  return currentBot.steps;
}

function renderTracker() {
  const ul = $("#steps-tracker");
  ul.innerHTML = "";
  currentSteps().forEach((s, i) => {
    const li = document.createElement("li");
    li.textContent = i + 1; // simple numéro ; le libellé complet est déjà dans la question
    if (i < wizardStep) li.classList.add("done");
    if (i === wizardStep) li.classList.add("current");
    ul.appendChild(li);
  });
}

function stepIsValid(step) {
  if (!step.required) return true;
  const v = wizardData[step.key];
  if (step.type === "photo") return !!v; // v est un Blob/File, pas du texte
  return !!(v && v.toString().trim());
}

/**
 * Construit le petit widget de capture photo : soit deux boutons "Prendre
 * une photo" / "Choisir depuis la galerie" (aucune photo encore choisie),
 * soit un aperçu + mêmes deux options pour changer (photo déjà choisie).
 * Utilisé à la fois dans le wizard et dans le récapitulatif — `onChange`
 * est rappelé après chaque changement pour que l'écran appelant se
 * redessine avec la nouvelle valeur.
 *
 * Pourquoi deux boutons plutôt qu'un seul input générique : sans l'attribut
 * `capture`, le comportement d'un <input type="file"> est incohérent selon
 * les navigateurs mobiles (certains proposent caméra ET galerie, d'autres
 * vont direct à la galerie). Deux inputs séparés, chacun avec un
 * comportement précis (capture="environment" force l'appareil photo),
 * évitent de dépendre de ce choix implicite.
 *
 * Important : on stocke directement l'objet File/Blob choisi dans
 * `wizardData[key]` — IndexedDB (via db.js) sait stocker ça nativement,
 * pas besoin de le convertir en texte (contrairement à localStorage).
 */
function buildPhotoCaptureUI(key, onChange) {
  const wrapper = document.createElement("div");
  wrapper.className = "photo-step";
  const blob = wizardData[key];

  function fileInput(useCapture, onPicked) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (useCapture) input.capture = "environment"; // force l'ouverture directe de l'appareil photo (caméra arrière)
    input.style.display = "none";
    input.addEventListener("change", () => {
      if (input.files && input.files[0]) onPicked(input.files[0]);
    });
    return input;
  }

  function actionButtons(onPicked) {
    const row = document.createElement("div");
    row.className = "photo-actions";

    const camLabel = document.createElement("label");
    camLabel.className = "btn btn-secondary photo-inline-btn";
    camLabel.textContent = "📷 Prendre une photo";
    camLabel.appendChild(fileInput(true, onPicked));
    row.appendChild(camLabel);

    const galleryLabel = document.createElement("label");
    galleryLabel.className = "btn btn-secondary photo-inline-btn";
    galleryLabel.textContent = "🖼️ Depuis la galerie";
    galleryLabel.appendChild(fileInput(false, onPicked));
    row.appendChild(galleryLabel);

    return row;
  }

  if (blob) {
    const img = document.createElement("img");
    img.className = "photo-preview";
    img.src = URL.createObjectURL(blob);
    wrapper.appendChild(img);
    wrapper.appendChild(actionButtons((file) => { wizardData[key] = file; onChange(); }));

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-ghost";
    removeBtn.textContent = "Retirer la photo";
    removeBtn.addEventListener("click", () => { wizardData[key] = null; onChange(); });
    wrapper.appendChild(removeBtn);
  } else {
    wrapper.appendChild(actionButtons((file) => { wizardData[key] = file; onChange(); }));
  }

  return wrapper;
}

/**
 * Décode un QR code OU un DataMatrix depuis une photo (File/Blob),
 * entièrement en local (librairie `ZXing`, vendée dans js/lib/zxing.min.js
 * — aucun appel réseau). Renvoie { valeur, format } ou { erreur }.
 *
 * Pourquoi les deux formats en même temps : les étiquettes utilisées ici
 * peuvent porter soit un QR code, soit un DataMatrix (les deux se
 * ressemblent visuellement mais sont des encodages différents) — plutôt
 * que de faire deviner le format à l'opérateur, `MultiFormatReader`
 * reconnaît automatiquement lequel des deux se trouve sur la photo.
 *
 * Principe : on dessine la photo dans un <canvas> caché pour en extraire
 * les pixels bruts, c'est ce que ZXing sait analyser — il ne lit pas
 * directement un fichier JPEG/PNG, seulement une grille de pixels déjà
 * décodée.
 */
function tenterDecodageAResolution(img, tailleMax) {
  const echelle = Math.min(1, tailleMax / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * echelle);
  canvas.height = Math.round(img.height * echelle);

  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  const luminanceSource = new ZXing.RGBLuminanceSource(
    Int32Array.from({ length: imageData.width * imageData.height }, (_, i) => {
      const r = imageData.data[i * 4], g = imageData.data[i * 4 + 1], b = imageData.data[i * 4 + 2];
      return (r << 16) | (g << 8) | b;
    }),
    imageData.width,
    imageData.height
  );
  const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(luminanceSource));

  const hints = new Map();
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.QR_CODE, ZXing.BarcodeFormat.DATA_MATRIX]);
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  const reader = new ZXing.MultiFormatReader();
  reader.setHints(hints);

  try {
    const resultat = reader.decode(bitmap);
    return { valeur: resultat.getText(), format: ZXing.BarcodeFormat[resultat.getBarcodeFormat()] };
  } catch (err) {
    return null; // NotFoundException/FormatException : rien trouvé à cette taille, pas une vraie erreur
  }
}

function decoderQrDepuisImage(fichier) {
  return new Promise((resolve) => {
    let reglee = false;
    const conclure = (val) => {
      if (reglee) return; // évite un double resolve (ex: timeout + onload presque simultanés)
      reglee = true;
      resolve(val);
    };

    // Filet de sécurité : si rien ne s'est passé après 10s (photo énorme,
    // format que le navigateur n'arrive pas à décoder, etc.), on conclut en
    // erreur plutôt que de laisser le wizard bloqué indéfiniment sur
    // "Lecture en cours…".
    const delaiMax = setTimeout(() => {
      conclure({ erreur: "Le décodage a pris trop de temps. Réessaie avec une photo plus nette ou mieux cadrée." });
    }, 10000);

    const url = URL.createObjectURL(fichier);
    const img = new Image();

    img.onload = () => {
      try {
        // Plusieurs tentatives, résolution croissante : la 1ère (rapide)
        // suffit dans la majorité des cas ; le DataMatrix en particulier se
        // décode nettement mieux sur une photo bien cadrée (juste le code,
        // pas toute l'étiquette) qu'en résolution réduite avec du bruit
        // visuel autour — retenter plus grand aide sur les cas limites.
        let resultat = null;
        for (const taille of [900, 1600, 2600]) {
          resultat = tenterDecodageAResolution(img, taille);
          if (resultat) break;
        }

        URL.revokeObjectURL(url);
        clearTimeout(delaiMax);

        if (resultat) {
          conclure(resultat);
        } else {
          conclure({ erreur: "Aucun QR code ou DataMatrix détecté sur cette photo." });
        }
      } catch (err) {
        // Sans ce try/catch, une exception ici (ex: format d'image que le
        // canvas n'arrive pas à traiter) ne serait JAMAIS rattrapée : la
        // promesse ne se résoudrait jamais, et le wizard resterait bloqué
        // sur "Lecture en cours…" indéfiniment — exactement un bug rapporté
        // il y a quelques tours (pour une autre cause à l'époque, mais le
        // même filet de sécurité s'applique).
        URL.revokeObjectURL(url);
        clearTimeout(delaiMax);
        conclure({ erreur: "Erreur pendant le décodage : " + err.message });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      clearTimeout(delaiMax);
      conclure({ erreur: "Impossible de lire cette image (format non supporté par le navigateur ?)." });
    };

    img.src = url;
  });
}

/**
 * Widget de l'étape "qr" : capture une photo, tente de la décoder, et si
 * ça réussit, pré-remplit `wizardData.numero_paquet` (uniquement si le bot a
 * bien une question "numero_paquet" dans sa séquence).
 *
 * Contrairement au widget photo, rien n'est conservé dans `wizardData[step.key]`
 * lui-même : cette étape n'a pas vocation à devenir un champ de l'item
 * final (voir openReview/collectReviewData, qui l'ignorent volontairement),
 * seul son EFFET DE BORD sur numero_paquet compte. L'état transitoire (photo en
 * cours, valeur lue, erreur) est gardé sous une clé dédiée `wizardData`
 * préfixée par "_" pour bien signaler que ce n'est pas un vrai champ.
 */
function buildQrScanUI(step, onChange) {
  const key = step.key;
  const cleEtat = "_qrEtat_" + key;
  const etat = wizardData[cleEtat] || {};

  const wrapper = document.createElement("div");
  wrapper.className = "photo-step";

  function fileInput(useCapture, onPicked) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (useCapture) input.capture = "environment";
    input.style.display = "none";
    input.addEventListener("change", () => {
      if (input.files && input.files[0]) onPicked(input.files[0]);
    });
    return input;
  }

  async function traiterPhoto(fichier) {
    wizardData[cleEtat] = { enCours: true };
    onChange();

    try {
      const resultat = await decoderQrDepuisImage(fichier);

      if (resultat.valeur) {
        wizardData[cleEtat] = { valeur: resultat.valeur, format: resultat.format };
        const aChampLot = currentSteps().some((s) => s.key === "numero_paquet");
        if (aChampLot) {
          wizardData.numero_paquet = resultat.valeur;
        }
      } else {
        wizardData[cleEtat] = { erreur: resultat.erreur };
      }
    } catch (err) {
      // Filet de sécurité supplémentaire : même si decoderQrDepuisImage
      // devait un jour lever une exception plutôt que résoudre proprement,
      // on ne reste jamais bloqué sur "Lecture en cours…".
      console.error(err);
      wizardData[cleEtat] = { erreur: "Erreur inattendue : " + err.message };
    }
    onChange();
  }

  function actionButtons() {
    const row = document.createElement("div");
    row.className = "photo-actions";

    const camLabel = document.createElement("label");
    camLabel.className = "btn btn-secondary photo-inline-btn";
    camLabel.textContent = etat.valeur ? "🔁 Scanner à nouveau" : "📷 Scanner le code";
    camLabel.appendChild(fileInput(true, traiterPhoto));
    row.appendChild(camLabel);

    if (!etat.valeur) {
      const galleryLabel = document.createElement("label");
      galleryLabel.className = "btn btn-secondary photo-inline-btn";
      galleryLabel.textContent = "🖼️ Depuis la galerie";
      galleryLabel.appendChild(fileInput(false, traiterPhoto));
      row.appendChild(galleryLabel);
    }
    return row;
  }

  if (etat.enCours) {
    const p = document.createElement("p");
    p.className = "qr-status";
    p.textContent = "Lecture du code en cours…";
    wrapper.appendChild(p);
  } else if (etat.valeur) {
    const p = document.createElement("p");
    p.className = "qr-status qr-status-ok";
    const libelleFormat = { QR_CODE: "QR code", DATA_MATRIX: "DataMatrix" }[etat.format] || "Code";
    p.textContent = `✅ ${libelleFormat} lu : ${etat.valeur}`;
    wrapper.appendChild(p);

    if (currentSteps().some((s) => s.key === "numero_paquet")) {
      const note = document.createElement("p");
      note.className = "qr-note";
      note.textContent = "→ Numéro de paquet pré-rempli avec cette valeur (modifiable à cette étape du wizard).";
      wrapper.appendChild(note);
    }
    wrapper.appendChild(actionButtons());
  } else {
    if (etat.erreur) {
      const p = document.createElement("p");
      p.className = "qr-status qr-status-warn";
      p.textContent = "⚠️ " + etat.erreur;
      wrapper.appendChild(p);
    }
    wrapper.appendChild(actionButtons());
  }

  return wrapper;
}

function renderStep() {
  renderTracker();
  const step = currentSteps()[wizardStep];
  const card = $("#step-card");
  card.innerHTML = "";

  const q = document.createElement("h2");
  q.className = "step-question";
  q.textContent = step.question;
  if (!step.required) {
    const tag = document.createElement("span");
    tag.className = "optional-tag";
    tag.textContent = "facultatif";
    q.appendChild(tag);
  }
  card.appendChild(q);

  if (step.type === "choice") {
    const grid = document.createElement("div");
    grid.className = "choice-grid";
    step.options.forEach((opt) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "choice-btn" + (wizardData[step.key] === opt ? " selected" : "");
      b.textContent = opt;
      b.addEventListener("click", () => {
        wizardData[step.key] = opt;
        renderStep(); // on réaffiche pour montrer la sélection en surbrillance
      });
      grid.appendChild(b);
    });
    card.appendChild(grid);
  } else if (step.type === "photo") {
    card.appendChild(buildPhotoCaptureUI(step.key, renderStep));
  } else if (step.type === "qr") {
    card.appendChild(buildQrScanUI(step, renderStep));
  } else if (step.type === "textarea") {
    const ta = document.createElement("textarea");
    ta.rows = 4;
    ta.placeholder = step.placeholder || "";
    ta.value = wizardData[step.key] || "";
    ta.addEventListener("input", () => { wizardData[step.key] = ta.value; updateNextButton(); });
    card.appendChild(ta);
    setTimeout(() => ta.focus(), 0);
  } else {
    const input = document.createElement("input");
    input.type = step.type; // "text" ou "date"
    if (step.mono) input.classList.add("mono");
    input.placeholder = step.placeholder || "";
    input.value = wizardData[step.key] || "";
    input.addEventListener("input", () => { wizardData[step.key] = input.value; updateNextButton(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") goNext(); });
    card.appendChild(input);
    setTimeout(() => input.focus(), 0);
  }

  $("#btn-back").style.visibility = wizardStep === 0 ? "hidden" : "visible";
  $("#btn-next").textContent = wizardStep === currentSteps().length - 1 ? "Voir le récapitulatif" : "Suivant";
  updateNextButton();
}

function updateNextButton() {
  $("#btn-next").disabled = !stepIsValid(currentSteps()[wizardStep]);
}

function goNext() {
  if (!stepIsValid(currentSteps()[wizardStep])) return;
  if (wizardStep === currentSteps().length - 1) {
    openReview();
    return;
  }
  wizardStep += 1;
  renderStep();
}

function goBack() {
  if (wizardStep === 0) return;
  wizardStep -= 1;
  renderStep();
}

/* ============================================================
 *  RÉCAPITULATIF D'UN ITEM (avant stockage définitif)
 * ============================================================ */

function openReview() {
  const container = $("#review-fields");
  container.innerHTML = "";

  currentSteps().forEach((step) => {
    // Cette étape n'a pas de champ propre à récapituler : son seul effet
    // (pré-remplir numero_paquet) apparaît déjà dans le champ "Numéro de lot"
    // ci-dessous, comme n'importe quelle valeur pré-remplie et modifiable.
    if (step.type === "qr") return;

    const field = document.createElement("div");
    field.className = "field";

    const label = document.createElement("label");
    label.innerHTML = step.required
      ? `${step.question} <span class="req">*</span>`
      : step.question;
    field.appendChild(label);

    if (step.type === "photo") {
      // Pas de champ texte ici : un widget dédié, qui se redessine lui-même
      // (dans sa propre "boîte") à chaque changement, sans reconstruire tout
      // l'écran de récapitulatif.
      const box = document.createElement("div");
      const refresh = () => {
        box.innerHTML = "";
        box.appendChild(buildPhotoCaptureUI(step.key, refresh));
      };
      refresh();
      field.appendChild(box);
      container.appendChild(field);
      return;
    }

    let input;
    if (step.type === "choice") {
      input = document.createElement("select");
      step.options.forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt;
        o.textContent = opt;
        if (wizardData[step.key] === opt) o.selected = true;
        input.appendChild(o);
      });
    } else if (step.type === "textarea") {
      input = document.createElement("textarea");
      input.rows = 3;
      input.value = wizardData[step.key] || "";
    } else {
      input = document.createElement("input");
      input.type = step.type;
      if (step.mono) input.classList.add("mono");
      input.value = wizardData[step.key] || "";
    }
    input.id = "review-" + step.key;
    field.appendChild(input);
    container.appendChild(field);
  });

  $("#review-error").hidden = true;
  showView("review");
}

function collectReviewData() {
  const data = {};
  currentSteps().forEach((step) => {
    if (step.type === "qr") return; // aucun champ propre à collecter (voir openReview)
    if (step.type === "photo") {
      data[step.key] = wizardData[step.key] || null; // déjà à jour, tenu par buildPhotoCaptureUI
      return;
    }
    const el = $("#review-" + step.key);
    data[step.key] = el.value.trim();
  });
  return data;
}

async function validateItem() {
  const data = collectReviewData();
  const errEl = $("#review-error");
  errEl.hidden = true;

  const manquants = currentSteps().filter((s) => s.required && !data[s.key]);
  if (manquants.length) {
    errEl.textContent = "Champs obligatoires manquants : " + manquants.map((s) => s.question).join(", ");
    errEl.hidden = false;
    return;
  }

  await ajouterItem(currentInventaire.id, data); // db.js
  resetWizardItem();
  showView("wizard");
  refreshItemsCount();
  renderStep();
}

/* ============================================================
 *  CYCLE DE VIE DE L'INVENTAIRE (annuler / clôturer)
 * ============================================================ */

async function cancelInventaire() {
  const items = await listerItemsDeInventaire(currentInventaire.id);
  const confirmation = confirm(
    `Annuler cet inventaire supprimera définitivement ${items.length} pièce(s) déjà saisie(s). Continuer ?`
  );
  if (!confirmation) return;

  await supprimerInventaire(currentInventaire.id); // db.js
  currentInventaire = null;
  currentBot = null;
  renderHome();
  showView("home");
}

async function closeInventaire() {
  currentInventaire.statut = "clos";
  currentInventaire.clotureLe = new Date().toISOString();
  await majInventaire(currentInventaire); // db.js
  currentInventaire = null;
  currentBot = null;
  renderHome();
  showView("home");
}

/* ============================================================
 *  HISTORIQUE LOCAL (pour vérifier que tout est bien enregistré)
 * ============================================================ */

async function renderLocalHistory() {
  const container = $("#local-list");
  container.innerHTML = "Chargement…";

  const inventaires = await listerInventaires(); // db.js
  if (!inventaires.length) {
    container.innerHTML = "<p>Aucun inventaire enregistré pour l'instant.</p>";
    return;
  }

  container.innerHTML = "";
  for (const inv of inventaires) {
    const items = await listerItemsDeInventaire(inv.id);
    const bot = BOTS.find((b) => b.id === inv.botId);

    const box = document.createElement("div");
    box.className = "local-inventaire";

    const badge = `<span class="badge badge-${inv.statut}">${inv.statut === "clos" ? "Clos" : "En cours"}</span>`;
    box.innerHTML = `
      <h3>${bot ? bot.label : inv.botId} ${badge}</h3>
      <div class="meta">
        Démarré : ${new Date(inv.demarreLe).toLocaleString("fr-FR")}
        ${inv.clotureLe ? " — Clôturé : " + new Date(inv.clotureLe).toLocaleString("fr-FR") : ""}
        — ${items.length} pièce(s)
      </div>
    `;

    if (items.length) {
      const table = document.createElement("table");
      table.innerHTML = `
        <thead><tr><th>Photos</th><th>Dénomination</th><th>Lot</th><th>Paquet</th><th>DLC</th><th>Qté</th></tr></thead>
        <tbody></tbody>
      `;
      const tbody = table.querySelector("tbody");
      items.forEach((it) => {
        const tr = document.createElement("tr");
        const cell = (v) => (v ? v : '<span class="empty-val">non renseigné</span>');
        const thumb = (blob) => (blob ? `<img class="thumb" src="${URL.createObjectURL(blob)}">` : "");
        const photosCell = `${thumb(it.photo_item)}${thumb(it.photo_etiquette)}` || '<span class="empty-val">—</span>';
        tr.innerHTML = `<td>${photosCell}</td><td>${cell(it.denomination)}</td><td>${cell(it.numero_lot)}</td><td>${cell(it.numero_paquet)}</td><td>${cell(it.dlc)}</td><td>${cell(it.quantite)}</td>`;
        tbody.appendChild(tr);
      });
      box.appendChild(table);
    }
    container.appendChild(box);
  }
}

/* ============================================================
 *  DÉMARRAGE DE L'APP
 * ============================================================ */

/**
 * Enveloppe un gestionnaire de clic pour qu'une erreur inattendue s'affiche
 * clairement à l'écran plutôt que de planter en silence (c'est exactement
 * ce qui s'est passé avec crypto.randomUUID() en contexte non sécurisé —
 * ce filet de sécurité est là pour que le PROCHAIN bug de ce genre soit
 * visible immédiatement, sans devoir déboguer à l'aveugle).
 */
function avecGestionErreur(fn) {
  return async (...args) => {
    try {
      await fn(...args);
    } catch (err) {
      console.error(err);
      alert("Une erreur est survenue : " + err.message + "\n\n(regarde la console du navigateur pour le détail)");
    }
  };
}

function init() {
  renderHome();
  showView("home");

  $("#btn-next").addEventListener("click", avecGestionErreur(goNext));
  $("#btn-back").addEventListener("click", avecGestionErreur(goBack));
  $("#btn-review-back").addEventListener("click", () => showView("wizard"));
  $("#btn-validate-item").addEventListener("click", avecGestionErreur(validateItem));
  $("#btn-cancel-inventaire").addEventListener("click", avecGestionErreur(cancelInventaire));
  $("#btn-close-inventaire").addEventListener("click", avecGestionErreur(closeInventaire));

  $("#btn-show-local").addEventListener("click", avecGestionErreur(async () => {
    await renderLocalHistory();
    showView("local");
  }));
  $("#btn-local-back").addEventListener("click", () => showView("home"));

  $("#btn-save-server-url").addEventListener("click", avecGestionErreur(saveServerUrl));
  $("#btn-sync-now").addEventListener("click", avecGestionErreur(runSync));

  // Enregistrement du service worker : permet à l'app de continuer à se
  // charger même sans réseau. Ne s'active que dans un "contexte sécurisé"
  // (https://, ou http://localhost) — voir le README pour le détail.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").catch((err) => {
      console.warn("Service worker non enregistré (normal en http:// sur une IP locale) :", err);
    });
  }
}

init();
