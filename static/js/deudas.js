/* ---------- Deudas: tarjetas de crédito y préstamos personales ---------- */
const IVA = 0.16;
const TIPOS_DEUDA = { tarjeta: 'Tarjeta de crédito', prestamo: 'Préstamo personal' };
const ESTRATEGIAS = {
  avalancha: { nombre: 'Avalancha', desc: 'Primero la de tasa más alta', color: 'var(--s1)' },
  bola_nieve: { nombre: 'Bola de nieve', desc: 'Primero la de saldo más pequeño', color: 'var(--s2)' },
  minimos: { nombre: 'Solo mínimos', desc: 'Pagando únicamente lo mínimo', color: 'var(--s3)' },
};
let editDeudaId = null;
let tipoDeudaForm = 'tarjeta';
let estrategiaDetalle = 'avalancha';
let planUltimo = null, planClave = '', planTimer = null;

const tasaMensual = d => d.tasa / 100 / 12 * (d.iva ? 1 + IVA : 1);
const leerPref = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const guardarPref = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

function duracionMeses(n) {
  const a = Math.floor(n / 12), m = n % 12, p = [];
  if (a) p.push(`${a} año${a > 1 ? 's' : ''}`);
  if (m) p.push(`${m} mes${m > 1 ? 'es' : ''}`);
  return p.join(', ') || 'menos de un mes';
}

function calcDeuda(d) {
  const movs = state.movimientosDeuda.filter(m => m.deudaId === d.id)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creado || 0) - (b.creado || 0));
  let saldo = d.saldo, pagado = 0, cargos = 0, intereses = 0;
  const filas = movs.map(m => {
    let ajuste = null, interesPago = null;
    if (m.tipo === 'pago' && d.tipo === 'prestamo' && m.monto >= d.pagoMinimo * 0.95) {
      // Una mensualidad de préstamo primero cubre el interés del mes y el resto baja el capital
      interesPago = Math.min(saldo * tasaMensual(d), m.monto);
      saldo -= m.monto - interesPago; pagado += m.monto; intereses += interesPago;
    } else if (m.tipo === 'pago') { saldo -= m.monto; pagado += m.monto; }
    else if (m.tipo === 'cargo') { saldo += m.monto; cargos += m.monto; }
    else { ajuste = m.monto - saldo; intereses += ajuste; saldo = m.monto; }
    return { ...m, ajuste, interesPago, saldo };
  });
  saldo = Math.max(saldo, 0);
  return { filas, saldo, pagado, cargos, intereses, interesMes: saldo * tasaMensual(d),
    // En tarjetas el saldo del estado de cuenta ya trae los intereses; en préstamos se suman antes de la mensualidad
    minimo: Math.min(d.pagoMinimo, d.tipo === 'tarjeta' ? saldo : saldo * (1 + tasaMensual(d))),
    plazo: plazoPrestamo(d, movs, saldo) };
}

// Avance de un préstamo con número de pagos conocido.
// Cada pago registrado de al menos 95% de la mensualidad cuenta como una mensualidad.
function plazoPrestamo(d, movs, saldo) {
  if (d.tipo !== 'prestamo' || !d.numPagos) return null;
  const registradas = movs.filter(m => m.tipo === 'pago' && m.monto >= d.pagoMinimo * 0.95).length;
  const hechos = Math.min((d.pagosHechos || 0) + registradas, d.numPagos);
  const restantes = saldo > 0.004 ? d.numPagos - hechos : 0;
  const totalRestante = restantes * d.pagoMinimo;
  let fin = null;
  if (restantes > 0) {
    const prox = proximoPago(d);
    const base = prox ? prox.fecha.slice(0, 7) : sumarMesYM(today().slice(0, 7), 1);
    fin = sumarMesYM(base, restantes - 1);
  }
  return { hechos, restantes, totalRestante, interesesPorPagar: Math.max(totalRestante - saldo, 0), fin };
}
function sumarMesYM(ym, n) {
  const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`;
}

// Próxima fecha de pago según el día de pago. Si ya registraste el pago de ese mes, pasa al siguiente.
function proximoPago(d) {
  if (!d.diaPago) return null;
  const hoy = new Date(toDay(today()) * 864e5);
  const fechaEnMes = (y, m) => new Date(Date.UTC(y, m, Math.min(d.diaPago, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  let f = fechaEnMes(hoy.getUTCFullYear(), hoy.getUTCMonth());
  if (f < hoy) f = fechaEnMes(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1);
  const pagos = state.movimientosDeuda.filter(m => m.deudaId === d.id && m.tipo === 'pago' &&
    (d.tipo !== 'prestamo' || m.monto >= d.pagoMinimo * 0.95)).map(m => m.fecha.slice(0, 7)).sort();
  const ultimoMesPagado = pagos.at(-1);
  if (ultimoMesPagado && ultimoMesPagado >= f.toISOString().slice(0, 7)) {
    const [y, m] = ultimoMesPagado.split('-').map(Number);
    f = fechaEnMes(y, m); // m ya es el índice del mes siguiente (enero = 0)
  }
  return { fecha: f.toISOString().slice(0, 10), dias: Math.round((f - hoy) / 864e5) };
}

function renderDeudas() {
  const res = state.deudas.map(d => ({ d, r: calcDeuda(d) }));
  renderDeudaKpis(res);
  const sel = document.getElementById('mdDeuda'), prev = sel.value;
  sel.innerHTML = res.length ? res.map(({ d }) => `<option value="${d.id}">${esc(d.nombre)}</option>`).join('')
    : '<option value="">Primero agrega una deuda</option>';
  if (res.some(x => x.d.id === prev)) sel.value = prev;
  renderDeudaLista(res);
  planProgramado(res);
}

function renderDeudaKpis(res) {
  const total = res.reduce((a, x) => a + x.r.saldo, 0);
  const minimos = res.reduce((a, x) => a + (x.r.saldo > 0 ? x.r.minimo : 0), 0);
  const interes = res.reduce((a, x) => a + x.r.interesMes, 0);
  const pagado = res.reduce((a, x) => a + x.r.pagado, 0);
  const tarj = res.filter(x => x.d.tipo === 'tarjeta' && x.d.limite);
  const lim = tarj.reduce((a, x) => a + x.d.limite, 0);
  const uso = lim ? tarj.reduce((a, x) => a + x.r.saldo, 0) / lim : null;
  document.getElementById('dKpis').innerHTML = `
    <div class="kpi"><div class="lbl">Deuda total</div><div class="val">${money(total)}</div>
      <div class="sub">${res.length} deuda${res.length === 1 ? '' : 's'}</div></div>
    <div class="kpi"><div class="lbl">Pagos mínimos al mes</div><div class="val">${money(minimos)}</div>
      <div class="sub">mínimos y mensualidades</div></div>
    <div class="kpi"><div class="lbl">Intereses estimados al mes</div><div class="val ${interes > 0 ? 'neg' : ''}">${money(interes)}</div>
      <div class="sub">≈ ${money(interes * 12)} al año (con IVA)</div></div>
    <div class="kpi"><div class="lbl">Pagado (registrado)</div><div class="val">${money(pagado)}</div>
      <div class="sub">suma de tus pagos capturados</div></div>
    ${uso != null ? `<div class="kpi"><div class="lbl">Uso de tus tarjetas</div><div class="val ${uso > 0.3 ? 'neg' : ''}">${pct(uso, 0)}</div>
      <div class="sub">${uso > 0.3 ? 'arriba de 30% afecta tu historial' : 'saludable (menos de 30%)'}</div></div>` : ''}`;
}

function renderDeudaLista(res) {
  const el = document.getElementById('deudaList');
  if (!res.length) {
    el.innerHTML = `<div class="card empty">Aún no registras deudas.<br><br>
      <button class="primary" onclick="abrirDeuda()">+ Agregar tarjeta o préstamo</button></div>`;
    return;
  }
  const tarjeta = ({ d, r }) => {
    const prox = proximoPago(d);
    const uso = d.tipo === 'tarjeta' && d.limite ? r.saldo / d.limite : null;
    const filas = r.filas.slice().reverse().map(f => `<tr>
      <td>${fDate(f.fecha)}</td>
      <td class="l">${{ pago: 'Pago', cargo: 'Cargo / compra', saldo: 'Estado de cuenta' }[f.tipo]}</td>
      <td class="${f.tipo === 'pago' ? 'pos' : ''}">${f.tipo === 'pago' ? '−' : f.tipo === 'cargo' ? '+' : ''}${money(f.monto)}</td>
      <td>${f.ajuste != null ? `<span class="${f.ajuste > 0.004 ? 'neg' : ''}">${signed(f.ajuste)}</span> <span class="muted">intereses/comisiones</span>`
        : f.interesPago != null ? `<span class="muted">${money(f.interesPago)} intereses · ${money(f.monto - f.interesPago)} capital</span>` : ''}</td>
      <td>${money(f.saldo)}</td>
      <td><button class="link danger" onclick="borrarMovDeuda('${f.id}')" title="Eliminar">✕</button></td></tr>`).join('');
    return `<article class="card">
      <div class="inst-head">
        <div><div class="name">${esc(d.nombre)} <span class="muted" style="font-weight:400">· ${TIPOS_DEUDA[d.tipo]}</span></div>
          <div class="muted">${esc(d.institucion)} · Tasa ${d.tasa}% anual${d.iva ? ' + IVA' : ''} ·
            ${d.tipo === 'tarjeta' ? 'Pago mínimo' : 'Mensualidad'} ${money(d.pagoMinimo)} · Saldo inicial ${money(d.saldo)} el ${fDate(d.fecha)}</div></div>
        <div class="toolbar">
          <button class="link" onclick="abrirDeuda('${d.id}')">Editar</button>
          <button class="link danger" onclick="borrarDeuda('${d.id}')">Eliminar</button>
        </div>
      </div>
      <div class="chips">
        <span class="chip">Saldo actual: <b>${money(r.saldo)}</b></span>
        <span class="chip">Pagado: <b class="pos">${money(r.pagado)}</b></span>
        ${r.cargos ? `<span class="chip">Nuevos cargos: <b>${money(r.cargos)}</b></span>` : ''}
        ${r.intereses ? `<span class="chip">${d.tipo === 'prestamo' ? 'Intereses pagados' : 'Intereses/comisiones'}: <b class="neg">${money(r.intereses)}</b></span>` : ''}
        <span class="chip">Interés este mes: <b>≈ ${money(r.interesMes)}</b></span>
        ${r.plazo ? `<span class="chip">Pagados: <b>${r.plazo.hechos} de ${d.numPagos}</b></span>
          ${r.plazo.restantes ? `<span class="chip">Te faltan: <b>${r.plazo.restantes} pago${r.plazo.restantes > 1 ? 's' : ''} de ${money(d.pagoMinimo)} = ${money(r.plazo.totalRestante)}</b></span>
          <span class="chip">De eso son intereses: <b class="neg">≈ ${money(r.plazo.interesesPorPagar)}</b></span>
          <span class="chip">Terminas en: <b>${fMes(r.plazo.fin)}</b></span>` : ''}` : ''}
        ${uso != null ? `<span class="chip">Uso: <b class="${uso > 0.3 ? 'neg' : ''}">${pct(uso, 0)} de ${money(d.limite)}</b></span>` : ''}
        ${prox && r.saldo > 0 ? `<span class="chip">Próximo pago: <b>${fDate(prox.fecha)}</b> ${prox.dias === 0 ? '(hoy)' : `(en ${prox.dias} día${prox.dias > 1 ? 's' : ''})`}</span>` : ''}
        ${r.saldo <= 0.004 ? '<span class="chip"><b class="pos">Liquidada</b></span>' : ''}
      </div>
      ${r.filas.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Fecha</th><th class="l">Tipo</th><th>Monto</th><th>Diferencia</th><th>Saldo</th><th></th></tr></thead>
        <tbody>${filas}</tbody></table></div>` : '<p class="muted">Sin movimientos todavía. Registra tus pagos para ver cómo baja el saldo.</p>'}
    </article>`;
  };

  // Deudas de la misma institución (p. ej. varios préstamos de Mercado Pago) se agrupan con su total
  const grupos = new Map();
  res.forEach(x => {
    const k = claveGrupo(x.d);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(x);
  });
  el.innerHTML = [...grupos.entries()].map(([k, items]) =>
    items.length < 2 ? tarjeta(items[0]) : grupoHtml(k, items, tarjeta)).join('');
}

const claveGrupo = d => d.institucion.trim().toLowerCase();

function grupoHtml(clave, items, tarjeta) {
  const activos = items.filter(x => x.r.saldo > 0.004);
  const saldo = items.reduce((a, x) => a + x.r.saldo, 0);
  const pagoMes = activos.reduce((a, x) => a + x.r.minimo, 0);
  const conPlazo = activos.filter(x => x.r.plazo);
  const porPagar = conPlazo.reduce((a, x) => a + x.r.plazo.totalRestante, 0);
  const interesesPorPagar = conPlazo.reduce((a, x) => a + x.r.plazo.interesesPorPagar, 0);
  const proximos = activos.map(x => proximoPago(x.d)).filter(Boolean).sort((a, b) => a.dias - b.dias);
  const fines = conPlazo.map(x => x.r.plazo.fin).filter(Boolean).sort();
  const prestamos = items.filter(x => x.d.tipo === 'prestamo').length, tarjetas = items.length - prestamos;
  const cuenta = [prestamos && `${prestamos} préstamo${prestamos > 1 ? 's' : ''}`, tarjetas && `${tarjetas} tarjeta${tarjetas > 1 ? 's' : ''}`].filter(Boolean).join(' y ');
  return `<section class="card grupo">
    <div class="inst-head">
      <div><div class="name" style="font-size:19px">${esc(items[0].d.institucion)}</div>
        <div class="muted">${cuenta} · total consolidado</div></div>
      ${activos.length ? `<button class="primary" onclick="abrirPagoGrupo('${esc(clave)}')">Registrar pago del mes</button>` : ''}
    </div>
    <div class="chips">
      <span class="chip">Saldo total: <b>${money(saldo)}</b></span>
      <span class="chip">Pago mensual combinado: <b>${money(pagoMes)}</b></span>
      ${conPlazo.length ? `<span class="chip">Te falta pagar: <b>${money(porPagar)}</b></span>
        <span class="chip">De eso son intereses: <b class="neg">≈ ${money(interesesPorPagar)}</b></span>` : ''}
      ${proximos.length ? `<span class="chip">Próximo pago: <b>${fDate(proximos[0].fecha)}</b> ${proximos[0].dias === 0 ? '(hoy)' : `(en ${proximos[0].dias} día${proximos[0].dias > 1 ? 's' : ''})`}</span>` : ''}
      ${fines.length ? `<span class="chip">Terminas todo en: <b>${fMes(fines.at(-1))}</b></span>` : ''}
    </div>
    <div class="pila grupo-items">${items.map(tarjeta).join('')}</div>
  </section>`;
}

/* ---------- Pago del mes de un grupo ---------- */
const dPagoGrupo = document.getElementById('dPagoGrupo');
let pagoGrupoItems = [];
function abrirPagoGrupo(clave) {
  pagoGrupoItems = state.deudas.filter(d => claveGrupo(d) === clave)
    .map(d => ({ d, r: calcDeuda(d) })).filter(x => x.r.saldo > 0.004);
  document.getElementById('pgTitulo').textContent = `Pago del mes · ${pagoGrupoItems[0].d.institucion}`;
  document.getElementById('pgFecha').value = today();
  document.getElementById('pgFilas').innerHTML = pagoGrupoItems.map(({ d, r }, i) => {
    const ultima = r.plazo && r.plazo.restantes === 1;
    const sugerido = ultima ? r.saldo * (1 + tasaMensual(d)) : r.minimo;
    return `<tr>
      <td class="l"><label class="check"><input type="checkbox" checked data-i="${i}" onchange="totalPagoGrupo()"> ${esc(d.nombre)}</label>
        <span class="muted">${d.tipo === 'prestamo' ? (r.plazo ? `pago ${r.plazo.hechos + 1} de ${d.numPagos}` : 'mensualidad') : 'pago mínimo'}</span></td>
      <td><input type="number" step="0.01" min="0" value="${sugerido.toFixed(2)}" data-m="${i}" oninput="totalPagoGrupo()" style="max-width:130px;text-align:right"></td>
    </tr>`;
  }).join('');
  totalPagoGrupo();
  dPagoGrupo.showModal();
}
function filasPagoGrupo() {
  return pagoGrupoItems.map(({ d }, i) => ({
    d, incluir: document.querySelector(`#pgFilas input[data-i="${i}"]`).checked,
    monto: parseFloat(document.querySelector(`#pgFilas input[data-m="${i}"]`).value) || 0,
  })).filter(x => x.incluir && x.monto > 0);
}
function totalPagoGrupo() {
  document.getElementById('pgTotal').textContent = money(filasPagoGrupo().reduce((a, x) => a + x.monto, 0));
}
function guardarPagoGrupo(e) {
  e.preventDefault();
  const fecha = document.getElementById('pgFecha').value;
  const movimientos = filasPagoGrupo().map(x => ({ deudaId: x.d.id, tipo: 'pago', fecha, monto: x.monto }));
  if (!movimientos.length) { alert('Selecciona al menos una deuda con monto.'); return; }
  accion(() => api('POST', '/api/movimientos-deuda/lote', { movimientos })).then(ok => { if (ok) dPagoGrupo.close(); });
}

/* ---------- Plan de pagos ---------- */
function planProgramado(res) {
  res = res || state.deudas.map(d => ({ d, r: calcDeuda(d) }));
  const input = document.getElementById('planPresupuesto');
  const minimos = res.reduce((a, x) => a + (x.r.saldo > 0 ? x.r.minimo : 0), 0);
  if (!input.value) {
    const guardado = parseFloat(leerPref('plan-presupuesto'));
    if (guardado) input.value = guardado;
    else if (minimos) input.value = Math.ceil(minimos / 100) * 100;
  }
  const presupuesto = parseFloat(input.value) || 0;
  if (document.activeElement === input) guardarPref('plan-presupuesto', input.value);

  const disponible = typeof promedioDisponible === 'function' ? promedioDisponible() : null;
  document.getElementById('planHint').innerHTML = res.length ? [
    `Tus pagos mínimos suman <b>${money(minimos)}</b> al mes.`,
    disponible && disponible.monto > 0 ? `Según tus ingresos y egresos te sobran en promedio <b>${money(disponible.monto)}</b> al mes
      (${disponible.meses} mes${disponible.meses > 1 ? 'es' : ''}) <button type="button" class="link" onclick="usarDisponible(${disponible.monto.toFixed(2)})">usar ese monto</button>` : ''
  ].filter(Boolean).join(' ') : '';

  const cuerpo = {
    presupuesto, inicio: today(),
    deudas: res.filter(x => x.r.saldo > 0.004).map(({ d, r }) => ({ id: d.id, nombre: d.nombre, tipo: d.tipo,
      saldo: +r.saldo.toFixed(2), tasa: d.tasa, pagoMinimo: d.pagoMinimo, iva: d.iva,
      pagosRestantes: r.plazo ? r.plazo.restantes : null, limite: d.tipo === 'tarjeta' ? d.limite : null })),
  };
  const clave = JSON.stringify(cuerpo);
  if (clave === planClave) return;
  planClave = clave;
  clearTimeout(planTimer);
  if (!cuerpo.deudas.length) {
    planUltimo = null;
    document.getElementById('planRes').innerHTML = res.length
      ? '<div class="empty">No tienes saldos pendientes. ¡Felicidades!</div>'
      : '<div class="empty">Agrega tus deudas para generar el plan.</div>';
    return;
  }
  planTimer = setTimeout(async () => {
    try {
      planUltimo = await api('POST', '/api/plan-deudas', cuerpo);
      renderPlan();
    } catch (e) {
      document.getElementById('planRes').innerHTML = `<div class="alerta">${esc(e.message)}</div>`;
    }
  }, 300);
}

function usarDisponible(v) {
  const input = document.getElementById('planPresupuesto');
  input.value = Math.floor(v);
  guardarPref('plan-presupuesto', input.value);
  planProgramado();
}

function renderPlan() {
  const el = document.getElementById('planRes'), p = planUltimo;
  if (!p) return;
  if (!p.suficiente) {
    el.innerHTML = `<div class="alerta">Con ${money(p.presupuesto)} al mes no alcanzas a cubrir los pagos mínimos
      (<b>${money(p.minimoRequerido)}</b>). Sube el monto para evitar intereses moratorios y afectar tu historial.</div>`;
    return;
  }
  const est = p.estrategias;
  const completas = Object.values(est).filter(e => e.completo);
  const mejor = completas.length ? completas.reduce((a, b) => (b.totalIntereses < a.totalIntereses - 0.5 ? b : a)) : null;
  const tarjetas = Object.entries(ESTRATEGIAS).map(([k, info]) => {
    const e = est[k];
    return `<div class="estrategia ${mejor && mejor.estrategia === k ? 'mejor' : ''}">
      <h3><span class="swatch" style="background:${info.color}"></span>${info.nombre}${mejor && mejor.estrategia === k ? '<span class="badge">Recomendada</span>' : ''}</h3>
      <div class="muted">${info.desc}</div>
      <div class="val" style="margin-top:6px">${e.completo ? `Libre en ${fMes(e.fechaFin)}` : 'No se liquida'}</div>
      <dl>
        <dt>Tiempo</dt><dd>${e.completo ? duracionMeses(e.meses) : 'más de 50 años'}</dd>
        <dt>Intereses</dt><dd class="neg">${money(e.totalIntereses)}${e.completo ? '' : '+'}</dd>
        <dt>Total a pagar</dt><dd>${e.completo ? money(e.totalPagado) : '—'}</dd>
      </dl>
    </div>`;
  }).join('');

  const av = est.avalancha, mi = est.minimos;
  let resumen = '';
  if (!mi.completo) resumen = `Pagando solo mínimos <b>nunca terminarías</b>: los mínimos no alcanzan a cubrir los intereses de alguna deuda.`;
  else if (av.completo && mi.meses - av.meses > 0) resumen = `Con ${money(p.presupuesto)} al mes y la estrategia avalancha terminas
    <b>${duracionMeses(mi.meses - av.meses)} antes</b> y te ahorras <b class="pos">${money(mi.totalIntereses - av.totalIntereses)}</b> en intereses, comparado con pagar solo mínimos.`;
  const difAB = est.bola_nieve.totalIntereses - av.totalIntereses;
  if (av.completo && av.orden.join() === est.bola_nieve.orden.join())
    resumen += ` En tu caso avalancha y bola de nieve dan el mismo orden de pago (tu deuda más chica también es la más cara), por eso sus líneas se enciman.`;
  else if (av.completo && difAB > 1) resumen += ` La bola de nieve cuesta ${money(difAB)} más en intereses, pero liquida deudas antes y eso ayuda a mantener la motivación.`;

  el.innerHTML = `<div class="estrategias">${tarjetas}</div>
    ${resumen ? `<p style="margin:0 0 14px">${resumen}</p>` : ''}
    <h3 style="font-size:15px;margin:0 0 6px">Deuda total restante</h3>
    <div class="legend">${Object.values(ESTRATEGIAS).map(i => `<span><span class="swatch" style="background:${i.color}"></span>${i.nombre}</span>`).join('')}</div>
    <div id="planGrafica"></div>
    <div class="inst-head" style="margin-top:16px">
      <h3 style="font-size:15px;margin:0">Detalle del plan</h3>
      <div class="seg" id="planSeg">
        ${['avalancha', 'bola_nieve'].map(k => `<button type="button" data-e="${k}" class="${estrategiaDetalle === k ? 'on' : ''}">${ESTRATEGIAS[k].nombre}</button>`).join('')}
      </div>
    </div>
    <div id="planDetalle"></div>`;
  dibujarGraficaPlan();
  renderDetallePlan();
  document.getElementById('planSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    estrategiaDetalle = b.dataset.e;
    document.querySelectorAll('#planSeg button').forEach(x => x.classList.toggle('on', x === b));
    renderDetallePlan();
  });
}

function dibujarGraficaPlan() {
  const cont = document.getElementById('planGrafica');
  if (!cont || !planUltimo || !planUltimo.suficiente) return;
  const est = planUltimo.estrategias;
  const completas = Object.values(est).filter(e => e.completo).map(e => e.meses);
  const n = Math.min(completas.length ? Math.max(...completas) : 120, 600);
  const ref = Object.values(est).reduce((a, b) => (b.calendario.length > a.calendario.length ? b : a));
  const c0 = ref.calendario[0];
  const total0 = c0.saldoTotal + c0.pagoTotal - c0.interes;
  const etiquetas = ['Hoy', ...ref.calendario.slice(0, n).map(c => fMes(c.fecha))];
  graficaLineas(cont, {
    etiquetas,
    fmtY: v => money(v).replace(/\.\d\d$/, ''),
    series: Object.entries(ESTRATEGIAS).map(([k, info]) => ({
      nombre: info.nombre, color: info.color,
      valores: [total0, ...Array.from({ length: n }, (_, i) => {
        const c = est[k].calendario[i];
        return c ? c.saldoTotal : (est[k].completo ? 0 : null);
      })],
    })),
  });
}

function renderDetallePlan() {
  const e = planUltimo.estrategias[estrategiaDetalle];
  const porId = Object.fromEntries(state.deudas.map(d => [d.id, d]));
  const ids = e.orden;
  const orden = ids.map((id, k) => {
    const info = e.deudas.find(x => x.id === id), d = porId[id];
    return `<tr><td>${k + 1}</td><td class="l">${esc(info.nombre)}</td><td>${d ? d.tasa + '%' : ''}</td>
      <td>${info.fechaLiquidada ? fMes(info.fechaLiquidada) : '—'}</td>
      <td>${info.mesLiquidada ? duracionMeses(info.mesLiquidada) : '—'}</td>
      <td class="neg">${money(info.intereses)}</td></tr>`;
  }).join('');
  const meses = e.calendario.slice(0, 360).map(c => `<tr><td>${fMes(c.fecha)}</td>
      ${ids.map(id => `<td>${c.pagos[id] ? money(c.pagos[id]) : '<span class="muted">—</span>'}</td>`).join('')}
      <td><b>${money(c.pagoTotal)}</b></td><td class="neg">${money(c.interes)}</td><td>${money(c.saldoTotal)}</td></tr>`).join('');
  const nombres = ids.map(id => esc(e.deudas.find(x => x.id === id).nombre));
  document.getElementById('planDetalle').innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>Orden</th><th class="l">Deuda</th><th>Tasa</th><th>Liquidada en</th><th>Tiempo</th><th>Intereses</th></tr></thead>
      <tbody>${orden}</tbody></table></div>
    <details>
      <summary>Ver calendario mes por mes (${e.calendario.length} meses)</summary>
      <div class="table-wrap"><table>
        <thead><tr><th>Mes</th>${nombres.map(n => `<th>${n}</th>`).join('')}<th>Pago total</th><th>Interés</th><th>Deuda restante</th></tr></thead>
        <tbody>${meses}</tbody></table></div>
    </details>
    <p class="muted" style="margin:8px 0 0">Estimación con tasas fijas. En tarjetas con límite capturado, el pago mínimo baja cada mes como lo calcula el banco
      (intereses + IVA + 1.5% del capital, sin bajar del 1.25% del límite); sin límite, el mínimo se queda fijo. No incluye nuevas compras ni compras a meses.</p>`;
}

/* ---------- Acciones ---------- */
const dDeuda = document.getElementById('dDeuda');
function ponerTipoDeuda(t) {
  tipoDeudaForm = t;
  document.querySelectorAll('#dTipoSeg button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.querySelector('#dMinimoLbl span').textContent = t === 'tarjeta' ? 'Pago mínimo mensual' : 'Mensualidad';
  document.getElementById('dLimiteLbl').hidden = t !== 'tarjeta';
  document.getElementById('dPlazo').hidden = t !== 'prestamo';
  document.getElementById('dAyudaTarjeta').hidden = t !== 'tarjeta';
  document.getElementById('dAyudaPrestamo').hidden = t !== 'prestamo';
  document.getElementById('calcPrestamo').hidden = t !== 'prestamo';
  document.getElementById('calcTarjeta').hidden = t !== 'tarjeta';
  document.getElementById('calcRes').innerHTML = '';
}
document.getElementById('dTipoSeg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (b) ponerTipoDeuda(b.dataset.t);
});
function abrirDeuda(id) {
  editDeudaId = id || null;
  const d = state.deudas.find(x => x.id === id) || {};
  document.getElementById('dDeudaTitulo').textContent = id ? 'Editar deuda' : 'Nueva deuda';
  ponerTipoDeuda(d.tipo || 'tarjeta');
  document.getElementById('dNombre').value = d.nombre || '';
  document.getElementById('dInstitucion').value = d.institucion || '';
  document.getElementById('dSaldo').value = d.saldo ?? '';
  document.getElementById('dFecha').value = d.fecha || today();
  document.getElementById('dTasa').value = d.tasa ?? '';
  document.getElementById('dMinimo').value = d.pagoMinimo ?? '';
  document.getElementById('dLimite').value = d.limite ?? '';
  document.getElementById('dDia').value = d.diaPago ?? '';
  document.getElementById('dIva').checked = d.iva ?? true;
  document.getElementById('dNumPagos').value = d.numPagos ?? '';
  document.getElementById('dPagosHechos').value = d.pagosHechos ?? '';
  document.getElementById('calcBox').hidden = true;
  dDeuda.showModal();
}
function guardarDeuda(e) {
  e.preventDefault();
  const num = id => { const v = parseFloat(document.getElementById(id).value); return isNaN(v) ? null : v; };
  const data = {
    tipo: tipoDeudaForm,
    nombre: document.getElementById('dNombre').value.trim(),
    institucion: document.getElementById('dInstitucion').value.trim(),
    saldo: num('dSaldo'), fecha: document.getElementById('dFecha').value,
    tasa: num('dTasa'), pagoMinimo: num('dMinimo'),
    limite: tipoDeudaForm === 'tarjeta' ? num('dLimite') : null,
    diaPago: num('dDia'), iva: document.getElementById('dIva').checked,
    numPagos: tipoDeudaForm === 'prestamo' ? num('dNumPagos') : null,
    pagosHechos: tipoDeudaForm === 'prestamo' ? num('dPagosHechos') : null,
  };
  const id = editDeudaId;
  accion(() => id ? api('PUT', `/api/deudas/${id}`, data) : api('POST', '/api/deudas', data)).then(r => {
    if (!r) return;
    dDeuda.close();
    if (!id) document.getElementById('mdDeuda').value = r.id;
  });
}
function borrarDeuda(id) {
  const d = state.deudas.find(x => x.id === id);
  if (confirm(`¿Eliminar "${d.nombre}" y todo su historial?`)) accion(() => api('DELETE', `/api/deudas/${id}`));
}
function etiquetaMovDeuda() {
  document.querySelector('#mdMontoLbl span').textContent = {
    pago: 'Monto pagado', cargo: 'Monto del cargo', saldo: 'Saldo que indica el estado de cuenta' }[document.getElementById('mdTipo').value];
}
function guardarMovDeuda(e) {
  e.preventDefault();
  const deudaId = document.getElementById('mdDeuda').value;
  if (!deudaId) { abrirDeuda(); return; }
  const mov = { deudaId, tipo: document.getElementById('mdTipo').value, fecha: document.getElementById('mdFecha').value,
    monto: parseFloat(document.getElementById('mdMonto').value) };
  accion(() => api('POST', '/api/movimientos-deuda', mov)).then(ok => { if (ok) document.getElementById('mdMonto').value = ''; });
}
function borrarMovDeuda(id) {
  if (confirm('¿Eliminar este registro?')) accion(() => api('DELETE', `/api/movimientos-deuda/${id}`));
}

/* ---------- Calculadora de tasa ---------- */
let calcUltimo = null;
function toggleCalc() {
  const box = document.getElementById('calcBox');
  box.hidden = !box.hidden;
  if (box.hidden) return;
  // Precarga lo que ya esté capturado en el formulario
  const v = id => document.getElementById(id).value;
  if (!v('cCuota')) document.getElementById('cCuota').value = v('dMinimo');
  if (!v('cNum')) document.getElementById('cNum').value = v('dNumPagos');
  if (v('dPagosHechos')) document.getElementById('cHechos').value = v('dPagosHechos');
  if (!v('cSaldo')) document.getElementById('cSaldo').value = v('dSaldo');
}
async function calcularTasa() {
  const num = id => parseFloat(document.getElementById(id).value);
  const out = document.getElementById('calcRes');
  try {
    if (tipoDeudaForm === 'prestamo') {
      const cuerpo = { montoPrestado: num('cMonto'), cuota: num('cCuota'), numPagos: parseInt(document.getElementById('cNum').value, 10),
        pagosHechos: parseInt(document.getElementById('cHechos').value || '0', 10) };
      if (!(cuerpo.montoPrestado > 0 && cuerpo.cuota > 0 && cuerpo.numPagos > 0)) throw new Error('Llena el monto prestado, la cuota y el número de pagos.');
      const r = await api('POST', '/api/calcular-tasa/prestamo', cuerpo);
      calcUltimo = { ...r, cuota: cuerpo.cuota, numPagos: cuerpo.numPagos, pagosHechos: cuerpo.pagosHechos };
      out.innerHTML = `<div class="calc-res">
        <div>Tasa real: <span class="grande">${r.tasaAnual.toFixed(2)}% anual</span> <span class="muted">(${r.tasaMensual.toFixed(2)}% mensual, ya con IVA)</span></div>
        <div>En todo el préstamo pagas <b class="neg">${money(r.interesesTotales)}</b> de intereses.</div>
        ${r.pagosRestantes ? `<div>Te faltan ${r.pagosRestantes} pagos = ${money(r.totalRestante)}. De eso, <b>${money(r.capitalPendiente)}</b> es capital
          y <b class="neg">${money(r.interesesRestantes)}</b> son intereses.</div>
          <div class="muted">Si liquidas hoy, en teoría pagarías alrededor de ${money(r.capitalPendiente)} (pide al banco tu saldo para liquidación).</div>` : '<div>Ya completaste todos los pagos.</div>'}
        <div class="toolbar" style="margin-top:6px"><button type="button" class="primary" onclick="usarCalculo()">Usar estos datos</button></div>
      </div>`;
    } else {
      const cuerpo = { intereses: num('cIntereses'), saldo: num('cSaldo') };
      if (!(cuerpo.intereses >= 0 && cuerpo.saldo > 0)) throw new Error('Llena los intereses y el saldo del corte anterior.');
      const r = await api('POST', '/api/calcular-tasa/tarjeta', cuerpo);
      calcUltimo = r;
      out.innerHTML = `<div class="calc-res">
        <div>Tasa estimada: <span class="grande">${r.tasaAnual.toFixed(2)}% anual</span> <span class="muted">(${r.tasaMensual.toFixed(2)}% mensual, ya con IVA)</span></div>
        <div class="muted">Es una estimación con un solo mes. Si tu tarjeta tiene tasa variable, revísala cada cierto tiempo.</div>
        <div class="toolbar" style="margin-top:6px"><button type="button" class="primary" onclick="usarCalculo()">Usar esta tasa</button></div>
      </div>`;
    }
  } catch (e) {
    calcUltimo = null;
    out.innerHTML = `<div class="alerta" style="margin-top:10px">${esc(e.message)}</div>`;
  }
}
function usarCalculo() {
  const c = calcUltimo; if (!c) return;
  const set = (id, v) => { document.getElementById(id).value = v; };
  set('dTasa', c.tasaAnual);
  document.getElementById('dIva').checked = false; // la tasa calculada ya incluye IVA
  if (tipoDeudaForm === 'prestamo') {
    set('dSaldo', c.capitalPendiente);
    set('dMinimo', c.cuota);
    set('dNumPagos', c.numPagos);
    set('dPagosHechos', c.pagosHechos);
    set('dFecha', today());
  }
  document.getElementById('calcBox').hidden = true;
}

renderers.push(renderDeudas);
window.addEventListener('resize', dibujarGraficaPlan);
