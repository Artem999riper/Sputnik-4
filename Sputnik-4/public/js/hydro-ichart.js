// ═══ Гидрология: интерактивный график поперечника ═══
// Общий для окон «Профиль», «Промеры», «Уровень по урезам»: колёсико — масштаб у курсора,
// перетаскивание фона — сдвиг, перетаскивание точки — правка (если окно это умеет), кнопки вида.
// cfg = { box: id контейнера, st: {} — вид переживает перерисовки (новый объект — вид заново),
//   data() → { sec:[{x,Z}], Uv, extra:[отметки, которые должны войти во «весь» вид], key — смена ключа сбрасывает вид },
//   start: 'chan' | 'full', chan(full) → вид «русло», xMargin — доля ширины, на которую можно уйти за края (добавлять точки),
//   draw(h) — свои значки (в h.g — внутри рамки), hover(q, h) → {text, x?, z?, cursor?} | null,
//   click(q, h), ctx(q, h), grab(q, h) → { move(q), end(moved) } | null — перетаскивание точки,
//   tip — подсказка справа на панели кнопок, axis — наведение и щелчок и по полосе оси расстояний под графиком;
//   hover может вернуть vline: true — вертикальная линия через весь график, cursor: true — подпись у курсора }
// q = { x, z — данные; sx, sy — координаты в svg }
function _hyIViews(d, cfg) {
  const sec = d.sec || [], zs = sec.map(p => p.Z).concat(d.Uv != null ? [d.Uv] : []).concat(d.extra || []).filter(Number.isFinite);
  let fa = 0, fb = 100; if (sec.length >= 2) { fa = sec[0].x; fb = sec[sec.length - 1].x; } else if (sec.length === 1) { fa = sec[0].x - 50; fb = sec[0].x + 50; }
  if (fb - fa < 2) fb = fa + 2;
  let lo = zs.length ? Math.min(...zs) : 0, hi = zs.length ? Math.max(...zs) : 10; if (hi - lo < 1) { lo -= 0.5; hi += 0.5; }
  const pz = Math.max(0.3, (hi - lo) * 0.08), full = { a: fa, b: fb, zlo: lo - pz, zhi: hi + pz };
  return { full, chan: cfg.chan ? cfg.chan(full) : full };
}
// пределы вида: весь поперечник (± xMargin), по высоте — запас на высоту «всего» вида
function _hyIClamp(v, full, xm) {
  const m = (full.b - full.a) * (xm || 0), A = full.a - m, B = full.b + m, w = v.b - v.a;
  if (w > B - A) { v.a = A; v.b = B; } else { if (v.a < A) { v.a = A; v.b = A + w; } if (v.b > B) { v.b = B; v.a = B - w; } }
  const h = v.zhi - v.zlo, mg = full.zhi - full.zlo;
  if (v.zlo < full.zlo - mg) { v.zlo = full.zlo - mg; v.zhi = v.zlo + h; }
  if (v.zhi > full.zhi + mg) { v.zhi = full.zhi + mg; v.zlo = v.zhi - h; }
}
// масштаб k вокруг точки (cx, cz); не мельче 2 м × 0,1 м
function _hyIZoom(v, cx, cz, k, full, xm) {
  const fw = (full.b - full.a) * (1 + 2 * (xm || 0)), fh = full.zhi - full.zlo;
  const w = Math.min(fw, Math.max(2, (v.b - v.a) * k)), h = Math.min(fh * 3, Math.max(0.1, (v.zhi - v.zlo) * k));
  const fx = (cx - v.a) / (v.b - v.a || 1), fz = (cz - v.zlo) / (v.zhi - v.zlo || 1);
  v.a = cx - fx * w; v.b = v.a + w; v.zlo = cz - fz * h; v.zhi = v.zlo + h;
  _hyIClamp(v, full, xm);
}
function hyIView(id, kind, k) {
  const box = document.getElementById(id), cfg = box && box._hyI; if (!cfg) return;
  const V = _hyIViews(cfg.data(), cfg), v = cfg.st.v;
  if (kind === 'chan' || kind === 'full') cfg.st.v = Object.assign({}, V[kind]);
  else if (kind === 'zoom' && v) _hyIZoom(v, (v.a + v.b) / 2, (v.zlo + v.zhi) / 2, k, V.full, cfg.xMargin);
  hyIChart(cfg);
}
function hyIChart(cfg) {
  const box = document.getElementById(cfg.box); if (!box) return;
  box._hyI = cfg;
  const d = cfg.data(), sec = d.sec || [], Uv = d.Uv != null && Number.isFinite(+d.Uv) ? +d.Uv : null, st = cfg.st;
  const V = _hyIViews(d, cfg);
  if (!st.v || st.key !== d.key) { st.v = Object.assign({}, V[cfg.start || 'chan']); st.key = d.key; }
  const v = st.v, a = v.a, b = v.b;
  let crop;
  if (sec.length >= 2) {
    const zAt = q => { if (q <= sec[0].x) return sec[0].Z; for (let i = 1; i < sec.length; i++) if (q <= sec[i].x) { const u = sec[i - 1], w = sec[i]; return u.Z + (w.Z - u.Z) * (q - u.x) / (w.x - u.x || 1); } return sec[sec.length - 1].Z; };
    const ia = Math.max(a, sec[0].x), ib = Math.min(b, sec[sec.length - 1].x);
    crop = ib > ia ? [{ x: ia, Z: zAt(ia) }].concat(sec.filter(p => p.x > ia && p.x < ib)).concat([{ x: ib, Z: zAt(ib) }]) : [];
    // за краями поперечника — без земли (ось расстояний — по виду)
    if (crop.length && (ia > a || ib < b)) crop = [{ x: a, Z: v.zlo - 1e4 }].concat(ia > a ? [{ x: ia - 1e-6, Z: v.zlo - 1e4 }] : []).concat(crop).concat(ib < b ? [{ x: ib + 1e-6, Z: v.zlo - 1e4 }] : []).concat([{ x: b, Z: v.zlo - 1e4 }]);
  }
  if (!crop || crop.length < 2) crop = [{ x: a, Z: v.zlo - 1e4 }, { x: b, Z: v.zlo - 1e4 }];
  const id = cfg.box;
  box.innerHTML = `<div class="hy-snd-tb"><button class="btn bs bxs" onclick="hyIView('${id}','zoom',0.8)" title="Приблизить">＋</button><button class="btn bs bxs" onclick="hyIView('${id}','zoom',1.25)" title="Отдалить">－</button>${cfg.chan ? `<button class="btn bs bxs" onclick="hyIView('${id}','chan')">⤢ Всё русло</button>` : ''}<button class="btn bs bxs" onclick="hyIView('${id}','full')">⤢ Весь поперечник</button><span class="hyn-note">${cfg.tip || 'колёсико — масштаб · перетащите — сдвиг'}</span></div>`
    + hydroProfileChart({ data: { Uv } }, { section: crop, levels: d.levels || {}, segments: [] }, { w: cfg.w || 900, h: cfg.h || 360, yr: [v.zlo, v.zhi] });
  const svg = box.querySelector('svg'); svg.removeAttribute('width'); svg.removeAttribute('height'); svg.style.width = '100%'; svg.style.height = 'auto'; svg.style.cursor = 'crosshair';
  const D = svg.dataset, W = +D.w, H = +D.h, pl = +D.pl, pr = +D.pr, pt = +D.pt, pb = +D.pb, x0 = +D.x0, x1 = +D.x1, ya = +D.ya, yb = +D.yb, NS = 'http://www.w3.org/2000/svg';
  const X = q => pl + (q - x0) / (x1 - x0 || 1) * (W - pl - pr), Y = z => pt + (yb - z) / (yb - ya || 1) * (H - pt - pb);
  const toData = ev => { const bb = svg.getBoundingClientRect(), sx = (ev.clientX - bb.left) / bb.width * W, sy = (ev.clientY - bb.top) / bb.height * H; return { sx, sy, x: x0 + (sx - pl) / (W - pl - pr) * (x1 - x0), z: yb - (sy - pt) / (H - pt - pb) * (yb - ya) }; };
  const inPlot = q => q.sx >= pl && q.sx <= W - pr && q.sy >= pt && q.sy <= H - pb;
  const inPick = q => cfg.axis ? q.sx >= pl && q.sx <= W - pr && q.sy >= pt && q.sy <= H : inPlot(q);
  const mk = (t, at, par) => { const e = document.createElementNS(NS, t); Object.entries(at).forEach(([k, val]) => e.setAttribute(k, val)); (par || svg).appendChild(e); return e; };
  const cp = mk('clipPath', { id: id + '-cp' }); mk('rect', { x: pl, y: pt, width: W - pl - pr, height: H - pt - pb }, cp);
  const g = mk('g', { 'clip-path': `url(#${id}-cp)` });
  const h = { X, Y, W, H, pl, pr, pt, pb, svg, g, mk, inPlot, Uv, sec };
  if (cfg.draw) cfg.draw(h);
  const vl = mk('line', { y1: pt, y2: H - pb + 6, stroke: '#f59e0b', 'stroke-width': 1.5, 'stroke-dasharray': '5 3', visibility: 'hidden' });
  const ghost = mk('circle', { r: 6, fill: 'none', stroke: '#f59e0b', 'stroke-width': 2, visibility: 'hidden' }), gl = mk('text', { 'font-size': 13, 'font-weight': 'bold', fill: '#92400e', stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke', visibility: 'hidden' });
  const hide = () => { ghost.setAttribute('visibility', 'hidden'); gl.setAttribute('visibility', 'hidden'); vl.setAttribute('visibility', 'hidden'); svg.style.cursor = 'crosshair'; };
  svg.addEventListener('mousemove', ev => {
    if (st.drag) return; const q = toData(ev); if (!inPick(q)) { hide(); return; }
    const o = cfg.hover ? cfg.hover(q, h) : null; if (!o) { hide(); return; }
    const gx = X(o.x != null ? o.x : q.x), gy = Y(o.z != null ? o.z : q.z), ly = o.atCursor ? q.sy : gy;
    ghost.setAttribute('cx', gx); ghost.setAttribute('cy', gy); gl.setAttribute('x', Math.max(pl + 4, Math.min(gx + 12, W - pr - 7.6 * o.text.length))); gl.setAttribute('y', ly < pt + 24 ? ly + 22 : ly - 9); gl.textContent = o.text;
    if (o.vline) { vl.setAttribute('x1', gx); vl.setAttribute('x2', gx); vl.setAttribute('visibility', 'visible'); } else vl.setAttribute('visibility', 'hidden');
    ghost.setAttribute('visibility', o.noDot ? 'hidden' : 'visible'); gl.setAttribute('visibility', 'visible'); svg.style.cursor = typeof o.cursor === 'string' ? o.cursor : 'crosshair';
  });
  svg.addEventListener('mouseleave', hide);
  svg.addEventListener('wheel', ev => {
    ev.preventDefault(); const q = toData(ev);
    _hyIZoom(st.v, Math.min(Math.max(q.x, v.a), v.b), Math.min(Math.max(q.z, v.zlo), v.zhi), ev.deltaY > 0 ? 1.25 : 0.8, V.full, cfg.xMargin);
    hyIChart(cfg);
  }, { passive: false });
  // ЛКМ: по точке — перетащить точку (если окно умеет), по фону — сдвиг; меньше 5 px — это щелчок
  svg.addEventListener('mousedown', ev => {
    if (ev.button !== 0) return;
    const q = toData(ev), bb = svg.getBoundingClientRect(), kx = (v.b - v.a) / ((W - pl - pr) / W * bb.width), kz = (v.zhi - v.zlo) / ((H - pt - pb) / H * bb.height);
    const grab = inPlot(q) && cfg.grab ? cfg.grab(q, h) : null, s0 = { cx: ev.clientX, cy: ev.clientY, v: Object.assign({}, v) };
    let moved = false, raf = 0;
    if (grab) ev.preventDefault();
    const mv = e => {
      const dx = e.clientX - s0.cx, dy = e.clientY - s0.cy;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = st.drag = true; hide();
      if (grab) grab.move({ x: q.x + dx * kx, z: q.z - dy * kz });
      else { const n = st.v; n.a = s0.v.a - dx * kx; n.b = s0.v.b - dx * kx; n.zlo = s0.v.zlo + dy * kz; n.zhi = s0.v.zhi + dy * kz; _hyIClamp(n, V.full, cfg.xMargin); }
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; hyIChart(cfg); const n = document.querySelector(`#${id} svg`); if (n) n.style.cursor = grab ? 'ns-resize' : 'grabbing'; });
    };
    const up = () => {
      window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up);
      st.drag = false;
      if (moved || grab) { st.noClick = true; setTimeout(() => { st.noClick = false; }, 0); }
      if (grab && grab.end) grab.end(moved);
      if (moved) { if (raf) { cancelAnimationFrame(raf); raf = 0; } hyIChart(cfg); }
    };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  });
  svg.addEventListener('click', ev => { if (st.noClick || !cfg.click) return; const q = toData(ev); if (inPick(q)) cfg.click(q, h); });
  svg.addEventListener('contextmenu', ev => { ev.preventDefault(); if (!cfg.ctx) return; const q = toData(ev); if (inPlot(q)) cfg.ctx(q, h); });
}
// ближайшая к курсору точка из списка (в пикселях svg), не дальше r
function hyINear(pts, q, h, r = 12, zOf = p => p.Z) {
  let bi = -1, bd = r;
  pts.forEach((p, i) => { const dd = Math.hypot(h.X(p.x) - q.sx, h.Y(zOf(p)) - q.sy); if (dd <= bd) { bd = dd; bi = i; } });
  return bi;
}
