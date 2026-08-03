/*
 * db.js — Tout ce qui touche à IndexedDB est ICI et seulement ici.
 * ---------------------------------------------------------------
 * Le reste de l'app (app.js) ne parle jamais directement à IndexedDB :
 * il appelle des fonctions comme `ajouterItem(...)` ou `listerInventaires()`
 * et n'a pas besoin de savoir comment c'est stocké derrière.
 *
 * Pourquoi IndexedDB et pas localStorage ?
 * - localStorage : uniquement du texte, ~5-10 Mo max au total.
 * - IndexedDB    : stocke aussi des fichiers/images (Blob), bien plus
 *   d'espace disponible. C'est LA base de données du navigateur.
 *   (On n'a pas encore de photos dans ce sprint, mais on construit déjà
 *   la structure pour ne pas avoir à tout réécrire au sprint suivant.)
 *
 * Particularité d'IndexedDB : c'est une API "à l'ancienne", basée sur des
 * événements plutôt que des Promises modernes. Pour ne pas avoir à écrire
 * `.onsuccess = ... ; .onerror = ...` partout dans app.js, chaque fonction
 * ci-dessous enveloppe ça dans une Promise bien propre, utilisable avec
 * un simple `await`.
 */

const DB_NAME = "inventaire_labo";
const DB_VERSION = 1;

// Noms des deux "tables" (on appelle ça des "object stores" en IndexedDB)
const STORE_INVENTAIRES = "inventaires";
const STORE_ITEMS = "items";

let _dbPromise = null;

/**
 * Ouvre (ou crée si besoin) la base IndexedDB.
 * Appelée automatiquement par toutes les fonctions ci-dessous : tu n'as
 * jamais besoin de l'appeler toi-même depuis app.js.
 */
function openDB() {
  // On ne veut ouvrir la connexion qu'une seule fois, même si plusieurs
  // fonctions appellent openDB() "en même temps" au démarrage de l'app.
  if (_dbPromise) return _dbPromise;

  _dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    // Appelé uniquement la toute première fois (ou si on augmente DB_VERSION
    // plus tard pour faire évoluer le schéma) : c'est ici qu'on définit la
    // structure des données, comme un "CREATE TABLE" en SQL.
    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORE_INVENTAIRES)) {
        db.createObjectStore(STORE_INVENTAIRES, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        const itemsStore = db.createObjectStore(STORE_ITEMS, { keyPath: "id" });
        // Un "index" permet de retrouver rapidement tous les items d'un
        // inventaire donné, sans avoir à parcourir toute la table à la main.
        itemsStore.createIndex("by_inventaire", "inventaireId", { unique: false });
      }
    };

    request.onsuccess = (event) => resolve(event.target.result);
    request.onerror = (event) => reject(event.target.error);
  });

  return _dbPromise;
}

/**
 * Génère un identifiant unique (utilisé pour les inventaires et les items).
 *
 * `crypto.randomUUID()` est la méthode "moderne" idéale, MAIS elle exige un
 * contexte sécurisé (HTTPS, ou http://localhost exactement) — elle est
 * absente si tu ouvres l'app via l'IP locale de ton PC en http:// depuis
 * ton téléphone (cas normal de ce projet). On construit donc un UUID nous-
 * mêmes avec `crypto.getRandomValues()`, qui lui fonctionne partout, y
 * compris en http:// sur IP locale.
 */
function genererId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }

  // Repli : on fabrique un UUID v4 "à la main" à partir d'octets aléatoires
  // cryptographiquement sûrs (getRandomValues n'a pas la même restriction
  // de contexte sécurisé que randomUUID).
  const octets = crypto.getRandomValues(new Uint8Array(16));
  octets[6] = (octets[6] & 0x0f) | 0x40; // version 4
  octets[8] = (octets[8] & 0x3f) | 0x80; // variant
  const hex = [...octets].map((b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0,4).join("")}-${hex.slice(4,6).join("")}-${hex.slice(6,8).join("")}-${hex.slice(8,10).join("")}-${hex.slice(10,16).join("")}`;
}

/**
 * Petit utilitaire générique : transforme une requête IndexedDB (ancien
 * style "à événements") en Promise. Utilisé par toutes les fonctions
 * ci-dessous pour éviter de répéter le même code partout.
 */
function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/* ============================================================
 *  INVENTAIRES
 * ============================================================ */

/**
 * Crée un nouvel inventaire "en cours" et le retourne.
 * @param {string} botId - identifiant du bot concerné (ex: "chambre_froide")
 */
async function creerInventaire(botId) {
  const db = await openDB();
  const inventaire = {
    id: genererId(),
    botId: botId,
    statut: "en_cours", // "en_cours" -> "clos"
    demarreLe: new Date().toISOString(),
    clotureLe: null,
    synchronise: false,   // passe à true une fois envoyé avec succès au serveur
    synchroniseLe: null,
  };

  const tx = db.transaction(STORE_INVENTAIRES, "readwrite");
  tx.objectStore(STORE_INVENTAIRES).add(inventaire);
  await requestToPromise(tx.objectStore(STORE_INVENTAIRES).get(inventaire.id));
  // (on relit juste après pour être sûr que l'écriture a bien été prise en
  // compte avant de continuer — par prudence, pas strictement nécessaire)

  return inventaire;
}

/** Met à jour un inventaire existant (ex: pour le clôturer). */
async function majInventaire(inventaire) {
  const db = await openDB();
  const tx = db.transaction(STORE_INVENTAIRES, "readwrite");
  tx.objectStore(STORE_INVENTAIRES).put(inventaire);
  return inventaire;
}

/** Renvoie tous les inventaires stockés localement, du plus récent au plus ancien. */
async function listerInventaires() {
  const db = await openDB();
  const tx = db.transaction(STORE_INVENTAIRES, "readonly");
  const tous = await requestToPromise(tx.objectStore(STORE_INVENTAIRES).getAll());
  return tous.sort((a, b) => (a.demarreLe < b.demarreLe ? 1 : -1));
}

/**
 * Supprime un inventaire ET tous ses items (utilisé par "Annuler l'inventaire").
 * Contrairement à une vraie BDD relationnelle, IndexedDB ne fait pas de
 * suppression "en cascade" automatique : on doit supprimer les items nous-mêmes.
 */
async function supprimerInventaire(inventaireId) {
  const items = await listerItemsDeInventaire(inventaireId);
  const db = await openDB();
  const tx = db.transaction([STORE_INVENTAIRES, STORE_ITEMS], "readwrite");
  tx.objectStore(STORE_INVENTAIRES).delete(inventaireId);
  const itemsStore = tx.objectStore(STORE_ITEMS);
  items.forEach((item) => itemsStore.delete(item.id));
}

/* ============================================================
 *  ITEMS (une pièce saisie pendant un inventaire)
 * ============================================================ */

/**
 * Enregistre un item validé, rattaché à un inventaire.
 * @param {string} inventaireId
 * @param {object} donnees - les champs du formulaire (type_produit, denomination, ...)
 */
async function ajouterItem(inventaireId, donnees) {
  const db = await openDB();
  const item = {
    id: genererId(),
    inventaireId: inventaireId,
    saisiLe: new Date().toISOString(),
    ...donnees,
  };
  const tx = db.transaction(STORE_ITEMS, "readwrite");
  tx.objectStore(STORE_ITEMS).add(item);
  return item;
}

/** Renvoie tous les items d'un inventaire donné, dans l'ordre de saisie. */
async function listerItemsDeInventaire(inventaireId) {
  const db = await openDB();
  const tx = db.transaction(STORE_ITEMS, "readonly");
  const index = tx.objectStore(STORE_ITEMS).index("by_inventaire");
  const items = await requestToPromise(index.getAll(IDBKeyRange.only(inventaireId)));
  return items.sort((a, b) => (a.saisiLe > b.saisiLe ? 1 : -1));
}
