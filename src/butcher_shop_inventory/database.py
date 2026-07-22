import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from contextlib import contextmanager

from butcher_shop_inventory.settings import DATA_DIR

DB_PATH =  DATA_DIR / "fridge.db"

TYPES_PRODUIT = [
    "PAD (prêt à découper, sous vide)",
    "Carcasse",
    "Caisse avec pièces",
    "Morceaux désossés sur crochet ou échelle",
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type_produit TEXT NOT NULL,
    denomination TEXT NOT NULL,
    numero_lot TEXT,
    date_entree TEXT,
    dlc TEXT,
    quantite TEXT NOT NULL,
    commentaire TEXT,
    horodatage TEXT NOT NULL
);
"""


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with get_conn() as conn:
        conn.execute(SCHEMA)


def insert_item(data: dict) -> dict:
    """Insère un item validé, avec horodatage serveur. Les champs facultatifs
    vides sont stockés en NULL (distinct d'une chaîne vide)."""
    now = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")

    def clean(v):
        if v is None:
            return None
        v = str(v).strip()
        return v if v else None

    row = {
        "type_produit": clean(data.get("type_produit")),
        "denomination": clean(data.get("denomination")),
        "numero_lot": clean(data.get("numero_lot")),
        "date_entree": clean(data.get("date_entree")),
        "dlc": clean(data.get("dlc")),
        "quantite": clean(data.get("quantite")),
        "commentaire": clean(data.get("commentaire")),
        "horodatage": now,
    }

    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO items
               (type_produit, denomination, numero_lot, date_entree, dlc, quantite, commentaire, horodatage)
               VALUES (:type_produit, :denomination, :numero_lot, :date_entree, :dlc, :quantite, :commentaire, :horodatage)""",
            row,
        )
        row["id"] = cur.lastrowid
    return row


def list_items(limit: int = 100) -> list:
    with get_conn() as conn:
        cur = conn.execute(
            "SELECT * FROM items ORDER BY id DESC LIMIT ?", (limit,)
        )
        return [dict(r) for r in cur.fetchall()]


# --- Regroupement en "états des lieux" (EDL) --------------------------------
# Un EDL = une série de saisies consécutives faites à moins d'1h d'écart les
# unes des autres. Un écart plus grand marque le début d'un nouvel EDL.
EDL_GAP = timedelta(hours=1)


def list_items_with_edl(limit: int = 1_000_000) -> list:
    """Renvoie tous les items (les plus récents en premier), chacun annoté
    d'un `edl_id` croissant avec le temps (le dernier EDL a le edl_id max)."""
    items = list_items(limit=limit)
    if not items:
        return items

    by_time = sorted(items, key=lambda it: it["horodatage"])
    edl_id = 0
    prev_dt = None
    for it in by_time:
        dt = datetime.fromisoformat(it["horodatage"])
        if prev_dt is None or (dt - prev_dt) > EDL_GAP:
            edl_id += 1
        it["edl_id"] = edl_id
        prev_dt = dt

    by_time.sort(key=lambda it: it["id"], reverse=True)
    return by_time


def get_last_edl_items(items_with_edl: list) -> list:
    if not items_with_edl:
        return []
    last_id = max(it["edl_id"] for it in items_with_edl)
    return [it for it in items_with_edl if it["edl_id"] == last_id]
