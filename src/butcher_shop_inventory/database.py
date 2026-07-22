import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from contextlib import contextmanager

DB_PATH = Path(__file__).parent / "fridge.db"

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
