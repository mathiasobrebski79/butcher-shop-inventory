/*
 * sync.js — Envoie au serveur les inventaires clôturés, un par un.
 * -------------------------------------------------------------------
 * Principe important : on ne marque un inventaire "synchronisé" QU'APRÈS
 * confirmation explicite du serveur (réponse HTTP 200). Si la connexion
 * coupe en plein envoi, l'inventaire reste marqué "non synchronisé" et
 * sera retenté au prochain "Synchroniser maintenant" — aucune perte de
 * données possible, au pire un envoi en double (sans risque : le serveur
 * est conçu pour être idempotent, cf. son database.py).
 *
 * L'adresse du serveur (IP + port de ton PC) est stockée dans
 * `localStorage` — contrairement aux données d'inventaire, ce n'est qu'un
 * simple réglage texte, localStorage suffit largement pour ça (voir db.js
 * pour la vraie donnée, qui elle est bien dans IndexedDB).
 *
 * LIMITE CONNUE DE CE SPRINT : les photos sont désormais envoyées au
 * serveur (voir plus bas), mais uniquement celles présentes sur les items
 * d'inventaires CLOS et pas encore synchronisés — comme pour le reste des
 * données, rien n'est envoyé "en direct" pendant la saisie.
 */

const CLE_SERVEUR_URL = "inventaire_serveur_url";

function getServerUrl() {
  return localStorage.getItem(CLE_SERVEUR_URL) || "";
}

function setServerUrl(url) {
  // on retire un éventuel "/" final pour éviter les doubles slashs dans les URLs construites
  localStorage.setItem(CLE_SERVEUR_URL, url.trim().replace(/\/+$/, ""));
}

/** Renvoie les inventaires clôturés mais pas encore synchronisés avec succès. */
async function listerInventairesASynchroniser() {
  const tous = await listerInventaires(); // fonction de db.js
  return tous.filter((inv) => inv.statut === "clos" && !inv.synchronise);
}

// Steps de type "photo" définis dans bots.js (photo_item, photo_etiquette) :
// on les envoie génériquement, sans les coder en dur ici, en repérant tous
// les steps du bot concerné dont le type est "photo".
function clesDesStepsPhoto(botId) {
  const bot = BOTS.find((b) => b.id === botId);
  if (!bot) return [];
  return bot.steps.filter((s) => s.type === "photo").map((s) => s.key);
}

/**
 * Envoie UN inventaire (+ ses items, + leurs photos) au serveur.
 * Requête multipart/form-data (pas du JSON pur, un Blob ne s'encode pas en
 * JSON) :
 *   - champ "payload" : le JSON habituel (inventaire + items, SANS les photos)
 *   - un fichier par photo présente, nommé "photo__<item_id>__<cle>"
 *     (ex: "photo__abc123__photo_item") — le serveur (main.py) sait
 *     retrouver à quel item et quel type de photo chaque fichier appartient
 *     grâce à cette convention de nommage.
 * Lève une erreur si le serveur refuse l'envoi.
 */
// Steps "texte" (tout sauf les photos, qui partent à part en fichiers) du
// bot concerné : construit dynamiquement la liste des champs à envoyer,
// plutôt que de coder en dur des noms de champs qui ne conviendraient qu'à
// un seul bot (ex: "localisation" n'existe que pour le bot consommables).
function clesDesChampsTexte(botId) {
  const bot = BOTS.find((b) => b.id === botId);
  if (!bot) return [];
  return bot.steps.filter((s) => s.type !== "photo").map((s) => s.key);
}

async function envoyerInventaire(inventaire) {
  const url = getServerUrl();
  if (!url) {
    throw new Error("Adresse du serveur non configurée (voir le champ sur l'accueil).");
  }

  const items = await listerItemsDeInventaire(inventaire.id); // db.js
  const clesPhoto = clesDesStepsPhoto(inventaire.botId);
  const clesChamps = clesDesChampsTexte(inventaire.botId);

  const payload = {
    inventaire: {
      id: inventaire.id,
      botId: inventaire.botId,
      statut: inventaire.statut,
      demarreLe: inventaire.demarreLe,
      clotureLe: inventaire.clotureLe,
    },
    // Uniquement les champs texte ici — les photos partent à part, en
    // fichiers, juste en dessous. La liste des champs dépend du bot
    // (chaque bot a ses propres questions, voir bots.js).
    items: items.map((it) => {
      const champs = { id: it.id, saisiLe: it.saisiLe };
      clesChamps.forEach((cle) => {
        champs[cle] = it[cle] ?? null;
      });
      return champs;
    }),
  };

  const form = new FormData();
  form.append("payload", JSON.stringify(payload));

  items.forEach((it) => {
    clesPhoto.forEach((cle) => {
      const blob = it[cle];
      if (blob) {
        form.append(`photo__${it.id}__${cle}`, blob, cle + ".jpg");
      }
    });
  });

  // Important : ne PAS fixer "Content-Type" manuellement ici — le
  // navigateur doit générer lui-même l'en-tête multipart avec la bonne
  // "boundary" à partir du FormData. Le fixer à la main casserait l'envoi.
  const reponse = await fetch(url + "/api/sync", {
    method: "POST",
    body: form,
  });

  if (!reponse.ok) {
    const detail = await reponse.text().catch(() => "");
    throw new Error(`Le serveur a refusé l'envoi (${reponse.status}) ${detail}`);
  }

  return reponse.json();
}

/**
 * Synchronise TOUS les inventaires en attente, un par un.
 * `onProgress(resultatsPartiels)` est appelé après chaque tentative, pour
 * pouvoir afficher une progression à l'écran (voir app.js).
 * Un échec sur un inventaire n'empêche pas d'essayer les suivants.
 */
async function synchroniserTout(onProgress) {
  const aEnvoyer = await listerInventairesASynchroniser();
  const resultats = { succes: [], echecs: [] };

  for (const inventaire of aEnvoyer) {
    try {
      await envoyerInventaire(inventaire);

      inventaire.synchronise = true;
      inventaire.synchroniseLe = new Date().toISOString();
      await majInventaire(inventaire); // db.js — ne marque synchronisé qu'ICI, après succès confirmé

      resultats.succes.push(inventaire);
    } catch (err) {
      resultats.echecs.push({ inventaire, erreur: err.message });
    }
    if (onProgress) onProgress(resultats, aEnvoyer.length);
  }

  return resultats;
}
