// ═══ Гидрология: импорт поперечника из файла ═══
// Excel (xlsx/xls/ods), текстовые таблицы (csv/txt/tsv/dat/prn/xyz — разделитель и кодировка определяются сами),
// линии и точки с высотами (KML/GPX/GeoJSON). Столбцы: расстояние·отметка, пикет·плюс·отметка или координаты X·Y·отметка.
// После разбора точки открываются в «📈 Профиль» — их можно проверить и поправить на графике.
const HY_IMP_ACCEPT = '.xlsx,.xls,.xlsm,.ods,.csv,.txt,.tsv,.dat,.prn,.xyz,.asc,.kml,.gpx,.geojson,.json';
function hySectionImport() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = HY_IMP_ACCEPT;
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) hySecImpFile(f); };
  inp.click();
}
// текст файла: UTF-8, а если в нём «битые» символы — Windows-1251 (выгрузки из старых программ)
function hyDecodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch (e) {}
  try { return new TextDecoder('windows-1251').decode(buf); } catch (e) { return new TextDecoder().decode(buf); }
}
// текстовая таблица → строки ячеек
function hySplitTable(txt) {
  const lines = String(txt || '').split(/\r?\n/).filter(s => s.trim() !== '');
  const sample = lines.slice(0, 30).join('\n');
  let sep;
  if (/\t/.test(sample)) sep = /\t/;
  else if (/;/.test(sample)) sep = /;/;
  else if (/,/.test(sample) && /\d\.\d/.test(sample)) sep = /,/;   // 12.5,3.4 — CSV с точкой
  else sep = /\s+/;                                                  // 12,5 3,4 — пробелы, десятичная запятая
  return lines.map(s => s.trim().split(sep).map(c => c.trim().replace(/^"(.*)"$/, '$1')));
}
const _hyNum = c => { if (c == null) return null; const s = String(c).trim().replace(/\s+/g, '').replace(',', '.'); return s !== '' && Number.isFinite(+s) ? +s : null; };
// координаты с высотой из KML/GPX/GeoJSON: самая длинная линия с Z, иначе точки с Z по порядку
function hyGeoZCoords(txt, ext) {
  let lines = [], pts = [];
  if (ext === 'geojson' || ext === 'json') {
    const j = JSON.parse(txt), feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [{ geometry: j }];
    feats.forEach(f => { const g = f && f.geometry; if (!g) return;
      if (g.type === 'LineString') lines.push(g.coordinates); else if (g.type === 'MultiLineString') g.coordinates.forEach(c => lines.push(c)); else if (g.type === 'Point') pts.push(g.coordinates); });
  } else {
    const doc = new DOMParser().parseFromString(txt, 'application/xml');
    if (ext === 'gpx') {
      const seq = sel => [...doc.getElementsByTagName(sel)].map(e => [+e.getAttribute('lon'), +e.getAttribute('lat'), _hyNum((e.getElementsByTagName('ele')[0] || {}).textContent)]);
      [...doc.getElementsByTagName('trkseg')].forEach(s => lines.push([...s.getElementsByTagName('trkpt')].map(e => [+e.getAttribute('lon'), +e.getAttribute('lat'), _hyNum((e.getElementsByTagName('ele')[0] || {}).textContent)])));
      [...doc.getElementsByTagName('rte')].forEach(s => lines.push([...s.getElementsByTagName('rtept')].map(e => [+e.getAttribute('lon'), +e.getAttribute('lat'), _hyNum((e.getElementsByTagName('ele')[0] || {}).textContent)])));
      pts = seq('wpt');
    } else {
      const cc = el => String((el.getElementsByTagName('coordinates')[0] || {}).textContent || '').trim().split(/\s+/).filter(Boolean).map(t => t.split(',').map(Number));
      [...doc.getElementsByTagName('LineString')].forEach(e => lines.push(cc(e)));
      [...doc.getElementsByTagName('Point')].forEach(e => { const c = cc(e)[0]; if (c) pts.push(c); });
    }
  }
  const hasZ = c => c.length >= 2 && c.every(q => q.length >= 3 && Number.isFinite(q[2]) && q[2] !== null);
  const zl = lines.filter(hasZ).sort((a, b) => b.length - a.length)[0];
  if (zl) return zl;
  const zp = pts.filter(q => q.length >= 3 && Number.isFinite(q[2]));
  return zp.length >= 2 ? zp : null;
}
async function hySecImpFile(f) {
  const ext = (f.name.split('.').pop() || '').toLowerCase(), buf = await f.arrayBuffer();
  try {
    if (['kml', 'gpx', 'geojson', 'json'].includes(ext)) {
      const c = hyGeoZCoords(hyDecodeText(buf), ext);
      if (!c) { toast('В файле нет линии или точек с высотами Z. Линию без высот выберите через «📂 Выбрать линию из KML» — отметки возьмутся по рельефу', 'err'); return; }
      hySectionTable(hyLineZSection(c), `из файла «${f.name}»`); return;
    }
    if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) {
      const wb = XLSX.read(buf, { type: 'array' });
      HY._simp = { name: f.name, wb, sheet: wb.SheetNames[0] };
      HY._simp.aoa = XLSX.utils.sheet_to_json(wb.Sheets[HY._simp.sheet], { header: 1, defval: '', raw: false });
    } else HY._simp = { name: f.name, aoa: hySplitTable(hyDecodeText(buf)) };
    HY._simp.aoa = HY._simp.aoa.filter(r => r.some(c => String(c).trim() !== ''));
    if (!HY._simp.aoa.length) { toast('Файл пустой', 'err'); return; }
    hySecImpGuess(); hySecImpOpen();
  } catch (e) { toast('Не удалось прочитать файл: ' + e.message, 'err'); }
}
// угадать, что в столбцах: по заголовкам и по числам
function hySecImpGuess() {
  const S = HY._simp, aoa = S.aoa, nc = Math.max(...aoa.map(r => r.length));
  const head = aoa[0].some(c => String(c).trim() && _hyNum(c) == null && !/^\s*(пк)?\s*-?\d+\s*\+/i.test(c)) ? aoa[0].map(c => String(c).trim()) : null;
  const body = head ? aoa.slice(1) : aoa, cols = [...Array(nc).keys()];
  const numShare = i => body.filter(r => _hyNum(r[i]) != null).length / (body.length || 1);
  const pkCol = cols.find(i => body.filter(r => /^\s*(пк)?\s*-?\d+\s*\+\s*\d/i.test(String(r[i] || ''))).length > body.length * 0.6);
  const nums = cols.filter(i => numShare(i) > 0.6), avg = i => { const v = body.map(r => _hyNum(r[i])).filter(v => v != null); return v.reduce((s, x) => s + Math.abs(x), 0) / (v.length || 1); };
  const h = i => (head && head[i] || '').toLowerCase(), by = re => cols.find(i => re.test(h(i)));
  let mode = 'xz', c = {};
  const zH = by(/отм|высот|elev|^h\b|^z\b|^h,|^z,/), xH = by(/расст|dist|^l\b|^s\b/), pkH = by(/пк|пикет/), plH = by(/плюс|^\+/), nH = by(/^x\b|север|north|^n\b|шир|lat/), eH = by(/^y\b|восток|east|^e\b|долг|lon/);
  if (pkCol != null) { mode = 'pk1'; c = { pk: pkCol, z: zH ?? nums.find(i => i !== pkCol) }; }
  else if (pkH != null && plH != null) { mode = 'pk'; c = { pk: pkH, pl: plH, z: zH ?? nums.find(i => i !== pkH && i !== plH) }; }
  else if (nH != null && eH != null && xH == null) { mode = 'xyz'; c = { n: nH, e: eH, z: zH ?? nums.find(i => i !== nH && i !== eH) }; }
  else {
    const big = nums.filter(i => avg(i) > 1000);
    if (big.length >= 2 && nums.length >= 3) { mode = 'xyz'; c = { n: big[0], e: big[1], z: zH ?? nums.find(i => !big.includes(i) && avg(i) < 1000 && i > big[1]) ?? nums.find(i => !big.includes(i)) }; }
    else { const x = xH ?? nums.find(i => i !== zH); c = { x, z: zH ?? nums.find(i => i !== x) }; }
  }
  Object.assign(S, { head, mode, c, nc });
}
const HY_IMP_MODES = { xz: ['Расстояние · Отметка', [['x', 'Расстояние, м'], ['z', 'Отметка, мБС']]], pk: ['Пикет · Плюс · Отметка', [['pk', 'Пикет (ПК)'], ['pl', 'Плюс, м'], ['z', 'Отметка, мБС']]],
  pk1: ['Пикет «5+71.00» · Отметка', [['pk', 'Пикет+плюс'], ['z', 'Отметка, мБС']]], xyz: ['Координаты X · Y · Отметка', [['n', 'X (север) / широта'], ['e', 'Y (восток) / долгота'], ['z', 'Отметка, мБС']]] };
function hySecImpOpen() {
  const S = HY._simp, L = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
  const colName = i => `${L(i)}${S.head && S.head[i] ? ' — ' + S.head[i] : ''}`;
  const sel = (k, t) => `<div class="fg"><label>${t}</label><select onchange="HY._simp.c['${k}']=this.value===''?null:+this.value;hySecImpPrev()"><option value="">—</option>${[...Array(S.nc).keys()].map(i => `<option value="${i}" ${S.c[k] === i ? 'selected' : ''}>${esc(colName(i))}</option>`).join('')}</select></div>`;
  const prevRows = S.aoa.slice(0, 10);
  showModal(`📂 Импорт поперечника — ${esc(S.name)}`, `<div class="hyd">
    ${S.wb && S.wb.SheetNames.length > 1 ? `<div class="fg"><label>Лист</label><select onchange="hySecImpSheet(this.value)">${S.wb.SheetNames.map(n => `<option ${n === S.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>` : ''}
    <div class="hy-tblwrap" style="max-height:220px;overflow:auto"><table class="hy-tbl"><tr>${[...Array(S.nc).keys()].map(i => `<th>${L(i)}</th>`).join('')}</tr>${prevRows.map((r, k) => `<tr${k === 0 && S.head ? ' style="font-weight:700"' : ''}>${[...Array(S.nc).keys()].map(i => `<td>${esc(String(r[i] ?? ''))}</td>`).join('')}</tr>`).join('')}</table></div>
    <div class="vl-hint">Показаны первые ${prevRows.length} из ${S.aoa.length} строк${S.head ? ' · первая строка — заголовок' : ''}.</div>
    <div class="fg"><label>Что в столбцах</label><select onchange="HY._simp.mode=this.value;hySecImpOpen()">${Object.entries(HY_IMP_MODES).map(([k, [t]]) => `<option value="${k}" ${S.mode === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="hy-grid3">${HY_IMP_MODES[S.mode][1].map(([k, t]) => sel(k, t)).join('')}</div>
    ${S.mode === 'xyz' ? '<div class="vl-hint">Расстояние считается от первой точки вдоль точек по порядку строк (координаты в метрах — МСК/UTM, или градусы).</div>' : ''}
    <div id="hy-simp-prev"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: 'Дальше → в профиль', cls: 'bp', fn: () => { const p = hySecImpPts(); if (p.pts.length < 2) { toast('Не получилось точек — проверьте столбцы', 'err'); return; } hySectionTable(p.pts, `из файла «${S.name}»`); } }]);
  hyWide(820); hySecImpPrev();
}
function hySecImpSheet(n) {
  const S = HY._simp; S.sheet = n; S.aoa = XLSX.utils.sheet_to_json(S.wb.Sheets[n], { header: 1, defval: '', raw: false }).filter(r => r.some(c => String(c).trim() !== ''));
  if (!S.aoa.length) S.aoa = [['']];
  hySecImpGuess(); hySecImpOpen();
}
// строки → точки {x, Z} (отсортированы по расстоянию)
function hySecImpPts(S = HY._simp) {
  const body = S.head ? S.aoa.slice(1) : S.aoa, c = S.c, pts = [];
  let bad = 0, prev = null, acc = 0;
  const deg = S.mode === 'xyz' && body.every(r => { const a = _hyNum(r[c.n]), b = _hyNum(r[c.e]); return a == null || b == null || (Math.abs(a) <= 180 && Math.abs(b) <= 180); });
  body.forEach(r => {
    const Z = _hyNum(r[c.z]); let x = null;
    if (S.mode === 'xz') x = _hyNum(r[c.x]);
    else if (S.mode === 'pk') { const a = _hyNum(r[c.pk]), b = _hyNum(r[c.pl]); x = a != null && b != null ? a * 100 + b : null; }
    else if (S.mode === 'pk1') x = typeof hyParseX === 'function' ? hyParseX(String(r[c.pk] || '').replace(/^\s*пк\s*/i, '')) : null;
    else { const n = _hyNum(r[c.n]), e = _hyNum(r[c.e]);
      if (n != null && e != null) { if (prev) acc += deg ? Math.hypot((n - prev[0]) * 111320, (e - prev[1]) * 111320 * Math.cos(n * Math.PI / 180)) : Math.hypot(n - prev[0], e - prev[1]); prev = [n, e]; x = acc; } }
    if (x != null && Number.isFinite(x) && Z != null) pts.push({ x: +x.toFixed(2), Z: +Z.toFixed(2) }); else bad++;
  });
  return { pts: pts.sort((a, b) => a.x - b.x), bad };
}
function hySecImpPrev() {
  const el = document.getElementById('hy-simp-prev'); if (!el) return;
  const { pts, bad } = hySecImpPts();
  el.innerHTML = pts.length >= 2 ? `<div class="hyp-ok">✓ Точек: ${pts.length} · длина ${hyF(pts[pts.length - 1].x - pts[0].x, 1)} м · отметки ${hyF(Math.min(...pts.map(q => q.Z)))}…${hyF(Math.max(...pts.map(q => q.Z)))} мБС${bad ? ` · пропущено строк: ${bad}` : ''}</div>${hySecSvg({ data: {} }, pts)}`
    : `<div class="hyp-todo">Не получилось точек — выберите столбцы.${bad ? ` Пропущено строк: ${bad}.` : ''}</div>`;
}
