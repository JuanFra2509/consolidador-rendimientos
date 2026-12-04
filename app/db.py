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

CREATE TABLE IF NOT EXISTS deudas (
    id          TEXT PRIMARY KEY,
    nombre      TEXT NOT NULL,
    institucion TEXT NOT NULL,
    tipo        TEXT NOT NULL CHECK (tipo IN ('tarjeta', 'prestamo')),
    saldo       REAL NOT NULL,
    fecha       TEXT NOT NULL,
    tasa        REAL NOT NULL,
    pago_minimo REAL NOT NULL,
    iva         INTEGER NOT NULL DEFAULT 1,
    limite      REAL,
    dia_pago    INTEGER,
    num_pagos   INTEGER,
    pagos_hechos INTEGER
);
CREATE TABLE IF NOT EXISTS movimientos_deuda (
    id        TEXT PRIMARY KEY,
    deuda_id  TEXT NOT NULL REFERENCES deudas(id) ON DELETE CASCADE,
    tipo      TEXT NOT NULL CHECK (tipo IN ('pago', 'cargo', 'saldo')),
    fecha     TEXT NOT NULL,
    monto     REAL NOT NULL,
    creado    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mov_deuda ON movimientos_deuda(deuda_id, fecha);

CREATE TABLE IF NOT EXISTS transacciones (
    id          TEXT PRIMARY KEY,
    tipo        TEXT NOT NULL CHECK (tipo IN ('ingreso', 'egreso')),
    fecha       TEXT NOT NULL,
    categoria   TEXT NOT NULL,
    descripcion TEXT NOT NULL DEFAULT '',
    monto       REAL NOT NULL,
    creado      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trans_fecha ON transacciones(fecha);
"""


# Columnas agregadas después de la primera versión: se añaden a bases de datos existentes
MIGRACIONES = [
    ("deudas", "num_pagos", "INTEGER"),
    ("deudas", "pagos_hechos", "INTEGER"),
]


class Database:
    def __init__(self, ruta: Path):
        self.ruta = Path(ruta)
        self.ruta.parent.mkdir(parents=True, exist_ok=True)
        with self.conexion() as con:
            con.executescript(ESQUEMA)
            for tabla, columna, tipo in MIGRACIONES:
                existentes = {r["name"] for r in con.execute(f"PRAGMA table_info({tabla})")}
                if columna not in existentes:
                    con.execute(f"ALTER TABLE {tabla} ADD COLUMN {columna} {tipo}")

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
