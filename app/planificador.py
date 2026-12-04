"""Simulación de planes de pago de deudas (avalancha, bola de nieve y solo mínimos).

Modelo mensual simplificado:
1. Cada deuda genera interés sobre su saldo: saldo × tasa anual / 12 (× 1.16 si cobra IVA).
2. Se paga el mínimo (tarjeta) o la mensualidad (préstamo) de todas las deudas.
3. Lo que sobra del presupuesto se aplica a la deuda prioritaria según la estrategia;
   si la liquida, el sobrante pasa a la siguiente. Al liquidar una deuda, su pago
   se suma automáticamente al sobrante de los meses siguientes.
"""
from dataclasses import dataclass
from datetime import date

IVA = 0.16
MAX_MESES = 600  # 50 años: si no termina antes, el plan no es viable
CENTAVO = 0.005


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
    intereses: float = 0.0
    pagado: float = 0.0
    mes_liquidada: int | None = None

    @property
    def tasa_mensual(self) -> float:
        return self.tasa / 100 / 12 * (1 + IVA if self.iva else 1)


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
            saldo = d["saldo"] * (1 + d["tasa"] / 100 / 12 * (1 + IVA if d.get("iva", True) else 1))
            ultima = d.get("pagosRestantes") is not None and d["pagosRestantes"] <= 1
            total += saldo if ultima else min(d["pagoMinimo"], saldo)
    return round(total, 2)


def simular(deudas: list[dict], presupuesto: float, estrategia: str, inicio: date) -> dict:
    ds = [_Deuda(d["id"], d["nombre"], d["tipo"], float(d["saldo"]), float(d["tasa"]),
                 float(d["pagoMinimo"]), bool(d.get("iva", True)), d.get("pagosRestantes")) for d in deudas]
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

        for d in activas():
            i = d.saldo * d.tasa_mensual
            d.saldo += i
            d.intereses += i
            interes_mes += i

        # Mínimos / mensualidades
        disponible = presupuesto
        for d in activas():
            # En la última mensualidad de un préstamo con plazo conocido se liquida lo que quede
            ultima = d.cuotas_restantes is not None and d.cuotas_restantes <= 1
            p = d.saldo if ultima else min(d.pago_minimo, d.saldo)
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
