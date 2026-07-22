"""
Tableau de bord en lecture seule de l'état des lieux du frigo.
Se lance sur un port distinct du serveur de saisie (main.py), par exemple :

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

app = FastAPI(title="Frigo — Tableau de bord (lecture seule)")


app.mount("/static", StaticFiles(directory=ROOT_DIR / "static"), name="static")


@app.get("/", response_class=HTMLResponse)
def index():
    return FileResponse(ROOT_DIR / "static" / "viewer.html")


@app.get("/api/items")
def get_items(last_only: bool = Query(False, description="Ne renvoyer que le dernier état des lieux")):
    items = db.list_items_with_edl()
    if last_only:
        items = db.get_last_edl_items(items)
    return items
