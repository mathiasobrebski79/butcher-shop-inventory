import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator
from contextlib import asynccontextmanager

import butcher_shop_inventory.database as db

from butcher_shop_inventory.settings import ROOT_DIR


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    yield

app = FastAPI(title="État des lieux du frigo", lifespan=lifespan)

STATIC_DIR = os.path.join(
    ROOT_DIR,
    "static"
    )

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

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
