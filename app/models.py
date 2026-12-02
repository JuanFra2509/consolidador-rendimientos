"""Modelos de datos de la API."""
from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field

TipoMovimiento = Literal["saldo", "deposito", "retiro"]


class InversionIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    institucion: str = Field(min_length=1, max_length=120)
    monto: float = Field(ge=0)
    fecha: date
    tasa: Optional[float] = Field(default=None, ge=0, le=1000)


class Inversion(InversionIn):
    id: str


class MovimientoIn(BaseModel):
    invId: str
    tipo: TipoMovimiento
    fecha: date
    monto: float = Field(ge=0)


class Movimiento(MovimientoIn):
    id: str
    creado: int = 0


class Datos(BaseModel):
    inversiones: list[Inversion]
    movimientos: list[Movimiento]
