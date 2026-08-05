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
 * LIMITE CONNUE DE CE SPRINT : les photos (photo_item, photo_etiquette)
 * ne sont PAS envoyées au serveur — seuls les champs texte le sont
 * (voir la liste explicite dans `envoyerInventaire` ci-dessous). Elles
 * restent donc uniquement sur le téléphone pour l'instant. L'envoi des
 * photos (upload multipart + stockage en fichiers côté serveur, comme
 * prévu dès le tout premier sprint) sera un sprint dédié.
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

/** Envoie UN inventaire (+ ses items) au serveur. Lève une erreur si ça échoue. */
async function envoyerInventaire(inventaire) {
  const url = getServerUrl();
  if (!url) {
    throw new Error("Adresse du serveur non configurée (voir le champ sur l'accueil).");
  }

  const items = await listerItemsDeInventaire(inventaire.id); // db.js

  const payload = {
    inventaire: {
      id: inventaire.id,
      botId: inventaire.botId,
      statut: inventaire.statut,
      demarreLe: inventaire.demarreLe,
      clotureLe: inventaire.clotureLe,
    },
    items: items.map((it) => ({
      id: it.id,
      type_produit: it.type_produit,
      denomination: it.denomination,
      numero_lot: it.numero_lot || null,
      date_entree: it.date_entree || null,
      dlc: it.dlc || null,
      quantite: it.quantite,
      commentaire: it.commentaire || null,
      saisiLe: it.saisiLe,
    })),
  };

  const reponse = await fetch(url + "/api/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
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
