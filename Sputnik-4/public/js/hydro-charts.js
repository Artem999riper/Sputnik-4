// ═══════════════════════════════════════════════════════════
// hydro-charts.js — читаемые графики гидравлического расчёта створа (без DOM — SVG-строки):
//   hydroProfileChart(r, m) — поперечный профиль: земля, УВВ всех обеспеченностей, урез (или ≈ урез по рельефу), линия размыва, участки
//   hydroCurveChart(m, key) — кривая Q=f(H), W=f(H) или V=f(H) с точками уровней 1–10 %
//   hydroChartPng(svg, w, h) — PNG (для Word), в браузере
// Крупный шрифт и сетка: рассчитаны на ширину страницы Word (~17 см) и на панель программы.
// ═══════════════════════════════════════════════════════════
(function (root) {
  'use strict';
  const F = "Arial,'Helvetica Neue',sans-serif";
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fx = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '' : (+v).toFixed(d));
  // «красивые» деления оси
  function ticks(a, b, n) {
    if (!(b > a)) { b = a + 1; }
    const raw = (b - a) / n, e = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / e, st = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * e;
    const out = []; for (let v = Math.ceil(a / st - 1e-9) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(10));
    return { list: out, step: st };
  }
  const dec = st => (st >= 1 ? 0 : st >= 0.1 ? 1 : st >= 0.01 ? 2 : 3);
  const LV = [['1%', '#dc2626'], ['2%', '#ea580c'], ['3%', '#a16207'], ['5%', '#1d4ed8'], ['10%', '#16a34a']];
  // легенда в правом верхнем углу поля графика (подписи у близких уровней иначе налезают друг на друга)
  function legend(W, P, items, left) {
    if (!items.length) return '';
    const lw = Math.max(...items.map(i => i[2].length)) * 7.6 + 46, lh = items.length * 19 + 10, x = left ? P.l + 8 : W - P.r - lw - 8, y = P.t + 8;
    return `<rect x="${x}" y="${y}" width="${lw}" height="${lh}" fill="#fff" fill-opacity=".92" stroke="#d1d5db" rx="4"/>` + items.map((it, i) => {
      const yy = y + 17 + i * 19;
      return (it[1] === 'dot' ? `<circle cx="${x + 18}" cy="${yy - 4}" r="5" fill="${it[0]}"/>` : `<line x1="${x + 8}" x2="${x + 30}" y1="${yy - 4}" y2="${yy - 4}" stroke="${it[0]}" stroke-width="2.5" stroke-dasharray="${it[1]}"/>`) +
        `<text x="${x + 38}" y="${yy}" font-size="13.5" fill="#111827">${esc(it[2])}</text>`;
    }).join('');
  }
  // каркас: рамка, сетка, подписи осей
  function frame(W, H, P, xs, ys, X, Y, xt, yt) {
    let s = `<rect width="${W}" height="${H}" fill="#fff"/>`;
    xs.list.forEach(v => { s += `<line x1="${X(v)}" x2="${X(v)}" y1="${P.t}" y2="${H - P.b}" stroke="#e5e7eb"/><text x="${X(v)}" y="${H - P.b + 20}" font-size="14" text-anchor="middle" fill="#374151">${v.toFixed(dec(xs.step))}</text>`; });
    ys.list.forEach(v => { s += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e5e7eb"/><text x="${P.l - 8}" y="${Y(v) + 5}" font-size="14" text-anchor="end" fill="#374151">${v.toFixed(dec(ys.step))}</text>`; });
    s += `<rect x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}" fill="none" stroke="#9ca3af"/>`;
    s += `<text x="${(P.l + W - P.r) / 2}" y="${H - 8}" font-size="15" text-anchor="middle" fill="#111827">${esc(xt)}</text>`;
    s += `<text x="16" y="${(P.t + H - P.b) / 2}" font-size="15" text-anchor="middle" fill="#111827" transform="rotate(-90 16 ${(P.t + H - P.b) / 2})">${esc(yt)}</text>`;
    return s;
  }
  let _cid = 0;
  function hydroProfileChart(r, m, o = {}) {
    const cid = "hcw" + (++_cid);
    const W = o.w || 1000, H = o.h || 420, P = { l: 70, r: 20, t: 34, b: 58 };
    const sec = m.section, d = (r && r.data) || {}, lv = m.levels || {}, urezOn = typeof hydroUrezOnProfile !== 'function' || hydroUrezOnProfile(d);
    const Uv = urezOn && d.Uv != null && d.Uv !== '' ? +d.Uv : null;
    // линия предельного размыва и ориентировочный урез (если уровень не задан — по ровной полосе воды в рельефе)
    let scr = null; if (!o.yr && !o.noScour && (typeof hydroScourOnProfile !== 'function' || hydroScourOnProfile(r && r.data))) try { scr = r && r.data && typeof hyScourOf === 'function' ? hyScourOf(r) : null; } catch (e) {}
    const Hr = scr && scr.ok && Number.isFinite(+scr.Hr) ? +scr.Hr : null;
    const gu = urezOn && Uv == null && o.guess !== false && typeof hydroGuessUrez === 'function' ? hydroGuessUrez(sec) : null;
    const x0 = sec[0].x, x1 = sec[sec.length - 1].x, zs = sec.map(p => p.Z).concat(Object.values(lv).map(l => l.H)).concat(Uv != null ? [Uv] : []).concat(Hr != null ? [Hr] : []).concat(o.zlo != null ? [o.zlo] : []);   // zlo — запас вниз (щелчки ниже дна)
    const zmin = Math.min(...zs), zmax = Math.max(...zs), pad = Math.max(0.2, (zmax - zmin) * 0.08);
    // o.yr = [низ, верх] — точный диапазон отметок (масштаб графика промеров), иначе — по данным
    const ys = o.yr ? ticks(o.yr[0], o.yr[1], 6) : ticks(zmin - pad, zmax + pad, 6), xs = ticks(x0, x1, 8);
    const ya = o.yr ? o.yr[0] : Math.min(ys.list[0], zmin - pad), yb = o.yr ? o.yr[1] : Math.max(ys.list[ys.list.length - 1], zmax + pad);
    const X = x => (P.l + (x - x0) / (x1 - x0 || 1) * (W - P.l - P.r)).toFixed(1), Y = z => (P.t + (yb - z) / (yb - ya || 1) * (H - P.t - P.b)).toFixed(1);
    let s = frame(W, H, P, { list: xs.list.filter(v => v >= x0 - 1e-6 && v <= x1 + 1e-6), step: xs.step }, { list: ys.list.filter(v => v >= ya && v <= yb), step: ys.step }, X, Y, 'Расстояние по створу, м', 'Отметка, мБС');
    const pts = sec.map(p => `${X(p.x)},${Y(p.Z)}`).join(' '), s0 = s.length;
    // вода при уровне 1 % — голубая заливка под уровнем над землёй
    const l1 = lv['1%'];
    if (l1) s += `<clipPath id="${cid}"><rect x="${P.l}" y="${Y(l1.H)}" width="${W - P.l - P.r}" height="${H}"/></clipPath><polygon clip-path="url(#${cid})" points="${X(x0)},${Y(l1.H)} ${pts} ${X(x1)},${Y(l1.H)}" fill="#bfdbfe" opacity=".55"/>`;
    s += `<polygon points="${X(x0)},${H - P.b} ${pts} ${X(x1)},${H - P.b}" fill="#ead9bd"/><polyline points="${pts}" fill="none" stroke="#78350f" stroke-width="2.2"/>`;
    (m.segments || []).forEach((g, i) => { if (m.segments.length > 1 || g.x0 > x0 + 1e-6 || g.x1 < x1 - 1e-6) [g.x0, g.x1].forEach(x => { if (x > x0 && x < x1) s += `<line x1="${X(x)}" x2="${X(x)}" y1="${P.t}" y2="${H - P.b}" stroke="#6b7280" stroke-dasharray="6 4"/>`; }); if (m.segments.length > 1) s += `<text x="${(+X(Math.max(g.x0, x0)) + +X(Math.min(g.x1, x1))) / 2}" y="${P.t + 16}" font-size="13" text-anchor="middle" fill="#4b5563">участок ${esc(g.name || i + 1)}</text>`; });
    const line = (z, c, dash) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(z)}" y2="${Y(z)}" stroke="${c}" stroke-width="2" stroke-dasharray="${dash}"/>`;
    const leg = [];
    LV.forEach(([p, c]) => { if (lv[p]) { s += line(lv[p].H, c, '10 5'); leg.push([c, '10 5', `УВВ ${p}: ${fx(lv[p].H)} мБС`]); } });
    if (Uv != null) {
      s += line(Uv, '#0891b2', '3 3'); leg.push(['#0891b2', '3 3', `Уровень в день съёмки (урез): ${fx(Uv)} мБС`]);
      // урезы — где уровень пересекает землю (ближайшие к руслу с каждой стороны)
      let im = 0; sec.forEach((p, i) => { if (p.Z < sec[im].Z) im = i; });
      const cr = dir => { for (let i = im; i + dir >= 0 && i + dir < sec.length; i += dir) { const a = sec[i], b = sec[i + dir]; if ((a.Z - Uv) * (b.Z - Uv) <= 0 && a.Z !== b.Z) return a.x + (b.x - a.x) * (Uv - a.Z) / (b.Z - a.Z); } return null; };
      [[cr(-1), 'урез'], [cr(1), 'урез']].forEach(([x]) => { if (x != null) s += `<circle cx="${X(x)}" cy="${Y(Uv)}" r="5" fill="#0891b2" stroke="#fff" stroke-width="2"/><text x="${X(x)}" y="${+Y(Uv) + 20}" font-size="12" font-weight="bold" text-anchor="middle" fill="#0e7490" stroke="#fff" stroke-width="3" paint-order="stroke">урез</text>`; });
    }
    if (gu) {   // ≈ урез: пунктир по ширине воды и отметки урезов
      s += `<line x1="${X(gu.xl)}" x2="${X(gu.xr)}" y1="${Y(gu.Uv)}" y2="${Y(gu.Uv)}" stroke="#0891b2" stroke-width="2" stroke-dasharray="2 4"/>`;
      [gu.xl, gu.xr].forEach(x => { s += `<circle cx="${X(x)}" cy="${Y(gu.Uv)}" r="5" fill="#fff" stroke="#0891b2" stroke-width="2"/>`; });
      [gu.xl, gu.xr].forEach(x => { s += `<text x="${X(x)}" y="${+Y(gu.Uv) + 20}" font-size="12" font-weight="bold" text-anchor="middle" fill="#0e7490" stroke="#fff" stroke-width="3" paint-order="stroke">≈ урез</text>`; });
      leg.push(['#0891b2', '2 4', `≈ урез ${gu.how === 'toe' ? 'по подошве берегов' : 'по ровной полосе воды'} (уровень не задан): ${fx(gu.Uv)} мБС`]);
    }
    if (Hr != null) {   // линия размыва — по ширине воды при наибольшем уровне
      const top = lv['1%'] ? lv['1%'].H : Uv != null ? Uv : null; let xa = x0, xb = x1;
      if (top != null) { const xs = []; sec.forEach((p, i) => { if (i && (sec[i - 1].Z - top) * (p.Z - top) <= 0 && sec[i - 1].Z !== p.Z) xs.push(sec[i - 1].x + (p.x - sec[i - 1].x) * (top - sec[i - 1].Z) / (p.Z - sec[i - 1].Z)); }); if (xs.length >= 2) { xa = Math.min(...xs); xb = Math.max(...xs); } }
      s += `<line x1="${X(xa)}" x2="${X(xb)}" y1="${Y(Hr)}" y2="${Y(Hr)}" stroke="#9f1239" stroke-width="2.2" stroke-dasharray="12 4 3 4"/>`;
      leg.push(['#9f1239', '12 4 3 4', `Линия предельного размыва Нр: ${fx(Hr)} мБС`]);
      // стрелка от дна (самая низкая точка в пределах воды) до линии размыва и подпись глубины
      const wetPts = sec.filter(p => p.x >= xa - 1e-6 && p.x <= xb + 1e-6), WP = wetPts.length ? wetPts : sec, zm = Math.min(...WP.map(p => p.Z)), xc = (xa + xb) / 2, pb = WP.filter(p => p.Z <= zm + 0.05).reduce((a, p) => (Math.abs(p.x - xc) < Math.abs(a.x - xc) ? p : a));   // самое низкое; при ровном дне — ближе к середине
      if (pb.Z > Hr) {
        const ax = X(pb.x), y1 = +Y(pb.Z), y2 = +Y(Hr);
        s += `<line x1="${ax}" x2="${ax}" y1="${y1}" y2="${y2 - 1}" stroke="#9f1239" stroke-width="2"/><path d="M ${ax - 5} ${y2 - 9} L ${ax} ${y2} L ${+ax + 5} ${y2 - 9} Z" fill="#9f1239"/>`;
        s += `<text x="${+ax + 8}" y="${(y1 + y2) / 2 + 5}" font-size="14" font-weight="bold" fill="#9f1239" stroke="#fff" stroke-width="3" paint-order="stroke">размыв ${fx(pb.Z - Hr)} м</text>`;
      }
    }
    if (o.yr) s = s.slice(0, s0) + `<clipPath id="${cid}p"><rect x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}"/></clipPath><g clip-path="url(#${cid}p)">${s.slice(s0)}</g>`;   // при масштабе — не вылезать за рамку
    s += legend(W, P, leg, sec[0].Z < sec[sec.length - 1].Z);
    s += `<text x="${P.l}" y="20" font-size="16" font-weight="bold" fill="#111827">Поперечный профиль створа${r && r.name ? ' — ' + esc(r.name) : ''}</text>`;
    s += `<text x="${P.l + 4}" y="${H - P.b - 8}" font-size="13" fill="#78350f">левый берег</text><text x="${W - P.r - 4}" y="${H - P.b - 8}" font-size="13" fill="#78350f" text-anchor="end">правый берег</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${F}" data-k="profile" data-w="${W}" data-h="${H}" data-pl="${P.l}" data-pr="${P.r}" data-pt="${P.t}" data-pb="${P.b}" data-x0="${x0}" data-x1="${x1}" data-ya="${ya}" data-yb="${yb}">${s}</svg>`;
  }
  const CUR = { Q: ['Кривая расходов Q = f(H)', 'Расход Q, м³/с', '#dc2626'], W: ['Площадь сечения W = f(H)', 'Площадь W, м²', '#16a34a'], V: ['Средняя скорость V = f(H)', 'Скорость V, м/с', '#1d4ed8'] };
  function hydroCurveChart(m, key, o = {}) {
    const W = o.w || 1000, H = o.h || 420, P = { l: 70, r: 24, t: 34, b: 58 }, [title, xt, col] = CUR[key];
    const C = (m.chart || m.curve || []).filter(c => Number.isFinite(c[key]));
    if (C.length < 2) return '';
    const vmax = Math.max(...C.map(c => c[key])) * 1.05 || 1, h0 = C[0].H, h1 = C[C.length - 1].H;
    const xs = ticks(0, vmax, 8), ys = ticks(h0, h1, 6);
    const xb = Math.max(vmax, xs.list[xs.list.length - 1]), X = v => (P.l + v / xb * (W - P.l - P.r)).toFixed(1), Y = h => (P.t + (h1 - h) / (h1 - h0 || 1) * (H - P.t - P.b)).toFixed(1);
    let s = frame(W, H, P, xs, { list: ys.list.filter(v => v >= h0 - 1e-9 && v <= h1 + 1e-9), step: ys.step }, X, Y, xt, 'Уровень H, мБС');
    s += `<polyline points="${C.map(c => `${X(c[key])},${Y(c.H)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2.5"/>`;
    C.forEach(c => { s += `<circle cx="${X(c[key])}" cy="${Y(c.H)}" r="3.5" fill="#fff" stroke="${col}" stroke-width="1.8"/>`; });
    const lv = m.levels || {}, PC = { '1%': '#dc2626', '2%': '#ea580c', '3%': '#a16207', '5%': '#1d4ed8', '10%': '#16a34a' }, U = { Q: 'м³/с', W: 'м²', V: 'м/с' }[key], leg = [];
    ['1%', '2%', '3%', '5%', '10%'].forEach(p => {
      const l = lv[p]; if (!l || !Number.isFinite(l[key])) return;
      const x = X(l[key]), y = Y(l.H);
      s += `<line x1="${P.l}" x2="${x}" y1="${y}" y2="${y}" stroke="${PC[p]}" stroke-opacity=".5" stroke-dasharray="4 3"/><line x1="${x}" x2="${x}" y1="${y}" y2="${H - P.b}" stroke="${PC[p]}" stroke-opacity=".5" stroke-dasharray="4 3"/><circle cx="${x}" cy="${y}" r="5.5" fill="${PC[p]}" stroke="#fff" stroke-width="1.5"/>`;
      leg.push([PC[p], 'dot', `${p}: ${key} = ${fx(l[key])} ${U}, H = ${fx(l.H)}`]);
    });
    s += legend(W, P, leg, key !== 'Q' && key !== 'W' ? false : true);
    s += `<text x="${P.l}" y="20" font-size="16" font-weight="bold" fill="#111827">${esc(title)}</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${F}" data-k="curve" data-key="${key}" data-w="${W}" data-h="${H}" data-pl="${P.l}" data-pr="${P.r}" data-pt="${P.t}" data-pb="${P.b}" data-xb="${xb}" data-h0="${h0}" data-h1="${h1}">${s}</svg>`;
  }
  function hydroChartPng(svg, w, h, k = 2) {
    return new Promise((ok, no) => {
      const im = new Image();
      im.onload = () => { const cv = document.createElement('canvas'); cv.width = w * k; cv.height = h * k; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/png')); };
      im.onerror = () => no(new Error('Не удалось нарисовать график'));
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }
  const api = { hydroProfileChart, hydroCurveChart, hydroChartPng };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
