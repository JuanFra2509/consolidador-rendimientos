"""Modelos de datos de la API."""
from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator

TipoMovimiento = Literal["saldo", "deposito", "retiro"]
TipoDeuda = Literal["tarjeta", "prestamo"]
TipoMovDeuda = Literal["pago", "cargo", "saldo"]
TipoTransaccion = Literal["ingreso", "egreso"]
Estrategia = Literal["avalancha", "bola_nieve", "minimos"]


# ---------- Inversiones ----------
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


# ---------- Deudas ----------
class DeudaIn(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    institucion: str = Field(min_length=1, max_length=120)
    tipo: TipoDeuda
    saldo: float = Field(ge=0, description="Saldo pendiente a la fecha indicada")
    fecha: date
    tasa: float = Field(ge=0, le=1000, description="Tasa de interés anual en %")
    pagoMinimo: float = Field(ge=0, description="Pago mínimo (tarjeta) o mensualidad fija (préstamo)")
    iva: bool = True
    limite: Optional[float] = Field(default=None, ge=0)
    diaPago: Optional[int] = Field(default=None, ge=1, le=31)
    numPagos: Optional[int] = Field(default=None, ge=1, le=600, description="Total de mensualidades del préstamo")
    pagosHechos: Optional[int] = Field(default=None, ge=0, le=600, description="Mensualidades ya pagadas a la fecha del saldo")

    @model_validator(mode="after")
    def _pagos_coherentes(self):
        if self.numPagos is not None and (self.pagosHechos or 0) > self.numPagos:
            raise ValueError("Los pagos hechos no pueden ser más que el total de pagos")
        return self


class Deuda(DeudaIn):
    id: str


class MovDeudaIn(BaseModel):
    deudaId: str
    tipo: TipoMovDeuda
    fecha: date
    monto: float = Field(ge=0)


class MovDeuda(MovDeudaIn):
    id: str
    creado: int = 0


class LoteMovDeudaIn(BaseModel):
    movimientos: list[MovDeudaIn] = Field(min_length=1, max_length=100)


# ---------- Ingresos y egresos ----------
class TransaccionIn(BaseModel):
    tipo: TipoTransaccion
    fecha: date
    categoria: str = Field(min_length=1, max_length=60)
    descripcion: str = Field(default="", max_length=200)
    monto: float = Field(gt=0)


class Transaccion(TransaccionIn):
    id: str
    creado: int = 0


# ---------- Respaldo completo ----------
class Datos(BaseModel):
    inversiones: list[Inversion]
    movimientos: list[Movimiento]
    deudas: list[Deuda] = []
    movimientosDeuda: list[MovDeuda] = []
    transacciones: list[Transaccion] = []


# ---------- Plan de pagos ----------
class DeudaPlan(BaseModel):
    id: str
    nombre: str
    tipo: TipoDeuda
    saldo: float = Field(ge=0)
    tasa: float = Field(ge=0)
    pagoMinimo: float = Field(ge=0)
    iva: bool = True
    pagosRestantes: Optional[int] = Field(default=None, ge=0, le=600)
    limite: Optional[float] = Field(default=None, ge=0)


class PlanIn(BaseModel):
    deudas: list[DeudaPlan]
    presupuesto: float = Field(ge=0, description="Total mensual disponible para pagar deudas")
    inicio: Optional[date] = None


# ---------- Calculadora de tasa ----------
class CalculoPrestamoIn(BaseModel):
    montoPrestado: float = Field(gt=0, description="Lo que te prestaron (lo que recibiste)")
    cuota: float = Field(gt=0, description="Monto de cada mensualidad")
    numPagos: int = Field(ge=1, le=600)
    pagosHechos: int = Field(default=0, ge=0, le=600)

    @model_validator(mode="after")
    def _coherente(self):
        if self.pagosHechos > self.numPagos:
            raise ValueError("Los pagos hechos no pueden ser más que el total de pagos")
        return self


class CalculoTarjetaIn(BaseModel):
    intereses: float = Field(ge=0, description="Intereses + IVA cobrados en el estado de cuenta")
    saldo: float = Field(gt=0, description="Saldo sobre el que se cobraron (saldo del corte anterior)")
