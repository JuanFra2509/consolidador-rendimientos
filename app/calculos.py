"""Cálculo de la tasa de interés real a partir de lo que muestran el banco o la app.

Las tasas que se obtienen así ya incluyen el IVA de los intereses (porque las cuotas
y los cargos lo incluyen), por eso la deuda se debe registrar con IVA desactivado.
"""


def _valor_presente(cuota: float, n: int, r: float) -> float:
    """Lo que valen hoy n cuotas mensuales a una tasa mensual r."""
    if n <= 0:
        return 0.0
    if r == 0:
        return cuota * n
    return cuota * (1 - (1 + r) ** -n) / r


def tasa_prestamo(monto: float, cuota: float, num_pagos: int, pagos_hechos: int = 0) -> dict:
    """Tasa mensual que iguala lo prestado con las cuotas (método de bisección)."""
    total = cuota * num_pagos
    if total < monto - 0.01:
        raise ValueError(f"Con {num_pagos} pagos de {cuota:,.2f} pagarías {total:,.2f}, "
                         f"menos de lo que te prestaron ({monto:,.2f}). Revisa los datos.")
    if total - monto <= 0.01:
        r = 0.0
    else:
        bajo, alto = 0.0, 1.0  # entre 0% y 100% mensual
        while _valor_presente(cuota, num_pagos, alto) > monto:
            alto *= 2
        for _ in range(200):
            medio = (bajo + alto) / 2
            if _valor_presente(cuota, num_pagos, medio) > monto:
                bajo = medio
            else:
                alto = medio
        r = (bajo + alto) / 2

    restantes = num_pagos - pagos_hechos
    capital = _valor_presente(cuota, restantes, r)
    total_restante = cuota * restantes
    return {
        "tasaMensual": round(r * 100, 4),
        "tasaAnual": round(r * 12 * 100, 2),            # nominal, como la usa el plan de pagos
        "tasaEfectivaAnual": round(((1 + r) ** 12 - 1) * 100, 2),  # con interés compuesto
        "iva": False,
        "pagosRestantes": restantes,
        "capitalPendiente": round(capital, 2),
        "totalRestante": round(total_restante, 2),
        "interesesRestantes": round(total_restante - capital, 2),
        "interesesTotales": round(total - monto, 2),
    }


def tasa_tarjeta(intereses: float, saldo: float) -> dict:
    """Estimación con los intereses cobrados en un mes sobre el saldo del corte anterior."""
    r = intereses / saldo
    return {
        "tasaMensual": round(r * 100, 4),
        "tasaAnual": round(r * 12 * 100, 2),
        "tasaEfectivaAnual": round(((1 + r) ** 12 - 1) * 100, 2),
        "iva": False,
    }
