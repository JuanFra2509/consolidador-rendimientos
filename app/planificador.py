"""Simulación de planes de pago de deudas (avalancha, bola de nieve y solo mínimos).

Modelo mensual:
- Interés mensual = saldo × tasa anual / 12 (× 1.16 si cobra IVA).
- Préstamos: el capital genera interés durante el mes y luego se paga la mensualidad.
- Tarjetas: el saldo capturado es el del estado de cuenta (ya trae los intereses del mes),
  así que primero se paga y el interés se cobra sobre lo que quede.
- Pago mínimo de tarjeta: el primer mes es el del estado de cuenta; después baja como lo
  calculan los bancos en México: intereses + IVA del mes + 1.5% del capital, sin bajar
  del 1.25% del límite de crédito. Sin límite capturado, el mínimo se queda fijo.
- Lo que sobra del presupuesto va a la deuda prioritaria según la estrategia; si la
  liquida, el sobrante pasa a la siguiente, y su pago se libera para los meses siguientes.
"""
from dataclasses import dataclass
from datetime import date

IVA = 0.16
MAX_MESES = 600  # 50 años: si no termina antes, el plan no es viable
CENTAVO = 0.005
PCT_CAPITAL_MINIMO = 0.015   # 1.5% del saldo sin intereses
PCT_LIMITE_MINIMO = 0.0125   # 1.25% del límite de crédito


@dataclass
class _Deuda:
    id: str
    nombre: str
    tipo: str
    saldo: float
    tasa: float
    pago_minimo: float
    iva: bool
    cuotas_restantes: int | None = None  # préstamos con plazo conocido
    limite: float | None = None          # tarjetas: para el mínimo que baja con el saldo
    interes_previo: float | None = None  # tarjetas: interés + IVA del último mes
    intereses: float = 0.0
    pagado: float = 0.0
    mes_liquidada: int | None = None

    @property
    def tasa_mensual(self) -> float:
        return self.tasa / 100 / 12 * (1 + IVA if self.iva else 1)

    def minimo_del_mes(self) -> float:
        if self.tipo == "prestamo":
            ultima = self.cuotas_restantes is not None and self.cuotas_restantes <= 1
            return self.saldo if ultima else min(self.pago_minimo, self.saldo)
        if self.interes_previo is None or not self.limite:
            return min(self.pago_minimo, self.saldo)  # primer mes, o sin límite: mínimo fijo
        regla = self.interes_previo + PCT_CAPITAL_MINIMO * (self.saldo - self.interes_previo)
        return min(max(regla, PCT_LIMITE_MINIMO * self.limite), self.saldo)


def _mes(inicio: date, n: int) -> str:
    """Etiqueta YYYY-MM del mes n (el mes 1 es el siguiente a la fecha de inicio)."""
    total = inicio.year * 12 + inicio.month - 1 + n
    return f"{total // 12:04d}-{total % 12 + 1:02d}"


def _prioridad(estrategia: str):
    if estrategia == "avalancha":
        return lambda d: (-d.tasa_mensual, d.saldo)
    if estrategia == "bola_nieve":
        return lambda d: (d.saldo, -d.tasa_mensual)
    return None


def pago_minimo_total(deudas: list[dict]) -> float:
    """Lo mínimo que hay que pagar el primer mes para cubrir todos los mínimos."""
    total = 0.0
    for d in deudas:
        if d["saldo"] > CENTAVO:
            saldo = d["saldo"]
            if d["tipo"] == "prestamo":
                saldo *= 1 + d["tasa"] / 100 / 12 * (1 + IVA if d.get("iva", True) else 1)
            ultima = d.get("pagosRestantes") is not None and d["pagosRestantes"] <= 1
            total += saldo if ultima else min(d["pagoMinimo"], saldo)
    return round(total, 2)


def simular(deudas: list[dict], presupuesto: float, estrategia: str, inicio: date) -> dict:
    ds = [_Deuda(d["id"], d["nombre"], d["tipo"], float(d["saldo"]), float(d["tasa"]),
                 float(d["pagoMinimo"]), bool(d.get("iva", True)), d.get("pagosRestantes"),
                 d.get("limite")) for d in deudas]
    activas = lambda: [d for d in ds if d.saldo > CENTAVO]
    prioridad = _prioridad(estrategia)
    # El orden se fija con los saldos iniciales (así funciona la bola de nieve clásica)
    orden = sorted(ds, key=prioridad) if prioridad else list(ds)
    calendario = []
    mes = 0

    while activas() and mes < MAX_MESES:
        mes += 1
        pagos = {d.id: 0.0 for d in ds}
        interes_mes = 0.0

        def cobrar_interes(d):
            nonlocal interes_mes
            i = d.saldo * d.tasa_mensual
            d.saldo += i
            d.intereses += i
            d.interes_previo = i
            interes_mes += i

        for d in activas():
            if d.tipo == "prestamo":
                cobrar_interes(d)

        # Mínimos / mensualidades
        disponible = presupuesto
        for d in activas():
            p = d.minimo_del_mes()
            if d.cuotas_restantes is not None:
                d.cuotas_restantes -= 1
            if estrategia != "minimos":
                p = min(p, disponible)
            d.saldo -= p
            pagos[d.id] += p
            disponible -= p

        # Sobrante a la deuda prioritaria
        if prioridad and disponible > CENTAVO:
            for d in orden:
                if d.saldo <= CENTAVO:
                    continue
                if disponible <= CENTAVO:
                    break
                p = min(d.saldo, disponible)
                d.saldo -= p
                pagos[d.id] += p
                disponible -= p

        for d in ds:
            d.pagado += pagos[d.id]
            if d.mes_liquidada is None and d.saldo <= CENTAVO and pagos[d.id] > 0:
                d.saldo = 0.0
                d.mes_liquidada = mes

        # Tarjetas: el interés se genera sobre lo que quedó después del pago
        for d in activas():
            if d.tipo == "tarjeta":
                cobrar_interes(d)

        calendario.append({
            "mes": mes,
            "fecha": _mes(inicio, mes),
            "pagos": {k: round(v, 2) for k, v in pagos.items()},
            "saldos": {d.id: round(max(d.saldo, 0), 2) for d in ds},
            "interes": round(interes_mes, 2),
            "pagoTotal": round(sum(pagos.values()), 2),
            "saldoTotal": round(sum(max(d.saldo, 0) for d in ds), 2),
        })

    completo = not activas()
    return {
        "estrategia": estrategia,
        "completo": completo,
        "meses": mes if completo else None,
        "fechaFin": _mes(inicio, mes) if completo and mes else None,
        "totalIntereses": round(sum(d.intereses for d in ds), 2),
        "totalPagado": round(sum(d.pagado for d in ds), 2),
        "deudas": [{
            "id": d.id, "nombre": d.nombre,
            "mesLiquidada": d.mes_liquidada,
            "fechaLiquidada": _mes(inicio, d.mes_liquidada) if d.mes_liquidada else None,
            "intereses": round(d.intereses, 2),
            "pagado": round(d.pagado, 2),
        } for d in ds],
        "orden": [d.id for d in orden],
        "calendario": calendario,
    }


def plan(deudas: list[dict], presupuesto: float, inicio: date | None = None) -> dict:
    inicio = inicio or date.today()
    deudas = [d for d in deudas if d["saldo"] > CENTAVO]
    minimo = pago_minimo_total(deudas)
    base = {"minimoRequerido": minimo, "presupuesto": presupuesto}
    if not deudas:
        return {**base, "suficiente": True, "estrategias": {}}
    if presupuesto + CENTAVO < minimo:
        return {**base, "suficiente": False, "estrategias": {}}
    return {**base, "suficiente": True, "estrategias": {
        e: simular(deudas, presupuesto, e, inicio) for e in ("avalancha", "bola_nieve", "minimos")
    }}
