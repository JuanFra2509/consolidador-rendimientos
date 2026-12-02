"""Acceso a la base de datos SQLite."""
import sqlite3
from contextlib import contextmanager
from pathlib import Path

ESQUEMA = """
CREATE TABLE IF NOT EXISTS inversiones (
    id          TEXT PRIMARY KEY,
    nombre      TEXT NOT NULL,
    institucion TEXT NOT NULL,
    monto       REAL NOT NULL,
    fecha       TEXT NOT NULL,
    tasa        REAL
);
CREATE TABLE IF NOT EXISTS movimientos (
    id      TEXT PRIMARY KEY,
    inv_id  TEXT NOT NULL REFERENCES inversiones(id) ON DELETE CASCADE,
    tipo    TEXT NOT NULL CHECK (tipo IN ('saldo', 'deposito', 'retiro')),
    fecha   TEXT NOT NULL,
    monto   REAL NOT NULL,
    creado  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mov_inv ON movimientos(inv_id, fecha);
"""


class Database:
    def __init__(self, ruta: Path):
        self.ruta = Path(ruta)
        self.ruta.parent.mkdir(parents=True, exist_ok=True)
        with self.conexion() as con:
            con.executescript(ESQUEMA)

    @contextmanager
    def conexion(self):
        con = sqlite3.connect(self.ruta)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        try:
            yield con
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()
