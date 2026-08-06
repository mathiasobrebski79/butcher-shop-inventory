"""
Tableau de bord en lecture seule des inventaires.
Se lance sur un port distinct du serveur de synchronisation (main.py), par exemple :

    uv run uvicorn viewer:app --host 0.0.0.0 --port 8001

Ne modifie jamais la base : il ne fait que la lire.
"""
from pathlib import Path

from fastapi import FastAPI, Query
from fastapi.responses import HTMLResponse, FileResponse
from fastapi.staticfiles import StaticFiles

import butcher_shop_inventory.database as db
from butcher_shop_inventory.settings import ROOT_DIR
# Si ce fichier fait partie d'un package (src/butcher_shop_inventory/viewer.py),
# remplace la ligne ci-dessus par :
#   from . import database as db

app = FastAPI(title="Inventaire — Tableau de bord (lecture seule)")


app.mount("/static", StaticFiles(directory=ROOT_DIR / "static"), name="static")

# Sert les photos reçues par le serveur de synchronisation (main.py écrit
# dans ce même dossier "photos", à côté du code — voir main.py, PHOTOS_DIR).
# Le viewer les sert lui-même plutôt que de dépendre du port de main.py :
# plus simple pour construire les URLs d'image côté navigateur (même
# origine que le reste du tableau de bord).
PHOTOS_DIR = ROOT_DIR / "photos"
PHOTOS_DIR.mkdir(parents=True, exist_ok=True)  # StaticFiles exige que le dossier existe au montage
app.mount("/photos", StaticFiles(directory=PHOTOS_DIR), name="photos")


@app.get("/", response_class=HTMLResponse)
def index():
    return FileResponse(ROOT_DIR / "static" / "viewer.html")


@app.get("/api/items")
def get_items(last_only: bool = Query(False, description="Ne renvoyer que le dernier inventaire")):
    if last_only:
        dernier = db.get_last_inventaire()
        if dernier is None:
            return []
        return db.list_items(dernier["id"])
    return db.list_all_items()
