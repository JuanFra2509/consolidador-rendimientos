const SERIES = 8;
let state = { inversiones: [], movimientos: [] };
let editId = null;
let modo = 'monto';

/* ---------- API ---------- */
async function api(metodo, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(ruta, { method: metodo, headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  } catch (e) {
    throw new Error('No hay conexión con el servidor. ¿Sigue abierta la ventana de “iniciar”?');
  }
  if (!r.ok) {
    let msg = `Error ${r.status}`;
    try {
      const j = await r.json();
      msg = typeof j.detail === 'string' ? j.detail : 'Revisa los datos capturados.';
    } catch (e) {}
    throw new Error(msg);
  }
  return r.status === 204 ? null : r.json();
}
async function recargar() {
  state = await api('GET', '/api/datos');
  render();
}
// Ejecuta una acción contra el servidor, recarga y muestra cualquier error
async function accion(fn) {
  try { const r = await fn(); await recargar(); return r ?? true; }
  catch (e) { alert(e.message); return false; }
}
const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = v => fmt.format(v);
const pct = (v, d = 2) => (isFinite(v) ? (v * 100).toFixed(d) : '0.00') + '%';
const signed = v => (v > 0 ? '+' : '') + money(v);
const signedPct = (v, d) => (v > 0 ? '+' : '') + pct(v, d);
const cls = v => v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : '';
const toDay = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const fromDay = n => new Date(n * 864e5).toISOString().slice(0, 10);
const fDate = s => new Date(toDay(s) * 864e5).toLocaleDateString('es-MX', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const color = i => `var(--s${(i % SERIES) + 1})`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Cálculo ---------- */
function calc(inv) {
  const movs = state.movimientos.filter(m => m.invId === inv.id)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.creado || 0) - (b.creado || 0));
  let invertido = inv.monto, saldo = inv.monto, lastSaldoDia = toDay(inv.fecha), saldoPrev = inv.monto;
  let flujoPeriodo = 0, capDias = 0, diaCap = toDay(inv.fecha), capDiasUlt = 0;
  const filas = [];
  const puntos = [{ fecha: inv.fecha, ganancia: 0, pct: 0 }];
  for (const m of movs) {
    capDias += invertido * (toDay(m.fecha) - diaCap); diaCap = toDay(m.fecha);
    if (m.tipo === 'saldo') capDiasUlt = capDias;
    if (m.tipo === 'deposito') { invertido += m.monto; saldo += m.monto; flujoPeriodo += m.monto; }
    else if (m.tipo === 'retiro') { invertido -= m.monto; saldo -= m.monto; flujoPeriodo -= m.monto; }
    let fila = { ...m, invertido };
    if (m.tipo === 'saldo') {
      const dias = toDay(m.fecha) - lastSaldoDia;
      const gan = m.monto - saldo;
      const base = saldoPrev + Math.max(flujoPeriodo, 0);
      saldo = m.monto;
      Object.assign(fila, {
        dias, gan, pctPeriodo: base > 0 ? gan / base : 0,
        diario: dias > 0 ? gan / dias : null,
        acum: saldo - invertido, acumPct: invertido > 0 ? (saldo - invertido) / invertido : 0
      });
      puntos.push({ fecha: m.fecha, ganancia: fila.acum, pct: fila.acumPct });
      lastSaldoDia = toDay(m.fecha); saldoPrev = saldo; flujoPeriodo = 0;
    }
    fila.saldo = saldo;
    filas.push(fila);
  }
  const ganancia = saldo - invertido;
  const ultimo = puntos[puntos.length - 1].fecha;
  const dias = toDay(ultimo) - toDay(inv.fecha);
  const pctTotal = invertido > 0 ? ganancia / invertido : 0;
  const anual = capDiasUlt > 0 ? ganancia / capDiasUlt * 365 : null;
  return { filas, puntos, invertido, saldo, ganancia, pctTotal, dias, anual,
    diario: dias > 0 ? ganancia / dias : null, ultimo };
}

/* ---------- Render ---------- */
function render() {
  const res = state.inversiones.map((inv, i) => ({ inv, i, r: calc(inv) }));
  renderKpis(res); renderSelect(); renderList(res); renderChart(res); renderProySelect(res);
}

/* ---------- Proyección ---------- */
let proyRes = [];
function renderProySelect(res) {
  proyRes = res;
  const sel = document.getElementById('pBase'), prev = sel.value;
  sel.innerHTML = (res.length > 1 ? '<option value="total">Todas mis inversiones</option>' : '') +
    res.map(x => `<option value="${x.inv.id}">${esc(x.inv.nombre)}</option>`).join('') +
    '<option value="manual">Monto manual</option>';
  const elegidaPorUsuario = prev !== 'manual' || sel.dataset.manual === '1';
  if (elegidaPorUsuario && [...sel.options].some(o => o.value === prev)) { sel.value = prev; proyectar(); }
  else baseProy();
}
function datosBase() {
  const v = document.getElementById('pBase').value;
  if (v === 'manual') return null;
  const lista = v === 'total' ? proyRes : proyRes.filter(x => x.inv.id === v);
  const saldo = lista.reduce((a, x) => a + x.r.saldo, 0);
  const inv = lista.reduce((a, x) => a + x.r.invertido, 0);
  const real = inv > 0 && lista.some(x => x.r.anual != null)
    ? lista.reduce((a, x) => a + (x.r.anual || 0) * x.r.invertido, 0) / inv * 100 : null;
  const conTasa = lista.filter(x => x.inv.tasa);
  const ofrecida = conTasa.length === lista.length && inv > 0
    ? lista.reduce((a, x) => a + x.inv.tasa * x.r.invertido, 0) / inv : null;
  return { saldo, real, ofrecida };
}
function baseProy() {
  const d = datosBase();
  if (d) {
    document.getElementById('pMonto').value = d.saldo.toFixed(2);
    const t = d.real ?? d.ofrecida;
    document.getElementById('pTasa').value = t != null ? t.toFixed(2) : '';
  }
  proyectar();
}
function usarTasa(t) { document.getElementById('pTasa').value = t.toFixed(2); proyectar(); }
// Interés compuesto diario (como pagan Mercado Pago, Azteca, Nu, etc.) + aportación cada mes
function simular(monto, tasa, aport, dias) {
  const d = tasa / 100 / 365; let s = monto, ap = 0;
  for (let k = 1; k <= dias; k++) {
    s *= 1 + d;
    if (aport > 0 && k % 30 === 0) { s += aport; ap += aport; }
  }
  return { saldo: s, aportado: ap };
}
function diasParaMeta(monto, tasa, aport, meta) {
  if (monto >= meta) return 0;
  const d = tasa / 100 / 365;
  if (!aport) return d > 0 && monto > 0 ? Math.ceil(Math.log(meta / monto) / Math.log(1 + d)) : null;
  let s = monto;
  for (let k = 1; k <= 365 * 100; k++) {
    s *= 1 + d; if (k % 30 === 0) s += aport;
    if (s >= meta) return k;
  }
  return null;
}
function duracion(dias) {
  const a = Math.floor(dias / 365), m = Math.floor((dias % 365) / 30.42), dd = Math.round(dias - a * 365 - m * 30.42);
  const p = [];
  if (a) p.push(`${a} año${a > 1 ? 's' : ''}`);
  if (m) p.push(`${m} mes${m > 1 ? 'es' : ''}`);
  if (!a && dd > 0) p.push(`${dd} día${dd > 1 ? 's' : ''}`);
  return p.join(', ') || 'hoy';
}
function proyectar() {
  const d = datosBase();
  const hint = document.getElementById('pHint');
  if (d) {
    const b = [];
    if (d.real != null) b.push(`real estimada <button type="button" class="link" onclick="usarTasa(${d.real})">${d.real.toFixed(2)}%</button>`);
    if (d.ofrecida != null) b.push(`ofrecida <button type="button" class="link" onclick="usarTasa(${d.ofrecida})">${d.ofrecida.toFixed(2)}%</button>`);
    hint.innerHTML = b.length ? `Tasas disponibles: ${b.join(' · ')} (clic para usarla)` : 'Aún no hay revisiones para estimar la tasa real; escribe una tasa.';
  } else hint.textContent = 'Escribe cualquier monto y tasa para simular.';

  const monto = parseFloat(document.getElementById('pMonto').value) || 0;
  const tasa = parseFloat(document.getElementById('pTasa').value) || 0;
  const aport = parseFloat(document.getElementById('pAport').value) || 0;
  const meta = parseFloat(document.getElementById('pMeta').value) || 0;
  const out = document.getElementById('pRes');
  if (!monto && !aport) { out.innerHTML = ''; return; }

  let metaHtml = '';
  if (meta > 0) {
    const dias = diasParaMeta(monto, tasa, aport, meta);
    if (dias === null) metaHtml = `<div class="kpi" style="margin-bottom:12px">Con estos datos no alcanzarías ${money(meta)} en menos de 100 años. Prueba subir la tasa o agregar una aportación mensual.</div>`;
    else {
      const sim = simular(monto, tasa, aport, dias);
      const fecha = fDate(fromDay(toDay(today()) + dias));
      metaHtml = `<div class="kpi" style="margin-bottom:12px">
        <div class="lbl">Tiempo estimado para llegar a ${money(meta)}</div>
        <div class="val">${duracion(dias)}</div>
        <div class="sub">Aproximadamente el ${fecha}${aport ? ` · aportarías ${money(sim.aportado)} adicionales` : ''} · rendimientos ganados ${money(meta - monto - sim.aportado)}</div>
      </div>`;
    }
  }
  const horizontes = [[30, '1 mes'], [91, '3 meses'], [182, '6 meses'], [365, '1 año'], [730, '2 años'], [1825, '5 años'], [3650, '10 años']];
  const filas = horizontes.map(([n, l]) => {
    const s = simular(monto, tasa, aport, n), gan = s.saldo - monto - s.aportado;
    return `<tr><td>${l}</td><td>${fDate(fromDay(toDay(today()) + n))}</td><td>${money(s.saldo)}</td>
      <td>${money(s.aportado)}</td><td class="${cls(gan)}">${signed(gan)}</td></tr>`;
  }).join('');
  out.innerHTML = `${metaHtml}<div class="table-wrap"><table>
    <thead><tr><th>Plazo</th><th>Fecha aprox.</th><th>Saldo estimado</th><th>Aportado</th><th>Rendimiento</th></tr></thead>
    <tbody>${filas}</tbody></table></div>
    <p class="muted" style="margin:8px 0 0">Referencia con interés compuesto diario y la tasa fija. Las tasas reales cambian, y los rendimientos pueden tener topes de monto o retención de ISR.</p>`;
}

function renderKpis(res) {
  const inv = res.reduce((a, x) => a + x.r.invertido, 0);
  const sal = res.reduce((a, x) => a + x.r.saldo, 0);
  const gan = sal - inv;
  const diario = res.reduce((a, x) => a + (x.r.diario || 0), 0);
  const p = inv > 0 ? gan / inv : 0;
  const ponderada = inv > 0 ? res.reduce((a, x) => a + (x.r.anual || 0) * x.r.invertido, 0) / inv : 0;
  document.getElementById('kpis').innerHTML = `
    <div class="kpi"><div class="lbl">Capital invertido</div><div class="val">${money(inv)}</div>
      <div class="sub">${res.length} ${res.length === 1 ? 'inversión' : 'inversiones'}</div></div>
    <div class="kpi"><div class="lbl">Saldo actual</div><div class="val">${money(sal)}</div>
      <div class="sub">según tu última revisión</div></div>
    <div class="kpi"><div class="lbl">Rendimiento ganado</div><div class="val ${cls(gan)}">${signed(gan)}</div>
      <div class="sub ${cls(gan)}">${signedPct(p, 3)} sobre lo invertido</div></div>
    <div class="kpi"><div class="lbl">Promedio diario</div><div class="val">${money(diario)}</div>
      <div class="sub">≈ ${money(diario * 30)} al mes</div></div>
    <div class="kpi"><div class="lbl">Tasa anual estimada</div><div class="val">${pct(ponderada)}</div>
      <div class="sub">ponderada por monto</div></div>`;
}

function renderSelect() {
  const sel = document.getElementById('mInst');
  const prev = sel.value;
  sel.innerHTML = state.inversiones.length
    ? state.inversiones.map(i => `<option value="${i.id}">${esc(i.nombre)}</option>`).join('')
    : '<option value="">Primero agrega una inversión</option>';
  if (state.inversiones.some(i => i.id === prev)) sel.value = prev;
  if (!document.getElementById('mFecha').value) document.getElementById('mFecha').value = today();
}

function renderList(res) {
  const el = document.getElementById('instList');
  if (!res.length) {
    el.innerHTML = `<div class="card empty">Aún no tienes inversiones.<br><br>
      <button class="primary" onclick="openInst()">+ Agregar la primera (ej. Mercado Pago o Banco Azteca)</button></div>`;
    return;
  }
  el.innerHTML = res.map(({ inv, i, r }) => {
    const tasaInfo = inv.tasa ? ` · Tasa ofrecida ${inv.tasa}% anual` : '';
    const comparativa = inv.tasa && r.anual != null
      ? `<span class="chip">Real vs. ofrecida: <b class="${cls(r.anual - inv.tasa / 100)}">${pct(r.anual)} vs ${inv.tasa}%</b></span>` : '';
    const filas = r.filas.slice().reverse().map(f => {
      if (f.tipo !== 'saldo') return `<tr>
        <td>${fDate(f.fecha)}</td><td class="l">${f.tipo === 'deposito' ? 'Depósito' : 'Retiro'}</td>
        <td>${f.tipo === 'retiro' ? '−' : '+'}${money(f.monto)}</td><td colspan="5" class="muted" style="text-align:left">Saldo esperado ${money(f.saldo)}</td>
        <td><button class="link danger" onclick="delMov('${f.id}')" title="Eliminar">✕</button></td></tr>`;
      return `<tr>
        <td>${fDate(f.fecha)}</td><td class="l">Revisión</td><td>${money(f.monto)}</td>
        <td>${f.dias}</td>
        <td class="${cls(f.gan)}">${signed(f.gan)}</td>
        <td class="${cls(f.gan)}">${signedPct(f.pctPeriodo, 3)}</td>
        <td>${f.diario == null ? '—' : money(f.diario)}</td>
        <td class="${cls(f.acum)}">${signed(f.acum)} <span class="muted">(${signedPct(f.acumPct, 3)})</span></td>
        <td><button class="link danger" onclick="delMov('${f.id}')" title="Eliminar">✕</button></td></tr>`;
    }).join('');
    return `<article class="card">
      <div class="inst-head">
        <div><div class="name"><span class="swatch" style="background:${color(i)}"></span>${esc(inv.nombre)}</div>
          <div class="muted">${esc(inv.institucion)} · Depósito inicial ${money(inv.monto)} el ${fDate(inv.fecha)}${tasaInfo}</div></div>
        <div class="toolbar">
          <button class="link" onclick="openInst('${inv.id}')">Editar</button>
          <button class="link danger" onclick="delInst('${inv.id}')">Eliminar</button>
        </div>
      </div>
      <div class="chips">
        <span class="chip">Saldo: <b>${money(r.saldo)}</b></span>
        <span class="chip">Ganancia: <b class="${cls(r.ganancia)}">${signed(r.ganancia)} (${signedPct(r.pctTotal, 3)})</b></span>
        <span class="chip">Días: <b>${r.dias}</b></span>
        <span class="chip">Promedio diario: <b>${r.diario == null ? '—' : money(r.diario)}</b></span>
        <span class="chip">Anual estimado: <b>${r.anual == null ? '—' : pct(r.anual)}</b></span>
        ${comparativa}
      </div>
      ${r.filas.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Fecha</th><th class="l">Tipo</th><th>Saldo / Monto</th><th>Días</th><th>Ganancia periodo</th>
        <th>% periodo</th><th>Por día</th><th>Acumulado</th><th></th></tr></thead>
        <tbody>${filas}</tbody></table></div>`
        : '<p class="muted">Sin revisiones todavía. Registra el saldo que ves en la app para empezar a medir.</p>'}
    </article>`;
  }).join('');
}

/* ---------- Gráfica ---------- */
function renderChart(res) {
  const box = document.getElementById('chart');
  const tip = document.getElementById('tip');
  box.querySelector('svg')?.remove(); box.querySelector('.empty')?.remove();
  const series = res.filter(x => x.r.puntos.length > 1);
  document.getElementById('legend').innerHTML = series.length > 1
    ? series.map(x => `<span><span class="swatch" style="background:${color(x.i)}"></span>${esc(x.inv.nombre)}</span>`).join('') : '';
  if (!series.length) {
    box.insertAdjacentHTML('beforeend', '<div class="empty">La gráfica aparece cuando registres al menos una revisión de saldo.</div>');
    return;
  }
  const key = modo === 'pct' ? 'pct' : 'ganancia';
  const fmtY = v => modo === 'pct' ? (v * 100).toFixed(2) + '%' : money(v);
  const W = box.clientWidth || 800, H = 280, m = { l: 72, r: 16, t: 12, b: 28 };
  const all = series.flatMap(s => s.r.puntos);
  let x0 = Math.min(...all.map(p => toDay(p.fecha))), x1 = Math.max(...all.map(p => toDay(p.fecha)));
  if (x1 === x0) x1 = x0 + 1;
  let y0 = Math.min(0, ...all.map(p => p[key])), y1 = Math.max(0, ...all.map(p => p[key]));
  if (y1 === y0) y1 = y0 + 1;
  const pad = (y1 - y0) * 0.08; y1 += pad; if (y0 < 0) y0 -= pad;
  const X = d => m.l + (d - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ticks = 4, grid = [];
  for (let k = 0; k <= ticks; k++) {
    const v = y0 + (y1 - y0) * k / ticks;
    grid.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/>
      <text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--text-2)">${fmtY(v)}</text>`);
  }
  const nx = Math.min(5, Math.max(1, Math.round(x1 - x0)));
  for (let k = 0; k <= nx; k++) {
    const d = Math.round(x0 + (x1 - x0) * k / nx);
    grid.push(`<text x="${X(d)}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === nx ? 'end' : 'middle'}" font-size="11" fill="var(--text-2)">${fDate(fromDay(d)).replace(/ de /g, ' ')}</text>`);
  }
  const lines = series.map(s => {
    const pts = s.r.puntos.map(p => `${X(toDay(p.fecha))},${Y(p[key])}`).join(' ');
    const dots = s.r.puntos.map(p => `<circle cx="${X(toDay(p.fecha))}" cy="${Y(p[key])}" r="4" fill="${color(s.i)}" stroke="var(--surface)" stroke-width="2"/>`).join('');
    return `<polyline points="${pts}" fill="none" stroke="${color(s.i)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
  }).join('');
  box.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Rendimiento acumulado por inversión">
    ${grid.join('')}
    <line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--text-2)" stroke-width="1"/>
    ${lines}
    <line id="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--text-2)" stroke-dasharray="3 3" visibility="hidden"/>
    <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>
  </svg>`);
  const svg = box.querySelector('svg'), xh = svg.querySelector('#xh');
  const fechas = [...new Set(all.map(p => p.fecha))].sort();
  svg.querySelector('#hit').addEventListener('mousemove', e => {
    const rect = svg.getBoundingClientRect();
    const px = (e.clientX - rect.left) * W / rect.width;
    let best = fechas[0];
    for (const f of fechas) if (Math.abs(X(toDay(f)) - px) < Math.abs(X(toDay(best)) - px)) best = f;
    const cx = X(toDay(best));
    xh.setAttribute('x1', cx); xh.setAttribute('x2', cx); xh.setAttribute('visibility', 'visible');
    const rows = series.map(s => {
      const prev = s.r.puntos.filter(p => p.fecha <= best).pop();
      if (!prev) return '';
      return `<div class="row"><span><span class="swatch" style="background:${color(s.i)}"></span> ${esc(s.inv.nombre)}</span><b>${fmtY(prev[key])}</b></div>`;
    }).join('');
    tip.innerHTML = `<div class="muted" style="margin-bottom:4px">${fDate(best)}</div>${rows}`;
    tip.style.display = 'block';
    const left = cx * rect.width / W;
    tip.style.left = Math.min(Math.max(left + 12, 0), rect.width - tip.offsetWidth) + 'px';
    if (left + 12 + tip.offsetWidth > rect.width) tip.style.left = Math.max(left - tip.offsetWidth - 12, 0) + 'px';
    tip.style.top = '16px';
  });
  svg.querySelector('#hit').addEventListener('mouseleave', () => { tip.style.display = 'none'; xh.setAttribute('visibility', 'hidden'); });
}

/* ---------- Acciones ---------- */
const dInst = document.getElementById('dInst');
function openInst(id) {
  editId = id || null;
  const inv = state.inversiones.find(i => i.id === id) || {};
  document.getElementById('dInstTitle').textContent = id ? 'Editar inversión' : 'Nueva inversión';
  document.getElementById('iNombre').value = inv.nombre || '';
  document.getElementById('iInst').value = inv.institucion || '';
  document.getElementById('iMonto').value = inv.monto ?? '';
  document.getElementById('iFecha').value = inv.fecha || today();
  document.getElementById('iTasa').value = inv.tasa ?? '';
  dInst.showModal();
}
function saveInst(e) {
  e.preventDefault();
  const data = {
    nombre: document.getElementById('iNombre').value.trim(),
    institucion: document.getElementById('iInst').value.trim(),
    monto: parseFloat(document.getElementById('iMonto').value),
    fecha: document.getElementById('iFecha').value,
    tasa: parseFloat(document.getElementById('iTasa').value) || null
  };
  const id = editId;
  accion(() => id ? api('PUT', `/api/inversiones/${id}`, data) : api('POST', '/api/inversiones', data))
    .then(r => {
      if (!r) return;
      dInst.close();
      if (!id) document.getElementById('mInst').value = r.id;
    });
}
function delInst(id) {
  const inv = state.inversiones.find(i => i.id === id);
  if (!confirm(`¿Eliminar "${inv.nombre}" y todo su historial?`)) return;
  accion(() => api('DELETE', `/api/inversiones/${id}`));
}
function addMov(e) {
  e.preventDefault();
  const invId = document.getElementById('mInst').value;
  if (!invId) { openInst(); return; }
  const inv = state.inversiones.find(i => i.id === invId);
  const fecha = document.getElementById('mFecha').value;
  if (fecha < inv.fecha) { alert('La fecha no puede ser anterior al depósito inicial.'); return; }
  const mov = { invId, tipo: document.getElementById('mTipo').value, fecha,
    monto: parseFloat(document.getElementById('mMonto').value) };
  accion(() => api('POST', '/api/movimientos', mov)).then(ok => { if (ok) document.getElementById('mMonto').value = ''; });
}
function delMov(id) {
  if (!confirm('¿Eliminar este registro?')) return;
  accion(() => api('DELETE', `/api/movimientos/${id}`));
}
document.getElementById('mTipo').addEventListener('change', e => {
  const lbl = document.getElementById('mMontoLbl');
  lbl.firstChild.textContent = { saldo: 'Saldo total que ves hoy ', deposito: 'Monto depositado ', retiro: 'Monto retirado ' }[e.target.value];
});
document.getElementById('modo').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  modo = b.dataset.m;
  document.querySelectorAll('#modo button').forEach(x => x.classList.toggle('on', x === b));
  render();
});
function exportar() {
  const a = document.createElement('a');
  a.href = '/api/exportar'; a.click();
}
function importar(input) {
  const f = input.files[0]; if (!f) return;
  f.text().then(t => {
    let d;
    try { d = JSON.parse(t); } catch (e) { d = null; }
    if (!d || !d.inversiones || !d.movimientos) { alert('El archivo no es un respaldo válido.'); return; }
    if (!confirm('Esto reemplazará los datos actuales. ¿Continuar?')) return;
    accion(() => api('POST', '/api/importar', d));
  }).finally(() => input.value = '');
}
window.addEventListener('resize', () => renderChart(state.inversiones.map((inv, i) => ({ inv, i, r: calc(inv) }))));
render();
recargar().catch(e => alert(e.message));
