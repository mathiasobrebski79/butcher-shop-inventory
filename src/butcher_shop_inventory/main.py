"""
main.py — Serveur de synchronisation.

Tourne sur ton PC (celui qui a une IP stable sur le réseau que tu contrôles :
chez toi, hotspot téléphone, routeur perso — pas le wifi du labo). Reçoit,
depuis la PWA, les inventaires clôturés et les stocke de façon définitive.

Lancement : uv run uvicorn main:app --host 0.0.0.0 --port 8000
"""
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import butcher_shop_inventory.database as db
from butcher_shop_inventory.settings import ROOT_DIR

# Si ce fichier fait partie d'un package (src/mon_package/main.py avec un
# __init__.py à côté), remplace la ligne ci-dessus par :
#   from . import database as db


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield


app = FastAPI(title="Inventaire labo — Serveur de synchronisation", lifespan=lifespan)

# CORS : rendu inoffensif ici puisque la PWA est servie par CE MÊME serveur
# (même origine) — gardé pour le cas où tu ouvrirais la PWA depuis un autre
# serveur pendant un test (ex: python -m http.server en local).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Sert la PWA (fichiers du sprint hors-ligne) à l'adresse /inventaire/
# html=True fait que /inventaire/ sert automatiquement index.html, pas
# besoin d'écrire une route dédiée.

app.mount(
    "/inventaire",
    StaticFiles(directory=ROOT_DIR / "inventaire_pwa", html=True),
    name="inventaire_pwa",
)

# Photos reçues à la synchronisation — stockées comme fichiers sur disque,
# jamais en base (voir database.py : seul le CHEMIN est stocké en colonne).
# Le dossier doit exister AVANT le montage StaticFiles (sinon erreur au démarrage).
PHOTOS_DIR = ROOT_DIR / "photos"
PHOTOS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/photos", StaticFiles(directory=PHOTOS_DIR), name="photos")


# --- Schémas des données reçues -------------------------------------------
# Les noms de champs correspondent exactement à ce qu'envoie sync.js côté
# PWA — pas de conversion snake_case/camelCase à gérer. Les photos ne
# passent PAS par ce schéma (des Blobs ne sont pas représentables en JSON) :
# elles arrivent en fichiers séparés dans la même requête multipart, voir
# sync_inventaire() ci-dessous.

class ItemSync(BaseModel):
    id: str
    denomination: str
    quantite: str
    saisiLe: str
    # Champs propres à certains bots seulement (ex: type_produit/numero_lot
    # pour les chambres froides, localisation pour les consommables) — tous
    # facultatifs, absents/null pour les bots qui n'ont pas la question
    # correspondante dans leur séquence.
    type_produit: Optional[str] = None
    numero_lot: Optional[str] = None
    date_entree: Optional[str] = None
    dlc: Optional[str] = None
    localisation: Optional[str] = None
    commentaire: Optional[str] = None


class InventaireSync(BaseModel):
    id: str
    botId: str
    statut: str
    demarreLe: str
    clotureLe: Optional[str] = None


class SyncPayload(BaseModel):
    inventaire: InventaireSync
    items: List[ItemSync]


@app.post("/api/sync")
async def sync_inventaire(request: Request):
    """
    Reçoit une requête multipart/form-data (pas du JSON pur, car elle peut
    contenir des photos) avec :
      - un champ texte "payload" : le JSON (inventaire + items, sans les
        photos) — même structure qu'avant l'ajout des photos.
      - un fichier par photo présente, nommé selon la convention
        "photo__<item_id>__item" ou "photo__<item_id>__etiquette"
        (voir sync.js côté PWA pour la construction de cette requête).
    """
    form = await request.form()

    payload_str = form.get("payload")
    if not payload_str:
        raise HTTPException(400, "Champ 'payload' manquant dans la requête.")
    payload = SyncPayload.model_validate_json(payload_str)

    if payload.inventaire.statut != "clos":
        raise HTTPException(400, "Seuls les inventaires clôturés peuvent être synchronisés.")

    recu_le = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")

    db.upsert_inventaire(
        {
            "id": payload.inventaire.id,
            "bot_id": payload.inventaire.botId,
            "statut": payload.inventaire.statut,
            "demarre_le": payload.inventaire.demarreLe,
            "cloture_le": payload.inventaire.clotureLe,
        },
        recu_le=recu_le,
    )

    # --- Sauvegarde des photos sur disque, avant d'enregistrer les items
    # (pour connaître leur chemin au moment de l'upsert) ---
    inventaire_dir = PHOTOS_DIR / payload.inventaire.id
    photo_paths = {}  # item_id -> {"item": "chemin/relatif.jpg", "etiquette": ...}

    for field_name, value in form.multi_items():
        # request.form() renvoie les fichiers en starlette.datastructures.UploadFile
        # (pas fastapi.UploadFile, réservé à l'injection via File(...)) — on
        # détecte donc un fichier par ses attributs plutôt que par isinstance.
        est_un_fichier = hasattr(value, "filename") and hasattr(value, "read")
        if not field_name.startswith("photo__") or not est_un_fichier:
            continue
        _, item_id, nature = field_name.split("__", 2)  # "photo__<item_id>__item"

        inventaire_dir.mkdir(parents=True, exist_ok=True)
        extension = Path(value.filename or "photo.jpg").suffix or ".jpg"
        chemin_fichier = inventaire_dir / f"{item_id}__{nature}{extension}"
        chemin_fichier.write_bytes(await value.read())

        chemin_relatif = str(chemin_fichier.relative_to(PHOTOS_DIR))
        photo_paths.setdefault(item_id, {})[nature] = chemin_relatif

    for item in payload.items:
        chemins = photo_paths.get(item.id, {})
        db.upsert_item(
            {
                "id": item.id,
                "inventaire_id": payload.inventaire.id,
                "type_produit": item.type_produit,
                "denomination": item.denomination,
                "numero_lot": item.numero_lot,
                "date_entree": item.date_entree,
                "dlc": item.dlc,
                "localisation": item.localisation,
                "quantite": item.quantite,
                "commentaire": item.commentaire,
                "saisi_le": item.saisiLe,
                # "nature" correspond exactement à la clé du step (photo_item /
                # photo_etiquette), pas un raccourci — cf. clesDesStepsPhoto() côté sync.js.
                "photo_item_path": chemins.get("photo_item"),
                "photo_etiquette_path": chemins.get("photo_etiquette"),
            }
        )

    return {
        "ok": True,
        "inventaire_id": payload.inventaire.id,
        "items_recus": len(payload.items),
        "photos_recues": sum(len(v) for v in photo_paths.values()),
    }


# --- Endpoints de consultation (vérification rapide, dashboard complet à venir) --

@app.get("/api/bots")
def get_bots_presents():
    return db.list_bots_presents()


@app.get("/api/inventaires")
def get_inventaires():
    return db.list_inventaires()


@app.get("/api/inventaires/{inventaire_id}/items")
def get_items(inventaire_id: str):
    return db.list_items(inventaire_id)
