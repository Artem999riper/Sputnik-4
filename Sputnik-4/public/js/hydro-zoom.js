// ═══════════════════════════════════════════════════════════
// hydro-zoom.js — увеличение графиков гидрологии: щелчок по профилю или кривой → крупный график
// поверх всего (в т.ч. поверх окон «таблицей» / «промеры»); под курсором — расстояние и отметка
// земли (для профиля) или значение по кривой (Q, W, V при уровне H). Шкалы — из data-* у <svg>
// (hydroProfileChart / hydroCurveChart в hydro-charts.js).
// ═══════════════════════════════════════════════════════════
// что показывать: { r, m, kind: 'profile' | 'Q' | 'W' | 'V' }
let _hyZ = null;
function hyZoomSet(r, m) { _hyZ = { r, m }; }
function hyZoom(kind) {
  let z = null;
  if (kind === 'prev') z = _hyZ;   // рисунок в окне «таблицей» / «промеры»
  else {                             // открытый водоток
    const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
    const h = hyHydOf(r), sec = hySectionOf(r.data || {}); if (sec.length < 2) return;
    z = { r, m: h && h.ok ? h : { section: sec, levels: {}, segments: [] } };
  }
  if (!z || !z.m || !(z.m.section || []).length) return;
  const k = kind === 'prev' ? 'profile' : (kind || 'profile');
  if (k !== 'profile' && !(z.m.chart || z.m.curve)) return;
  const svg = k === 'profile' ? hydroProfileChart(z.r, z.m, { w: 1200, h: 520 }) : hydroCurveChart(z.m, k, { w: 1200, h: 520 });
  document.querySelectorAll('.hy-zoom').forEach(e => e.remove());
  const ov = document.createElement('div'); ov.className = 'hy-zoom';
  ov.innerHTML = `<div class="hy-zoom-box"><div class="hy-zoom-h"><span>🔍 Наведите мышь на график — ${k === 'profile' ? 'расстояние и отметка в этом месте' : 'значение по кривой'}</span><button class="btn bs bsm" onclick="this.closest('.hy-zoom').remove()">✕ Закрыть</button></div>
    <div class="hy-zoom-c">${svg}</div><div class="hy-zoom-info" id="hy-zoom-info">&nbsp;</div></div>`;
  ov.addEventListener('mousedown', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
  const s = ov.querySelector('svg'); s.removeAttribute('width'); s.removeAttribute('height'); s.style.width = '100%'; s.style.height = 'auto';
  _hyZoomBind(s, z, k);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const z = document.querySelector('.hy-zoom'); if (z) { e.stopPropagation(); z.remove(); } } }, true);
function _hyZoomBind(svg, z, k) {
  const D = svg.dataset, W = +D.w, H = +D.h, pl = +D.pl, pr = +D.pr, pt = +D.pt, pb = +D.pb, NS = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(NS, 'g'); g.style.pointerEvents = 'none'; svg.appendChild(g);
  const info = document.getElementById('hy-zoom-info');
  const el = (t, a) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([q, v]) => e.setAttribute(q, v)); g.appendChild(e); return e; };
  const vline = el('line', { stroke: '#0f172a', 'stroke-width': 1, 'stroke-dasharray': '4 3', y1: pt, y2: H - pb, visibility: 'hidden' });
  const hline = el('line', { stroke: '#0f172a', 'stroke-width': 1, 'stroke-dasharray': '4 3', x1: pl, x2: W - pr, visibility: 'hidden' });
  const dot = el('circle', { r: 6, fill: '#f59e0b', stroke: '#fff', 'stroke-width': 2, visibility: 'hidden' });
  const lab = el('text', { 'font-size': 15, 'font-weight': 'bold', fill: '#0f172a', stroke: '#fff', 'stroke-width': 4, 'paint-order': 'stroke', visibility: 'hidden' });
  const toSvg = ev => { const b = svg.getBoundingClientRect(); return [(ev.clientX - b.left) / b.width * W, (ev.clientY - b.top) / b.height * H]; };
  const show = (x, y, text, tip) => {
    [vline, hline, dot, lab].forEach(e => e.setAttribute('visibility', 'visible'));
    vline.setAttribute('x1', x); vline.setAttribute('x2', x); hline.setAttribute('y1', y); hline.setAttribute('y2', y);
    dot.setAttribute('cx', x); dot.setAttribute('cy', y);
    lab.textContent = text; lab.setAttribute('x', x + (x > W * 0.7 ? -12 : 12)); lab.setAttribute('y', y - 12); lab.setAttribute('text-anchor', x > W * 0.7 ? 'end' : 'start');
    if (info) info.innerHTML = tip;
  };
  const hide = () => [vline, hline, dot, lab].forEach(e => e.setAttribute('visibility', 'hidden'));
  if (k === 'profile') {
    const sec = z.m.section, x0 = +D.x0, x1 = +D.x1, ya = +D.ya, yb = +D.yb, lv = z.m.levels || {};
    const X = x => pl + (x - x0) / (x1 - x0 || 1) * (W - pl - pr), Y = v => pt + (yb - v) / (yb - ya || 1) * (H - pt - pb);
    const zAt = x => { for (let i = 1; i < sec.length; i++) if (x <= sec[i].x) { const a = sec[i - 1], b = sec[i]; return a.Z + (b.Z - a.Z) * (x - a.x) / (b.x - a.x || 1); } return sec[sec.length - 1].Z; };
    svg.addEventListener('mousemove', ev => {
      const [sx] = toSvg(ev); if (sx < pl || sx > W - pr) { hide(); return; }
      let x = x0 + (sx - pl) / (W - pl - pr) * (x1 - x0), Zg = zAt(x), exact = false;
      // рядом с точкой поперечника — её точные значения
      const near = sec.reduce((b, p) => (Math.abs(X(p.x) - sx) < Math.abs(X(b.x) - sx) ? p : b), sec[0]);
      if (Math.abs(X(near.x) - sx) <= 7) { x = near.x; Zg = near.Z; exact = true; }
      const pk = `ПК${Math.floor(x / 100)}+${(x % 100).toFixed(2)}`;
      const deep = ['1%', '5%', '10%'].filter(p => lv[p] && lv[p].H > Zg).map(p => `глубина при ${p}: <b>${(lv[p].H - Zg).toFixed(2)} м</b>`).join(' · ');
      show(X(x), Y(Zg), `${x.toFixed(1)} м · ${Zg.toFixed(2)} мБС`, `${exact ? '📍 <b>точка поперечника</b> · ' : ''}расстояние <b>${x.toFixed(2)} м</b> (${pk}) · отметка земли <b>${Zg.toFixed(2)} мБС</b>${deep ? ' · ' + deep : ''}`);
    });
  } else {
    const C = (z.m.chart || z.m.curve || []).filter(c => Number.isFinite(c[k])), xb = +D.xb, h0 = +D.h0, h1 = +D.h1, U = { Q: 'м³/с', W: 'м²', V: 'м/с' }[k];
    const X = v => pl + v / xb * (W - pl - pr), Y = h => pt + (h1 - h) / (h1 - h0 || 1) * (H - pt - pb);
    svg.addEventListener('mousemove', ev => {
      const [, sy] = toSvg(ev); if (sy < pt || sy > H - pb) { hide(); return; }
      const h = h1 - (sy - pt) / (H - pt - pb) * (h1 - h0);
      let i = C.findIndex(c => c.H >= h); if (i <= 0) i = 1; if (i >= C.length) i = C.length - 1;
      const a = C[i - 1], b = C[i], t = (h - a.H) / (b.H - a.H || 1), v = a[k] + (b[k] - a[k]) * Math.max(0, Math.min(1, t));
      show(X(v), Y(h), `H ${h.toFixed(2)} · ${k} ${v.toFixed(2)}`, `уровень <b>${h.toFixed(2)} мБС</b> → ${k === 'Q' ? 'расход' : k === 'W' ? 'площадь сечения' : 'скорость'} <b>${v.toFixed(2)} ${U}</b>`);
    });
  }
  svg.addEventListener('mouseleave', hide);
}
