/*
 * service-worker.js — Permet à l'app de se recharger même sans réseau.
 * ----------------------------------------------------------------------
 * Un service worker est un petit script qui s'interpose entre le
 * navigateur et le réseau : il peut intercepter chaque requête et
 * répondre depuis un cache local plutôt que d'aller chercher sur internet.
 *
 * Ici, stratégie volontairement simple ("cache d'abord") :
 * 1. À l'installation, on met en cache tous les fichiers de l'app.
 * 2. À chaque requête, on sert la version en cache si elle existe,
 *    sinon on tente le réseau.
 *
 * IMPORTANT (à savoir, pas à corriger maintenant) : les navigateurs
 * n'activent les service workers que dans un "contexte sécurisé" —
 * c'est-à-dire une page servie en https://, OU servie en http://localhost
 * (localhost fait exception). Si tu testes en ouvrant l'IP de ton PC
 * depuis ton téléphone (http://192.168.x.x:...), le service worker ne
 * s'enregistrera PAS — ce n'est pas un bug de ce fichier, c'est une
 * restriction volontaire des navigateurs. Tant qu'on n'a pas mis en place
 * le HTTPS (sprint déploiement), IndexedDB continuera de fonctionner
 * normalement, mais le rechargement "100% hors-ligne" ne sera garanti
 * qu'une fois ce point réglé.
 */

const CACHE_NAME = "inventaire-labo-v1";

const FICHIERS_A_METTRE_EN_CACHE = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/lib/zxing.min.js",
  "./js/db.js",
  "./js/bots.js",
  "./js/sync.js",
  "./js/app.js",
  "./manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(FICHIERS_A_METTRE_EN_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Nettoie les anciens caches si on change un jour de CACHE_NAME
  event.waitUntil(
    caches.keys().then((noms) =>
      Promise.all(noms.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.match(event.request).then((reponseEnCache) => {
      return reponseEnCache || fetch(event.request);
    })
  );
});
