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

Serveur de saisie (obligatoire) :
```bash
uv run uvicorn main:app --host 0.0.0.0 --port 8000
```

Tableau de bord de consultation en lecture seule (optionnel, autre port,
peut tourner en même temps que le serveur de saisie — deux terminaux) :
```bash
uv run uvicorn viewer:app --host 0.0.0.0 --port 8001
```

- Saisie : http://<IP_LOCALE_DE_L_ORDI>:8000/inventaire
- Consultation : http://<IP_LOCALE_DE_L_ORDI>:8001
http://127.0.0.1:8001/

Le tableau de bord ne modifie jamais la base : il ne fait que la lire, se
rafraîchit automatiquement toutes les 30 secondes, et peut être laissé
ouvert en permanence (par exemple sur une tablette) pendant que la saisie
se fait ailleurs.

### Regroupement en "état des lieux" (EDL)

Le tableau de bord propose une case "Dernier état des lieux uniquement" :
un EDL correspond à une série de saisies faites à moins d'1h d'écart les
unes des autres ; un écart plus grand marque le début d'un nouvel EDL. Ce
regroupement est calculé automatiquement à partir des horodatages, pas
besoin de le renseigner à la saisie.

### Code couleur des lignes

- **Rouge** : la DLC de la ligne correspond à la date du jour.
- **Orange** : la DLC de la ligne correspond au lendemain.

(Calculé côté navigateur à partir de la date locale de l'appareil qui
consulte le tableau de bord.)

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
