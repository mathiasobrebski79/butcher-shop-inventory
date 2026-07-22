# État des lieux du frigo

Petite application locale (FastAPI + SQLite) pour saisir, vérifier et
enregistrer l'état des lieux quotidien des pièces de viande d'un frigo,
consultable depuis un téléphone sur le même réseau wifi que la machine qui
héberge le serveur.

## Installation

```bash
cd fridge_app
python3 -m venv venv
source venv/bin/activate        # sous Windows : venv\Scripts\activate
pip install -r requirements.txt
```

## Lancement

```bash
uvicorn main:app --host 0.0.0.0 --port 8000
```

- Sur l'ordinateur qui héberge le serveur : http://localhost:8000
- Depuis le téléphone (même réseau wifi) : `http://<IP_LOCALE_DE_L_ORDI>:8000`
  (trouver l'IP locale avec `ipconfig` sous Windows ou `ip a` / `ifconfig`
  sous Linux/Mac — cherche une adresse du type `192.168.x.x`).

Aucune connexion internet n'est nécessaire : tout tourne en local sur le
réseau wifi, y compris les polices et le style de la page.

## Fonctionnement

1. L'opérateur répond aux 7 questions dans l'ordre (type de produit,
   dénomination, numéro de lot, date d'entrée, DLC, quantité, commentaire).
   Seuls type de produit, dénomination et quantité sont obligatoires ; les
   autres peuvent être laissés vides ("non renseigné").
2. Un écran de récapitulatif permet de vérifier et corriger chaque champ
   avant validation — rien n'est écrit en base avant ce moment.
3. Une fois validé, l'enregistrement est horodaté automatiquement et stocké
   dans `fridge.db` (base SQLite locale, un simple fichier dans ce dossier).
4. Le formulaire se réinitialise pour la pièce suivante.
5. Le bouton "Historique" en haut de page permet de consulter tous les
   enregistrements déjà validés.

## Base de données

Fichier `fridge.db` (SQLite), table unique `items` :

| Colonne | Contenu |
|---|---|
| `id` | identifiant auto-incrémenté |
| `type_produit` | un des 4 types prédéfinis |
| `denomination` | texte libre |
| `numero_lot` | texte libre ou `NULL` |
| `date_entree` | date ou `NULL` |
| `dlc` | date ou `NULL` |
| `quantite` | texte libre (ex : "6.46 kg", "3 pièces") |
| `commentaire` | texte libre ou `NULL` |
| `horodatage` | date + heure de la validation (fuseau local du serveur) |

Pour repartir d'une base vide, il suffit de supprimer le fichier
`fridge.db` (il sera recréé automatiquement au prochain démarrage).

## Prochaines étapes possibles

- Ajout d'une prise de photo par pièce (stockage du fichier + lien en base).
- Extraction automatique du numéro de lot depuis un code-barres/étiquette
  (OCR), en pré-remplissage uniquement — la vérification/validation
  manuelle resterait obligatoire avant stockage.
- Export CSV de l'historique.
