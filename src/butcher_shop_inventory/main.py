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

from fastapi import FastAPI, HTTPException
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
# BASE_DIR = Path(__file__).parent
app.mount(
    "/inventaire",
    StaticFiles(directory=ROOT_DIR / "inventaire_pwa", html=True),
    name="inventaire_pwa",
)


# --- Schémas des données reçues -------------------------------------------
# Les noms de champs correspondent exactement à ce qu'envoie sync.js côté
# PWA — pas de conversion snake_case/camelCase à gérer.

class ItemSync(BaseModel):
    id: str
    type_produit: str
    denomination: str
    numero_lot: Optional[str] = None
    date_entree: Optional[str] = None
    dlc: Optional[str] = None
    quantite: str
    commentaire: Optional[str] = None
    saisiLe: str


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
def sync_inventaire(payload: SyncPayload):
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

    for item in payload.items:
        db.upsert_item(
            {
                "id": item.id,
                "inventaire_id": payload.inventaire.id,
                "type_produit": item.type_produit,
                "denomination": item.denomination,
                "numero_lot": item.numero_lot,
                "date_entree": item.date_entree,
                "dlc": item.dlc,
                "quantite": item.quantite,
                "commentaire": item.commentaire,
                "saisi_le": item.saisiLe,
            }
        )

    return {"ok": True, "inventaire_id": payload.inventaire.id, "items_recus": len(payload.items)}


# --- Endpoints de consultation (vérification rapide, dashboard complet à venir) --

@app.get("/api/inventaires")
def get_inventaires():
    return db.list_inventaires()


@app.get("/api/inventaires/{inventaire_id}/items")
def get_items(inventaire_id: str):
    return db.list_items(inventaire_id)