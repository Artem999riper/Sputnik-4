// ═══════════════════════════════════════════════════════════
// flood.js — зоны затопления: область + отметка уровня воды (БСВ-77) →
// синяя заливка всего, что ниже отметки (рельеф ArcticDEM, расчёт на сервере,
// flood_zones.py). Зоны выгружаются в DXF/KML/MIF… или сохраняются слоем.
// Область рисуется теми же инструментами, что и в «Рельефе» (_demBbox/_demClip).
// ═══════════════════════════════════════════════════════════
const FL = Object.assign({ level: '', minArea: 100, water: true, connected: false, slope: false, l0: '', l1: '' },
  (() => { try { return JSON.parse(localStorage.getItem('flood_opts') || '{}'); } catch (e) { return {}; } })(),
  { area: '', result: null, busy: false, layer: null, kmlName: '', axis: null, axisLayer: null, axisDraw: false });
function _flSave() { try { localStorage.setItem('flood_opts', JSON.stringify({ level: FL.level, minArea: FL.minArea, water: FL.water, connected: FL.connected, slope: FL.slope, l0: FL.l0, l1: FL.l1, surfId: FL.surf ? FL.surf.id : '' })); } catch (e) {} }
const _flN = v => parseFloat(String(v).replace(',', '.'));
// Подпись уровня: «12,5 м» или «7 → 12 м» (уклон вдоль реки)
const _flLvlText = st => st && st.levels ? `${_flNum(st.levels[0])} → ${_flNum(st.levels[1])} м` : `${_flNum(st ? st.level : _flLevel())} м`;
const _flLevel = () => parseFloat(String(FL.level).replace(',', '.'));
const _flHa = m2 => m2 >= 1e6 ? (m2 / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' км²' : (m2 / 1e4).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' га';
const _flNum = (v, d = 2) => v == null ? '—' : Number(v).toLocaleString('ru-RU', { maximumFractionDigits: d });

function openFloodPanel() {
  if (typeof demCancelDraw === 'function') demCancelDraw();
  // выбранная раньше своя поверхность — вернуть после перезагрузки страницы
  if (FL.surfId && !FL.surf && !FL._surfTry) { FL._surfTry = true; _flSurfList().then(() => { const s = (FL.surfList || []).find(x => x.id === FL.surfId); if (s) { FL.surf = s; FL.surfMode = true; _flSurfDraw(); if (document.getElementById('fl-status')) openFloodPanel(); } }); }
  const b = _demBbox, r = FL.result, st = r && r.stats;
  const card = (on, fn, ic, t, sub) => `<div class="dw-card${on ? ' on' : ''}" onclick="${fn}"><div class="dw-ic">${ic}</div><div><b>${t}</b><div class="dw-sub">${sub}</div></div></div>`;
  const km2 = b ? _dwAreaKm2(b) : 0;
  const areaInfo = !b ? '<span style="color:var(--tx3)">Область ещё не выбрана</span>'
    : `✅ ${FL.area === 'surface' ? 'Вся поверхность' : FL.kmlName ? 'Полигон «' + esc(FL.kmlName) + '»' : _demClip ? 'Полигон' : 'Прямоугольник'} ≈ ${km2.toFixed(km2 < 1 ? 3 : 1)} км²`;
  const lv = _flLevel();
  const slider = st && st.dem_min != null && st.dem_max != null && st.dem_max > st.dem_min
    ? `<div style="display:flex;gap:8px;align-items:center;margin-top:6px;font-size:11px;color:var(--tx3)">
        <span>${_flNum(st.dem_min, 1)}</span>
        <input id="fl-slider" type="range" min="${Math.floor(st.dem_min * 10) / 10}" max="${Math.ceil(st.dem_max * 10) / 10}" step="0.1" value="${Number.isFinite(lv) ? lv : st.dem_min}" style="flex:1"
          oninput="document.getElementById('fl-level').value=this.value" onchange="_flSetLevel(this.value,true)">
        <span>${_flNum(st.dem_max, 1)}</span></div>
       <div style="font-size:10px;color:var(--tx3)">Высоты в области: ${_flNum(st.dem_min, 1)} … ${_flNum(st.dem_max, 1)} м — двигайте ползунок, пересчёт сразу.</div>` : '';
  const res = !r ? '' : `<div class="dw-info" style="border-color:#93c5fd;background:color-mix(in srgb,#2563eb 8%,var(--s2))">
      🌊 ${st.levels ? 'При уровне воды' : 'При отметке'} <b>${_flLvlText(st)}</b>: затоплено <b>${_flHa(st.flood_m2 || 0)}</b>${st.area_total_m2 ? ` (${_flNum(100 * st.flood_m2 / st.area_total_m2, 1)}% области)` : ''},
      зон: <b>${st.zones}</b>${st.depth_max != null ? `, наибольшая глубина <b>${_flNum(st.depth_max)} м</b>` : ''}.
      ${st.truncated ? `<br>Показаны ${st.zones} крупнейших зон из ${st.zones + st.truncated}.` : ''}
      ${st.dropped_small ? `<br><span style="color:var(--tx3)">Не показано мелких зон (меньше ${_flNum(FL.minArea, 0)} м²): ${st.dropped_small}.</span>` : ''}
      ${st.dropped_isolated ? `<br><span style="color:var(--tx3)">Отброшено замкнутых понижений, не связанных с водой: ${st.dropped_isolated}.</span>` : ''}
      ${st.water_pct > 1 ? `<br><span style="color:var(--tx3)">Нет данных рельефа (вода) на ${_flNum(st.water_pct, 1)}% области${FL.water ? ' — считаются затопленными' : ''}.</span>` : ''}
      ${st.geoid === false ? `<br><b style="color:var(--red)">⚠️ Не удалось перевести высоты в БСВ-77 (нет файлов геоида на сервере) — высоты эллипсоидальные, зоны неточные. Администратору: раздел «Рельеф» → «Служебное».</b>` : ''}
    </div>`;
  const sf = FL.surf, kindRu = { tin: 'треугольники', contours: 'горизонтали', points: 'точки' };
  showModal('🌊 Зона затопления', `<div style="min-width:min(520px,86vw)">
    <div class="dw-h">0. Рельеф</div>
    <div class="dw-grid">
      ${card(!sf && !FL.surfMode, '_flSurfOff()', '🛰', 'ArcticDEM', 'рельеф со спутника, БСВ-77')}
      ${card(!!sf || !!FL.surfMode, '_flSurfModeOn()', '📂', 'Своя поверхность', 'загруженные: треугольники, горизонтали, точки с отметками')}
    </div>
    ${sf || FL.surfMode ? _flSurfListHtml() : ''}
    ${sf ? `<div class="dw-info">📂 <b>${esc(sf.name)}</b>: ${kindRu[sf.kind] || ''}${sf.src && sf.src.faces ? ` (${sf.src.faces} граней)` : ''}, точек ${Number(sf.n).toLocaleString('ru-RU')}, высоты <b>${_flNum(sf.zmin)} … ${_flNum(sf.zmax)} м</b>, сетка ${_flNum(sf.res, 1)} м, площадь ${_flHa(sf.area_m2)}${sf.src && sf.src.flat ? `<br><span style="color:var(--tx3)">Без отметок (на нуле — рамки, подписи) не взято объектов: ${sf.src.flat}.</span>` : ''}<br><span style="color:var(--tx3)">Отметки — как в файле (система высот файла). Затопление считается только по поверхности.</span> <a href="#" onclick="_flSurfPick();return false">другой файл</a></div>` : ''}
    <div class="dw-h" style="margin-top:14px">1. Область расчёта</div>
    <div class="dw-grid">
      ${sf ? card(FL.area === 'surface', '_flSurfArea()', '📂', 'Вся поверхность', 'по контуру файла') : ''}
      ${card(FL.area === 'rect', "_flArea('rect')", '▭', 'Прямоугольник', 'два угла на карте')}
      ${card(FL.area === 'polygon', "_flArea('polygon')", '⬠', 'Полигон', 'вершины на карте')}
      ${card(FL.area === 'kml', "_flArea('kml')", '🗂', 'Полигон из слоя', 'щёлкните по контуру на карте')}
    </div>
    <div class="dw-info">${areaInfo}</div>
    <div class="dw-h" style="margin-top:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">2. Уровень воды, м (${FL.surf ? 'в системе высот файла' : 'БСВ-77'})
      <span class="dw-st${!FL.slope ? ' on' : ''}" onclick="FL.slope=false;_flSave();openFloodPanel()">ровная отметка</span>
      <span class="dw-st${FL.slope ? ' on' : ''}" onclick="FL.slope=true;_flSave();openFloodPanel()">с уклоном вдоль реки</span></div>
    ${FL.slope ? `<div style="display:flex;flex-direction:column;gap:6px;font-size:12px">
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button class="btn ${FL.axis ? 'bs' : 'bp'} bsm" onclick="_flAxisDraw()">〰 ${FL.axis ? 'Перерисовать' : 'Нарисовать'} ось реки</button>
        <span style="color:var(--tx3)">${FL.axis ? `ось: ${FL.axis.length} точек, ${_flNum(_flAxisLen() / 1000, 2)} км` : 'щёлкайте по руслу от начала (вверх по течению) к концу'}</span></div>
      <div style="display:flex;gap:8px;align-items:center"><label style="text-transform:none;font-weight:500;margin:0;display:flex;gap:4px;align-items:center">в начале <input id="fl-l0" inputmode="decimal" value="${esc(String(FL.l0))}" style="width:90px;font-weight:700;text-align:center" onchange="FL.l0=this.value.replace(',','.');_flSave()"></label>
        <label style="text-transform:none;font-weight:500;margin:0;display:flex;gap:4px;align-items:center">в конце <input id="fl-l1" inputmode="decimal" value="${esc(String(FL.l1))}" style="width:90px;font-weight:700;text-align:center" onchange="FL.l1=this.value.replace(',','.');_flSave()"></label> м</div>
      <div style="font-size:10px;color:var(--tx3)">Уровень меняется линейно по длине оси; для каждой точки берётся ближайшее место на оси.</div></div>` : `
    <div style="display:flex;gap:4px;align-items:center">
      <button class="btn bs bsm" onclick="_flStep(-0.5)">−0,5</button><button class="btn bs bsm" onclick="_flStep(-0.1)">−0,1</button>
      <input id="fl-level" type="text" inputmode="decimal" placeholder="например 12,5" value="${esc(String(FL.level))}" style="flex:1;font-size:15px;font-weight:700;text-align:center"
        onchange="_flSetLevel(this.value)" onkeydown="if(event.key==='Enter'){_flSetLevel(this.value);floodRun()}">
      <button class="btn bs bsm" onclick="_flStep(0.1)">+0,1</button><button class="btn bs bsm" onclick="_flStep(0.5)">+0,5</button>
    </div>
    ${slider}`}
    <details style="margin-top:10px"><summary style="cursor:pointer;font-size:11px;color:var(--acc);font-weight:700">Дополнительно</summary>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;font-size:12px">
        <label style="display:flex;gap:6px;align-items:center;text-transform:none;font-weight:500;margin:0">Не показывать зоны меньше
          <input type="number" min="0" step="50" value="${FL.minArea}" style="width:90px" onchange="FL.minArea=Math.max(0,+this.value||0);_flSave()"> м²</label>
        ${sf ? '' : `<label style="display:flex;gap:6px;align-items:center;text-transform:none;font-weight:500;margin:0"><input type="checkbox" ${FL.water ? 'checked' : ''} style="width:auto;margin:0" onchange="FL.water=this.checked;_flSave()">
          Водоёмы (нет данных рельефа) считать затопленными</label>`}
        <label style="display:flex;gap:6px;align-items:center;text-transform:none;font-weight:500;margin:0"><input type="checkbox" ${FL.connected ? 'checked' : ''} style="width:auto;margin:0" onchange="FL.connected=this.checked;_flSave()">
          Только зоны, связанные с водой или краем области (без замкнутых понижений)</label>
      </div></details>
    <div id="fl-status" style="font-size:11px;color:var(--acc);font-weight:700;margin-top:8px;min-height:14px">${FL.busy ? '⏳ Расчёт…' : ''}</div>
    ${res}
  </div>`, [
    { label: 'Закрыть', cls: 'bs', fn: () => { _flPickStop(); closeModal(); } },
    ...(r && r.features.length ? [{ label: '💾 В слой', cls: 'bs', fn: floodSaveLayer }, { label: '📐 В DXF…', cls: 'bs', fn: () => floodExport() }] : []),
    ...(r ? [{ label: '✕ Убрать', cls: 'bs', fn: floodClear }] : []),
    { label: '🌊 Рассчитать', cls: 'bp', fn: floodRun },
  ]);
  document.getElementById('mov').classList.add('side');
}
function _flSetLevel(v, run) {
  FL.level = String(v).replace(',', '.').trim(); _flSave();
  const el = document.getElementById('fl-level'); if (el) el.value = FL.level;
  if (run) floodRun();
}
function _flStep(d) {
  const cur = Number.isFinite(_flLevel()) ? _flLevel() : (FL.result && FL.result.stats.dem_min != null ? Math.round(FL.result.stats.dem_min) : 0);
  _flSetLevel(Math.round((cur + d) * 10) / 10, !!FL.result);
}

// ── Область ────────────────────────────────────────────────
// Рисуем инструментами «Рельефа»; по окончании _demFinalize вызывает window._floodAreaCb
function _flArea(kind) {
  FL.kmlName = '';
  if (kind === 'kml') { _flPick(); return; }
  FL.area = kind;
  window._floodAreaCb = () => { FL.result = null; _flDraw(); openFloodPanel(); _flFit(); };
  if (kind === 'rect') demStartDraw(); else demStartPolygon();
}
let _flPickFn = null, _flPickKey = null;
// cb — что открыть после выбора контура (по умолчанию окно затопления)
function _flPick(cb) {
  const back = cb || openFloodPanel;
  const all = [];
  (layers || []).filter(_dwOnMap).forEach(l => _dwPolys(l).forEach(p => { if (!p.hidden) all.push({ l, p }); }));
  if (!all.length) { toast('На карте не показано ни одного слоя с полигонами — включите нужный слой', 'warn'); return; }
  closeModal();
  const inRing = (lng, lat, r) => { let ins = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [xa, ya] = r[a], [xb, yb] = r[b]; if (((ya > lat) !== (yb > lat)) && lng < (xb - xa) * (lat - ya) / (yb - ya) + xa) ins = !ins; } return ins; };
  const bnr = document.getElementById('bnr'), t = document.getElementById('bnr-t');
  if (t) t.textContent = '🌊 Щёлкните по полигону — он станет областью расчёта · Esc — отмена';
  if (bnr) { bnr.className = 'show draw'; bnr.style.display = 'flex'; }
  const el = map.getContainer(); el.style.cursor = 'pointer';
  _flPickFn = ev => {
    if (ev.target.closest && ev.target.closest('.leaflet-control,#bnr')) return;
    ev.stopPropagation(); ev.preventDefault();
    const ll = map.mouseEventToLatLng(ev);
    const hit = all.filter(h => inRing(ll.lng, ll.lat, h.p.ring)).sort((a, b) => _dwRingArea(a.p.ring) - _dwRingArea(b.p.ring))[0];
    if (!hit) { toast('Здесь нет полигона', 'warn'); return; }
    const ring = hit.p.ring;
    demClearDraw();
    _demBbox = { minLat: Math.min(...ring.map(c => c[1])), maxLat: Math.max(...ring.map(c => c[1])), minLng: Math.min(...ring.map(c => c[0])), maxLng: Math.max(...ring.map(c => c[0])) };
    _demClip = { type: 'Polygon', coordinates: [ring.map(c => [c[0], c[1]])] };
    if (back === openFloodPanel) { FL.area = 'kml'; FL.kmlName = hit.p.name; FL.result = null; }
    _flPickStop(); if (back === openFloodPanel) { _flDraw(); openFloodPanel(); _flFit(); } else back(hit.p.name);
  };
  _flPickKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); _flPickStop(); back(); } };
  el.addEventListener('click', _flPickFn, true);
  document.addEventListener('keydown', _flPickKey, true);
}
function _flPickStop() {
  if (!_flPickFn) return;
  const el = map.getContainer();
  el.removeEventListener('click', _flPickFn, true); document.removeEventListener('keydown', _flPickKey, true);
  _flPickFn = _flPickKey = null; el.style.cursor = '';
  const bnr = document.getElementById('bnr'); if (bnr) { bnr.className = ''; bnr.style.display = 'none'; }
}

// ── Расчёт ─────────────────────────────────────────────────
async function floodRun() {
  const inp = document.getElementById('fl-level'); if (inp) _flSetLevel(inp.value);
  ['l0', 'l1'].forEach(k => { const e = document.getElementById('fl-' + k); if (e) FL[k] = e.value.replace(',', '.'); });
  if (!_demBbox) { toast('Сначала выберите область расчёта', 'err'); return; }
  let level = _flLevel(), extra = {};
  if (FL.slope) {
    const a = _flN(FL.l0), b = _flN(FL.l1);
    if (!FL.axis || FL.axis.length < 2) { toast('Нарисуйте ось реки (от начала к концу)', 'err'); return; }
    if (!Number.isFinite(a) || !Number.isFinite(b)) { toast('Введите отметки в начале и в конце', 'err'); return; }
    extra = { levels: [a, b], axis: FL.axis }; level = Math.max(a, b);
  }
  if (!Number.isFinite(level)) { toast('Введите отметку уровня воды, м (БСВ-77)', 'err'); inp && inp.focus(); return; }
  if (FL.busy) return;
  FL.busy = true;
  const stEl = () => document.getElementById('fl-status');
  if (stEl()) stEl().textContent = '⏳ Расчёт…';
  document.querySelectorAll('#mft .btn').forEach(b => b.disabled = true);
  // кнопка «✕ Отменить» рядом со статусом (сервер сразу остановит расчёт)
  FL.ac = new AbortController();
  if (stEl() && !document.getElementById('fl-cancel')) stEl().insertAdjacentHTML('afterend', '<button class="btn bs bxs" id="fl-cancel" style="color:var(--red);margin-top:4px" onclick="if(FL.ac)FL.ac.abort()">✕ Отменить расчёт</button>');
  const sse = new EventSource(`${location.origin}/api/events?aux=1`);
  sse.onmessage = e => { try { const d = JSON.parse(e.data); if ((d.type === 'flood_progress' || d.type === 'dem_progress') && stEl()) stEl().textContent = `⏳ ${d.text} (${d.pct}%)`; } catch (x) {} };
  try {
    const r = await fetch(`${API}/dem/flood`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bbox: _demBbox, clip: _demClip || null, level, minArea: FL.minArea, waterAsFlood: FL.water, connectedOnly: FL.connected, surface: FL.surf ? FL.surf.id : undefined, ...extra }), signal: FL.ac.signal });
    const j = await r.json().catch(() => ({}));
    if (r.status === 410) { _flSurfOff(true); }   // поверхность на сервере уже не хранится
    if (!r.ok) throw new Error(j.error || 'Ошибка сервера');
    const first = !FL.result;
    FL.result = j;
    _flDraw();
    if (first) setTimeout(_flFit, 50);
    if (!j.features.length) toast(`При уровне ${_flLvlText(j.stats)} затопленных зон нет`, 'warn');
  } catch (e) {
    if (e.name === 'AbortError') toast('⏹ Расчёт отменён', 'ok'); else toast('❌ ' + e.message, 'err');
  } finally {
    sse.close(); FL.busy = false; FL.ac = null; document.getElementById('fl-cancel')?.remove();
    if (document.getElementById('fl-status')) openFloodPanel();
  }
}
// Показать область расчёта в свободной от окна части карты
function _flFit() {
  const b = _demBbox; if (!b || typeof _dwFit !== 'function') return;
  _dwFit([[[b.minLng, b.minLat], [b.maxLng, b.maxLat]]]);
}
// Синяя заливка на карте; щелчок по зоне — её параметры и выгрузка
function _flDraw() {
  if (FL.layer) { try { map.removeLayer(FL.layer); } catch (e) {} FL.layer = null; }
  const r = FL.result; if (!r || !r.features.length) return;
  FL.layer = L.geoJSON(r, {
    style: { color: '#1d4ed8', weight: 1, opacity: 0.9, fillColor: '#2563eb', fillOpacity: 0.45 },
    onEachFeature: (f, ly) => {
      const p = f.properties;
      ly.bindTooltip(`<b>${esc(p.name)}</b><br>${_flHa(p.area_m2)}${p.depth_max != null ? `<br>глубина до ${_flNum(p.depth_max)} м (средн. ${_flNum(p.depth_mean)} м)` : ''}`, { sticky: true });
      const menu = e => {
        L.DomEvent.stopPropagation(e);
        const oe = e.originalEvent; if (oe) oe.preventDefault();
        window._ctxKeepUntil = Date.now() + 400;
        ly.closeTooltip();      // тот же клик не должен сразу закрыть меню
        showCtx(oe.clientX, oe.clientY, [
          { i: '🌊', l: `<b>${esc(p.name)}</b> <span style="color:var(--tx3);font-weight:400">${_flHa(p.area_m2)}</span>`, f: null, html: true },
          { sep: true },
          { i: '📐', l: 'Выгрузить эту зону (DXF…)', f: () => floodExport(f) },
          { i: '📐', l: 'Выгрузить все зоны (DXF…)', f: () => floodExport() },
          { i: '🔍', l: 'Приблизить', f: () => map.flyToBounds(ly.getBounds(), { padding: [60, 60], maxZoom: 17 }) },
        ]);
      };
      ly.on('click', menu); ly.on('contextmenu', menu);
    },
  }).addTo(map);
}
// ── своя поверхность (surface.js): DXF — треугольники 3DFACE, горизонтали с отметками, 3D-линии, точки;
// текст X Y Z. Сервер строит растр (по треугольникам) и хранит сутки; затопление считается по нему ──
function _flSurfPick() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.dxf,.txt,.csv,.xyz,.dat';
  i.onchange = () => { if (i.files[0]) _flSurfLoad(i.files[0]); }; i.click();
}
function _flXyzCrs(name) {
  return new Promise(resolve => {
    const st = (typeof crspRecall === 'function' && crspRecall('import')) || { sys: 'msk', zone: 'auto' };
    showModal('📂 ' + esc(name) + ' — система координат', `<div style="min-width:min(460px,86vw)"><div class="vl-hint" style="margin-bottom:6px">Строки «X Y Z» (или «номер X Y Z»): разделитель — пробел, табуляция, «;» или «,».</div>
      ${crspHtml('flz', st)}<label style="display:flex;gap:6px;align-items:center;margin-top:8px;text-transform:none;font-weight:500"><input type="checkbox" id="flz-swap" style="width:auto;margin:0"> Первая координата — на север (геодезический порядок X, Y)</label></div>`,
      [{ label: 'Отмена', cls: 'bs', fn: () => { closeModal(); resolve(null); } },
       { label: 'Построить поверхность', cls: 'bp', fn: () => { let crs; try { const s = crspRead('flz'); crs = crsServerKey(s); crspRemember('import', s); } catch (e) { toast('❌ ' + e.message, 'err'); return; }
         const swap = !!(document.getElementById('flz-swap') || {}).checked; closeModal(); resolve({ crs, swap }); } }]);
  });
}
async function _flSurfLoad(file) {
  if (typeof loadMskFull === 'function') { try { await loadMskFull(); } catch (e) {} }
  const text = await file.text(), dxf = /\.dxf$/i.test(file.name);
  let body;
  if (dxf) {
    let pv = null;
    try { const r = await fetch(`${API}/layers/import-dxf`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dxfText: text, preview: true }) }); pv = await r.json(); if (!r.ok) { toast(pv.error || 'Ошибка чтения DXF', 'err'); return; } }
    catch (e) { toast('Ошибка чтения DXF', 'err'); return; }
    const opt = await _showDxfCrsModal(pv, file.name); if (!opt) { openFloodPanel(); return; }
    body = { dxfText: text, crs: opt.crs, onlyLayers: opt.onlyLayers, name: file.name };
  } else {
    const opt = await _flXyzCrs(file.name); if (!opt) { openFloodPanel(); return; }
    body = { xyzText: text, crs: opt.crs, swap: opt.swap, name: file.name };
  }
  toast('⏳ Строю поверхность по треугольникам…', 'ok');
  try {
    const r = await fetch(`${API}/dem/surface`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast('❌ ' + (j.error || 'поверхность не построилась'), 'err'); openFloodPanel(); return; }
    FL.surf = j; FL.surfMode = true; _flSave(); await _flSurfList(); FL.result = null; if (FL.layer) { try { map.removeLayer(FL.layer); } catch (e) {} FL.layer = null; }
    _flSurfArea(true);
    if (!Number.isFinite(_flLevel())) FL.level = String(Math.round((j.zmin + (j.zmax - j.zmin) * 0.3) * 10) / 10);
    toast(`📂 Поверхность готова: высоты ${_flNum(j.zmin)} … ${_flNum(j.zmax)} м`, 'ok');
  } catch (e) { toast('❌ ' + e.message, 'err'); openFloodPanel(); }
}
// ── список загруженных поверхностей (общий, хранится на сервере рядом с базой 30 дней) ──
async function _flSurfList() {
  try { const r = await fetch(`${API}/dem/surfaces`); FL.surfList = r.ok ? await r.json() : []; } catch (e) { FL.surfList = FL.surfList || []; }
  return FL.surfList;
}
async function _flSurfModeOn() { FL.surfMode = true; await _flSurfList(); openFloodPanel(); }
function _flSurfListHtml() {
  const L = FL.surfList, cur = FL.surf && FL.surf.id, kindRu = { tin: 'треугольники', contours: 'горизонтали', points: 'точки' };
  if (!L) { _flSurfList().then(() => { if (document.getElementById('fl-status')) openFloodPanel(); }); }
  const dt = s => { try { return new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  return `<div class="dw-info" style="padding:6px 8px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px"><b style="flex:1">Загруженные поверхности</b><button class="btn bp bxs" onclick="_flSurfPick()">📂 Загрузить файл…</button></div>
    ${!L ? '<div style="color:var(--tx3)">⏳ Список…</div>' : !L.length ? '<div style="color:var(--tx3)">Пока нет — загрузите DXF (треугольники, горизонтали, точки с отметками) или текст X Y Z.</div>'
      : `<div style="max-height:180px;overflow:auto">${L.map(s => `<div class="fl-srow" onclick="_flSurfUse('${escAttr(s.id)}')" style="display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:6px;cursor:pointer;${s.id === cur ? 'background:color-mix(in srgb,var(--acc) 14%,transparent);font-weight:600' : ''}">
          <span>${s.id === cur ? '✅' : '📂'}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escAttr(s.name)}">${esc(s.name)}</span>
          <span style="color:var(--tx3);font-size:11px;white-space:nowrap">${kindRu[s.kind] || ''} · ${_flNum(s.zmin, 1)}…${_flNum(s.zmax, 1)} м · ${_flHa(s.area_m2 || 0)}${s.who ? ' · ' + esc(s.who) : ''}${s.at ? ' · ' + dt(s.at) : ''}</span>
          <button class="btn bs bxs" title="Показать на карте" onclick="event.stopPropagation();_flSurfPeek('${escAttr(s.id)}')">🔍</button>
          <button class="btn bs bxs" title="Удалить поверхность (для всех)" onclick="event.stopPropagation();_flSurfDel('${escAttr(s.id)}')">🗑</button></div>`).join('')}</div>`}
    <div style="font-size:10px;color:var(--tx3);margin-top:3px">Щёлкните строку — считать по этой поверхности. Список общий для всех; поверхность, которую не открывали 30 дней, удаляется.</div></div>`;
}
function _flSurfUse(id) {
  const s = (FL.surfList || []).find(x => x.id === id); if (!s) return;
  FL.surf = s; FL.surfMode = true; _flSave();
  if (FL.layer) { try { map.removeLayer(FL.layer); } catch (e) {} FL.layer = null; }
  _flSurfArea();
}
function _flSurfPeek(id) {
  const s = (FL.surfList || []).find(x => x.id === id); if (!s) return;
  if (FL.surfPeek) { try { map.removeLayer(FL.surfPeek); } catch (e) {} }
  FL.surfPeek = L.geoJSON(s.footprint, { style: { color: '#b45309', weight: 2, dashArray: '3 4', fillOpacity: 0.08 }, interactive: false }).addTo(map);
  setTimeout(() => { if (FL.surfPeek) { try { map.removeLayer(FL.surfPeek); } catch (e) {} FL.surfPeek = null; } }, 8000);
  const b = s.bbox; if (b && typeof _dwFit === 'function') _dwFit([[[b.minLng, b.minLat], [b.maxLng, b.maxLat]]]);
}
async function _flSurfDel(id) {
  const s = (FL.surfList || []).find(x => x.id === id); if (!s) return;
  if (!(await confirmDlg(`Удалить поверхность «${s.name}»? Она пропадёт у всех.`, { okLabel: 'Удалить' }))) { openFloodPanel(); return; }
  const r = await fetch(`${API}/dem/surfaces/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.ok) { if (FL.surf && FL.surf.id === id) _flSurfOff(true); FL.surfMode = true; toast('🗑 Поверхность удалена', 'ok'); }
  await _flSurfList(); openFloodPanel();
}
// область расчёта — вся поверхность (контур файла)
function _flSurfArea(quiet) {
  const sf = FL.surf; if (!sf) return;
  if (typeof demClearDraw === 'function') try { demClearDraw(); } catch (e) {}
  _demBbox = Object.assign({}, sf.bbox);
  const fs = (sf.footprint && sf.footprint.features) || [], m = fs[sf.main != null ? sf.main : 0];
  _demClip = fs.length === 1 && m && m.geometry.type === 'Polygon' ? m.geometry : null;
  FL.area = 'surface'; FL.kmlName = ''; FL.result = null;
  _flSurfDraw(); openFloodPanel(); _flFit();
}
function _flSurfDraw() {
  if (FL.surfLay) { try { map.removeLayer(FL.surfLay); } catch (e) {} FL.surfLay = null; }
  if (FL.surf && FL.surf.footprint) FL.surfLay = L.geoJSON(FL.surf.footprint, { style: { color: '#92400e', weight: 2, dashArray: '6 4', fill: false }, interactive: false }).bindTooltip('Своя поверхность').addTo(map);
}
function _flSurfOff(quiet) {
  FL.surfMode = false;
  if (!FL.surf) { if (!quiet) openFloodPanel(); return; }
  FL.surf = null; _flSave(); _flSurfDraw();
  if (FL.area === 'surface') { FL.area = ''; _demBbox = null; _demClip = null; }
  FL.result = null; if (FL.layer) { try { map.removeLayer(FL.layer); } catch (e) {} FL.layer = null; }
  if (!quiet) openFloodPanel();
}
function floodClear() {
  if (FL.layer) { try { map.removeLayer(FL.layer); } catch (e) {} FL.layer = null; }
  FL.result = null; openFloodPanel();
}

// ── Выгрузка и сохранение ──────────────────────────────────
// Точка подписи внутри полигона: ближайшая к центру из сетки точек внутри контура
function _flLabelPt(ring) {
  const xs = ring.map(c => c[0]), ys = ring.map(c => c[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const ins = (x, y) => { let r = false; for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) { const [xa, ya] = ring[a], [xb, yb] = ring[b]; if (((ya > y) !== (yb > y)) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) r = !r; } return r; };
  if (ins(cx, cy)) return [cx, cy];
  let best = null, bd = Infinity;
  for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
    const x = x0 + (x1 - x0) * i / 16, y = y0 + (y1 - y0) * j / 16;
    if (ins(x, y)) { const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < bd) { bd = d; best = [x, y]; } }
  }
  return best || ring[0];
}
function _flParts(feats) {
  const st = FL.result && FL.result.stats;
  const lv = st && st.levels ? (st.levels[0] + st.levels[1]) / 2 : _flLevel();
  const z = g => g.type === 'Polygon' ? g.coordinates.map(r => r.map(c => [c[0], c[1], lv]))
    : g.coordinates.map(p => p.map(r => r.map(c => [c[0], c[1], lv])));
  const polys = feats.map(f => ({ type: 'Feature', properties: { name: f.properties.name }, geometry: { type: f.geometry.type, coordinates: z(f.geometry) } }));
  const labels = feats.map(f => {
    const p = f.properties, outer = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0]
      : f.geometry.coordinates.slice().sort((a, b) => _dwRingArea(b[0]) - _dwRingArea(a[0]))[0][0];
    return { type: 'Feature', properties: { name: `${p.name}: ${_flHa(p.area_m2)}${p.depth_max != null ? ', h до ' + _flNum(p.depth_max) + ' м' : ''}` },
      geometry: { type: 'Point', coordinates: _flLabelPt(outer) } };
  });
  const bnd = _demClip ? _demClip : { type: 'Polygon', coordinates: [[[_demBbox.minLng, _demBbox.minLat], [_demBbox.maxLng, _demBbox.minLat], [_demBbox.maxLng, _demBbox.maxLat], [_demBbox.minLng, _demBbox.maxLat], [_demBbox.minLng, _demBbox.minLat]]] };
  return [
    { name: 'ЗОНА_ЗАТОПЛЕНИЯ', color: '#2563eb', features: polys },
    { name: 'ЗАТОПЛЕНИЕ_ПОДПИСИ', color: '#1d4ed8', features: labels },
    { name: 'ГРАНИЦА_РАСЧЁТА', color: '#ef4444', features: _demBbox ? [{ type: 'Feature', properties: { name: '' }, geometry: bnd }] : [] },
  ];
}
function floodExport(one) {
  const r = FL.result; if (!r || !r.features.length) { toast('Сначала рассчитайте зоны', 'warn'); return; }
  const lv = _flLvlText(r.stats).replace(/[ м]/g, '').replace(/,/g, '_').replace('→', '-');
  const choices = [];
  if (one) choices.push({ key: 'one', label: `Только ${esc(one.properties.name)} (${_flHa(one.properties.area_m2)})`, parts: _flParts([one]) });
  choices.push({ key: 'all', label: `Все зоны затопления (${r.features.length})`, parts: _flParts(r.features) });
  kmlExportDialog(choices, `Затопление_${lv}м_БСВ77`);
}
async function floodSaveLayer() {
  const r = FL.result; if (!r || !r.features.length) return;
  const lv = r.stats && r.stats.levels ? `${r.stats.levels[0]}…${r.stats.levels[1]}` : _flLevel();
  const name = `Затопление ${_flLvlText(r.stats)} БСВ-77`;
  const feats = r.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: {
    name: f.properties.name, 'Площадь, га': +(f.properties.area_m2 / 1e4).toFixed(3),
    'Глубина макс., м': f.properties.depth_max, 'Глубина средн., м': f.properties.depth_mean, 'Отметка БСВ-77, м': lv } }));
  try {
    const res = await fetch(`${API}/layers`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, color: '#2563eb', geojson: JSON.stringify({ type: 'FeatureCollection', features: feats }) }) });
    if (!res.ok) return;
    const nid = ((await res.json().catch(() => ({}))) || {}).id;
    layers = asArr(await fetch(`${API}/layers`).then(x => x.json()).catch(() => layers), layers);
    if (typeof igmiMark === 'function') await igmiMark(nid);   // зоны затопления — во вкладку «💧 ИГМИ»
    try { renderLP(); renderLayerGroups(); } catch (e) {}
    try { if (typeof kmlPanelOpen !== 'undefined' && kmlPanelOpen) renderKmlPanel(); } catch (e) {}
    toast(`💾 Сохранено слоем «${name}»`, 'ok');
  } catch (e) { toast('Не удалось сохранить слой', 'err'); }
}

// ── Ось реки для уклона воды: щелчки по руслу от начала к концу ──────────────
function _flAxisLen() { const a = FL.axis || []; let d = 0; for (let i = 1; i < a.length; i++) d += map.distance([a[i - 1][1], a[i - 1][0]], [a[i][1], a[i][0]]); return d; }
function _flAxisShow() {
  if (FL.axisLayer) { try { map.removeLayer(FL.axisLayer); } catch (e) {} FL.axisLayer = null; }
  const a = FL.axis; if (!a || !a.length) return;
  const ll = a.map(c => [c[1], c[0]]);
  FL.axisLayer = L.layerGroup([L.polyline(ll, { color: '#0ea5e9', weight: 4, dashArray: '8 5', interactive: false }),
    L.circleMarker(ll[0], { radius: 7, color: '#fff', weight: 2, fillColor: '#0ea5e9', fillOpacity: 1, interactive: false }).bindTooltip('начало', { permanent: true, direction: 'left' }),
    ...(ll.length > 1 ? [L.circleMarker(ll[ll.length - 1], { radius: 7, color: '#fff', weight: 2, fillColor: '#0369a1', fillOpacity: 1, interactive: false }).bindTooltip('конец', { permanent: true, direction: 'right' })] : [])]).addTo(map);
}
let _flAxPts = [], _flAxKey = null;
function _flAxisDraw() {
  closeModal();
  FL.axisDraw = true; _flAxPts = []; FL.axis = null; _flAxisShow();
  const bnr = document.getElementById('bnr'), t = document.getElementById('bnr-t');
  if (t) t.textContent = '〰 Ось реки: щёлкайте по руслу от начала к концу · Enter или ПКМ — готово · Esc — отмена';
  if (bnr) { bnr.className = 'show draw'; bnr.style.display = 'flex'; }
  map.getContainer().style.cursor = 'crosshair';
  map.on('click', _flAxClick); map.on('contextmenu', _flAxDone);
  _flAxKey = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); _flAxDone(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); _flAxPts = []; _flAxDone(); } };
  document.addEventListener('keydown', _flAxKey, true);
}
function _flAxClick(e) {
  const ll = typeof mapSnapLL === 'function' ? mapSnapLL(e.latlng, e) : e.latlng;
  _flAxPts.push(ll); FL.axis = _flAxPts.map(p => [+p.lng.toFixed(7), +p.lat.toFixed(7)]); _flAxisShow();
}
function _flAxDone(e) {
  if (e && e.originalEvent) { e.originalEvent.preventDefault(); L.DomEvent.stopPropagation(e); }
  map.off('click', _flAxClick); map.off('contextmenu', _flAxDone);
  document.removeEventListener('keydown', _flAxKey, true);
  FL.axisDraw = false; map.getContainer().style.cursor = '';
  const bnr = document.getElementById('bnr'); if (bnr) { bnr.className = ''; bnr.style.display = 'none'; }
  FL.axis = _flAxPts.length >= 2 ? _flAxPts.map(p => [+p.lng.toFixed(7), +p.lat.toFixed(7)]) : null;
  if (!FL.axis) toast('Ось не задана — нужно минимум 2 точки', 'warn');
  _flAxisShow(); FL.result = null; _flDraw();
  openFloodPanel();
}
