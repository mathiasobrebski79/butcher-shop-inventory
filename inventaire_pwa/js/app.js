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
        <thead><tr><th>Photos</th><th>Dénomination</th><th>Lot</th><th>DLC</th><th>Qté</th></tr></thead>
        <tbody></tbody>
      `;
      const tbody = table.querySelector("tbody");
      items.forEach((it) => {
        const tr = document.createElement("tr");
        const cell = (v) => (v ? v : '<span class="empty-val">non renseigné</span>');
        const thumb = (blob) => (blob ? `<img class="thumb" src="${URL.createObjectURL(blob)}">` : "");
        const photosCell = `${thumb(it.photo_item)}${thumb(it.photo_etiquette)}` || '<span class="empty-val">—</span>';
        tr.innerHTML = `<td>${photosCell}</td><td>${cell(it.denomination)}</td><td>${cell(it.numero_lot)}</td><td>${cell(it.dlc)}</td><td>${cell(it.quantite)}</td>`;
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
