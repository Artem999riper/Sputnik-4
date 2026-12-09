// ═══════════════════════════════════════════════════════════
// hydro-hyd.js — поперечник и уровни (шаги «📐 Поперечник» и «🌊 Уровни» карточки водотока).
// Поперечник створа — 📡 по рельефу «Спутника» (линия на карте → высоты ArcticDEM, БСВ-77)
// или 📥/✏️ таблицей (Пикет / Плюс / Отметка или Расстояние / Отметка; вставка из Excel).
// Промеры русла (глубины от уровня воды) накладываются на поперечник: рельеф дно под водой не видит.
// Участки (начало, конец, уклон ‰, n) → кривые Q, W, V(H) по Маннингу → уровни по расходам 1–10 %.
// Уровень 5 % с источником «🧮 расчёт» уходит в размыв (Приложение И).
// ═══════════════════════════════════════════════════════════
const HY_P = ['1%', '2%', '3%', '5%', '10%'];
// поперечник с наложенными промерами
function hySectionOf(d) {
  let sec = Array.isArray(d.section) ? d.section.map(p => ({ x: +p.x, Z: +p.Z })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.Z)).sort((a, b) => a.x - b.x) : [];
  const Uv = hyN(d.Uv), snd = Array.isArray(d.soundings) ? d.soundings.map(p => ({ x: +p.x, Z: Uv != null ? Uv - +p.H : NaN })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.Z)).sort((a, b) => a.x - b.x) : [];
  if (snd.length >= 2) { const a = snd[0].x, b = snd[snd.length - 1].x; sec = sec.filter(p => p.x < a || p.x > b).concat(snd).sort((p, q) => p.x - q.x); }
  return sec;
}
function hyHydOf(r) {
  const d = (r && r.data) || {}, sec = hySectionOf(d);
  if (sec.length < 3) return null;
  return hydroManning({ section: sec, segments: d.segments || [], Q: typeof hyQForHyd === 'function' ? hyQForHyd(r) : (d.Q || {}), step: d.hyd_step }, HY.norms);
}
// Н5% для размыва: из уровней (шаг «Уровни»), если не введён вручную / не загружен
function hyDataForScour(r) {
  const d = Object.assign({}, r.data || {}), s = (d.src || {}).H5;
  if (!['manual', 'import'].includes(s) || d.H5 == null) { const h = hyHydOf(r); if (h && h.ok && h.levels['5%'] && (s === 'calc' || s == null || d.H5 == null)) d.H5 = h.levels['5%'].H; }
  return d;
}

// ── сохранение данных створа (полностью data — сервер хранит как есть) ──
async function hySaveData(r, msg) {
  const resp = await fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: r.data }) });
  if (!resp.ok) return false;
  hyRender(); if (msg) toast(msg, 'ok'); return true;
}
const hySelRow = () => HY.rows.find(r => r.id === HY.sel);
function hyParseX(v) { v = String(v || '').trim(); if (!v) return ''; const m = v.replace(/^пк/i, '').match(/^(-?\d+)\s*\+\s*([\d.,]+)$/); if (m) return +m[1] * 100 + +m[2].replace(',', '.'); const x = +v.replace(',', '.'); return Number.isFinite(x) ? x : ''; }
function hySegSet(i, k, v) {
  const r = hySelRow(); if (!r) return; const d = r.data = r.data || {};
  d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }];
  const s = d.segments[i]; if (!s) return;
  s[k] = k === 'name' ? v : k === 'x0' || k === 'x1' ? hyParseX(v) : (v.trim() === '' ? '' : +v.replace(',', '.'));
  if (k === 'I') (d.src = d.src || {})['I' + i] = 'manual';
  hySaveData(r);
}
function hySegAdd() { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }]; d.segments.push({ name: String(d.segments.length + 1), x0: '', x1: '', I: '', n: '' }); hySaveData(r); }
function hySegDel(i) { const r = hySelRow(); if (!r) return; r.data.segments.splice(i, 1); hySaveData(r); }
function hyQSet(p, v) { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.Q = d.Q || {}; const x = +String(v).replace(',', '.'); if (String(v).trim() === '' || !Number.isFinite(x)) delete d.Q[p]; else d.Q[p] = x; (d.src = d.src || {}).Q = 'manual'; hySaveData(r); }
function hyUseH5(on) { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.src = d.src || {}; if (on) { const h = hyHydOf(r); d.src.H5 = 'calc'; if (h && h.levels['5%']) d.H5 = h.levels['5%'].H; } else d.src.H5 = 'manual'; hySaveData(r, on ? 'Н5% из гидравлики — в размыв' : 'Н5% — снова вручную'); }

// ── поперечник таблицей: Пикет / Плюс / Отметка или Расстояние / Отметка ──
function hyParsePairs(txt, three) {
  const pts = [];
  String(txt || '').split(/\r?\n/).forEach(line => {
    const c = line.split(/\t|;|\s{2,}|\s(?=-?\d)/).map(s => s.trim()).filter(Boolean).map(s => s.replace(',', '.'));
    if (!c.length || !/\d/.test(c[0])) return;
    let x, Z;
    if (/^\s*(пк)?\s*-?\d+\s*\+/i.test(c[0])) { x = hyParseX(c[0]); Z = +c[1]; }
    else if (three && c.length >= 3) { x = +c[0] * 100 + +c[1]; Z = +c[2]; }
    else { x = +c[0]; Z = +c[c.length - 1]; }
    if (Number.isFinite(x) && Number.isFinite(Z)) pts.push({ x, Z });
  });
  return pts.sort((a, b) => a.x - b.x);
}
function hySectionTable() {
  const r = hySelRow(); if (!r) return; const d = r.data || {};
  const txt = (d.section || []).map(p => `${Math.floor(p.x / 100)}\t${(p.x % 100).toFixed(2)}\t${(+p.Z).toFixed(2)}`).join('\n');
  showModal('📥 Поперечник таблицей', `<div class="vl-hint">Вставьте из Excel столбцы <b>Пикет · Плюс · Отметка</b> (как «Топографические данные по профилю») или <b>Расстояние · Отметка</b>, или «ПК5+71 3.31». Отметки — мБС.</div>
    <div style="display:flex;gap:12px;margin:6px 0"><label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500"><input type="radio" name="hy-fmt" value="3" checked onchange="hySecPrev()"> Пикет / Плюс / Отметка</label>
      <label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500"><input type="radio" name="hy-fmt" value="2" onchange="hySecPrev()"> Расстояние / Отметка</label></div>
    <textarea id="hy-sec-txt" rows="14" style="width:100%;font-family:monospace;font-size:12px" oninput="hySecPrev()">${esc(txt)}</textarea><div id="hy-sec-prev" class="vl-hint"></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '💾 Применить', cls: 'bp', fn: () => {
      const three = (document.querySelector('input[name=hy-fmt]:checked') || {}).value === '3', pts = hyParsePairs(document.getElementById('hy-sec-txt').value, three);
      if (pts.length < 3) { toast('Нужно не меньше 3 точек', 'err'); return; }
      r.data = r.data || {}; r.data.section = pts; (r.data.src = r.data.src || {}).section = 'import'; r.data.section_note = ''; delete r.data.section_line;
      closeModal(); hySaveData(r, `📥 Поперечник: ${plRu(pts.length, 'точка', 'точки', 'точек')}`);
    } }]);
  hyWide(560); hySecPrev();
}
function hySecPrev() { const el = document.getElementById('hy-sec-prev'); if (!el) return; const three = (document.querySelector('input[name=hy-fmt]:checked') || {}).value === '3', p = hyParsePairs(document.getElementById('hy-sec-txt').value, three); el.textContent = p.length ? `Точек: ${p.length}; расстояние ${hyF(p[0].x, 1)}…${hyF(p[p.length - 1].x, 1)} м; отметки ${hyF(Math.min(...p.map(q => q.Z)))}…${hyF(Math.max(...p.map(q => q.Z)))}` : 'Нет точек'; }
function hySoundings() {
  const r = hySelRow(); if (!r) return; const d = r.data || {};
  showModal('🌊 Промеры русла', `<div class="vl-hint">Глубины от уровня воды на день съёмки (Ув = ${d.Uv != null ? hyF(d.Uv) : '<b style="color:#b45309">не задан — укажите в карточке створа</b>'}): <b>расстояние по створу · глубина</b>, м. Отметки дна = Ув − глубина; на этом отрезке они заменяют поперечник.</div>
    <textarea id="hy-snd-txt" rows="12" style="width:100%;font-family:monospace;font-size:12px">${esc((d.soundings || []).map(p => `${p.x}\t${p.H}`).join('\n'))}</textarea>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, ...((d.soundings || []).length ? [{ label: 'Убрать промеры', cls: 'bs', fn: () => { delete r.data.soundings; closeModal(); hySaveData(r, 'Промеры убраны'); } }] : []),
     { label: '💾 Применить', cls: 'bp', fn: () => {
      const pts = hyParsePairs(document.getElementById('hy-snd-txt').value, false).map(p => ({ x: p.x, H: p.Z }));
      if (pts.length < 2) { toast('Нужно не меньше 2 точек', 'err'); return; }
      r.data.soundings = pts; (r.data.src = r.data.src || {}).soundings = 'import'; closeModal(); hySaveData(r, `🌊 Промеры: ${pts.length}`);
    } }]);
  hyWide(520);
}

// ── 📡 «Спутник»: линия на карте → высоты по рельефу ──
let _hyDraw = null;
function hyDrawLine(msg, done) {
  const inHy = document.body.classList.contains('hy-mode');   // вкладка «Гидрология» — карта уже на экране
  if (!inHy) switchView('map');
  setTimeout(() => {
    const pts = [], line = L.polyline([], { color: '#0891b2', weight: 3, dashArray: '6 4' }).addTo(map), mk = L.layerGroup().addTo(map);
    const fin = ok => { map.off('click', onC); map.off('dblclick', onD); document.removeEventListener('keydown', onK, true); map.getContainer().style.cursor = ''; try { map.doubleClickZoom.enable(); } catch (e) {} map.removeLayer(line); map.removeLayer(mk); _hyDraw = null; if (!inHy) switchView('hydro'); setTimeout(() => done(ok ? pts.slice() : null), inHy ? 0 : 150); };
    const onC = e => { pts.push([e.latlng.lat, e.latlng.lng]); line.setLatLngs(pts); L.circleMarker(e.latlng, { radius: 4, color: '#0891b2' }).addTo(mk); };
    const onD = () => { if (pts.length >= 2) fin(true); };
    const onK = e => { if (e.key === 'Escape') { e.stopPropagation(); fin(false); } if (e.key === 'Enter' && pts.length >= 2) { e.stopPropagation(); fin(true); } };
    try { map.doubleClickZoom.disable(); } catch (e) {}
    map.getContainer().style.cursor = 'crosshair';
    map.on('click', onC); map.on('dblclick', onD); document.addEventListener('keydown', onK, true);
    _hyDraw = fin;
    toast(msg + ' · двойной щелчок или Enter — готово · Esc — отмена', 'ok');
  }, 150);
}
const _hyDist = (a, b) => { const R = 6371008.8, la1 = a[0] * Math.PI / 180, la2 = b[0] * Math.PI / 180, dl = (b[1] - a[1]) * Math.PI / 180, dp = la2 - la1; const h = Math.sin(dp / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
// точки вдоль линии с шагом step (не больше 1500) и высоты по рельефу
async function hySampleLine(ll, step) {
  let tot = 0; const seg = []; for (let i = 1; i < ll.length; i++) { const d = _hyDist(ll[i - 1], ll[i]); seg.push(d); tot += d; }
  step = Math.max(step, tot / 1500);
  const pts = []; let acc = 0;
  for (let i = 1; i < ll.length; i++) {
    const a = ll[i - 1], b = ll[i], d = seg[i - 1];
    for (let s = (i === 1 ? 0 : step - (acc % step || step)); s < d - 1e-6; s += step) { const t = d ? s / d : 0; pts.push({ lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, x: acc + s }); }
    acc += d;
  }
  pts.push({ lat: ll[ll.length - 1][0], lng: ll[ll.length - 1][1], x: tot });
  const r = await fetch(`${API}/elevation/profile`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pts.map(p => ({ lat: p.lat, lng: p.lng }))) }).then(x => x.json()).catch(() => null);
  if (!r || !Array.isArray(r.values)) return { pts: [], noServer: true, len: tot };
  return { pts: pts.map((p, i) => ({ x: p.x, Z: r.values[i] })).filter(p => p.Z != null && Number.isFinite(+p.Z)), geoid: !!r.geoidApplied, len: tot, n: pts.length };
}
// упрощение профиля: точки, где излом больше tol (м по высоте), — для таблицы и листа
function hySimplify(pts, tol) {
  if (pts.length <= 3) return pts;
  const keep = new Array(pts.length).fill(false); keep[0] = keep[pts.length - 1] = true;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const t = (pts[i].x - pts[a].x) / (pts[b].x - pts[a].x || 1), z = pts[a].Z + (pts[b].Z - pts[a].Z) * t, e = Math.abs(pts[i].Z - z); if (e > best) { best = e; bi = i; } }
    if (best > tol) { keep[bi] = true; st.push([a, bi], [bi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
function hySectionFromMap() {
  const r = hySelRow(); if (!r) return;
  if (r.data && r.data.section && r.data.section.length && (r.data.src || {}).section !== 'sputnik') toast('Сейчас поперечник загружен — после построения по рельефу он будет заменён (вернуть: «Таблицей»)', 'warn');
  hyDrawLine('📡 Проведите линию створа от левого берега к правому', async ll => {
    if (!ll) return;
    toast('⏳ Отметки по рельефу…', 'ok');
    const s = await hySampleLine(ll, 1);
    if (s.noServer) { toast('Рельеф недоступен: на сервере нет GDAL или тайлов ArcticDEM — загрузите поперечник таблицей', 'err'); return; }
    if (s.pts.length < 3) { toast('По этой линии нет данных рельефа ArcticDEM (вода или пропуск покрытия) — проведите линию по суше или загрузите поперечник таблицей', 'err'); return; }
    if (s.pts.length < s.n * 0.9) toast(`Часть линии без данных рельефа (${s.n - s.pts.length} из ${s.n} точек) — эти места пропущены`, 'warn');
    const pts = hySimplify(s.pts.map(p => ({ x: +p.x.toFixed(2), Z: +(+p.Z).toFixed(2) })), 0.05);
    r.data = r.data || {}; r.data.section = pts; r.data.section_line = ll; (r.data.src = r.data.src || {}).section = 'sputnik';
    r.data.section_note = `по рельефу ArcticDEM${s.geoid ? ', БСВ-77' : ' (без поправки геоида!)'}, ${hyF(s.len, 0)} м`;
    if (r.lat == null && ll.length) { const m = ll[Math.floor(ll.length / 2)]; r.lat = m[0]; r.lng = m[1]; fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: r.lat, lng: r.lng }) }); }
    hySaveData(r, `📡 Поперечник по рельефу: ${plRu(pts.length, 'точка', 'точки', 'точек')}`);
  });
}
function hySlopeFromMap(i) {
  const r = hySelRow(); if (!r) return;
  hyDrawLine('📡 Проведите линию вдоль русла (сверху вниз по течению)', async ll => {
    if (!ll) return;
    const s = await hySampleLine(ll, 5);
    if (s.noServer || s.pts.length < 3) { toast(s.noServer ? 'Рельеф недоступен на сервере — введите уклон вручную' : 'По этой линии нет данных рельефа — введите уклон вручную', 'err'); return; }
    // наклон прямой по МНК (отметки воды/дна по рельефу шумные)
    const n = s.pts.length, mx = s.pts.reduce((a, p) => a + p.x, 0) / n, mz = s.pts.reduce((a, p) => a + p.Z, 0) / n;
    const k = s.pts.reduce((a, p) => a + (p.x - mx) * (p.Z - mz), 0) / (s.pts.reduce((a, p) => a + (p.x - mx) ** 2, 0) || 1);
    const I = +Math.abs(k * 1000).toFixed(2);
    const d = r.data = r.data || {}; d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }];
    d.segments[i] = Object.assign(d.segments[i] || {}, { I }); (d.src = d.src || {})['I' + i] = 'sputnik';
    hySaveData(r, `📡 Уклон по рельефу: ${I} ‰ (линия ${hyF(s.len, 0)} м)`);
  });
}

// ── лист: PDF (печать) / PNG / DXF; Word — все листы ──
function _hySheetOf(r) { const h = hyHydOf(r); return h && h.ok ? hydroSheetBuild(r, h) : null; }
async function hySheetOut(fmt) {
  const r = hySelRow(), sh = r && _hySheetOf(r); if (!sh) { toast('Нет расчёта для листа', 'err'); return; }
  const nm = `Гидравлический расчёт — ${String(r.name || '')}${r.num ? ' (створ ' + r.num + ')' : ''}`.replace(/[\\/:*?"<>|]+/g, '_');
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'dxf') { _dxfDownload(hydroSheetDxf(sh), nm + '.dxf'); toast('📐 Лист створа — DXF', 'ok'); return; }
  if (fmt === 'png') { const a = document.createElement('a'); a.href = await hydroSheetPng(sh); a.download = nm + '.png'; document.body.appendChild(a); a.click(); a.remove(); toast('🖼 Лист створа — PNG', 'ok'); return; }
  hyPrintSheets([sh], nm);
}
function hyPrintSheets(sheets, title) {
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(fr);
  const d = fr.contentDocument;
  d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4 portrait;margin:0}html,body{margin:0}svg{display:block;page-break-after:always}</style></head><body>${sheets.map(s => hydroSheetSvg(s, { mm: true })).join('')}</body></html>`); d.close();
  setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) {} setTimeout(() => fr.remove(), 60000); }, 300);
  toast('Открыта печать — выберите «Сохранить как PDF»', 'ok');
}
// Word: по каждому водотоку — читаемые графики (профиль, кривые Q/W/V) и таблицы Word, а не картинка листа
const _hyTd = 'border:1px solid #000;padding:2px 5px;font-size:9.5pt', _hyTh = _hyTd + ';background:#e7eef8;font-weight:bold;text-align:center';
function _hyWTable(head, rows, w) {
  return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:4pt 0 8pt;${w ? 'width:' + w : ''}"><tr>${head.map(h => `<td style="${_hyTh}">${h}</td>`).join('')}</tr>${rows.map(r => `<tr>${r.map((v, i) => `<td style="${_hyTd};text-align:${i ? 'right' : 'center'}">${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
}
async function hyHydWordBody(r, h) {
  const d = r.data || {}, pk = x => `${Math.floor(x / 100)}+${(x % 100).toFixed(2)}`;
  const [pPng, qPng, wPng, vPng] = await Promise.all([hydroChartPng(hydroProfileChart(r, h), 1000, 420), hydroChartPng(hydroCurveChart(h, 'Q'), 1000, 420), hydroChartPng(hydroCurveChart(h, 'W', { w: 1000, h: 360 }), 1000, 360), hydroChartPng(hydroCurveChart(h, 'V', { w: 1000, h: 360 }), 1000, 360)]);
  const lv = HY_P.filter(p => h.levels[p]), C = h.chart || h.curve, sec = h.section;
  // поперечник — в три колонки «пикет | плюс | отметка»
  const third = Math.ceil(sec.length / 3), cols = [0, 1, 2].map(k => sec.slice(k * third, (k + 1) * third));
  const secRows = Array.from({ length: third }, (_, i) => cols.flatMap(c => (c[i] ? [String(Math.floor(c[i].x / 100)), (c[i].x % 100).toFixed(2), c[i].Z.toFixed(2)] : ['', '', ''])));
  return `<p style="font-size:12pt;font-weight:bold;margin:0 0 2pt">${esc(r.name || 'Водоток')}${r.num ? ` (створ ${esc(r.num)})` : ''}</p>
    <p style="font-size:10pt;margin:0 0 6pt;color:#444">${[r.pk && 'ПК ' + esc(r.pk), r.route_name && esc(r.route_name)].filter(Boolean).join(' · ')}</p>
    <p style="text-align:center;margin:0"><img src="${pPng}" width="640" height="269"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${qPng}" width="640" height="269"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${wPng}" width="640" height="230"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${vPng}" width="640" height="230"></p>
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Уровни и скорости при расчётных расходах</p>
    ${lv.length ? _hyWTable(['Обеспеченность', 'Расход Q, м³/с', 'Уровень H, мБС', 'Площадь W, м²', 'Ширина B, м', 'Скорость V, м/с'], lv.map(p => { const l = h.levels[p]; return [p, fx2(l.Q), fx2(l.H), fx2(l.W), fx2(l.B), fx2(l.V)]; })) : '<p style="font-size:10pt">Расходы не заданы.</p>'}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Участки расчёта</p>
    ${_hyWTable(['№', 'Название', 'Начало', 'Конец', 'Уклон I, ‰', 'Шероховатость n'], h.segments.map((g, i) => [String(i + 1), g.name && g.name !== String(i + 1) ? g.name : '', 'ПК' + pk(g.x0), 'ПК' + pk(g.x1), String(g.I), String(g.n)]))}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Кривая расходов (суммарно по участкам)</p>
    ${_hyWTable(['Уровень H, мБС', 'Площадь W, м²', 'Ширина B, м', 'Средняя глубина, м', 'Скорость V, м/с', 'Расход Q, м³/с'], C.map(c => [fx2(c.H), fx2(c.W), fx2(c.B), fx2(c.h), fx2(c.V), fx2(c.Q)]))}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Поперечник (топографические данные по профилю)${d.section_note ? ` — ${esc(d.section_note)}` : ''}</p>
    ${_hyWTable(['Пикет', 'Плюс', 'Отметка', 'Пикет', 'Плюс', 'Отметка', 'Пикет', 'Плюс', 'Отметка'], secRows)}
    <p style="font-size:9pt;color:#444">Коэффициент Шези — по формуле Маннинга (степенной коэффициент 1/6): V = R^(2/3)·√I / n, Q = W·V.</p>`;
}
const fx2 = v => (v == null || !Number.isFinite(+v) ? '' : (+v).toFixed(2));
async function hySheetsWord() {
  const list = []; hyOrdered().forEach(g => g.items.forEach(r => { const h = hyHydOf(r); if (h && h.ok) list.push([r, h]); }));
  if (!(await hyReadyGate('sheets'))) return;
  toast('⏳ Графики и таблицы гидравлического расчёта…', 'ok');
  let body = `<p style="font-weight:bold;font-size:13pt">${esc(hyTitle('sheets'))}</p>`;
  for (let i = 0; i < list.length; i++) body += (i ? '<br clear="all" style="page-break-before:always">' : '') + await hyHydWordBody(list[i][0], list[i][1]);
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  const s0 = (sites || []).find(x => x.id === HY.siteId);
  _srWord(body, `${hyTitle('sheets').slice(0, 60)} — ${String(s0 ? s0.name : '')}`.replace(/[\\/:*?"<>|]+/g, '_'));
}
// все листы «как в отчёте» — одной печатью (PDF)
function hySheetsPdf() {
  const sh = []; hyOrdered().forEach(g => g.items.forEach(r => { const s = _hySheetOf(r); if (s) sh.push(s); }));
  if (!sh.length) { hyReadyGate('sheets'); return; }
  hyPrintSheets(sh, hyTitle('sheets'));
}
