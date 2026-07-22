import csv
import io
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse, FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator

import butcher_shop_inventory.database as db

from butcher_shop_inventory.settings import ROOT_DIR

# Si tu as intégré ce fichier dans un package (ex: src/butcher_shop_inventory/main.py
# avec un __init__.py à côté), remplace la ligne ci-dessus par :
#   from . import database as db


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()   # exécuté une fois au démarrage
    yield
    # ici, du code de nettoyage à l'arrêt si besoin un jour (rien pour l'instant)


app = FastAPI(title="État des lieux du frigo", lifespan=lifespan)

BASE_DIR = Path(__file__).parent
app.mount("/static", StaticFiles(directory=ROOT_DIR / "static"), name="static")


class ItemIn(BaseModel):
    type_produit: str
    denomination: str
    numero_lot: Optional[str] = None
    date_entree: Optional[str] = None
    dlc: Optional[str] = None
    quantite: str
    commentaire: Optional[str] = None

    @field_validator("type_produit")
    @classmethod
    def check_type(cls, v):
        if v not in db.TYPES_PRODUIT:
            raise ValueError(f"type_produit doit être l'un de {db.TYPES_PRODUIT}")
        return v

    @field_validator("denomination", "quantite")
    @classmethod
    def not_blank(cls, v):
        if not v or not v.strip():
            raise ValueError("champ obligatoire manquant")
        return v.strip()


@app.get("/", response_class=HTMLResponse)
def index():
    return FileResponse(ROOT_DIR / "static" / "index.html")


@app.get("/api/config")
def get_config():
    return {"types_produit": db.TYPES_PRODUIT}


@app.post("/api/items")
def create_item(item: ItemIn):
    try:
        row = db.insert_item(item.model_dump())
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    return row


@app.get("/api/items")
def get_items(limit: int = 100):
    return db.list_items(limit=limit)


@app.get("/api/items/export")
def export_items_csv():
    items = db.list_items(limit=1_000_000)
    columns = [
        "id", "horodatage", "type_produit", "denomination",
        "numero_lot", "date_entree", "dlc", "quantite", "commentaire",
    ]

    output = io.StringIO()
    output.write("\ufeff")  # BOM UTF-8 pour qu'Excel affiche correctement les accents
    writer = csv.writer(output, delimiter=";")  # ';' : plus pratique qu'une virgule pour Excel en France
    writer.writerow(columns)
    for it in items:
        writer.writerow([it.get(c) if it.get(c) not in (None, "") else "" for c in columns])

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=frigo_export.csv"},
    )
