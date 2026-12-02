/* Gráfica de líneas genérica con línea guía y tooltip al pasar el mouse.
   opciones: { etiquetas: [texto por punto], series: [{ nombre, color, valores: [num | null] }],
               fmtY: v => texto, alto?: px } */
function graficaLineas(contenedor, { etiquetas, series, fmtY, alto = 260 }) {
  contenedor.innerHTML = '<div class="tip"></div>';
  contenedor.style.position = 'relative';
  const tip = contenedor.querySelector('.tip');
  const n = etiquetas.length;
  if (!n) return;
  const W = contenedor.clientWidth || 800, H = alto, m = { l: 76, r: 16, t: 12, b: 28 };
  const vals = series.flatMap(s => s.valores.filter(v => v != null));
  let y0 = Math.min(0, ...vals), y1 = Math.max(0, ...vals);
  if (y1 === y0) y1 = y0 + 1;
  y1 += (y1 - y0) * 0.06;
  const X = i => m.l + (n === 1 ? 0.5 : i / (n - 1)) * (W - m.l - m.r);
  const Y = v => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const partes = [];
  for (let k = 0; k <= 4; k++) {
    const v = y0 + (y1 - y0) * k / 4;
    partes.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/>
      <text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--text-2)">${fmtY(v)}</text>`);
  }
  const nx = Math.min(6, n - 1);
  const usados = new Set();
  for (let k = 0; k <= nx; k++) {
    const i = nx === 0 ? 0 : Math.round(k * (n - 1) / nx);
    if (usados.has(i)) continue;
    usados.add(i);
    const ancla = k === 0 ? 'start' : k === nx ? 'end' : 'middle';
    partes.push(`<text x="${X(i)}" y="${H - 8}" text-anchor="${ancla}" font-size="11" fill="var(--text-2)">${esc(etiquetas[i])}</text>`);
  }
  partes.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--text-2)"/>`);
  for (const s of series) {
    const pts = s.valores.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean).join(' ');
    partes.push(`<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
  }
  partes.push(`<line class="guia" y1="${m.t}" y2="${H - m.b}" stroke="var(--text-2)" stroke-dasharray="3 3" visibility="hidden"/>`);
  for (const s of series) partes.push(`<circle class="pt" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`);
  partes.push(`<rect class="hit" x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent"/>`);
  contenedor.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 ${W} ${H}" style="display:block;width:100%;height:${H}px" preserveAspectRatio="none" role="img">${partes.join('')}</svg>`);

  const svg = contenedor.querySelector('svg'), guia = svg.querySelector('.guia'), puntos = svg.querySelectorAll('.pt');
  const hit = svg.querySelector('.hit');
  hit.addEventListener('mousemove', e => {
    const rect = svg.getBoundingClientRect();
    const px = (e.clientX - rect.left) * W / rect.width;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - m.l) / (W - m.l - m.r) * (n - 1))));
    guia.setAttribute('x1', X(i)); guia.setAttribute('x2', X(i)); guia.setAttribute('visibility', 'visible');
    series.forEach((s, k) => {
      const v = s.valores[i];
      puntos[k].setAttribute('visibility', v == null ? 'hidden' : 'visible');
      if (v != null) { puntos[k].setAttribute('cx', X(i)); puntos[k].setAttribute('cy', Y(v)); }
    });
    tip.innerHTML = `<div class="muted" style="margin-bottom:4px">${esc(etiquetas[i])}</div>` + series.map(s => s.valores[i] == null ? '' :
      `<div class="row"><span><span class="swatch" style="background:${s.color}"></span> ${esc(s.nombre)}</span><b>${fmtY(s.valores[i])}</b></div>`).join('');
    tip.style.display = 'block';
    const izq = X(i) * rect.width / W;
    tip.style.left = (izq + 12 + tip.offsetWidth > rect.width ? Math.max(izq - tip.offsetWidth - 12, 0) : izq + 12) + 'px';
    tip.style.top = '12px';
  });
  hit.addEventListener('mouseleave', () => {
    tip.style.display = 'none'; guia.setAttribute('visibility', 'hidden');
    puntos.forEach(p => p.setAttribute('visibility', 'hidden'));
  });
}

const fMes = ym => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('es-MX', { timeZone: 'UTC', month: 'short', year: 'numeric' });
};
