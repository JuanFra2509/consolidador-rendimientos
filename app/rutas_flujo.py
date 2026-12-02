"""Rutas de ingresos y egresos."""
import time
import uuid

from fastapi import APIRouter, HTTPException

from .db import Database
from .models import Transaccion, TransaccionIn


def transaccion_dict(row) -> dict:
    return {k: row[k] for k in ("id", "tipo", "fecha", "categoria", "descripcion", "monto", "creado")}


SQL_INSERT = ("INSERT INTO transacciones (id, tipo, fecha, categoria, descripcion, monto, creado) "
              "VALUES (:id, :tipo, :fecha, :categoria, :descripcion, :monto, :creado)")


def crear_router(db: Database) -> APIRouter:
    r = APIRouter(prefix="/api")

    @r.post("/transacciones", response_model=Transaccion, status_code=201)
    def crear(data: TransaccionIn):
        t = {"id": uuid.uuid4().hex, **data.model_dump(), "fecha": str(data.fecha),
             "categoria": data.categoria.strip(), "descripcion": data.descripcion.strip(),
             "creado": int(time.time() * 1000)}
        with db.conexion() as con:
            con.execute(SQL_INSERT, t)
        return t

    @r.put("/transacciones/{tid}", response_model=Transaccion)
    def editar(tid: str, data: TransaccionIn):
        with db.conexion() as con:
            row = con.execute("SELECT creado FROM transacciones WHERE id = ?", (tid,)).fetchone()
            if not row:
                raise HTTPException(404, "El registro no existe")
            t = {"id": tid, **data.model_dump(), "fecha": str(data.fecha),
                 "categoria": data.categoria.strip(), "descripcion": data.descripcion.strip(),
                 "creado": row["creado"]}
            con.execute("UPDATE transacciones SET tipo=:tipo, fecha=:fecha, categoria=:categoria, "
                        "descripcion=:descripcion, monto=:monto WHERE id=:id", t)
        return t

    @r.delete("/transacciones/{tid}", status_code=204)
    def borrar(tid: str):
        with db.conexion() as con:
            if con.execute("DELETE FROM transacciones WHERE id = ?", (tid,)).rowcount == 0:
                raise HTTPException(404, "El registro no existe")

    return r
