"""
database.py — Schéma relationnel côté serveur, pour recevoir les inventaires
synchronisés depuis les téléphones.

Différence importante avec la V1 précédente : les identifiants (`id`) sont
des UUID générés côté téléphone (pas des entiers auto-incrémentés côté
serveur). C'est indispensable pour la synchronisation hors-ligne : un
téléphone peut créer un inventaire sans jamais avoir parlé au serveur, il a
donc besoin de générer un id définitif tout seul. Ça permet aussi une
synchronisation "idempotente" : renvoyer deux fois le même inventaire (ex :
after une coupure réseau en plein envoi) ne crée jamais de doublon — on
écrase juste avec la même donnée (INSERT OR REPLACE).
"""
import sqlite3
from pathlib import Path
from contextlib import contextmanager

DB_PATH = Path(__file__).parent / "inventaire.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS inventaires (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    statut TEXT NOT NULL,
    demarre_le TEXT NOT NULL,
    cloture_le TEXT,
    recu_le TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    inventaire_id TEXT NOT NULL REFERENCES inventaires(id),
    type_produit TEXT NOT NULL,
    denomination TEXT NOT NULL,
    numero_lot TEXT,
    numero_paquet TEXT,
    date_entree TEXT,
    dlc TEXT,
    quantite TEXT NOT NULL,
    commentaire TEXT,
    saisi_le TEXT NOT NULL,
    photo_item_path TEXT,
    photo_etiquette_path TEXT
);

CREATE INDEX IF NOT EXISTS idx_items_inventaire ON items(inventaire_id);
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
        conn.executescript(SCHEMA)


def upsert_inventaire(inventaire: dict, recu_le: str):
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO inventaires (id, bot_id, statut, demarre_le, cloture_le, recu_le)
               VALUES (:id, :bot_id, :statut, :demarre_le, :cloture_le, :recu_le)
               ON CONFLICT(id) DO UPDATE SET
                 bot_id=excluded.bot_id, statut=excluded.statut,
                 demarre_le=excluded.demarre_le, cloture_le=excluded.cloture_le,
                 recu_le=excluded.recu_le""",
            {**inventaire, "recu_le": recu_le},
        )


def upsert_item(item: dict):
    # Valeurs par défaut à None si l'appelant ne les fournit pas (ex: items
    # sans photo, ou anciens appels écrits avant l'ajout de ces colonnes).
    item = {"photo_item_path": None, "photo_etiquette_path": None, **item}
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO items (id, inventaire_id, type_produit, denomination,
                                   numero_lot, numero_paquet, date_entree, dlc, quantite, 
                                   commentaire, saisi_le,
                                   photo_item_path, photo_etiquette_path)
               VALUES (:id, :inventaire_id, :type_produit, :denomination,
                        :numero_lot, :numero_paquet, :date_entree, :dlc, :quantite, 
                        :commentaire, :saisi_le,
                        :photo_item_path, :photo_etiquette_path)
               ON CONFLICT(id) DO UPDATE SET
                 type_produit=excluded.type_produit, denomination=excluded.denomination,
                 numero_lot=excluded.numero_lot, numero_paquet=excluded.numero_paquet,
                 date_entree=excluded.date_entree,
                 dlc=excluded.dlc, quantite=excluded.quantite,
                 commentaire=excluded.commentaire, saisi_le=excluded.saisi_le,
                 -- une photo déjà reçue lors d'un envoi précédent n'est jamais effacée
                 -- par un ré-envoi qui n'en fournirait pas (ex: retry partiel) :
                 photo_item_path=COALESCE(excluded.photo_item_path, items.photo_item_path),
                 photo_etiquette_path=COALESCE(excluded.photo_etiquette_path, items.photo_etiquette_path)""",
            item,
        )


def list_inventaires():
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT i.*, COUNT(it.id) AS nb_items
               FROM inventaires i LEFT JOIN items it ON it.inventaire_id = i.id
               GROUP BY i.id ORDER BY i.demarre_le DESC"""
        ).fetchall()
        return [dict(r) for r in rows]


def list_items(inventaire_id: str):
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT it.*, i.recu_le
               FROM items it JOIN inventaires i ON i.id = it.inventaire_id
               WHERE it.inventaire_id = ? ORDER BY it.saisi_le""",
            (inventaire_id,),
        ).fetchall()
        return [dict(r) for r in rows]


def list_all_items(limit: int = 1_000_000):
    """Tous les items, toutes inventaires confondus — le plus récent en premier.
    Inclut `recu_le` (heure de réception côté serveur, via l'inventaire
    parent) en plus de `saisi_le` (heure de saisie côté téléphone)."""
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT it.*, i.recu_le
               FROM items it JOIN inventaires i ON i.id = it.inventaire_id
               ORDER BY it.saisi_le DESC LIMIT ?""",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def get_last_inventaire():
    """L'inventaire le plus récemment démarré (clos ou non), ou None s'il n'y en a aucun."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM inventaires ORDER BY demarre_le DESC LIMIT 1"
        ).fetchone()
        return dict(row) if row else None
