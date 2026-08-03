# Inventaire labo — MVP hors-ligne (sprint 1 : sans photo)

Application web installable sur téléphone (PWA), qui fonctionne **sans
réseau** pendant la saisie. Ce sprint couvre : accueil, cycle de vie d'un
inventaire (lancer / annuler / clôturer), saisie question par question,
récapitulatif modifiable, stockage local (IndexedDB).

**Pas encore dans ce sprint** (prévu pour la suite) :
- Photo par pièce
- Lecture de code-barres
- Synchronisation avec le serveur/PC
- Plusieurs bots (seul "Grande chambre froide" existe pour l'instant)

## Comment tester

Aucune installation Python nécessaire pour ce sprint (pas encore de
serveur FastAPI impliqué) — juste un serveur de fichiers basique :

```bash
cd inventaire_pwa
python3 -m http.server 8000
```

Puis ouvre `http://localhost:8000` dans le navigateur de ton PC pour un
premier test rapide (clavier/souris, plus simple pour débugger).

Pour tester sur ton téléphone : ouvre `http://<IP_LOCALE_DE_TON_PC>:8000`
— **cette étape a besoin du wifi** (juste pour charger l'app la première
fois), mais une fois la page chargée, la saisie et le stockage
fonctionnent sans réseau (teste en activant le mode avion après le
premier chargement, pour t'en assurer).

## Comprendre les fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Structure des 4 écrans (accueil, wizard, récapitulatif, historique local) |
| `css/style.css` | Apparence — rien de logique ici, uniquement visuel |
| `js/db.js` | **Tout** ce qui touche au stockage local (IndexedDB). Abondamment commenté : c'est la partie la plus "nouvelle" par rapport à ce que tu connais déjà en Python/SQL. |
| `js/bots.js` | Décrit les questions à poser pour chaque bot. C'est le fichier à modifier pour ajouter un futur bot "Consommables labo". |
| `js/app.js` | Relie les écrans entre eux (accueil → wizard → récapitulatif → stockage → écran suivant) |
| `service-worker.js` | Permet le rechargement de l'app sans réseau (voir limite ci-dessous) |
| `manifest.webmanifest` | Décrit l'app pour permettre "Ajouter à l'écran d'accueil" |

## IndexedDB en bref (voir aussi les commentaires dans `js/db.js`)

Deux "tables" :
- **`inventaires`** : id, botId, statut (`en_cours`/`clos`), date de démarrage, date de clôture
- **`items`** : id, inventaireId (la pièce appartient à quel inventaire), et tous les champs saisis (type, dénomination, lot, dates, quantité, commentaire)

Toutes les fonctions de `db.js` renvoient des `Promise` — utilisables avec
`await`, exactement comme un appel réseau en Python (`requests.get(...)`
par exemple). C'est la seule vraie différence avec une BDD SQL classique :
pas de requêtes SQL à écrire, juste des fonctions comme
`ajouterItem(inventaireId, donnees)` ou `listerInventaires()`.

## Limite connue : le service worker et le "vrai" hors-ligne

Les navigateurs n'activent les service workers (et donc le rechargement
100% hors-ligne) que sur une page servie en **https://**, ou en
**http://localhost** exactement. Si tu ouvres l'IP de ton PC depuis ton
téléphone (`http://192.168.x.x:8000`), le service worker ne s'enregistrera
pas (regarde la console du navigateur, un message d'avertissement — pas
une erreur bloquante).

Ce n'est pas grave pour ce sprint : IndexedDB fonctionne très bien même
sans service worker, tant que l'onglet/l'app reste ouvert(e). Le vrai
"ouvre l'app en pleine cambre froide sans jamais l'avoir rechargée avant"
sera réglé au sprint "déploiement" (HTTPS local ou équivalent).

## Comment tester "à la main" que ça marche vraiment

1. Ouvre l'app, clique sur la tuile "Grande chambre froide".
2. Saisis une ou deux pièces (les questions s'enchaînent), valide chacune
   au récapitulatif.
3. Clique sur "Voir mes inventaires enregistrés (local)" — tu dois voir
   l'inventaire en cours avec les pièces déjà saisies.
4. Retourne dans le wizard, clique "Valider et clôturer l'inventaire".
5. Reviens sur l'historique local : l'inventaire doit apparaître avec le
   badge "Clos".
6. Recharge complètement la page (F5) : l'inventaire clos doit toujours
   être là dans l'historique — preuve que les données survivent bien au
   rechargement (c'est tout l'intérêt d'IndexedDB par rapport à une simple
   variable JavaScript en mémoire).

## Prochains sprints possibles

- Photo par pièce (stockage en `Blob` dans IndexedDB — la structure de
  `db.js` est déjà prête à accueillir ce champ).
- Lecture de code-barres pour pré-remplir le numéro de lot.
- Ajout du bot "Consommables labo" dans `bots.js`.
- Déploiement en HTTPS local pour un vrai hors-ligne garanti dès le
  premier lancement.
- Dashboard multi-onglets côté serveur (au-delà des endpoints de
  vérification `/api/inventaires` déjà en place).

## Sprint 2 : synchronisation (ajouté)

Un dossier séparé `sync_server/` contient le serveur qui reçoit les
inventaires. Il tourne sur ton PC, sur un réseau que tu contrôles (chez
toi, hotspot téléphone, routeur perso — pas le wifi du labo).

```bash
cd sync_server
uv sync
uv run uvicorn main:app --host 0.0.0.0 --port 8000
```

Côté PWA (`js/sync.js`) : sur l'écran d'accueil, renseigne l'adresse du
serveur (`http://<IP_DE_TON_PC>:8000`), clique "Enregistrer l'adresse"
(elle reste mémorisée entre les sessions), puis "Synchroniser maintenant"
envoie tous les inventaires **clôturés** et pas encore synchronisés.

Points importants :
- Un inventaire n'est marqué "synchronisé" localement qu'**après**
  confirmation du serveur — si la connexion coupe en plein envoi, rien
  n'est perdu, il sera juste retenté au prochain "Synchroniser maintenant".
- Envoyer deux fois le même inventaire ne crée jamais de doublon côté
  serveur (upsert par id, testé).
- Vérification rapide sans dashboard : `http://<IP_DE_TON_PC>:8000/api/inventaires`
  liste tout ce qui a été reçu.
