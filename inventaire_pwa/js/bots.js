/*
 * bots.js — Décrit QUOI demander, pas COMMENT l'afficher.
 * ---------------------------------------------------------
 * Pour ajouter un futur bot "Consommables labo", il suffira d'ajouter un
 * nouvel objet dans le tableau BOTS ci-dessous, avec sa propre liste de
 * "steps" (étapes/questions). Le moteur de wizard (app.js) est générique :
 * il rejoue n'importe quelle liste de steps qu'on lui donne.
 *
 * Types de step gérés par le moteur (voir app.js) :
 *   - "choice"   : boutons à choix unique (ex: type de produit)
 *   - "text"     : champ texte simple
 *   - "date"     : sélecteur de date
 *   - "textarea" : champ texte multi-lignes (commentaire)
 *   - "photo"    : capture photo (caméra ou galerie), stockée en Blob
 *   - "qr"       : capture photo + décodage QR code OU DataMatrix (via
 *                  ZXing) ; ne produit pas de champ propre dans l'item
 *                  final, pré-remplit seulement `numero_lot` si présent
 *                  dans la séquence
 */

const BOTS = [
  {
    id: "chambre_froide",
    label: "Grande chambre froide",
    icon: "🧊",
    steps: [
      {
        key: "photo_item",
        question: "Photo de la pièce",
        type: "photo",
        required: false,
      },
      {
        key: "photo_etiquette",
        question: "Photo de l'étiquette",
        type: "photo",
        required: false,
      },
      {
        key: "qr_lot",
        question: "Scanner le code du numéro de lot (QR ou DataMatrix)",
        type: "qr",
        required: false,
      },
      {
        key: "type_produit",
        question: "Quel est le type de produit ?",
        type: "choice",
        required: true,
        options: [
          "PAD (prêt à découper, sous vide)",
          "Carcasse",
          "Caisse avec pièces",
          "Morceaux désossés sur crochet ou échelle",
        ],
      },
      {
        key: "denomination",
        question: "Quelle est la dénomination ?",
        type: "text",
        required: true,
        placeholder: "ex : Semelle VBF EPL SV XV",
      },
      {
        key: "numero_lot",
        question: "Numéro de lot ?",
        type: "text",
        required: false,
        mono: true,
        placeholder: "Laisser vide si inconnu",
      },
      {
        key: "numero_paquet",
        question: "Numéro de paquet ?",
        type: "text",
        required: false,
        mono: true,
        placeholder: "Laisser vide si inconnu",
      },

      {
        key: "date_entree",
        question: "Date d'entrée dans le frigo ?",
        type: "date",
        required: false,
      },
      {
        key: "dlc",
        question: "Date limite de consommation (DLC) ?",
        type: "date",
        required: false,
      },
      {
        key: "quantite",
        question: "Quelle quantité ?",
        type: "text",
        required: true,
        mono: true,
        placeholder: "ex : 6.46 kg ou 3 pièces",
      },
      {
        key: "commentaire",
        question: "Un commentaire à ajouter ?",
        type: "textarea",
        required: false,
        placeholder: "Laisser vide si rien à signaler",
      },
    ],
  },

  // Prochain sprint : ajouter ici un objet similaire pour le bot
  // "Consommables labo", avec ses propres steps.
];
