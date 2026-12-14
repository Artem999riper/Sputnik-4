// ═══════════════════════════════════════════════════════════
// terrain-ui.js — «🧭 Анализ рельефа» (сервер: terrain_analysis.py):
//   горизонтали с подписями (сразу на карте), уклоны (с контурами крутых участков), линии стока
//   (тальвеги), водосбор точки, сравнение со своей съёмкой (разница, объёмы).
// Область — как в «Затоплении» (прямоугольник, полигон, контур из слоя).
// ═══════════════════════════════════════════════════════════
const TA = Object.assign({ mode: 'slope', steep: 10, thr: '', layer: '', hfield: '', snap: 50, interval: 1, clabel: 'major', majorN: 5 },
  (() => { try { return JSON.parse(localStorage.getItem('terrain_opts') || '{}'); } catch (e) { return {}; } })(),
  { res: null, busy: false, ov: null, vec: null, area: '', name: '', point: null });
function _taSave() { try { const { mode, steep, thr, layer, hfield, snap, interval, clabel, majorN, ground } = TA; localStorage.setItem('terrain_opts', JSON.stringify({ mode, steep, thr, layer, hfield, snap, interval, clabel, majorN, ground })); } catch (e) {} }
const TA_MODES = [
  ['contours', '〰', 'Горизонтали', 'сразу на карте, с подписями высот, шаг на выбор'],
  ['slope', '📐', 'Уклоны', 'крутизна склонов по классам, контуры крутых участков'],
  ['flow', '💧', 'Линии стока', 'куда стекает вода (тальвеги), площадь водосбора'],
  ['watershed', '🏞', 'Водосбор точки', 'щёлкните место на карте — что стекает в него (труба, створ)'],
  ['compare', '⚖️', 'Сравнить со съёмкой', 'точки нивелировки/тахеометра против ArcticDEM'],
];
if (TA.mode === 'aspect') TA.mode = 'slope';   // экспозиция убрана
function openTerrainPanel() {
  const b = _demBbox, r = TA.res;
  const card = (on, fn, ic, t, sub) => `<div class="dw-card${on ? ' on' : ''}" onclick="${fn}"><div class="dw-ic">${ic}</div><div><b>${t}</b><div class="dw-sub">${sub}</div></div></div>`;
  const km2 = b ? _dwAreaKm2(b) : 0;
  const ptLayers = (layers || []).filter(l => /"Point"/.test(l.geojson || ''));
  const lay = ptLayers.find(l => l.id === TA.layer) || ptLayers[0];
  const fields = lay && typeof kmlFields === 'function' ? kmlFields(lay) : [];
  let opts = '';
  if (TA.mode === 'contours') opts = `<div style="display:flex;gap:8px;align-items:center;font-size:12px;flex-wrap:wrap">
      <span>Шаг</span><select id="ta-int-s" onchange="_taIntSel(this.value)">${TA_STEPS.map(v => `<option value="${v}" ${+TA.interval === v ? 'selected' : ''}>${String(v).replace('.', ',')} м</option>`).join('')}<option value="custom" ${TA_STEPS.includes(+TA.interval) ? '' : 'selected'}>свой…</option></select>
      <input id="ta-int" type="text" inputmode="decimal" value="${esc(String(TA.interval).replace('.', ','))}" style="width:64px;${TA_STEPS.includes(+TA.interval) ? 'display:none' : ''}" oninput="_taMajorHint()">
      <span style="margin-left:8px">Утолщённая — каждая</span><select id="ta-major" onchange="TA.majorN=+this.value;_taSave();_taMajorHint();_taReMajor()">${[[2, '2-я'], [4, '4-я'], [5, '5-я'], [10, '10-я'], [0, 'нет утолщённых']].map(([v, t]) => `<option value="${v}" ${+TA.majorN === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <span id="ta-major-h" style="color:var(--tx3)"></span></div>
      <div style="display:flex;gap:8px;align-items:center;font-size:12px;flex-wrap:wrap"><span>Подписи</span><select id="ta-clabel" onchange="TA.clabel=this.value;_taSave();_taContourLabels()">${[['major', 'утолщённых'], ['all', 'всех горизонталей'], ['none', 'без подписей']].map(([v, t]) => `<option value="${v}" ${TA.clabel === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div style="font-size:10px;color:var(--tx3)">Высоты — ArcticDEM в БСВ-77; на открытой местности точность ±1–2 м, в лесу и у построек хуже, поэтому шаг мельче 0,5 м — скорее для картинки. Утолщение можно менять и после расчёта — без пересчёта.</div>`;
  if (TA.mode === 'slope') opts = `<label style="display:flex;gap:6px;align-items:center;font-size:12px;text-transform:none;font-weight:500;margin:0">Контуры крутых участков: уклон от <input id="ta-steep" type="number" min="1" max="60" step="1" value="${TA.steep}" style="width:64px"> °</label>`;
  if (TA.mode === 'flow') opts = `<label style="display:flex;gap:6px;align-items:center;font-size:12px;text-transform:none;font-weight:500;margin:0">Показывать сток с водосбором от <input id="ta-thr" type="text" inputmode="decimal" placeholder="авто" value="${esc(String(TA.thr || ''))}" style="width:70px"> км²</label>
      <div style="font-size:10px;color:var(--tx3)">Меньше число — больше мелких ручьёв. «Авто» — 1% площади области.</div>`;
  if (TA.mode === 'watershed') opts = `<div style="display:flex;gap:6px;align-items:center;font-size:12px;flex-wrap:wrap"><button class="btn ${TA.point ? 'bs' : 'bp'} bsm" onclick="_taPickPoint()">📍 ${TA.point ? 'Другая точка' : 'Указать точку на карте'}</button>
      <span style="color:var(--tx3)">${TA.point ? TA.point.map(v => v.toFixed(5)).reverse().join(', ') : 'щёлкните на карте место, для которого нужен водосбор'}</span></div>
      <label style="display:flex;gap:6px;align-items:center;font-size:12px;text-transform:none;font-weight:500;margin:0">Притянуть точку к руслу (тальвегу) в радиусе
        <select onchange="TA.snap=+this.value;_taSave()">${[[0, 'не притягивать'], [20, '20 м'], [50, '50 м'], [100, '100 м']].map(([v, t]) => `<option value="${v}" ${+TA.snap === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div style="font-size:10px;color:var(--tx3)">Зачем: если щёлкнуть чуть в стороне от ручья, водосбор получится крошечный (только склон). Притягивание ищет рядом ячейку рельефа с наибольшим стоком. Без притягивания — ровно куда щёлкнули (с точностью до сетки рельефа).</div>`;
  if (TA.mode === 'compare') opts = ptLayers.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px">
      <div class="fg" style="margin:0;flex:1;min-width:160px"><label>Слой с точками съёмки</label><select id="ta-layer" onchange="TA.layer=this.value;_taSave();openTerrainPanel()">${ptLayers.map(l => `<option value="${escAttr(l.id)}" ${l === lay ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
      <div class="fg" style="margin:0;flex:1;min-width:140px"><label>Высота (БСВ-77)</label><select id="ta-h"><option value="">координата Z</option>${fields.map(f => `<option ${f === TA.hfield ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></div></div>
      <div style="font-size:10px;color:var(--tx3)">Точки с высотами импортируйте в «Слоях» (CSV/DXF/Excel, нужная СК). Область — вокруг точек или выберите вручную.</div>`
    : '<div class="dw-info" style="color:var(--red)">Нет слоёв с точками — импортируйте съёмку в «Слоях» (CSV/DXF с высотами).</div>';
  const st = r && r.stats;
  let res = '';
  if (r) {
    const leg = (r.legend || []).map(c => `<div style="display:flex;gap:6px;align-items:center"><span style="width:14px;height:12px;border-radius:2px;background:${c.color};border:1px solid rgba(0,0,0,.2)"></span>
      <span style="flex:1">${esc(c.label)}</span><span style="color:var(--tx3)">${c.pct != null ? c.pct + '%' : ''}${c.area_ha != null ? ' · ' + c.area_ha.toLocaleString('ru-RU') + ' га' : ''}</span></div>`).join('');
    const n = (v, d = 2) => v == null ? '—' : (+v).toLocaleString('ru-RU', { maximumFractionDigits: d });
    const info = { slope: `Средний уклон <b>${n(st.mean, 1)}°</b>, наибольший ${n(st.max, 1)}°. Контуров круче ${n(st.steep, 0)}°: <b>${(r.zones || {}).features ? r.zones.features.length : 0}</b>.`,
      flow: `Линий стока: <b>${st.count}</b> (водосбор от ${n(st.threshold_km2, 3)} км²), площадь области ${n(st.area_km2, 2)} км². Толще — больше водосбор.`,
      watershed: `Водосбор: <b>${n(st.area_km2, 3)} км²</b> (${n(st.area_km2 * 100, 1)} га), отметка в створе ${n(st.outlet_h)} м, наивысшая точка ${n(st.max_h)} м.${st.shift_m != null ? `<br>Створ ${st.shift_m > (st.res || 0) ? `притянут к руслу на <b>${n(st.shift_m, 0)} м</b> от указанной точки (на карте — пунктир)` : 'там, где указали'}.` : ''}`,
      contours: `Горизонталей: <b>${st.count}</b> через <b>${n(st.interval)} м</b>${+TA.majorN ? ` (утолщённые — через ${n(st.interval * TA.majorN)} м)` : ''}, высоты в области от ${n(st.hmin, 1)} до ${n(st.hmax, 1)} м.`,
      compare: `Точек: <b>${st.n}</b>. Разница «съёмка − ArcticDEM»: средняя <b>${n(st.mean)} м</b>, медиана ${n(st.median)}, СКО ${n(st.std)}, RMS ${n(st.rms)}, от ${n(st.min)} до ${n(st.max)} м.
        ${st.area_ha ? `<br>В контуре точек (${n(st.area_ha, 2)} га): съёмка выше ArcticDEM — <b>${n(st.fill, 0)} м³</b>, ниже — <b>${n(-st.cut, 0)} м³</b>.` : ''}
        ${r.overlay ? `<br>Картограмма: красный — съёмка выше, синий — ниже (шкала ±${n(r.overlay.limit)} м).` : ''}` }[TA.res.mode] || '';
    res = `<div class="dw-info" style="margin-top:8px">${info}${st.res ? `<span style="color:var(--tx3)"> Сетка ${n(st.res, 1)} м.</span>` : ''}
      ${st.geoid === false ? '<br><b style="color:var(--red)">⚠️ Высоты не в БСВ-77 (нет файлов геоида на сервере).</b>' : ''}
      ${typeof groundStatHtml === 'function' ? (st.ground ? '<br>' + groundStatHtml(st.ground, true) : '<br><span style="color:var(--tx3)">🌲 Лес и постройки не убирались — высоты как сняты.</span>') : ''}
      ${TA.res.mode === 'compare' && st.ground_cmp && typeof groundCompareHtml === 'function' ? groundCompareHtml(st.ground_cmp) : ''}
      ${leg ? `<div style="display:flex;flex-direction:column;gap:2px;margin-top:6px;font-size:11px">${leg}</div>` : ''}</div>`;
  }
  const vecN = r ? _taVec(r).length : 0;
  showModal('🧭 Анализ рельефа', `<div style="min-width:min(540px,88vw)">
    <div class="dw-h">1. Область</div>
    <div class="dw-grid">
      ${card(TA.area === 'rect', "_taArea('rect')", '▭', 'Прямоугольник', 'два угла на карте')}
      ${card(TA.area === 'polygon', "_taArea('polygon')", '⬠', 'Полигон', 'вершины на карте')}
      ${card(TA.area === 'kml', "_taArea('kml')", '🗂', 'Контур из слоя', 'щёлкните по полигону')}
      ${TA.mode === 'compare' ? card(TA.area === 'pts', "_taArea('pts')", '⚖️', 'Вокруг точек съёмки', 'рамка по слою точек') : ''}
    </div>
    <div class="dw-info">${b ? `✅ ${TA.name ? '«' + esc(TA.name) + '»' : _demClip ? 'Полигон' : 'Прямоугольник'} ≈ ${km2.toFixed(km2 < 1 ? 3 : 1)} км²` : '<span style="color:var(--tx3)">Область ещё не выбрана</span>'}</div>
    <div class="dw-h" style="margin-top:14px">2. Что посчитать</div>
    <div class="dw-grid">${TA_MODES.map(([k, ic, t, sub]) => card(TA.mode === k, k === 'watershed' ? `TA.mode='watershed';_taSave();_taClear();TA.point=null;_demBbox?_taPickPoint():openTerrainPanel()` : `TA.mode='${k}';_taSave();_taClear();openTerrainPanel()`, ic, t, sub)).join('')}</div>
    <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px">${opts}
      <label style="display:flex;gap:6px;align-items:center;font-size:12px;text-transform:none;font-weight:500;margin:0"><input type="checkbox" id="ta-ground" ${(TA.ground != null ? TA.ground : (typeof GR === 'undefined' || GR.on)) ? 'checked' : ''} onchange="TA.ground=this.checked;_taSave();_taClear();openTerrainPanel()">
        🌲 Без леса и построек — высоты земли, а не крон и крыш <a href="#" onclick="closeModal();helpOpen('ground');return false" style="font-size:11px">подробнее</a></label></div>
    <div style="display:flex;align-items:center;gap:8px;margin-top:8px"><div id="ta-st" style="font-size:11px;color:var(--acc);font-weight:700;min-height:14px;flex:1">${TA.busy ? '⏳ Расчёт…' : ''}</div>
      <button class="btn bs bxs" id="ta-cancel" style="color:var(--red);${TA.busy ? '' : 'display:none'}" onclick="if(TA.ac)TA.ac.abort()" title="Прервать расчёт — сервер сразу остановит его">✕ Отменить</button></div>
    ${res}</div>`, [
    { label: 'Закрыть', cls: 'bs', fn: closeModal },
    ...(r ? [{ label: '✕ Убрать', cls: 'bs', fn: () => { _taClear(); openTerrainPanel(); } }] : []),
    ...(vecN ? [{ label: '💾 В слой', cls: 'bs', fn: _taSaveLayer }, { label: '📐 Экспорт…', cls: 'bs', fn: _taExport }] : []),
    { label: '▶ Рассчитать', cls: 'bp', fn: terrainRun },
  ]);
  document.getElementById('mov').classList.add('side');
  _taMajorHint();
}
function _taArea(kind) {
  TA.name = '';
  if (kind === 'kml') { _flPick(nm => { if (nm) { TA.area = 'kml'; TA.name = nm; _taClear(); } openTerrainPanel(); if (nm) _flFit(); }); return; }
  if (kind === 'pts') {
    const l = (layers || []).find(x => x.id === (document.getElementById('ta-layer') || {}).value) || (layers || []).find(x => /"Point"/.test(x.geojson || ''));
    const pts = _taPoints(l, '').map(q => [q[0], q[1]]); if (pts.length < 2) { toast('В слое мало точек', 'warn'); return; }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), px = (Math.max(...xs) - Math.min(...xs)) * 0.1 + 0.0005, py = (Math.max(...ys) - Math.min(...ys)) * 0.1 + 0.0003;
    demClearDraw();
    _demBbox = { minLng: Math.min(...xs) - px, maxLng: Math.max(...xs) + px, minLat: Math.min(...ys) - py, maxLat: Math.max(...ys) + py }; _demClip = null;
    TA.area = 'pts'; TA.name = 'вокруг точек «' + l.name + '»'; _taClear(); openTerrainPanel(); _flFit(); return;
  }
  TA.area = kind;
  window._floodAreaCb = () => { _taClear(); openTerrainPanel(); _flFit(); };
  if (kind === 'rect') demStartDraw(); else demStartPolygon();
}
function _taPoints(l, field) {
  if (!l) return [];
  let gj; try { gj = JSON.parse(l.geojson); } catch (e) { return []; }
  const out = [];
  (gj.features || []).forEach(f => {
    const g = f && f.geometry; if (!g || g.type !== 'Point' || (f.properties || {})._hidden) return;
    const c = g.coordinates;
    const h = field ? (typeof _kaNum === 'function' ? _kaNum((f.properties || {})[field]) : parseFloat((f.properties || {})[field])) : c[2];
    out.push([c[0], c[1], Number.isFinite(+h) && h !== '' && h != null ? +h : null, (f.properties || {}).name || '']);
  });
  return out;
}
let _taPickFn = null;
function _taPickPoint() {
  if (!_demBbox) { toast('Сначала выберите область', 'err'); return; }
  closeModal();
  const bnr = document.getElementById('bnr'), t = document.getElementById('bnr-t');
  if (t) t.textContent = '🏞 Щёлкните место (створ, трубу), для которого нужен водосбор · Esc — отмена';
  if (bnr) { bnr.className = 'show draw'; bnr.style.display = 'flex'; }
  map.getContainer().style.cursor = 'crosshair';
  const done = () => { map.off('click', _taPickFn); _taPickFn = null; document.removeEventListener('keydown', esc, true); map.getContainer().style.cursor = ''; if (bnr) { bnr.className = ''; bnr.style.display = 'none'; } };
  const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(); openTerrainPanel(); } };
  _taPickFn = e => { done(); TA.point = [e.latlng.lng, e.latlng.lat]; terrainRun(); };
  map.on('click', _taPickFn); document.addEventListener('keydown', esc, true);
}
async function terrainRun() {
  if (!_demBbox) { toast('Сначала выберите область', 'err'); return; }
  const body = { mode: TA.mode, bbox: _demBbox, clip: _demClip || null, ground: TA.ground != null ? !!TA.ground : undefined };
  // сила поиска строений — та же, что выбрана в мастере выгрузки (ползунок «🏭 Строения»)
  if (typeof _grStrength === 'function' && _grStrength() !== 50) body.groundAreas = { type: 'FeatureCollection', features: [], strength: _grStrength() };
  const steep = document.getElementById('ta-steep'); if (steep) { TA.steep = +steep.value || 10; body.steep = TA.steep; }
  const ti = document.getElementById('ta-int');
  const tis = document.getElementById('ta-int-s');
  if (tis && tis.value !== 'custom') ti.value = tis.value;
  if (ti) { const v = parseFloat(String(ti.value).replace(',', '.')); if (!(v >= 0.1 && v <= 500)) { toast('Шаг горизонталей — от 0,1 до 500 м', 'err'); return; } TA.interval = v; body.interval = v; }
  const thr = document.getElementById('ta-thr'); if (thr) { TA.thr = thr.value.replace(',', '.'); body.threshold_km2 = parseFloat(TA.thr) || 0; }
  if (TA.mode === 'watershed') { if (!TA.point) { _taPickPoint(); return; } body.point = TA.point; body.snap_m = +TA.snap || 0; }
  if (TA.mode === 'compare') {
    const l = (layers || []).find(x => x.id === (document.getElementById('ta-layer') || {}).value) || (layers || []).find(x => x.id === TA.layer);
    TA.hfield = (document.getElementById('ta-h') || {}).value || ''; TA.layer = l ? l.id : '';
    const pts = _taPoints(l, TA.hfield).filter(q => q[2] != null);
    if (pts.length < 3) { toast(TA.hfield ? `В поле «${TA.hfield}» нет высот` : 'У точек нет высоты Z — выберите поле с высотой', 'err'); return; }
    // область не накрывает точки (нарисована в другом месте) — берём рамку вокруг точек
    const inA = pts.filter(q => q[0] >= _demBbox.minLng && q[0] <= _demBbox.maxLng && q[1] >= _demBbox.minLat && q[1] <= _demBbox.maxLat).length;
    if (inA < Math.min(3, pts.length) || inA < pts.length * 0.5) {
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), px = (Math.max(...xs) - Math.min(...xs)) * 0.1 + 0.0005, py = (Math.max(...ys) - Math.min(...ys)) * 0.1 + 0.0003;
      if (typeof demClearDraw === 'function') demClearDraw();
      _demBbox = { minLng: Math.min(...xs) - px, maxLng: Math.max(...xs) + px, minLat: Math.min(...ys) - py, maxLat: Math.max(...ys) + py }; _demClip = null;
      body.bbox = _demBbox; body.clip = null; TA.area = 'pts'; TA.name = 'вокруг точек «' + l.name + '»';
      toast(`В выбранную область попало ${inA} из ${pts.length} точек — беру область вокруг точек съёмки`, 'ok');
    }
    body.points = pts.map(q => q.slice(0, 3)); TA.ptNames = pts.map(q => q[3]);
  }
  _taSave();
  TA.busy = true; if (document.getElementById('ta-st')) document.getElementById('ta-st').textContent = '⏳ Расчёт…';
  document.querySelectorAll('#mft .btn').forEach(b => b.disabled = true);
  TA.ac = new AbortController(); { const c = document.getElementById('ta-cancel'); if (c) c.style.display = ''; }
  const sse = new EventSource(`${location.origin}/api/events?aux=1`);
  sse.onmessage = e => { try { const d = JSON.parse(e.data); const el = document.getElementById('ta-st'); if (el && (d.type === 'flood_progress' || (d.type === 'dem_progress' && !d.job))) el.textContent = `⏳ ${d.text} (${d.pct}%)`; } catch (x) {} };
  try {
    const r = await fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: TA.ac.signal });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Ошибка сервера');
    j.mode = TA.mode; TA.res = j;
    _taDraw();
    if (TA.mode === 'watershed' && typeof hyBasinFromTA === 'function') hyBasinFromTA(j);   // открыт из гидрологии — площадь в водоток
  } catch (e) { if (e.name === 'AbortError') toast('⏹ Расчёт отменён', 'ok'); else toast('❌ ' + e.message, 'err'); }
  finally { sse.close(); TA.busy = false; TA.ac = null; openTerrainPanel(); }
}
function _taClear() {
  _taContourLabelsOff();
  if (TA.ov) { try { map.removeLayer(TA.ov); } catch (e) {} TA.ov = null; }
  if (TA.vec) { try { map.removeLayer(TA.vec); } catch (e) {} TA.vec = null; }
  TA.res = null;
}
// Векторные результаты (для слоя/экспорта)
function _taVec(r) {
  if (r.contours) return r.contours.features;
  if (r.zones) return r.zones.features;
  if (r.lines) return r.lines.features;
  if (r.polygon) return r.polygon.features;
  if (r.points) return r.points.features.map((f, i) => ({ ...f, properties: { name: (TA.ptNames || [])[i] || `Т${i + 1}`, ...f.properties } }));
  return [];
}
function _taDraw() {
  const r = TA.res; if (!r) return;
  if (TA.ov) { try { map.removeLayer(TA.ov); } catch (e) {} } if (TA.vec) { try { map.removeLayer(TA.vec); } catch (e) {} }
  if (r.overlay && r.overlay.png) TA.ov = L.imageOverlay('data:image/png;base64,' + r.overlay.png, r.overlay.bounds, { opacity: 0.85, interactive: false }).addTo(map);
  const feats = _taVec(r);
  if (r.contours) { _taDrawContours(r); return; }
  const dzColor = dz => dz == null ? '#9ca3af' : dz > 0.5 ? '#dc2626' : dz > 0.15 ? '#f87171' : dz < -0.5 ? '#2563eb' : dz < -0.15 ? '#60a5fa' : '#16a34a';
  TA.vec = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: f => r.lines ? { color: '#0284c7', weight: [0, 1.5, 2.5, 4][(f.properties || {}).class || 1], opacity: 0.95 }
      : r.polygon ? { color: '#0369a1', weight: 3, fillColor: '#38bdf8', fillOpacity: 0.25 }
      : { color: '#b91c1c', weight: 2, fillColor: '#ef4444', fillOpacity: 0.15, dashArray: '5 4' },
    pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 6, color: '#fff', weight: 1.5, fillColor: dzColor(f.properties.dz), fillOpacity: 1 }),
    onEachFeature: (f, ly) => { const p = f.properties || {};
      ly.bindTooltip(r.points ? `${esc(p.name || '')}<br>съёмка ${p.h} м · ArcticDEM ${p.dem ?? '—'} м<br><b>разница ${p.dz == null ? '—' : (p.dz > 0 ? '+' : '') + p.dz + ' м'}</b>`
        : r.lines ? `Сток · водосбор ${p.catchment_km2} км²` : r.polygon ? `Водосбор ${(r.stats.area_km2 || 0).toLocaleString('ru-RU')} км²` : `${esc(p.name || '')} · ${p.area_ha} га`, { sticky: true }); },
  }).addTo(map);
  if (r.outlet) {
    const sh = r.stats && r.stats.shift_m;
    if (TA.point && sh > ((r.stats && r.stats.res) || 0)) {
      L.polyline([[TA.point[1], TA.point[0]], [r.outlet[1], r.outlet[0]]], { color: '#0369a1', weight: 2, dashArray: '4 4' }).addTo(TA.vec);
      L.circleMarker([TA.point[1], TA.point[0]], { radius: 5, color: '#0369a1', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('указанная точка').addTo(TA.vec);
    }
    L.circleMarker([r.outlet[1], r.outlet[0]], { radius: 8, color: '#fff', weight: 2, fillColor: '#0369a1', fillOpacity: 1 }).bindTooltip(sh > ((r.stats && r.stats.res) || 0) ? `створ — притянут к руслу на ${Math.round(sh)} м` : 'створ').addTo(TA.vec);
  }
}
function _taName() {
  const r = TA.res, n = r.stats || {};
  return { contours: `Горизонтали через ${String(n.interval).replace('.', ',')} м`, slope: `Уклоны ≥ ${n.steep}°`, flow: 'Линии стока', watershed: `Водосбор ${(n.area_km2 || 0).toLocaleString('ru-RU')} км²`, compare: 'Съёмка − ArcticDEM' }[r.mode] || 'Анализ рельефа';
}
async function _taSaveLayer() {
  const feats = _taVec(TA.res); if (!feats.length) return;
  const name = (prompt('Название слоя:', _taName()) || '').trim(); if (!name) return;
  const color = { contours: '#b45309', slope: '#dc2626', flow: '#0284c7', watershed: '#0369a1', compare: '#16a34a' }[TA.res.mode] || '#2563eb';
  const r = await fetch(`${API}/layers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, color, geojson: JSON.stringify({ type: 'FeatureCollection', features: feats }) }) });
  if (!r.ok) return;
  layers = asArr(await fetch(`${API}/layers`).then(x => x.json()).catch(() => layers), layers);
  try { renderLP(); renderLayerGroups(); } catch (e) {}
  toast(`💾 Слой «${name}» создан`, 'ok');
}
function _taExport() {
  const feats = _taVec(TA.res); if (!feats.length) return;
  const pts = TA.res.points;
  const parts = pts
    ? [{ name: 'СЪЁМКА_МИНУС_ARCTICDEM', color: '#16a34a', features: feats.map(f => ({ ...f, properties: { ...f.properties, name: `${f.properties.name || ''} ${f.properties.dz == null ? '' : (f.properties.dz > 0 ? '+' : '') + f.properties.dz}`.trim() } })) }]
    : TA.res.contours ? [{ name: 'ГОРИЗОНТАЛИ_ОСНОВНЫЕ', color: '#b45309', features: feats.filter(f => !f.properties.major) }, { name: 'ГОРИЗОНТАЛИ_УТОЛЩЕННЫЕ', color: '#7c2d12', features: feats.filter(f => f.properties.major) }]
    : [{ name: { slope: 'КРУТЫЕ_УЧАСТКИ', flow: 'ЛИНИИ_СТОКА', watershed: 'ВОДОСБОР' }[TA.res.mode] || 'АНАЛИЗ', color: '#0284c7', features: feats }];
  kmlExportDialog([{ key: 'all', label: _taName(), parts }], _taName().replace(/[^\wа-яё0-9.,-]+/gi, '_'));
}

// ── Горизонтали на карте: линии + подписи высот вдоль линий ──
// Подписи ставятся заново при сдвиге и масштабе: примерно через 320 px вдоль линии,
// только в видимой части, текст повёрнут по линии и не «вверх ногами».
const TA_STEPS = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 50];
function _taIntSel(v) {
  const i = document.getElementById('ta-int'); if (!i) return;
  if (v === 'custom') { i.style.display = ''; i.focus(); i.select(); } else { i.style.display = 'none'; i.value = String(v).replace('.', ','); }
  _taMajorHint();
}
// «утолщённые — через N м»
function _taMajorHint() {
  const el = document.getElementById('ta-major-h'), i = document.getElementById('ta-int'); if (!el || !i) return;
  const st = parseFloat(String(i.value).replace(',', '.')), k = +TA.majorN;
  el.textContent = k && st > 0 ? `→ через ${String(Math.round(st * k * 1000) / 1000).replace('.', ',')} м` : '';
}
// утолщённые по выбору: отметка кратна «шаг × N» (без пересчёта на сервере)
function _taIsMajor(h, step) { const k = +TA.majorN; if (!k || !(step > 0)) return false; return Math.round(Math.round(h / step) % k) === 0; }
function _taReMajor() {
  const r = TA.res; if (!r || !r.contours) return;
  const step = r.stats.interval;
  r.contours.features.forEach(f => { f.properties.major = _taIsMajor(f.properties.h, step); });
  if (TA.vec) { try { map.removeLayer(TA.vec); } catch (e) {} }
  _taDrawContours(r);
  if (document.getElementById('ta-major')) openTerrainPanel();   // сводка в окне — с новым утолщением
}
function _taDrawContours(r) {
  const feats = r.contours.features;
  feats.forEach(f => { f.properties.major = _taIsMajor(f.properties.h, r.stats.interval); });
  TA.vec = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
    style: f => f.properties.major ? { color: '#fbbf24', weight: 2.2, opacity: 0.95 } : { color: '#fde68a', weight: 1, opacity: 0.85 },
    onEachFeature: (f, ly) => ly.bindTooltip(`Горизонталь <b>${String(f.properties.h).replace('.', ',')} м</b>`, { sticky: true }),
  }).addTo(map);
  _taContourLabels();
  if (!TA._lblOn) { TA._lblOn = true; map.on('moveend zoomend', _taContourLabels); }
}
function _taContourLabelsOff() {
  if (TA.lbl) { try { map.removeLayer(TA.lbl); } catch (e) {} TA.lbl = null; }
  if (TA._lblOn) { map.off('moveend zoomend', _taContourLabels); TA._lblOn = false; }
}
function _taContourLabels() {
  if (TA.lbl) { try { map.removeLayer(TA.lbl); } catch (e) {} TA.lbl = null; }
  const r = TA.res; if (!r || !r.contours || TA.clabel === 'none') return;
  const size = map.getSize(), pad = 20, STEP = 320, MAX = 250;
  const out = [];
  const inView = p => p.x > pad && p.y > pad && p.x < size.x - pad && p.y < size.y - pad;
  for (const f of r.contours.features) {
    if (out.length >= MAX) break;
    const pr = f.properties; if (TA.clabel === 'major' && !pr.major) continue;
    const g = f.geometry, lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const c of lines) {
      const pts = c.map(q => map.latLngToContainerPoint([q[1], q[0]]));
      let acc = STEP * 0.5;   // первая подпись — не у самого края линии
      for (let i = 1; i < pts.length && out.length < MAX; i++) {
        const a = pts[i - 1], b = pts[i], d = a.distanceTo(b); if (!d) continue;
        let t = acc;
        while (t <= d) {
          const p = L.point(a.x + (b.x - a.x) * t / d, a.y + (b.y - a.y) * t / d);
          if (inView(p)) {
            let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
            if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
            out.push({ ll: map.containerPointToLatLng(p), ang, h: pr.h, major: pr.major });
          }
          t += STEP;
        }
        acc = t - d;
      }
    }
  }
  TA.lbl = L.layerGroup(out.map(o => L.marker(o.ll, { interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'ta-clbl', iconSize: null, html: `<span class="${o.major ? 'mj' : ''}" style="transform:translate(-50%,-50%) rotate(${o.ang.toFixed(1)}deg)">${String(o.h).replace('.', ',')}</span>` }) }))).addTo(map);
}
