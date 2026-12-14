// ═══════════════════════════════════════════════════════════
// hydro-sheet.js — лист «Профиль морфометрического створа» (Приложение Ж), как в отчёте ИГМИ:
// профиль створа с таблицей «Отметка земли / Расстояние» и масштабами, кривые Q=f(H), W=f(H), Vср=f(H)
// с уровнями 1–10 %, таблицы «Данные по участкам», «Топографические данные по профилю»,
// «Данные по общему расходу», «Данные по участку 1».
// Лист — набор примитивов в миллиметрах (A4, 210×297, y вниз) → SVG (просмотр, PDF, PNG для Word) и DXF.
// ═══════════════════════════════════════════════════════════
const HS_FONT = "'GOST type A','ISOCPEUR','Arial Narrow',Arial,sans-serif";
const HS_COL = { k: '#000000', r: '#e3262b', g: '#16a34a', b: '#1d4ed8', gray: '#8a8a8a', cy: '#0891b2' };
const HS_KIND_ACC = { 'водоток': 'водоток', 'река': 'реку', 'протока': 'протоку', 'ручей': 'ручей', 'ложбина': 'ложбину', 'озеро': 'озеро', 'овраг': 'овраг' };
const hsF = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '' : (+v).toFixed(d));
const HS_DEN_H = [100, 200, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000], HS_DEN_V = [10, 20, 50, 100, 200, 500, 1000, 2000];
// ширина надписи на листе (мм) с запасом под шрифты AutoCAD (txt/ГОСТ шире браузерных)
const hsTW = (str, h) => String(str).length * h * 0.68;
// ординаты для подписей под профилем: не ближе gap мм; края, дно и урезы — обязательно
function hsPickOrd(xs, must, gap) {
  const keep = [], M = new Set(must);
  const nextMust = i => { for (let j = i + 1; j < xs.length; j++) if (M.has(j)) return xs[j]; return Infinity; };
  for (let i = 0; i < xs.length; i++) {
    const last = keep.length ? xs[keep[keep.length - 1]] : -Infinity;
    if (M.has(i)) { while (keep.length && !M.has(keep[keep.length - 1]) && xs[i] - xs[keep[keep.length - 1]] < gap) keep.pop(); keep.push(i); continue; }
    if (xs[i] - last >= gap && nextMust(i) - xs[i] >= gap) keep.push(i);
  }
  return keep;
}
const hsNice = v => { if (!(v > 0)) return 1; const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };

function hydroSheetBuild(r, m) {
  const P = [], L = (x1, y1, x2, y2, c = 'k', w = 0.18, dash) => P.push({ t: 'line', x1, y1, x2, y2, c, w, dash });
  const T = (x, y, s, h = 2, o = {}) => P.push(Object.assign({ t: 'text', x, y, s: String(s), h, c: 'k', a: 'start', rot: 0, it: true }, o));
  const PL = (pts, c = 'k', w = 0.25) => P.push({ t: 'pl', pts, c, w });
  const CI = (x, y, rr, c) => P.push({ t: 'circ', x, y, r: rr, c });
  const d = r.data || {}, sec = m.section, segs = m.segments;
  // ── заголовок ──
  T(105, 20, `Профиль морфометрического створа через ${HS_KIND_ACC[r.kind] || 'водоток'} (створ–${r.num || '—'})`, 4.2, { a: 'middle' });
  // ── профиль: масштабы по стандартному ряду ──
  const X0 = 50, X1 = 180, YB = 96, YT = 42;
  const xmin = sec[0].x, xmax = sec[sec.length - 1].x, D = Math.max(1, xmax - xmin);
  // масштабы: заданные пользователем (data.sheet.h / .v) или наибольшие, при которых профиль помещается
  // расчётные уровни на профиль: УВВ по обеспеченностям, уровень на дату съёмки (урез), линия предельного размыва
  const marks = [];
  Object.entries(m.levels || {}).forEach(([p, l]) => { if (l && Number.isFinite(+l.H)) marks.push({ z: +l.H, lab: `УВВ ${p} = ${hsF(l.H)}`, c: 'b', dash: [2.2, 1] }); });
  const UvS = d.Uv != null && d.Uv !== '' && Number.isFinite(+d.Uv) ? +d.Uv : null;
  if (UvS != null && (typeof hydroUrezOnProfile !== 'function' || hydroUrezOnProfile(d))) marks.push({ z: UvS, lab: `УВ (урез) = ${hsF(UvS)}`, c: 'cy', dash: [0.8, 0.8] });
  let scr = null; if (typeof hydroScourOnProfile !== 'function' || hydroScourOnProfile(d)) try { scr = typeof hyScourOf === 'function' ? hyScourOf(r) : null; } catch (e) {}
  if (scr && scr.ok && Number.isFinite(+scr.Hr)) marks.push({ z: +scr.Hr, lab: `Линия размыва Нр = ${hsF(scr.Hr)}`, c: 'r', dash: [3, 1, 0.6, 1], scour: true });
  const so = d.sheet || {}, zmin = Math.min(...sec.map(p => p.Z), ...marks.map(k => k.z)), zmax = Math.max(...sec.map(p => p.Z), ...marks.map(k => k.z));
  const fitH = HS_DEN_H.find(dn => D * 1000 / dn <= X1 - X0) || 100000, fitV = HS_DEN_V.find(dn => (zmax - zmin) * 1000 / dn <= (YB - YT) - 10) || 2000;
  const denH = +so.h > 0 ? +so.h : fitH, denV = +so.v > 0 ? +so.v : fitV;
  const kx = 1000 / denH;
  const warn = [];
  if (D * 1000 / denH > 200 - X0) warn.push(`по горизонтали 1:${denH} профиль длиной ${Math.round(D * 1000 / denH)} мм не помещается на лист A4 — в DXF он выйдет за рамку, для PDF/PNG возьмите 1:${fitH} или мельче`);
  if ((zmax - zmin) * 1000 / denV > (YB - YT) + 30) warn.push(`по вертикали 1:${denV} перепад ${Math.round((zmax - zmin) * 1000 / denV)} мм — профиль наедет на заголовок; подходит 1:${fitV} или мельче`);
  const ky = 1000 / denV, datum = zmin - 8 / ky;
  const px = x => X0 + (x - xmin) * kx, py = z => YB - (z - datum) * ky;
  PL(sec.map(p => [px(p.x), py(p.Z)]), 'k', 0.3);
  // уровни: линия по ширине воды (между пересечениями с землёй), подпись справа — без наложений
  const LD = (x1, y, x2, c, pat) => { let x = x1, k = 0; while (x < x2 - 1e-6) { const len = pat[k % pat.length]; if (k % 2 === 0) L(x, y, Math.min(x2, x + len), y, c, 0.2); x += len; k++; } };
  const wet = z => { const xs = []; sec.forEach((p, i) => { if (i && (sec[i - 1].Z - z) * (p.Z - z) <= 0 && sec[i - 1].Z !== p.Z) xs.push(sec[i - 1].x + (p.x - sec[i - 1].x) * (z - sec[i - 1].Z) / (p.Z - sec[i - 1].Z)); }); return xs.length >= 2 ? [Math.min(...xs), Math.max(...xs)] : [xmin, xmax]; };
  const labY = []; let wetMax = null;
  marks.filter(k => !k.scour).forEach(k => { const w = wet(k.z); if (!wetMax || w[1] - w[0] > wetMax[1] - wetMax[0]) wetMax = w; });
  // размыв: стрелка от дна (в пределах воды) до линии Нр и подпись глубины размыва
  const mScr = marks.find(k => k.scour);
  if (mScr && wetMax) {
    const wp0 = sec.filter(p => p.x >= wetMax[0] - 1e-6 && p.x <= wetMax[1] + 1e-6), wp = wp0.length ? wp0 : sec, zm = Math.min(...wp.map(p => p.Z)), xc = (wetMax[0] + wetMax[1]) / 2, pb = wp.filter(p => p.Z <= zm + 0.05).reduce((a, p) => (Math.abs(p.x - xc) < Math.abs(a.x - xc) ? p : a));
    if (pb.Z > mScr.z) {
      const ax = px(pb.x), y1 = py(pb.Z), y2 = py(mScr.z);
      L(ax, y1, ax, y2, 'r', 0.2); L(ax - 0.6, y2 - 1.4, ax, y2, 'r', 0.2); L(ax + 0.6, y2 - 1.4, ax, y2, 'r', 0.2);
      T(ax + 1, (y1 + y2) / 2 + 0.6, `hразм = ${hsF(pb.Z - mScr.z)} м`, 1.6, { c: 'r' });
    }
  }
  marks.slice().sort((a, b) => b.z - a.z).forEach(k => {
    const [xa, xb] = k.scour ? (wetMax || wet(UvS != null ? UvS : k.z)) : wet(k.z), y = py(k.z);
    LD(px(xa), y, px(xb), k.c, k.dash);
    let ty = y - 0.6; while (labY.some(v => Math.abs(v - ty) < 2.1)) ty += 2.1; labY.push(ty);
    T(px(xmax) + 3, ty, k.lab, 1.7, { c: k.c, a: 'start' });
    if (Math.abs(ty - (y - 0.6)) > 0.5) L(px(xb), y, px(xmax) + 2.6, ty - 0.5, k.c, 0.1);
  });
  // ординаты — только там, где подпись помещается (не чаще 3 мм): края, дно, урезы, дальше по порядку
  const Uv = d.Uv != null && d.Uv !== '' && Number.isFinite(+d.Uv) ? +d.Uv : null;
  const iMin = sec.reduce((k, p, i) => (p.Z < sec[k].Z ? i : k), 0), must = [0, sec.length - 1, iMin];
  if (Uv != null) sec.forEach((p, i) => { if (i && (sec[i - 1].Z - Uv) * (p.Z - Uv) <= 0) must.push(Math.abs(sec[i - 1].Z - Uv) < Math.abs(p.Z - Uv) ? i - 1 : i); });
  const ord = hsPickOrd(sec.map(p => px(p.x)), must, 3);
  ord.forEach(i => L(px(sec[i].x), py(sec[i].Z), px(sec[i].x), YB, 'k', 0.12));
  L(X0, YB, px(xmax), YB, 'k', 0.25);
  T(px(xmin) - 2, py(sec[0].Z) - 2, 'левый берег', 1.9);
  T(px(xmax) + 1, py(sec[sec.length - 1].Z) - 2, 'правый берег', 1.9, { a: 'end' });
  T(14, 88, `М 1:${denH} - по горизонтали`, 1.9); T(14, 91.5, `М 1:${denV} - по вертикали`, 1.9);
  // таблица под профилем
  const RY = [YB + 1, YB + 7, YB + 13];
  [[14, RY[0], 'Отметка земли, м'], [14, RY[1], 'Расстояние, м']].forEach(([x, y, s]) => T(x + 2, y + 4, s, 2.1));
  const TR = px(xmax) + 2.5;   // правая рамка — с запасом под подпись последней точки
  L(12, RY[0], TR, RY[0]); L(12, RY[1], TR, RY[1]); L(12, RY[2], TR, RY[2]); L(12, RY[0], 12, RY[2]); L(X0 - 2, RY[0], X0 - 2, RY[2]); L(TR, RY[0], TR, RY[2]);
  // повёрнутая надпись «встаёт» влево от точки вставки — ставим её правее линии на высоту букв, чтобы линия не перечёркивала
  const th = 1.5, sh = th * 0.75;
  ord.forEach((i, k) => {
    const x = px(sec[i].x);
    L(x, RY[0], x, RY[2], 'k', 0.12);
    T(x + sh + 0.35, RY[1] - 0.6, hsF(sec[i].Z), th, { rot: -90 });
    if (k) { const a = px(sec[ord[k - 1]].x), w = x - a, dv = hsF(sec[i].x - sec[ord[k - 1]].x); if (w >= sh + 0.8) T((a + x) / 2 + sh / 2, RY[2] - 0.6, dv, th, { rot: -90 }); }
  });
  // ── кривые Q, W, V = f(H) ──
  const C = m.chart || m.curve, cv = C.filter((c, i) => c.W > 0 || i === 0);
  if (cv.length >= 2) {
    T(120, 124, 'Кривые Q=f(H),  W=f(H),  Vср.=f(H)', 3.2, { a: 'middle' });
    const GX = 45, GY0 = 200, GY1 = 132, hmin = cv[0].H, hmax = cv[cv.length - 1].H, gy = h => GY0 - (h - hmin) / Math.max(1e-6, hmax - hmin) * (GY0 - GY1);
    L(GX, GY0 + 0.5, GX, GY1 - 6); L(GX - 1, GY1 - 4, GX, GY1 - 6); L(GX + 1, GY1 - 4, GX, GY1 - 6); T(GX - 1, GY1 - 7, 'H(м)', 2);
    const hs = Math.max(1, Math.round(cv.length / 9));
    cv.forEach((c, i) => { if (i % hs === 0 || i === cv.length - 1) { L(GX - 1, gy(c.H), GX, gy(c.H)); T(GX - 1.6, gy(c.H) + 0.7, hsF(c.H), 1.7, { a: 'end' }); } });
    const AX = [['Q', 'r', GX, GY0, 105, 'Q(м3/сек)'], ['W', 'g', GX + 12, GY0 + 9, 105, 'W(м2)'], ['V', 'b', GX + 26, GY0 + 18, 105, 'Vср.(м/сек)']];
    const ax = {};
    AX.forEach(([k, c, x0, y0, len, lab]) => {
      const mx = hsNice(Math.max(...cv.map(r0 => r0[k])) * 1.05) || 1, f = v => x0 + v / mx * len;
      ax[k] = { f, y0, c };
      L(x0, y0, x0 + len + 6, y0, c, 0.22); L(x0 + len + 4, y0 - 1, x0 + len + 6, y0, c, 0.22); L(x0 + len + 4, y0 + 1, x0 + len + 6, y0, c, 0.22); T(x0 + len + 7, y0 + 0.8, lab, 2, { c });
      for (let i = 0; i <= 10; i++) { const v = mx * i / 10, x = f(v); L(x, y0, x, y0 + 1, c, 0.15); T(x + 0.7, y0 + 2, v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(1) : v.toFixed(2), 1.6, { c, rot: -90, a: 'end' }); }
      PL(cv.map(r0 => [f(r0[k]), gy(r0.H)]), c, 0.3);
      cv.forEach(r0 => CI(f(r0[k]), gy(r0.H), 0.7, c));
      const last = cv[cv.length - 1];
      T(f(last[k]) - 2, gy(last.H) + 5, k === 'Q' ? 'Q=f(H) (суммарная)' : k === 'W' ? 'W=f(H)' : 'Vср=f(H)', 1.9, { c, rot: -35 });
    });
    // уровни обеспеченности
    const lv = Object.entries(m.levels || {}).sort((a, b) => b[1].H - a[1].H);
    lv.forEach(([p, l], i) => {
      const y = gy(l.H), xr = Math.max(ax.Q.f(l.Q), ax.W.f(l.W), ax.V.f(l.V));
      L(GX, y, xr, y, 'gray', 0.12);
      T(GX + 1.5 + (i % 2) * 14, y - 0.5, `H${p}=${hsF(l.H)}`, 1.6, { c: 'gray' });
      [['Q', l.Q], ['W', l.W], ['V', l.V]].forEach(([k, v]) => { const a = ax[k], x = a.f(v); L(x, y, x, a.y0, a.c, 0.15); T(x - 0.4, y + 2 + (k === 'Q' ? 0 : 0), `${k}${p}=${hsF(v)}`, 1.5, { c: a.c, rot: -90, a: 'end' }); });
    });
  }
  // ── таблицы ──
  // таблица; шапка переносится по словам, если не влезает в столбец (и уменьшается, если слово длиннее столбца)
  const table = (x, y, title, head, rows, widths, rh = 2.9) => {
    T(x, y - 1, title, 2.1);
    const W = widths.reduce((s, v) => s + v, 0), xs = [x]; widths.forEach(w => xs.push(xs[xs.length - 1] + w));
    const fh = 1.6, wrap = (txt, w) => { const out = []; String(txt).split(' ').forEach(wd => { const cur = out[out.length - 1]; if (cur != null && hsTW(cur + ' ' + wd, fh) <= w) out[out.length - 1] = cur + ' ' + wd; else out.push(wd); }); return out; };
    const hl = head.map((h0, j) => wrap(h0, widths[j] - 1)), hn = Math.max(1, ...hl.map(a => a.length)), hh = rh * (hn > 1 ? 0.8 * hn + 0.2 : 1);
    hl.forEach((ls, j) => ls.forEach((t, k) => { const f = Math.min(fh, (widths[j] - 1) / Math.max(1, t.length * 0.68)); T(xs[j] + 0.5, y + (k + 1) * (hh / hn) - 0.6, t, f, { it: true }); }));
    L(x, y, x + W, y, 'k', 0.15);
    rows.forEach((row, i) => { const yy = y + hh + i * rh; L(x, yy, x + W, yy, 'k', 0.15); row.forEach((v, j) => { const f = Math.min(fh, (widths[j] - 1) / Math.max(1, String(v).length * 0.68)); T(xs[j] + 0.5, yy + rh - 0.7, v, f, { it: true }); }); });
    const yE = y + hh + rows.length * rh;
    L(x, yE, x + W, yE, 'k', 0.15);
    xs.forEach(xx => L(xx, y, xx, yE, 'k', 0.15));
    return yE;
  };
  const pkText = x => `ПК${Math.floor(x / 100)}+${(x % 100).toFixed(2)}`;
  let yl = table(14, 230, 'Данные по участкам', ['Номер', 'Название', 'Начало', 'Конец', 'Уклон', 'Коэф-нт шерох'],
    segs.map((s, i) => [String(i + 1), s.name && s.name !== String(i + 1) ? s.name : '', pkText(s.x0), pkText(s.x1), hsF(s.I, 1), String(s.n)]), [10, 16, 17, 17, 12, 18]);
  // топография: два столбца блоков, сколько поместится
  const topo = sec.map(p => [String(Math.floor(p.x / 100)), hsF(p.x % 100), hsF(p.Z)]), rowsFit = Math.floor((290 - (yl + 6) - 3) / 2.9);
  const blocks = [topo.slice(0, rowsFit), topo.slice(rowsFit, rowsFit * 2)];
  if (topo.length > rowsFit * 2) blocks[1] = blocks[1].slice(0, rowsFit - 1).concat([['…', `ещё ${topo.length - rowsFit * 2 + 1}`, '']]);
  table(14, yl + 6, 'Топографические данные по профилю', ['Пикет', 'Плюс', 'Отметка'], blocks[0], [11, 15, 15]);
  if (blocks[1].length) table(58, yl + 6, ' ', ['Пикет', 'Плюс', 'Отметка'], blocks[1], [11, 15, 15]);
  // кривые в таблицах: не больше 14 строк
  const step = Math.max(1, Math.ceil(C.length / 14)), cvT = C.filter((c, i) => i % step === 0 || i === C.length - 1);
  table(106, 230, 'Данные по общему расходу', ['Уровень, м', 'Расход Q, м3'], cvT.map(c => [hsF(c.H), hsF(c.Q)]), [16, 18]);
  const s1 = m.chartPart0 || m.curvePart0 || cvT;
  table(144, 230, 'Данные по участку 1', ['Уровень, м', 'Площадь W', 'Ширина b', 'Глубина H', 'Скор. Vср', 'Расход Q'],
    s1.filter((c, i) => (m.chartPart0 || m.curvePart0) ? (i % step === 0 || i === s1.length - 1) : true).map(c => [hsF(c.H), hsF(c.W), hsF(c.B), hsF(c.h), hsF(c.V), hsF(c.Q)]), [10, 10, 9.5, 9.5, 9.5, 9.5]);
  T(200, 293, 'Вычисление коэффициента Шези производилось с использованием степенного коэффициента 1/6 — формула Маннинга', 1.9, { a: 'end' });
  return { prims: P, denH, denV, fitH, fitV, warn };
}

// ── вывод ──
const _hsEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function hydroSheetSvg(sheet, opt = {}) {
  const out = sheet.prims.map(p => {
    const c = HS_COL[p.c] || p.c;
    if (p.t === 'line') return `<line x1="${p.x1.toFixed(2)}" y1="${p.y1.toFixed(2)}" x2="${p.x2.toFixed(2)}" y2="${p.y2.toFixed(2)}" stroke="${c}" stroke-width="${p.w}"/>`;
    if (p.t === 'pl') return `<polyline points="${p.pts.map(q => q[0].toFixed(2) + ',' + q[1].toFixed(2)).join(' ')}" fill="none" stroke="${c}" stroke-width="${p.w}" stroke-linejoin="round"/>`;
    if (p.t === 'circ') return `<circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="${p.r}" fill="#fff" stroke="${c}" stroke-width="0.2"/>`;
    if (p.t === 'text') return `<text x="${p.x.toFixed(2)}" y="${p.y.toFixed(2)}" font-size="${p.h}" fill="${c}" text-anchor="${p.a}" font-style="${p.it ? 'italic' : 'normal'}"${p.rot ? ` transform="rotate(${p.rot} ${p.x.toFixed(2)} ${p.y.toFixed(2)})"` : ''}>${_hsEsc(p.s)}</text>`;
    return '';
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" ${opt.mm ? 'width="210mm" height="297mm"' : `width="${opt.w || '100%'}"`} font-family="${HS_FONT}"><rect width="210" height="297" fill="#fff"/>${out}</svg>`;
}
function hydroSheetPng(sheet, px = 2480) {
  return new Promise((ok, no) => {
    const im = new Image(), svg = hydroSheetSvg(sheet, { w: px });
    im.onload = () => { const cv = document.createElement('canvas'); cv.width = px; cv.height = Math.round(px * 297 / 210); const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height); ok(cv.toDataURL('image/png')); };
    im.onerror = () => no(new Error('Не удалось нарисовать лист'));
    im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
// DXF R12 (cp1251): мм листа A4, y вверх; цвета ACI
function hydroSheetDxf(sheet) {
  const G = (c, v) => String(c).padStart(3, ' ') + '\n' + v + '\n', ACI = { k: 7, r: 1, g: 3, b: 5, gray: 8, cy: 4 }, Y = y => (297 - y).toFixed(3);
  let s = G(0, 'SECTION') + G(2, 'HEADER') + G(9, '$ACADVER') + G(1, 'AC1009') + G(9, '$DWGCODEPAGE') + G(3, 'ANSI_1251') + G(9, '$INSUNITS') + G(70, 4) + G(0, 'ENDSEC');
  s += G(0, 'SECTION') + G(2, 'ENTITIES');
  sheet.prims.forEach(p => {
    const col = ACI[p.c] || 7, lay = p.c === 'k' ? 'ПРОФИЛЬ' : p.c === 'gray' ? 'УРОВНИ' : 'КРИВЫЕ';
    if (p.t === 'line') s += G(0, 'LINE') + G(8, lay) + G(62, col) + G(10, p.x1.toFixed(3)) + G(20, Y(p.y1)) + G(30, 0) + G(11, p.x2.toFixed(3)) + G(21, Y(p.y2)) + G(31, 0);
    else if (p.t === 'pl') { s += G(0, 'POLYLINE') + G(8, lay) + G(62, col) + G(66, 1) + G(10, 0) + G(20, 0) + G(30, 0) + G(70, 0); p.pts.forEach(q => { s += G(0, 'VERTEX') + G(8, lay) + G(10, q[0].toFixed(3)) + G(20, Y(q[1])) + G(30, 0); }); s += G(0, 'SEQEND') + G(8, lay); }
    else if (p.t === 'circ') s += G(0, 'CIRCLE') + G(8, lay) + G(62, col) + G(10, p.x.toFixed(3)) + G(20, Y(p.y)) + G(30, 0) + G(40, p.r);
    else if (p.t === 'text') {
      const al = p.a === 'middle' ? 1 : p.a === 'end' ? 2 : 0;
      const tx = p.s.replace(/[—–]/g, '-').replace(/…/g, '...').replace(/³/g, '3').replace(/²/g, '2');   // в шрифтах AutoCAD нет — будет «?»
      s += G(0, 'TEXT') + G(8, lay) + G(62, col) + G(10, p.x.toFixed(3)) + G(20, Y(p.y)) + G(30, 0) + G(40, (p.h * 0.72).toFixed(3)) + G(1, tx) + G(50, (-p.rot || 0).toFixed(1));
      if (al) s += G(72, al) + G(11, p.x.toFixed(3)) + G(21, Y(p.y)) + G(31, 0);
    }
  });
  return s + G(0, 'ENDSEC') + G(0, 'EOF');
}
