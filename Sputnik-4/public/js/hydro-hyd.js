// ═══════════════════════════════════════════════════════════
// hydro-hyd.js — подвкладка «🌊 Гидравлика (Прил. Ж)» вкладки «Гидрология».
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
// Н5% для размыва: из гидравлики, если выбран источник «расчёт»
function hyDataForScour(r) {
  const d = Object.assign({}, r.data || {});
  if ((d.src || {}).H5 === 'calc') { const h = hyHydOf(r); d.H5 = h && h.ok && h.levels['5%'] ? h.levels['5%'].H : null; }
  return d;
}

function hyHydHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет створов — добавьте их на вкладке «Створы».</div>';
  if (!HY.sel || !HY.rows.some(r => r.id === HY.sel)) HY.sel = HY.rows[0].id;
  let n = 0;
  const list = hyOrdered().map(g => (g.route ? `<div class="hy-lg">${esc(g.route)}</div>` : '') + g.items.map(r => {
    const h = hyHydOf(r), st = !h ? '<span title="Нет поперечника" style="color:var(--tx3)">○</span>' : h.blocking ? `<span title="${escAttr(h.warnings.join('\n'))}">⛔</span>` : h.warnings.length ? `<span title="${escAttr(h.warnings.join('\n'))}">⚠️</span>` : '✅';
    return `<div class="hy-li${r.id === HY.sel ? ' on' : ''}" onclick="HY.sel=${jsq(r.id)};hyRender()"><span>${++n}. ${r.num ? 'створ ' + esc(r.num) + ' — ' : ''}${esc(r.name || '')}</span>${st}</div>`;
  }).join('')).join('');
  return `<div class="hy-split"><div class="hy-side">${list}
      <div style="padding:8px"><button class="btn bs bsm" style="width:100%" onclick="hySheetsWord()" title="Все листы створов с поперечником — в один документ Word">📄 Приложение Ж в Word</button></div></div>
    <div class="hy-main" id="hy-hyd-main">${hyHydMain(HY.rows.find(r => r.id === HY.sel))}</div></div>`;
}
function hyHydMain(r) {
  const d = r.data || {}, src = d.src || {}, sec = hySectionOf(d), h = hyHydOf(r);
  const segs = (d.segments && d.segments.length) ? d.segments : [{ name: '1', x0: '', x1: '', I: '', n: '' }];
  const secInfo = sec.length ? `${plRu(sec.length, 'точка', 'точки', 'точек')}, ${hyF(sec[sec.length - 1].x - sec[0].x, 0)} м, отметки ${hyF(Math.min(...sec.map(p => p.Z)))}…${hyF(Math.max(...sec.map(p => p.Z)))}` : 'не задан';
  const pk = x => (x === '' || x == null ? '' : `${Math.floor(+x / 100)}+${(+x % 100).toFixed(2)}`);
  return `<div class="hy-h2">${r.num ? 'Створ ' + esc(r.num) + ' — ' : ''}${esc(r.name || '')}${r.pk ? ` <span style="color:var(--tx3);font-weight:500">ПК ${esc(r.pk)}</span>` : ''}</div>
    <div class="hy-box"><div class="hy-bt">Поперечник (морфоствор) <span class="hy-src">${HY_SRC[src.section] || (sec.length ? '✏️ вручную' : '')}</span></div>
      <div style="font-size:12px;margin-bottom:6px">${secInfo}${d.section_note ? ` · <span style="color:var(--tx3)">${esc(d.section_note)}</span>` : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn bs bsm" onclick="hySectionFromMap()" title="Провести линию створа на карте — отметки по рельефу ArcticDEM (БСВ-77)">📡 По рельефу «Спутника»</button>
        <button class="btn bs bsm" onclick="hySectionTable()" title="Таблица: Пикет / Плюс / Отметка или Расстояние / Отметка — вставка из Excel">📥 Таблицей / из Excel</button>
        <button class="btn bs bsm" onclick="hySoundings()" title="Глубины от уровня воды (Ув) по расстоянию — заменяют дно под водой">🌊 Промеры русла${(d.soundings || []).length ? ` (${d.soundings.length})` : ''}</button>
      </div></div>
    <div class="hy-box"><div class="hy-bt">Участки расчёта</div>
      <table class="hy-tbl hy-in"><thead><tr><th>№</th><th>Название</th><th>Начало, ПК</th><th>Конец, ПК</th><th>Уклон I, ‰</th><th>Шероховатость n</th><th></th></tr></thead><tbody>
      ${segs.map((s, i) => `<tr><td class="c">${i + 1}</td><td><input value="${escAttr(s.name ?? '')}" onchange="hySegSet(${i},'name',this.value)"></td>
        <td><input value="${escAttr(pk(s.x0))}" placeholder="${sec.length ? pk(sec[0].x) : ''}" onchange="hySegSet(${i},'x0',this.value)"></td><td><input value="${escAttr(pk(s.x1))}" placeholder="${sec.length ? pk(sec[sec.length - 1].x) : ''}" onchange="hySegSet(${i},'x1',this.value)"></td>
        <td><div style="display:flex;gap:3px"><input value="${escAttr(s.I ?? '')}" onchange="hySegSet(${i},'I',this.value)"><button class="btn bs bxs" onclick="hySlopeFromMap(${i})" title="📡 Уклон по рельефу: провести линию вдоль русла на карте">📡</button></div></td>
        <td><input value="${escAttr(s.n ?? '')}" onchange="hySegSet(${i},'n',this.value)" placeholder="0.04"></td>
        <td>${segs.length > 1 ? `<button class="btn bs bxs" onclick="hySegDel(${i})">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>
      <button class="btn bs bxs" style="margin-top:4px" onclick="hySegAdd()">＋ участок</button>
      <span class="vl-hint" style="margin-left:8px">Пусто в «начале/конце» — весь поперечник. На границе участка — вертикальная стенка, как в программе расчёта отчёта.</span></div>
    <div class="hy-box"><div class="hy-bt">Расчётные расходы, м³/с <span class="hy-src">${HY_SRC[src.Q] || ''}</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${HY_P.map(p => { const calc = src.Q === 'calc', v = calc ? hyQForHyd(r)[p] : (d.Q || {})[p]; return `<label class="hy-q">Q${p}<input value="${escAttr(v ?? '')}" ${calc ? 'readonly title="Из расчёта (подвкладка «Расходы»)"' : ''} onchange="hyQSet('${p}',this.value)"></label>`; }).join('')}</div>
      <div class="vl-hint">${src.Q === 'calc' ? '🧮 Из расчёта максимальных расходов (подвкладка «Расходы», Прил. Г/Д). <a href="#" onclick="hyQToHyd(HY.sel,false);return false">ввести вручную</a>' : 'Ввод или из подвкладки «Расходы» (галочка «→ Ж»).'}</div></div>
    ${h ? hyHydResult(r, h) : '<div class="empty" style="padding:20px">Задайте поперечник — 📡 по рельефу или таблицей.</div>'}`;
}
function hyHydResult(r, h) {
  if (!h.ok) return `<div class="hy-wl" style="padding:8px">${h.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>`;
  const lv = HY_P.filter(p => h.levels[p]), useH5 = ((r.data || {}).src || {}).H5 === 'calc';
  let sheet = null; try { sheet = hydroSheetBuild(r, h); } catch (e) { console.error(e); }
  return `${h.warnings.length ? `<div class="hy-wl">${h.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
    <div class="hy-box"><div class="hy-bt">Уровни и скорости</div>
      ${lv.length ? `<table class="hy-tbl" style="width:auto"><thead><tr><th>Обесп.</th><th>Q, м³/с</th><th>H, мБС</th><th>W, м²</th><th>B, м</th><th>Vср, м/с</th></tr></thead><tbody>
      ${lv.map(p => { const l = h.levels[p]; return `<tr><td class="c">${p}</td><td class="r">${hyF(l.Q)}</td><td class="r"><b>${hyF(l.H)}</b></td><td class="r">${hyF(l.W)}</td><td class="r">${hyF(l.B)}</td><td class="r">${hyF(l.V)}</td></tr>`; }).join('')}</tbody></table>` : '<div class="vl-hint">Введите расходы — уровни снимутся с кривой Q(H).</div>'}
      ${h.levels['5%'] ? `<label style="display:flex;gap:6px;align-items:center;margin-top:6px;text-transform:none;font-weight:500;font-size:12px"><input type="checkbox" ${useH5 ? 'checked' : ''} onchange="hyUseH5(this.checked)"> Н5% = ${hyF(h.levels['5%'].H)} → в расчёт размыва (Приложение И), источник «🧮 расчёт»</label>` : ''}</div>
    <div class="hy-box"><div class="hy-bt" style="display:flex;align-items:center;gap:6px">Лист «Профиль морфометрического створа»<span style="flex:1"></span>
      <button class="btn bs bxs" onclick="hySheetOut('pdf')">🖨 PDF</button><button class="btn bs bxs" onclick="hySheetOut('png')">🖼 PNG</button><button class="btn bs bxs" onclick="hySheetOut('dxf')">📐 DXF</button></div>
      <div class="hy-sheet">${sheet ? hydroSheetSvg(sheet) : ''}</div></div>`;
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
  switchView('map');
  setTimeout(() => {
    const pts = [], line = L.polyline([], { color: '#0891b2', weight: 3, dashArray: '6 4' }).addTo(map), mk = L.layerGroup().addTo(map);
    const fin = ok => { map.off('click', onC); map.off('dblclick', onD); document.removeEventListener('keydown', onK, true); map.getContainer().style.cursor = ''; try { map.doubleClickZoom.enable(); } catch (e) {} map.removeLayer(line); map.removeLayer(mk); _hyDraw = null; switchView('hydro'); setTimeout(() => done(ok ? pts.slice() : null), 150); };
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
  const nm = `Прил. Ж — створ ${String(r.num || r.name || '').replace(/[\\/:*?"<>|]+/g, '_')}`;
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
async function hySheetsWord() {
  const rows = []; hyOrdered().forEach(g => g.items.forEach(r => { const s = _hySheetOf(r); if (s) rows.push(s); }));
  if (!rows.length) { toast('Ни у одного створа нет гидравлического расчёта', 'err'); return; }
  toast('⏳ Листы Приложения Ж…', 'ok');
  let body = '<p style="font-weight:bold;font-size:13pt">Приложение Ж Морфометрические профили и гидравлический расчет</p>';
  for (const s of rows) body += `<p style="text-align:center"><img src="${await hydroSheetPng(s, 1800)}" width="620"></p><br clear="all" style="page-break-before:always">`;
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  const s0 = (sites || []).find(x => x.id === HY.siteId);
  _srWord(body, `Приложение Ж — ${String(s0 ? s0.name : '').replace(/[\\/:*?"<>|]+/g, '_')}`);
}
