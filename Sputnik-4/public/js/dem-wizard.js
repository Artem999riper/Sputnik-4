// ═══════════════════════════════════════════════════════════
// dem-wizard.js — пошаговая выгрузка рельефа и подложки:
//   1. Область (прямоугольник / полигон / линия+буфер / по KML)
//   2. Что выгружать (рельеф+подложка / только рельеф / только подложка)
//   3. Система координат и параметры рельефа
//   4. Подложка (источник, детализация, размер пикселя)
//   5. Проверка и выгрузка
// БСВ-77 и «1 пиксель = 1 метр» включены по умолчанию. Служебное (кэш тайлов,
// папка, геоид) — только администратору.
// ═══════════════════════════════════════════════════════════
const DW = Object.assign({
  step: 1, area: '', what: 'both', projId: '', projUser: false, zone: '',
  interval: 2, grid: 20, jMin: 0.5, jMax: 2, buffer: 100,
  satSource: 'esri', satZoom: 0, satMPP: 1, kml: [],      // kml: [{layerId, idx, name, ring}]
}, (() => { try { const s = JSON.parse(localStorage.getItem('dem_wizard') || '{}'); delete s.step; delete s.kml; delete s.area; return s; } catch (e) { return {}; } })());
try { if (localStorage.getItem('dem_sat_1m') === '0' && !('satMPP' in JSON.parse(localStorage.getItem('dem_wizard') || '{}'))) DW.satMPP = 0; } catch (e) {}
function _dwSave() { try { const { step, kml, area, ...rest } = DW; localStorage.setItem('dem_wizard', JSON.stringify(rest)); } catch (e) {} }
const DW_STEPS = [['area', 'Область'], ['what', 'Что выгрузить'], ['params', 'Параметры'], ['sat', 'Подложка'], ['go', 'Выгрузка']];
const _dwHasRelief = () => DW.what !== 'sat' && DW.what !== 'cache';
const _dwHasSat = () => DW.what === 'both' || DW.what === 'sat';
const _dwStepOn = i => !(i === 4 && !_dwHasSat()) && !(i === 3 && DW.what === 'cache');
// у области есть контур (не прямоугольник) — подложку можно обрезать по нему
const _dwHasContour = () => DW.area === 'polygon' || DW.area === 'line' || DW.area === 'kml' || (DW.area === 'last' && !!_demClip);
const _dwAreaReady = () => DW.area === 'kml' ? DW.kml.length > 0 : !!_demBbox;
const _dwLat = () => DW.area === 'kml' && DW.kml.length ? DW.kml[0].ring.reduce((s, c) => s + c[1], 0) / DW.kml[0].ring.length : _demBbox ? (_demBbox.minLat + _demBbox.maxLat) / 2 : 61;
const _dwRes = z => 156543.034 * Math.cos(_dwLat() * Math.PI / 180) / Math.pow(2, z);   // м/пиксель снимка
// Габарит выгрузки (для КМЛ — по всем выбранным полигонам)
function _dwBbox() {
  if (DW.area !== 'kml') return _demBbox;
  if (!DW.kml.length) return null;
  const pts = DW.kml.flatMap(k => k.ring);
  return { minLat: Math.min(...pts.map(p => p[1])), maxLat: Math.max(...pts.map(p => p[1])), minLng: Math.min(...pts.map(p => p[0])), maxLng: Math.max(...pts.map(p => p[0])) };
}
function _dwAreaKm2(b) { if (!b) return 0; const h = (b.maxLat - b.minLat) * 111320, w = (b.maxLng - b.minLng) * 111320 * Math.cos((b.minLat + b.maxLat) / 2 * Math.PI / 180); return h * w / 1e6; }

// ── Окно ───────────────────────────────────────────────────
function openDEMPanel(step) {
  if (step) DW.step = step;
  if (!_dwStepOn(DW.step)) DW.step = 1;
  const card = (on, onclick, icon, title, sub) => `<div class="dw-card${on ? ' on' : ''}" onclick="${onclick}"><div class="dw-ic">${icon}</div><div><b>${title}</b><div class="dw-sub">${sub}</div></div></div>`;
  const steps = DW_STEPS.map(([k, l], i) => _dwStepOn(i + 1) ? `<div class="dw-st${DW.step === i + 1 ? ' on' : i + 1 < DW.step ? ' done' : ''}" onclick="_dwGo(${i + 1})">${i + 1}. ${l}</div>` : '').filter(Boolean).join('<span class="dw-arr">›</span>');
  let body = '';
  const b = _dwBbox(), km2 = _dwAreaKm2(b);
  const areaInfo = !_dwAreaReady() ? '<span style="color:var(--tx3)">Область ещё не выбрана</span>'
    : DW.area === 'kml' ? (() => { const nl = DW.kml.filter(k => k.line).length, np = DW.kml.length - nl;
        return `✅ Контуров KML: <b>${DW.kml.length}</b>${nl ? ` (полигонов ${np}, линий ${nl} — коридор ±${DW.buffer} м)` : ''}: ${DW.kml.slice(0, 4).map(k => esc(k.name)).join(', ')}${DW.kml.length > 4 ? '…' : ''} · габарит ≈ ${km2.toFixed(1)} км²`; })()
    : `✅ ${({ rect: 'Прямоугольник', polygon: 'Полигон', line: 'Коридор вдоль линии', last: 'Предыдущая область' })[DW.area] || 'Область'} ≈ ${km2.toFixed(km2 < 1 ? 3 : 1)} км²${_demClip ? ' · обрезка по контуру' : ''}`;

  if (DW.step === 1) {
    body = `<div class="dw-h">Какую область выгрузить?</div>
      <div class="dw-grid">
        ${card(DW.area === 'rect', "_dwArea('rect')", '▭', 'Прямоугольник', 'два угла на карте')}
        ${card(DW.area === 'polygon', "_dwArea('polygon')", '⬠', 'Полигон', 'вершины на карте, обрезка по контуру')}
        ${card(DW.area === 'line', "_dwArea('line')", '〰', 'Линия + буфер', 'коридор вдоль трассы')}
        ${card(DW.area === 'kml', "_dwArea('kml')", '🗂', 'По KML', 'полигоны и линии слоёв (линии — с буфером)')}
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:12px">
        <label style="display:flex;gap:6px;align-items:center;text-transform:none;font-weight:500;margin:0" title="Ширина коридора в каждую сторону от линии — для «Линия + буфер» и для линий KML">Буфер линии, м: <input id="dem-buffer" type="number" min="0" step="10" value="${DW.buffer}" style="width:90px" onchange="DW.buffer=Math.max(1,+this.value||100);this.value=DW.buffer;_dwSave();if(DW.area==='kml'){_dwKmlRebuffer();openDEMPanel(1);}"></label>
        ${_demLastBbox ? `<button class="btn bs bsm" onclick="_dwArea('last')">↩ Предыдущая область</button>` : ''}
        ${_dwAreaReady() ? `<button class="btn bs bsm" onclick="demClearDraw();DW.area='';DW.kml=[];_dwKmlShow();openDEMPanel(1)">✕ Сбросить</button>` : ''}
      </div>
      <div class="dw-info">${areaInfo}</div>
      ${DW.area === 'kml' ? _dwKmlListHtml() : ''}`;
  } else if (DW.step === 2) {
    body = `<div class="dw-h">Что выгрузить?</div>
      <div class="dw-grid">
        ${card(DW.what === 'both', "DW.what='both';_dwSave();openDEMPanel(2)", '🏔🛰', 'Рельеф + подложка', 'DXF с горизонталями и точками + спутниковый GeoTIFF')}
        ${card(DW.what === 'relief', "DW.what='relief';_dwSave();openDEMPanel(2)", '🏔', 'Только рельеф', 'DXF: горизонтали и отметки высот (БСВ-77)')}
        ${card(DW.what === 'sat', "DW.what='sat';_dwSave();openDEMPanel(2)", '🛰', 'Только подложка', 'спутниковый снимок GeoTIFF с привязкой')}
        ${isAdminClient() ? card(DW.what === 'cache', "DW.what='cache';_dwSave();openDEMPanel(2)", '📦', 'Только кэш ArcticDEM', 'служебное: скачать тайлы рельефа заранее') : ''}
      </div>${DW.what !== 'cache' ? _dwKmlIncHtml() : ''}`;
  } else if (DW.step === 3) {
    body = `<div class="dw-h">Система координат${_dwHasRelief() ? ' и параметры рельефа' : ''}</div>
      <div class="fgr">
        <div class="fg s2"><label>Система координат</label>
          <select id="dem-proj" onchange="DW.projId=this.value;DW.projUser=true;DW.zone='';_dwSave();_demUpdateZoneSelect()" style="width:100%">${DEM_PROJECTIONS.filter(p => !p.local).map(p => `<option value="${p.id}">${p.label}</option>`).join('')}${DEM_PROJECTIONS.some(p => p.local) ? `<optgroup label="Местные системы объектов">${DEM_PROJECTIONS.filter(p => p.local).map(p => `<option value="${p.id}">${p.label}</option>`).join('')}</optgroup>` : ''}</select>
          <div id="dem-zone-wrap" style="display:none;margin-top:5px;align-items:center;gap:6px"><span style="font-size:11px;color:var(--tx2);white-space:nowrap">Зона:</span>
            <select id="dem-zone" onchange="DW.zone=this.value;_dwSave()" style="flex:1"><option value="">Авто (по центру области)</option></select></div>
          ${(() => { if (DW.projUser) return ''; _dwSuggestProj(); return DW._siteCrs ? `<div style="font-size:10px;color:var(--acc);margin-top:3px">🧭 Система объекта «${esc(DW._siteCrs)}» — подставлена по умолчанию</div>` : ''; })()}
          ${DW.area === 'kml' ? '<div style="font-size:10px;color:var(--tx3);margin-top:3px">Для «Авто» зона подбирается отдельно для каждого полигона.</div>' : ''}
        </div>
        ${_dwHasRelief() ? `
        <div class="fg"><label>Шаг горизонталей, м</label>
          <div style="display:flex;gap:4px"><input id="dem-interval" type="text" inputmode="decimal" value="${DW.interval}" style="flex:1" title="Любое значение; ↑/↓ или колесо — 0.1 → 0.5 → 1 → 2 → 5…"
            onchange="_dwSetInterval(this.value)" onkeydown="if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();_dwSpinInterval(event.key==='ArrowUp'?1:-1)}" onwheel="if(document.activeElement===this){event.preventDefault();_dwSpinInterval(event.deltaY<0?1:-1)}">
            <button class="btn bs bsm" type="button" onclick="_dwSpinInterval(-1)" title="Меньше">−</button><button class="btn bs bsm" type="button" onclick="_dwSpinInterval(1)" title="Больше">+</button></div></div>
        <div class="fg"><label>Шаг сетки отметок, м <span style="text-transform:none;font-weight:400;color:var(--tx3)">(0 — без точек)</span></label>
          <input id="dem-grid-step" type="number" min="0" step="1" list="dw-grid-list" value="${DW.grid}" onchange="DW.grid=Math.max(0,parseInt(this.value)||0);_dwSave()">
          <datalist id="dw-grid-list"><option value="5"><option value="10"><option value="20"><option value="25"><option value="50"><option value="100"><option value="0"></datalist></div>
        <div class="fg s2"><details><summary style="cursor:pointer;font-size:11px;color:var(--acc);font-weight:700">Дополнительно: разброс точек в плане (имитация пикетажа)</summary>
          <div style="display:flex;gap:8px;align-items:center;margin-top:6px;font-size:12px">от <input id="dem-jitter-min" type="number" min="0" step="0.1" value="${DW.jMin}" style="width:80px" onchange="DW.jMin=+this.value||0;_dwSave()">
            до <input id="dem-jitter-max" type="number" min="0" step="0.1" value="${DW.jMax}" style="width:80px" onchange="DW.jMax=+this.value||0;_dwSave()"> м
            <span style="color:var(--tx3);font-size:10px">0 / 0 — строгая сетка</span></div></details></div>
        <div class="fg s2" style="font-size:11px;color:var(--tx3)">Высоты — в Балтийской системе (БСВ-77, по геоиду EGM2008).</div>
        <div class="fg s2"><div class="sit-box${DW.tin ? ' on' : ''}"><label class="sit-h"><input type="checkbox" ${DW.tin ? 'checked' : ''} onchange="DW.tin=this.checked;_dwSave();openDEMPanel(3)"> ▲ Поверхность треугольниками, раскраска по высотам
          <small>в DXF — отдельный слой POVERHNOST_TIN: треугольники (3DFACE) с отметками в вершинах, цвет — от синего (низ) через зелёный и жёлтый к коричневому (верх). В AutoCAD / Civil сразу видна поверхность; слой можно выключить</small></label>
          ${DW.tin ? `<div class="sit-row"><label>Шаг сетки <select onchange="DW.tinStep=+this.value;_dwSave()">${[[0, 'авто (до ~300 тыс. треугольников)'], [2, '2 м'], [5, '5 м'], [10, '10 м'], [20, '20 м'], [50, '50 м']].map(([v, t]) => `<option value="${v}" ${(+DW.tinStep || 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <span class="sit-hint">мельче шаг — подробнее, но тяжелее файл (1 км² при 5 м ≈ 80 тыс. треугольников)</span></div>` : ''}</div></div>
        ${typeof groundWizardHtml === 'function' ? groundWizardHtml() : ''}
        ${typeof sitWizardHtml === 'function' ? sitWizardHtml() : ''}` : ''}
      </div>
      ${isAdminClient() ? _dwAdminHtml() : ''}`;
  } else if (DW.step === 4) {
    const so4 = DEM_SAT_SOURCES.find(s => s.id === DW.satSource) || {};
    // у топокарт уровни — только до родного (GGC 500 m — z14)
    const zs = so4.maxZoom ? [so4.maxZoom - 3, so4.maxZoom - 2, so4.maxZoom - 1, so4.maxZoom].filter(z => z >= 8) : [14, 15, 16, 17, 18, 19];
    if (so4.maxZoom && DW.satZoom > so4.maxZoom) DW.satZoom = 0;
    body = `<div class="dw-h">Спутниковая подложка</div>
      <div class="fgr">
        <div class="fg s2"><label>Источник снимков</label><select id="dem-sat-source" onchange="DW.satSource=this.value;_dwSave();openDEMPanel(4)" style="width:100%">${DEM_SAT_SOURCES.map(s => `<option value="${s.id}" ${DW.satSource === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}</select></div>
        <div class="fg s2"><label>Детализация снимка</label><select id="dem-sat-zoom" onchange="DW.satZoom=+this.value;_dwSave();openDEMPanel(4)" style="width:100%">
          <option value="0" ${!DW.satZoom ? 'selected' : ''}>Авто — подобрать под размер области</option>
          ${zs.map(z => `<option value="${z}" ${DW.satZoom === z ? 'selected' : ''}>z${z} — ~${_dwRes(z).toFixed(_dwRes(z) < 1 ? 2 : 1)} м/пиксель${z === 17 ? ' (подробно)' : z >= 18 ? ' (максимум, есть не везде)' : ''}</option>`).join('')}
        </select></div>
        <div class="fg s2"><label>Размер пикселя готовой подложки</label><select id="dem-sat-mpp" onchange="DW.satMPP=+this.value;_dwSave();openDEMPanel(4)" style="width:100%">
          <option value="5" ${DW.satMPP === 5 ? 'selected' : ''}>5 м — для топокарт 1:100 000 и мельче (масштаб вставки ×5)</option>
          <option value="2" ${DW.satMPP === 2 ? 'selected' : ''}>2 м — для топокарт 1:25 000 – 1:50 000 (масштаб вставки ×2)</option>
          <option value="1" ${DW.satMPP === 1 ? 'selected' : ''}>1 м — для МенуГЕО/AutoCAD: масштаб при вставке сразу верный</option>
          <option value="0.5" ${DW.satMPP === 0.5 ? 'selected' : ''}>0,5 м — детальнее (в МенуГЕО масштаб вставки ×0,5)</option>
          <option value="0.25" ${DW.satMPP === 0.25 ? 'selected' : ''}>0,25 м — очень детально (масштаб ×0,25)</option>
          <option value="0" ${!DW.satMPP ? 'selected' : ''}>Как в снимке (без пересчёта)</option>
        </select></div>
      </div>
      ${_dwHasContour() ? `<div style="margin-top:10px;border:1px solid var(--bd);border-radius:var(--rs);padding:8px 10px;font-size:12px">
        <label style="display:flex;gap:6px;align-items:center;cursor:pointer;text-transform:none;font-weight:600;margin:0">
          <input type="checkbox" ${DW.satClip ? 'checked' : ''} onchange="DW.satClip=this.checked;_dwSave();openDEMPanel(4)" style="width:auto;margin:0">
          ✂ Обрезать подложку по контуру ${DW.area === 'line' || (DW.area === 'kml' && DW.kml.some(k => k.line)) ? '(по буферу линии)' : '(по полигону)'}</label>
        ${DW.satClip ? `<div style="display:flex;gap:12px;margin:6px 0 0 22px;flex-wrap:wrap">
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;text-transform:none;font-weight:500;margin:0"><input type="radio" name="dw-sclip" ${DW.satClipFill !== 'alpha' ? 'checked' : ''} onchange="DW.satClipFill='white';_dwSave()" style="width:auto;margin:0"> снаружи белым <span style="color:var(--tx3)">(обычный GeoTIFF, файл как без обрезки)</span></label>
          <label style="display:flex;gap:5px;align-items:center;cursor:pointer;text-transform:none;font-weight:500;margin:0"><input type="radio" name="dw-sclip" ${DW.satClipFill === 'alpha' ? 'checked' : ''} onchange="DW.satClipFill='alpha';_dwSave()" style="width:auto;margin:0"> снаружи прозрачно <span style="color:var(--tx3)">(GeoTIFF с прозрачностью, сжатие без потерь — файл в 3–5 раз больше)</span></label></div>` : ''}
        <div style="font-size:10.5px;color:var(--tx3);margin:4px 0 0 22px">Иначе подложка — прямоугольником по габариту области.</div></div>` : ''}
      <div class="dw-info">${_dwSatNote()}</div>`;
  } else {
    body = `<div class="dw-h">Проверьте и выгрузите</div>${_dwSummaryHtml()}
      <div id="dem-progress" style="display:none;margin-top:10px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px"><div style="font-size:11px;font-weight:700;color:var(--acc);flex:1" id="dem-progress-text">⏳ Подготовка...</div>
          <button class="btn bs bxs" id="dem-cancel" style="color:var(--red)" onclick="_dwCancel()" title="Прервать выгрузку — сервер сразу остановит загрузку и расчёт">✕ Отменить</button></div>
        <div style="height:6px;background:var(--s3);border-radius:3px;overflow:hidden"><div id="dem-progress-bar" style="height:6px;background:var(--acc);border-radius:3px;width:0%;transition:width .4s"></div></div>
      </div>`;
  }
  const last = DW.step === 5;
  showModal('🏔 Выгрузка рельефа и подложки', `<div class="dw-steps">${steps}<span style="flex:1"></span><span class="dw-st" onclick="demJobsOpen()" title="Выгрузки в очереди и готовые архивы">📦 Мои выгрузки${_djActive ? ` (${_djActive})` : ''}</span></div><div class="dw-body">${body}</div>`, [
    { label: 'Закрыть', cls: 'bs', fn: () => { demCancelDraw(); _dwKmlPickStop(); closeModal(); } },
    ...(DW.step > 1 ? [{ label: '← Назад', cls: 'bs', fn: () => _dwGo(_dwPrev()) }] : []),
    ...(last ? [{ label: '📥 В очередь', cls: 'bs', fn: _dwQueue }] : []),
    last ? { label: '⬇️ Выгрузить', cls: 'bp', fn: _dwExport } : { label: 'Далее →', cls: 'bp', fn: () => _dwGo(_dwNext()) },
  ]);
  // «По KML»: окно сдвигается вправо и карта не затемняется — видно, к чему приближаемся
  if (DW.step === 1 && DW.area === 'kml') document.getElementById('mov').classList.add('side');
  if (DW.step === 3) {
    _demAppendUtmOption();
    const after = () => { _demAppendMskOptions(); const s = document.getElementById('dem-proj'); if (s) { if (!DW.projId) DW.projId = _dwSuggestProj(); s.value = DW.projId; if (s.value !== DW.projId) s.selectedIndex = 0; } _demUpdateZoneSelect(); const z = document.getElementById('dem-zone'); if (z) z.value = DW.zone || ''; };
    if (typeof loadMskFull === 'function') loadMskFull().then(after).catch(after); else after();
    if (isAdminClient()) { setTimeout(demRefreshTileCache, 100); setTimeout(_demLoadTilesDir, 120); setTimeout(demCheckGeoid, 140); }
  }
}
// Шаг горизонталей: вводится любым числом (запятая тоже), кнопки/стрелки — по «круглому» ряду
const DW_INTERVALS = [0.1, 0.5, 1, 2, 5, 10, 20, 50];
function _dwSetInterval(v) {
  const n = parseFloat(String(v).replace(',', '.'));
  DW.interval = n > 0 ? Math.max(0.01, n) : 2; _dwSave();
  const el = document.getElementById('dem-interval'); if (el) el.value = DW.interval;
}
function _dwSpinInterval(dir) {
  const el = document.getElementById('dem-interval');
  const cur = parseFloat(String(el ? el.value : DW.interval).replace(',', '.')) || DW.interval;
  const next = dir > 0 ? (DW_INTERVALS.find(x => x > cur + 1e-9) ?? DW_INTERVALS[DW_INTERVALS.length - 1])
                       : ([...DW_INTERVALS].reverse().find(x => x < cur - 1e-9) ?? DW_INTERVALS[0]);
  _dwSetInterval(next);
}
function _dwNext() { let s = DW.step + 1; while (s <= 5 && !_dwStepOn(s)) s++; return Math.min(5, s); }
function _dwPrev() { let s = DW.step - 1; while (s > 1 && !_dwStepOn(s)) s--; return Math.max(1, s); }
function _dwGo(s) {
  if (s > 1 && !_dwAreaReady()) { toast('Сначала выберите область', 'err'); s = 1; }
  if (!_dwStepOn(s)) s = s > DW.step ? _dwNext() : _dwPrev();
  DW.step = s; openDEMPanel();
}
// СК по умолчанию: ГСК-2011 в зоне по центру области (как раньше)
function _dwSuggestProj() {
  const b = _dwBbox(); if (!b) return DEM_PROJECTIONS[0].id;
  const lng = (b.minLng + b.maxLng) / 2;
  // система объекта, на чей участок попадает область (карточка «🧭 Система координат»)
  try { const r = typeof siteCrsHere === 'function' ? siteCrsHere(lng, (b.minLat + b.maxLat) / 2) : null, m = r && siteCrsDemProj(r.crs);
    if (m) { if (m.zone && !DW.projUser) DW.zone = m.zone; DW._siteCrs = r.site.name; return m.id; } } catch (e) {}
  DW._siteCrs = '';
  return lng < 72 ? 'gsk2011_z12' : lng < 78 ? 'gsk2011_z13' : lng < 84 ? 'gsk2011_z14' : 'gsk2011_z15';
}
function _dwArea(kind) {
  window._floodAreaCb = null;
  if (kind === 'kml') { DW.area = 'kml'; demClearDraw(); _dwKmlShow(); openDEMPanel(1); return; }
  DW.kml = []; _dwKmlShow();
  if (kind === 'last') { DW.area = 'last'; demRestoreLast(); if (!DW.projUser) DW.projId = ''; setTimeout(() => openDEMPanel(2), 80); return; }
  DW.area = kind;
  if (kind === 'rect') demStartDraw(); else if (kind === 'polygon') demStartPolygon(); else demStartLine();
}
// Вызывается после рисования области (вместо старого окна) — сразу к шагу 2
function _demFinalize(b) {
  _demDrawing = false;
  map.getContainer().style.cursor = '';
  const bnr = document.getElementById('bnr'); if (bnr) { bnr.className = ''; bnr.style.display = 'none'; }
  // Область рисовалась для «Зоны затопления» — возвращаемся туда
  if (window._floodAreaCb) { const cb = window._floodAreaCb; window._floodAreaCb = null; cb(); return; }
  if (!DW.projUser) DW.projId = '';
  openDEMPanel(2);
}

// ── По KML: выбор полигонов списком или щелчками на карте ──
// Полигоны слоя (нумерация как в _demPolysOfLayer) + признак «объект скрыт»
// Контуры слоя для выгрузки «По KML»: полигоны и линии. Линия — коридор шириной
// «буфер» в каждую сторону (DW.buffer, м); line — сама линия (для показа и пересчёта буфера).
function _dwLineRing(line) {
  if (typeof _demBufferLine !== 'function' || !line || line.length < 2) return null;
  return _demBufferLine(line.map(c => ({ lat: c[1], lng: c[0] })), Math.max(1, +DW.buffer || 100));
}
function _dwPolys(l) {
  let gj; try { gj = JSON.parse(l.geojson); } catch (e) { return []; }
  const out = [];
  (gj.features || []).forEach((f, i) => {
    const g = f && f.geometry; if (!g) return;
    const nm0 = f.properties && (f.properties.name || f.properties.Name || f.properties['НАЗВ']);
    const hidden = !!(f.properties && f.properties._hidden);
    if (g.type === 'Polygon') out.push({ name: String(nm0 || `Полигон ${i + 1}`), ring: g.coordinates[0], hidden });
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((pp, k) => out.push({ name: `${nm0 || 'Полигон ' + (i + 1)}${g.coordinates.length > 1 ? ' (' + (k + 1) + ')' : ''}`, ring: pp[0], hidden }));
    else if (g.type === 'LineString') out.push({ name: String(nm0 || `Линия ${i + 1}`), line: g.coordinates, ring: _dwLineRing(g.coordinates), hidden });
    else if (g.type === 'MultiLineString') g.coordinates.forEach((ln, k) => out.push({ name: `${nm0 || 'Линия ' + (i + 1)}${g.coordinates.length > 1 ? ' (' + (k + 1) + ')' : ''}`, line: ln, ring: _dwLineRing(ln), hidden }));
  });
  return out.filter(p => p.ring && p.ring.length >= 4);
}
// буфер изменился — пересчитать коридоры выбранных линий
function _dwKmlRebuffer() {
  DW.kml.forEach(k => { if (k.line) k.ring = _dwLineRing(k.line) || k.ring; });
  _dwKmlShow();
}
const _dwKmlEntry = (l, i, p) => ({ layerId: l.id, idx: i, name: p.name, ring: p.ring, ...(p.line ? { line: p.line } : {}) });
// Слой сейчас нарисован на карте (включён, его группа/объект активны, подходит масштаб)
function _dwOnMap(l) {
  const g = typeof lGroups === 'object' && lGroups ? lGroups[l.id] : null;
  return !!(g && map.hasLayer(g));
}
function _dwKmlListHtml() {
  const all = (layers || []).map(l => ({ l, polys: _dwPolys(l), on: _dwOnMap(l) })).filter(x => x.polys.length);
  if (!all.length) return '<div class="dw-info" style="color:var(--red)">Нет слоёв с полигонами или линиями — импортируйте или нарисуйте контуры.</div>';
  const isSel = (l, i) => DW.kml.some(k => k.layerId === l.id && k.idx === i);
  const item = c => `<details ${c.polys.some((p, i) => isSel(c.l, i)) ? 'open' : ''}><summary style="cursor:pointer;font-size:12px;font-weight:700;padding:3px 0">${esc(c.l.name)} <span style="color:var(--tx3);font-weight:400">— ${(() => { const nl = c.polys.filter(p => p.line).length, np = c.polys.length - nl; return [np ? np + ' полиг.' : '', nl ? nl + ' лин.' : ''].filter(Boolean).join(', '); })()}</span>
          <button class="btn bs bxs" onclick="event.preventDefault();_dwKmlAllOf(${jsq(c.l.id)})">все</button></summary>
        ${c.polys.map((p, i) => `<label style="display:flex;gap:6px;align-items:center;padding:2px 0 2px 14px;font-size:12px;text-transform:none;font-weight:500;margin:0"><input type="checkbox" ${isSel(c.l, i) ? 'checked' : ''} onchange="_dwKmlToggle(${jsq(c.l.id)},${i},this.checked)" style="width:auto;margin:0"> ${p.line ? '〰 ' : '⬠ '}${esc(p.name)}${p.line ? ` <span style="color:var(--tx3)">(линия, буфер ${DW.buffer} м)</span>` : ''}${p.hidden ? ' <span style="color:var(--tx3)">(скрыт)</span>' : ''}</label>`).join('')}</details>`;
  const shown = all.filter(c => c.on), off = all.filter(c => !c.on);
  return `<div style="display:flex;gap:6px;align-items:center;margin:8px 0 4px">
      <button class="btn bp bsm" onclick="_dwKmlPick()">🗺 Указать на карте</button>
      <span style="font-size:11px;color:var(--tx3)">или отметьте в списке:</span></div>
    <div style="max-height:220px;overflow:auto;border:1.5px solid var(--bd);border-radius:var(--rs);padding:4px 8px">
      ${shown.length ? shown.map(item).join('') : '<div style="font-size:11px;color:var(--tx3);padding:4px 0">Ни один слой с полигонами или линиями сейчас не показан на карте.</div>'}
      ${off.length ? `<details style="margin-top:4px;border-top:1px solid var(--bd);padding-top:4px" ${off.some(c => c.polys.some((p, i) => isSel(c.l, i))) ? 'open' : ''}><summary style="cursor:pointer;font-size:11px;color:var(--tx3);font-weight:700">Скрытые слои (${off.length})</summary><div style="padding-left:8px">${off.map(item).join('')}</div></details>` : ''}
    </div>`;
}
function _dwKmlToggle(layerId, idx, on) {
  DW.kml = DW.kml.filter(k => !(k.layerId === layerId && k.idx === idx));
  if (on) { const l = layers.find(x => x.id === layerId); const p = _dwPolys(l)[idx]; if (p) { DW.kml.push(_dwKmlEntry(l, idx, p)); _dwFit([p.ring]); } }
  _dwKmlShow(); openDEMPanel(1);
}
function _dwKmlAllOf(layerId) {
  const l = layers.find(x => x.id === layerId); if (!l) return;
  _dwPolys(l).forEach((p, i) => { if (!p.hidden && !DW.kml.some(k => k.layerId === layerId && k.idx === i)) DW.kml.push(_dwKmlEntry(l, i, p)); });
  _dwFit(DW.kml.filter(k => k.layerId === layerId).map(k => k.ring));
  _dwKmlShow(); openDEMPanel(1);
}
// Приблизить карту к выбранным контурам (окно мастера не закрывается — карта видна по краям)
function _dwFit(rings) {
  if (!rings.length) return;
  const b = L.latLngBounds(rings.flat().map(c => [c[1], c[0]]));
  const m = document.getElementById('modal'), side = document.getElementById('mov').classList.contains('side') && innerWidth > 900;
  const right = side && m ? m.getBoundingClientRect().width + 50 : 60;
  if (b.isValid()) map.flyToBounds(b, { paddingTopLeft: [60, 80], paddingBottomRight: [right, 60], maxZoom: 16, duration: 0.6 });
}
let _dwKmlLayer = null;
function _dwKmlShow() {
  if (_dwKmlLayer) { try { map.removeLayer(_dwKmlLayer); } catch (e) {} _dwKmlLayer = null; }
  if (!DW.kml.length) return;
  _dwKmlLayer = L.layerGroup(DW.kml.flatMap(k => [L.polygon(k.ring.map(c => [c[1], c[0]]), { color: '#f59e0b', weight: k.line ? 2 : 3, dashArray: k.line ? '6 4' : null, fillColor: '#f59e0b', fillOpacity: 0.2, interactive: false }),
    ...(k.line ? [L.polyline(k.line.map(c => [c[1], c[0]]), { color: '#b45309', weight: 3, interactive: false })] : [])])).addTo(map);
}
// Режим щелчков по карте: щелчок по полигону показанного на карте слоя — выбрать/снять
// (скрытые слои и скрытые объекты не участвуют)
let _dwPickFn = null, _dwPickKey = null, _dwPickCtx = null;
function _dwKmlPick() {
  closeModal();
  const all = [];
  (layers || []).filter(_dwOnMap).forEach(l => _dwPolys(l).forEach((p, i) => { if (!p.hidden) all.push({ l, i, p }); }));
  if (!all.length) { toast('На карте не показано ни одного слоя с полигонами или линиями — включите слой или выберите из списка', 'warn'); openDEMPanel(1); return; }
  const nearLine = (ll, line) => { const q = map.latLngToContainerPoint(ll); let best = Infinity;
    for (let i = 1; i < line.length; i++) { const a = map.latLngToContainerPoint([line[i - 1][1], line[i - 1][0]]), b = map.latLngToContainerPoint([line[i][1], line[i][0]]);
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0;
      best = Math.min(best, Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y)); } return best; };
  const inRing = (lng, lat, r) => { let ins = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [xa, ya] = r[a], [xb, yb] = r[b]; if (((ya > lat) !== (yb > lat)) && lng < (xb - xa) * (lat - ya) / (yb - ya) + xa) ins = !ins; } return ins; };
  const bnr = document.getElementById('bnr'), t = document.getElementById('bnr-t');
  const upd = () => { if (t) t.innerHTML = `🗂 Щёлкайте по полигонам или линиям — выбрать / снять · выбрано: <b>${DW.kml.length}</b> · <button class="btn bsm" style="background:#16a34a;color:#fff;border:none" onclick="_dwKmlPickStop(true)">Готово (Enter)</button>`; };
  if (t) t.onclick = e => e.stopPropagation();
  if (bnr) { bnr.className = 'show draw'; bnr.style.display = 'flex'; } upd();
  map.getContainer().style.cursor = 'pointer';
  const el = map.getContainer();
  _dwPickFn = ev => {
    if (ev.target.closest && ev.target.closest('.leaflet-control,#bnr')) return;
    ev.stopPropagation(); ev.preventDefault();
    const ll = map.mouseEventToLatLng(ev);
    // линия — если щёлкнули рядом с ней (ближайшая), иначе полигон под щелчком (самый маленький — вложенный)
    const lines = all.filter(h => h.p.line).map(h => ({ h, d: nearLine(ll, h.p.line) })).filter(x => x.d <= 12).sort((a, b) => a.d - b.d);
    const hit = lines.length ? [lines[0].h] : all.filter(h => !h.p.line && inRing(ll.lng, ll.lat, h.p.ring));
    if (!hit.length) { toast('Здесь нет полигона или линии', 'warn'); return; }
    const h = hit.sort((a, b) => _dwRingArea(a.p.ring) - _dwRingArea(b.p.ring))[0];
    const was = DW.kml.some(k => k.layerId === h.l.id && k.idx === h.i);
    DW.kml = DW.kml.filter(k => !(k.layerId === h.l.id && k.idx === h.i));
    if (!was) DW.kml.push(_dwKmlEntry(h.l, h.i, h.p));
    _dwKmlShow(); upd();
  };
  _dwPickKey = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); _dwKmlPickStop(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); _dwKmlPickStop(true); } };
  _dwPickCtx = e => { e.preventDefault(); e.stopPropagation(); _dwKmlPickStop(true); };
  el.addEventListener('click', _dwPickFn, true);
  el.addEventListener('contextmenu', _dwPickCtx, true);
  document.addEventListener('keydown', _dwPickKey, true);
}
function _dwRingArea(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s); }
function _dwKmlPickStop(reopen) {
  if (!_dwPickFn) return;
  const el = map.getContainer();
  el.removeEventListener('click', _dwPickFn, true); el.removeEventListener('contextmenu', _dwPickCtx, true);
  document.removeEventListener('keydown', _dwPickKey, true);
  _dwPickFn = _dwPickKey = _dwPickCtx = null;
  el.style.cursor = '';
  const bnr = document.getElementById('bnr'); if (bnr) { bnr.className = ''; bnr.style.display = 'none'; }
  if (reopen) { if (!DW.projUser) DW.projId = ''; openDEMPanel(DW.kml.length ? 2 : 1); }
}

// ── Подсказки и сводка ─────────────────────────────────────
function _dwSatNote() {
  const b = _dwBbox(); if (!b) return '';
  const so0 = DEM_SAT_SOURCES.find(s => s.id === DW.satSource) || {};
  const est = _demSatEstimate(b), z = DW.satZoom || (so0.maxZoom ? Math.min(est.zoom, so0.maxZoom) : est.zoom), src = _dwRes(z);
  const wM = (b.maxLng - b.minLng) * 111320 * Math.cos((b.minLat + b.maxLat) / 2 * Math.PI / 180), hM = (b.maxLat - b.minLat) * 111320;
  const mpp = DW.satMPP || src, px = Math.round(wM / mpp) * Math.round(hM / mpp);
  const parts = Math.ceil(wM / mpp / 16000) * Math.ceil(hM / mpp / 16000);
  const msg = [`Снимок z${z}: ~${src.toFixed(2)} м/пиксель${DW.satZoom ? '' : ' (Авто)'} → подложка ${mpp === src ? 'как в снимке' : mpp + ' м/пиксель'}, ≈ ${Math.round(wM / mpp)} × ${Math.round(hM / mpp)} пикселей${parts > 1 ? `, <b>${parts} частей</b>` : ''}.`];
  if (DW.satMPP && src < DW.satMPP * 0.9) msg.push(`⚠️ Снимок детальнее (${src.toFixed(2)} м), чем пиксель подложки (${DW.satMPP} м) — часть деталей потеряется, картинка будет мягче. Для чёткости выберите размер пикселя ${src < 0.4 ? '0,25' : '0,5'} м.`);
  const so = DEM_SAT_SOURCES.find(s => s.id === DW.satSource) || {};
  if (so.maxZoom) msg.push(`📜 Топокарта: подробнее z${so.maxZoom} (~${_dwRes(so.maxZoom).toFixed(1)} м/пиксель) тайлов нет — при мелком пикселе подложки карта растягивается; разумно «Как в снимке» или 2–5 м. Где карта не покрывает область — пусто.`);
  else if (DW.satMPP && src > DW.satMPP * 1.5) msg.push(`ℹ️ Снимок грубее пикселя подложки — поднимите детализацию до z${Math.min(19, z + Math.ceil(Math.log2(src / DW.satMPP)))} для резкости.`);
  if (px > 400e6) msg.push('⚠️ Очень большая подложка — выгрузка займёт много времени.');
  return msg.join('<br>');
}
// местная система (УХТА-B/C…) — предупредить, если область вне её участка
function _dwLocalWarn(projSel, b) {
  if (!projSel || !projSel.local || !b || typeof CV_SYSTEMS === 'undefined') return '';
  const sys = CV_SYSTEMS.find(x => x.id === projSel.id), a = sys && sys.area; if (!a) return '';
  const lat = (b.minLat + b.maxLat) / 2, lng = (b.minLng + b.maxLng) / 2;
  return lat >= a[0] && lat <= a[1] && lng >= a[2] && lng <= a[3] ? ''
    : `<div style="color:#b45309;margin-top:3px">⚠ Область вне участка этой системы — проверьте, та ли выбрана (зоны B и C не смешивать)</div>`;
}
function _dwSummaryHtml() {
  const b = _dwBbox(), km2 = _dwAreaKm2(b);
  const pid = DW.projId || _dwSuggestProj(), projSel = DEM_PROJECTIONS.find(p => p.id === pid);
  const projName = projSel ? projSel.label : String(pid).replace('mskfull:', 'МСК-').replace('utmauto', 'UTM (авто зона)');
  const row = (k, v) => `<tr><td style="color:var(--tx3);padding:3px 10px 3px 0;white-space:nowrap">${k}</td><td style="padding:3px 0">${v}</td></tr>`;
  return `<table style="font-size:12px;border-collapse:collapse">
    ${row('Область', DW.area === 'kml' ? `по KML: ${plRu(DW.kml.length,'контур','контура','контуров')}${DW.kml.some(k => k.line) ? `, линии — коридор ±${DW.buffer} м` : ''} (каждый — своя папка в архиве)` : `${({ rect: 'прямоугольник', polygon: 'полигон', line: 'линия + буфер ' + DW.buffer + ' м', last: 'предыдущая' })[DW.area] || ''}, ≈ ${km2.toFixed(km2 < 1 ? 3 : 1)} км²`)}
    ${row('Выгрузить', ({ both: 'рельеф + подложка', relief: 'только рельеф', sat: 'только подложка', cache: 'только кэш ArcticDEM' })[DW.what])}
    ${DW.what !== 'cache' ? row('Система координат', esc(projName) + (projSel && projSel.local ? '' : DW.zone ? `, зона ${DW.zone}` : ', зона — авто') + _dwLocalWarn(projSel, b)) : ''}
    ${_dwHasRelief() ? row('Рельеф', `горизонтали через ${DW.interval} м, ${DW.grid ? 'отметки через ' + DW.grid + ' м' : 'без отметок'}, высоты БСВ-77`) : ''}
    ${_dwHasRelief() && DW.sit && typeof sitSummary === 'function' ? row('Ситуация', sitSummary()) : ''}
    ${DW.what !== 'cache' && DW.kmlInc ? row('Слои KML', (() => { const n = _dwKmlIncIds().length; return n ? `${n} сл. — отдельным DXF (KML_layers.dxf) в той же системе координат` : 'в области нет отмеченных слоёв'; })()) : ''}
    ${_dwHasSat() ? row('Подложка', `${(DEM_SAT_SOURCES.find(s => s.id === DW.satSource) || {}).label || ''}, ${DW.satZoom ? 'z' + DW.satZoom : 'детализация авто'}, ${DW.satMPP ? DW.satMPP + ' м/пиксель' : 'пиксель как в снимке'}${_dwHasContour() && DW.satClip ? `, обрезана по контуру (снаружи ${DW.satClipFill === 'alpha' ? 'прозрачно' : 'белым'})` : ''}`) : ''}
  </table>${km2 > 100 ? '<div class="dw-info">⚠️ Большая область — выгрузка может занять несколько минут.</div>' : ''}`;
}
function _dwAdminHtml() {
  return `<details style="margin-top:10px"><summary style="cursor:pointer;font-size:11px;color:var(--tx3);font-weight:700">🛡 Служебное (видно только администратору): кэш тайлов, геоид</summary>
    <div id="dem-geoid-status" style="font-size:10px;margin-top:6px;padding:5px 8px;border-radius:var(--rs);background:var(--s2);border:1px solid var(--bd)"><span style="color:var(--tx3)">⏳ Проверяю геоид-гриды...</span></div>
    <div id="dem-tile-cache" style="font-size:10px;margin-top:4px;padding:5px 8px;border-radius:var(--rs);background:var(--s2);border:1px solid var(--bd)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><span id="dem-tile-cache-info" style="color:var(--tx3)">⏳ Кэш тайлов...</span>
        <div style="display:flex;gap:4px"><button onclick="demToggleTileCoverage()" id="dem-tile-show-btn" class="btn bs bxs" style="display:none">🗺 Показать</button>
          <button onclick="demClearTileCacheBbox()" id="dem-tile-cache-bbox-btn" class="btn bs bxs" style="display:none">🗑 По рамке</button>
          <button onclick="demClearTileCache()" id="dem-tile-cache-btn" class="btn bs bxs" style="display:none">🗑 Всё</button></div></div>
      <div style="margin-top:5px;border-top:1px solid var(--bd);padding-top:5px"><div style="display:flex;align-items:center;gap:4px"><span style="color:var(--tx3)">📁 Папка:</span>
        <span id="dem-tiles-dir-label" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:monospace">—</span>
        <button onclick="demToggleTilesDirEdit()" class="btn bs bxs">✏️ Изменить</button></div>
        <div id="dem-tiles-dir-edit" style="display:none;margin-top:5px"><div style="display:flex;gap:4px"><input id="dem-tiles-dir-input" type="text" style="flex:1;font-size:10px"><button onclick="demSaveTilesDir()" class="btn bp bxs">Сохранить</button></div></div></div>
    </div></details>`;
}

// ── Выгрузка ───────────────────────────────────────────────
function _dwParams() {
  const so = DEM_SAT_SOURCES.find(s => s.id === DW.satSource) || DEM_SAT_SOURCES[0];
  return { interval: DW.interval, gridStep: DW.grid, jitterMin: DW.jMin, jitterMax: DW.jMax, useGeoid: true,
    exportSatellite: _dwHasSat(), satelliteOnly: DW.what === 'sat', cacheOnly: DW.what === 'cache',
    satZoom: DW.satZoom || 0, satMPP: DW.satMPP || 0, satSourceUrl: so.url, satSourceSubdomains: so.subdomains, satMaxZoom: so.maxZoom || 0,
    situation: _dwHasRelief() && typeof sitParams === 'function' ? sitParams() : null,
    kmlLayerIds: DW.what !== 'cache' && DW.kmlInc ? _dwKmlIncIds() : null,
    satClip: _dwHasSat() && _dwHasContour() && !!DW.satClip, satClipFill: DW.satClipFill === 'alpha' ? 'alpha' : 'white',
    ground: DW.ground != null ? !!DW.ground : undefined,
    tin: _dwHasRelief() && DW.tin ? { on: true, step: +DW.tinStep || 0 } : null };
}
// «По KML» с ОДНИМ контуром — обычная выгрузка (один набор файлов, обрезка по контуру), а не пакет
function _dwKmlOne() {
  if (DW.area !== 'kml' || DW.kml.length !== 1) return false;
  const r = DW.kml[0].ring, lats = r.map(c => c[1]), lngs = r.map(c => c[0]);
  _demBbox = { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
  _demClip = { type: 'Polygon', coordinates: [r] };
  return true;
}
async function _dwExport() {
  if (!_dwAreaReady()) { toast('Сначала выберите область', 'err'); return; }
  const projId = DW.projId || _dwSuggestProj(), forcedZone = parseInt(DW.zone) || 0;
  if (DW.area === 'kml' && !_dwKmlOne()) {
    window._demBatchCfg = { params: _dwParams(), projId, forcedZone };
    const polys = DW.kml.map(k => ({ name: k.name, ring: k.ring }));
    const lname = [...new Set(DW.kml.map(k => (layers.find(l => l.id === k.layerId) || {}).name).filter(Boolean))].join(', ') || 'KML';
    return _demRunBatch({ name: lname }, polys);
  }
  const proj = DEM_PROJECTIONS.find(p => p.id === projId) || _demBuildMskProj(projId, forcedZone) || _demBuildUtmProj(projId, forcedZone);
  if (!proj) { toast('Выберите систему координат', 'err'); _dwGo(3); return; }
  const P = _dwParams();
  const pw = document.getElementById('dem-progress'), pt = document.getElementById('dem-progress-text'), pb = document.getElementById('dem-progress-bar');
  if (pw) pw.style.display = 'block';
  const setP = (pct, text) => { if (pt) pt.textContent = text; if (pb) pb.style.width = pct + '%'; };
  const btns = document.querySelectorAll('#mft .btn'); btns.forEach(b => b.disabled = true);
  const sse = new EventSource(`${location.origin}/api/events?aux=1`);
  sse.onmessage = e => { try { const d = JSON.parse(e.data); if (d.type === 'dem_progress' && !d.job) setP(d.pct, d.text); } catch (x) {} };
  const ac = window._dwAbort = new AbortController();
  const cb = document.getElementById('dem-cancel'); if (cb) cb.style.display = '';
  try {
    // лес по снимку с рельефом и из слоя ситуации — для очистки поверхности (где OSM пуст)
    if ((P.ground != null ? P.ground : (typeof GR === 'undefined' || GR.on)) && !P.satelliteOnly && !P.cacheOnly && typeof groundAreasFor === 'function')
      P.groundAreas = await groundAreasFor(_demBbox, t => setP(3, t));
    setP(5, '⏳ Запрос к ArcticDEM...');
    const res = await fetch(`${API}/dem/export`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal,
      body: JSON.stringify({ bbox: _demBbox, clip: _demClip || null, projId: proj.id, proj4: proj.proj4 || null, epsg: proj.epsg || null, projName: proj.name || null, format: 'dxf', ...P }) });
    sse.close();
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || 'Ошибка сервера'); }
    if (P.cacheOnly) { const j = await res.json().catch(() => ({})); setP(100, '✅ Тайл закэширован'); toast(j.cached === false ? '📦 Уже было в кэше' : '✅ Тайл ArcticDEM добавлен в кэш', 'ok'); btns.forEach(b => b.disabled = false); return; }
    setP(95, '⏳ Получение файла...');
    const blob = await res.blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    const date = localDay().replace(/-/g, '');
    a.download = P.satelliteOnly ? `Satellite_${date}_${proj.name || proj.id}_z${P.satZoom || 'auto'}.zip` : `ArcticDEM_${date}_${proj.name || proj.id}_${P.interval}m.zip`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setP(100, '✅ Файл готов'); toast('✅ Выгружено: ' + a.download, 'ok');
    const ivUsed = res.headers.get('X-Dem-Interval'), ivReq = res.headers.get('X-Dem-Interval-Requested');
    if (res.headers.get('X-Dem-Situation')) toast('⚠️ ' + decodeURIComponent(res.headers.get('X-Dem-Situation')), 'err');
    if (res.headers.get('X-Dem-Geoid') === '0') toast('⚠️ Высоты НЕ переведены в БСВ-77 — на сервере нет файлов геоида (см. readme.txt). Администратору: «Рельеф» → «Служебное»', 'err');
    if (ivUsed && ivReq && +ivUsed !== +ivReq) { setP(100, `✅ Файл готов · шаг горизонталей ${ivUsed} м вместо ${ivReq} м`); toast(`⚠️ На шаге ${ivReq} м горизонталей нет (участок плоский) — выгружено с шагом ${ivUsed} м`, 'warn'); }
    btns.forEach(b => b.disabled = false);
  } catch (err) {
    sse.close(); btns.forEach(b => b.disabled = false);
    if (err.name === 'AbortError') { setP(0, '⏹ Выгрузка отменена'); toast('⏹ Выгрузка отменена — сервер остановил работу', 'ok'); }
    else { setP(0, '❌ ' + err.message); toast('❌ ' + err.message, 'err'); }
  } finally {
    window._dwAbort = null; const c2 = document.getElementById('dem-cancel'); if (c2) c2.style.display = 'none';
  }
}
function _dwCancel() { if (window._dwAbort) window._dwAbort.abort(); }
// Из меню слоя: «Рельеф по полигонам слоя» → мастер, область «По KML» с полигонами слоя
function demWizardKml(layerId) {
  DW.area = 'kml'; DW.kml = [];
  const l = (layers || []).find(x => x.id === layerId);
  if (l) _dwPolys(l).forEach((p, i) => !p.hidden && DW.kml.push(_dwKmlEntry(l, i, p)));
  demClearDraw(); _dwKmlShow(); if (!DW.projUser) DW.projId = '';
  openDEMPanel(1);
}

// ═══ Очередь выгрузок (сервер: routes/dem-jobs.js) ═══════════════════════
// «📥 В очередь» — выгрузка идёт на сервере, окно можно закрыть; готовый архив —
// в «📦 Мои выгрузки» (хранится 14 дней), по готовности — уведомление.
let _djActive = 0;
function _dwRequest() {
  const projId = DW.projId || _dwSuggestProj(), forcedZone = parseInt(DW.zone) || 0;
  const P = _dwParams(), date = localDay().replace(/-/g, '');
  const projOf = () => DEM_PROJECTIONS.find(p => p.id === projId) || _demBuildMskProj(projId, forcedZone) || _demBuildUtmProj(projId, forcedZone);
  const what = ({ both: 'рельеф + подложка', relief: 'рельеф', sat: 'подложка' })[DW.what] || '';
  if (DW.area === 'kml' && !_dwKmlOne()) {
    const keep = _demBbox, items = [];
    for (const k of DW.kml) {
      const lats = k.ring.map(c => c[1]), lngs = k.ring.map(c => c[0]);
      _demBbox = { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
      const proj = projOf();   // для «Авто» — зона по каждому участку
      if (!proj) { _demBbox = keep; return null; }
      items.push({ name: k.name, bbox: _demBbox, clip: { type: 'Polygon', coordinates: [k.ring] }, projId: proj.id, proj4: proj.proj4 || null, epsg: proj.epsg || null, projName: proj.name || null });
    }
    _demBbox = keep;
    const lname = [...new Set(DW.kml.map(k => (layers.find(l => l.id === k.layerId) || {}).name).filter(Boolean))].join(', ') || 'KML';
    return { kind: 'batch', title: `По KML «${lname}»: ${items.length} уч., ${what}`, file_name: `ArcticDEM_пакет_${lname}_${date}.zip`, params: { items, ...P } };
  }
  const proj = projOf(); if (!proj) return null;
  const km2 = _dwAreaKm2(_demBbox);
  return { kind: 'dem', title: `${DW.area === 'kml' && DW.kml[0] ? `Контур «${DW.kml[0].name || 'KML'}»` : ({ rect: 'Прямоугольник', polygon: 'Полигон', line: 'Коридор', last: 'Область' })[DW.area] || 'Область'} ${km2.toFixed(km2 < 1 ? 2 : 1)} км², ${what}, ${proj.name || proj.id}`,
    file_name: P.satelliteOnly ? `Satellite_${date}_${proj.name || proj.id}.zip` : `ArcticDEM_${date}_${proj.name || proj.id}_${P.interval}m.zip`,
    params: { bbox: _demBbox, clip: _demClip || null, projId: proj.id, proj4: proj.proj4 || null, epsg: proj.epsg || null, projName: proj.name || null, format: 'dxf', ...P } };
}
async function _dwQueue() {
  if (!_dwAreaReady()) { toast('Сначала выберите область', 'err'); return; }
  const rq = _dwRequest(); if (!rq) { toast('Выберите систему координат', 'err'); _dwGo(3); return; }
  try {
    const P = rq.params;
    if (rq.kind === 'dem' && (P.ground != null ? P.ground : (typeof GR === 'undefined' || GR.on)) && !P.satelliteOnly && !P.cacheOnly && typeof groundAreasFor === 'function') {
      toast('🛰 Ищу лес по снимку и рельефу перед постановкой в очередь…', 'ok');
      P.groundAreas = await groundAreasFor(P.bbox);
    }
    const r = await fetch(`${API}/dem/jobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...rq, user_name: un() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Ошибка сервера');
    closeModal();
    toast(j.position > 1 ? `📥 В очереди (№${j.position}) — окно можно закрыть, готовый архив появится в «Мои выгрузки»` : '📥 Выгрузка идёт на сервере — окно можно закрыть, архив появится в «Мои выгрузки»', 'ok');
    _djRefreshCount();
  } catch (e) { toast('❌ ' + e.message, 'err'); }
}
const _djSt = { queued: '⏳ В очереди', running: '⚙️ Выполняется', done: '✅ Готово', error: '❌ Ошибка', cancelled: 'Отменено' };
const _djSize = b => b == null ? '' : b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.round(b / 1024) + ' КБ';
async function demJobsOpen(all) {
  window._djAll = !!all;
  if (!document.querySelector('.dj-row') && typeof skel === 'function') showModal('📦 Мои выгрузки', `<div style="min-width:min(560px,88vw)">${skel(4, 34)}</div>`, [{ label: 'Закрыть', cls: 'bs', fn: closeModal }]);
  const rows = await fetch(`${API}/dem/jobs${all ? '' : '?user=' + encodeURIComponent(un())}`).then(r => r.json()).catch(() => []);
  const html = !rows.length ? '<div style="padding:20px;text-align:center;color:var(--tx3)">Выгрузок пока нет. В мастере на последнем шаге — «📥 В очередь».</div>'
    : `<div id="dj-list" style="display:flex;flex-direction:column;gap:6px;max-height:60vh;overflow:auto">${rows.map(j => `
      <div class="dj-row" data-id="${escAttr(j.id)}" style="border:1.5px solid var(--bd);border-radius:var(--r);padding:7px 10px;font-size:12px">
        <div style="display:flex;gap:8px;align-items:center">
          <b style="flex:1">${esc(j.title || j.file_name || 'Выгрузка')}</b>
          <span class="dj-st" style="white-space:nowrap">${_djSt[j.status] || j.status}</span>
          ${j.status === 'done' ? `<a class="btn bp bxs" href="${API}/dem/jobs/${encodeURIComponent(j.id)}/file" download>⬇️ Скачать ${_djSize(j.file_size)}</a>` : ''}
          <button class="btn bs bxs" ${j.status === 'done' || j.status === 'error' ? '' : 'style="color:var(--red)"'} onclick="_djDelete(${jsq(j.id)},'${j.status}')" title="${j.status === 'done' || j.status === 'error' ? 'Удалить' : 'Отменить — сервер сразу остановит загрузку и расчёт'}">${j.status === 'done' || j.status === 'error' ? '🗑' : '✕ Отменить'}</button>
        </div>
        <div style="color:var(--tx3);font-size:10px;margin-top:2px">${esc(j.created_at || '')}${all && j.user_name ? ' · ' + esc(j.user_name) : ''}${j.finished_at ? ' → ' + esc(j.finished_at) : ''}${j.note ? ' · <span style="color:var(--org,#b45309)">' + esc(j.note) + '</span>' : ''}</div>
        ${j.status === 'running' || j.status === 'queued' ? `<div style="height:5px;background:var(--s3);border-radius:3px;margin-top:5px;overflow:hidden"><div class="dj-bar" style="height:5px;background:var(--acc);width:${j.pct || 0}%;transition:width .4s"></div></div><div class="dj-txt" style="font-size:10px;color:var(--tx2);margin-top:2px">${esc(j.text || '')}</div>` : ''}
        ${j.status === 'error' ? `<div style="font-size:11px;color:var(--red);margin-top:3px;white-space:pre-wrap">${esc(j.error || '')}</div>` : ''}
      </div>`).join('')}</div>`;
  showModal('📦 Мои выгрузки', `<div style="min-width:min(560px,88vw)">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:11px;color:var(--tx3)">
      <span style="flex:1">Выгрузки идут на сервере по очереди; архивы хранятся 14 дней.</span>
      <label style="display:flex;gap:4px;align-items:center;text-transform:none;font-weight:500;margin:0"><input type="checkbox" ${all ? 'checked' : ''} style="width:auto;margin:0" onchange="demJobsOpen(this.checked)"> все пользователи</label></div>
    ${html}</div>`, [{ label: 'Закрыть', cls: 'bs', fn: closeModal }, { label: '🏔 Новая выгрузка', cls: 'bp', fn: () => openDEMPanel(1) }]);
}
async function _djDelete(id, st) {
  if ((st === 'running' || st === 'queued') && !await confirmDlg('Отменить эту выгрузку?')) return;
  await fetch(`${API}/dem/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  if (document.getElementById('dj-list') || document.querySelector('#mtit')?.textContent.includes('Мои выгрузки')) demJobsOpen(window._djAll);
  _djRefreshCount();
}
async function _djRefreshCount() {
  try {
    const rows = await fetch(`${API}/dem/jobs?user=${encodeURIComponent(un())}`).then(r => r.json());
    _djActive = rows.filter(j => j.status === 'queued' || j.status === 'running').length;
  } catch (e) {}
}
// События сервера: прогресс в открытом списке и уведомление о готовности своей выгрузки
(function _djListen() {
  if (typeof EventSource === 'undefined') return;
  let es = null;
  const connect = () => {
    try { es = new EventSource(`${location.origin}/api/events?aux=1`); } catch (e) { return; }
    es.onmessage = e => {
      let d; try { d = JSON.parse(e.data); } catch (x) { return; }
      if (d.type === 'dem_progress' && d.job) {
        const row = document.querySelector(`.dj-row[data-id="${d.job}"]`);
        if (row) { const b = row.querySelector('.dj-bar'), t = row.querySelector('.dj-txt'); if (b) b.style.width = Math.max(2, d.pct) + '%'; if (t) t.textContent = d.text || ''; }
        return;
      }
      if (d.type !== 'dem_job') return;
      const mine = (d.user_name || '') === (typeof un === 'function' ? un() : '');
      if (document.querySelector('.dj-row') || (document.getElementById('mtit') || {}).textContent === '📦 Мои выгрузки') {
        if (d.status !== 'running' || !document.querySelector(`.dj-row[data-id="${d.id}"] .dj-bar`)) demJobsOpen(window._djAll);
      }
      if (mine && d.status === 'done') {
        toast(`✅ Выгрузка готова: ${d.title || ''} — «📦 Мои выгрузки» (кнопка в окне «Рельеф»)`, 'ok');
        if (typeof notify === 'function') { try { notify('🏔 Выгрузка готова', d.title || ''); } catch (x) {} }
      }
      if (mine && d.status === 'error') toast(`❌ Выгрузка не удалась: ${d.title || ''}`, 'err');
      if (mine) _djRefreshCount();
    };
    es.onerror = () => { try { es.close(); } catch (x) {} setTimeout(connect, 8000); };
  };
  setTimeout(() => { connect(); _djRefreshCount(); }, 3000);
})();

// ── Слои KML в архив выгрузки: какие слои попадают в область ──
// рамки объектов слоя считаются один раз (пока не изменилась геометрия)
const _DWKB = new Map();   // id → {src, fb:[[x0,y0,x1,y1],…]}
function _dwKmlFeatBoxes(l) {
  const c = _DWKB.get(l.id); if (c && c.src === l.geojson) return c.fb;
  const fb = [];
  try {
    const gj = JSON.parse(l.geojson);
    (gj.features || (gj.type === 'Feature' ? [gj] : [])).forEach(f => {
      if (!f || !f.geometry || (f.properties && f.properties._hidden)) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const w = q => { if (!Array.isArray(q)) return; if (typeof q[0] === 'number') { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } else q.forEach(w); };
      if (f.geometry.type === 'GeometryCollection') (f.geometry.geometries || []).forEach(g => w(g.coordinates)); else w(f.geometry.coordinates);
      if (Number.isFinite(x0)) fb.push([x0, y0, x1, y1]);
    });
  } catch (e) {}
  _DWKB.set(l.id, { src: l.geojson, fb });
  return fb;
}
// слои с объектами в области: [{l, n}]
function _dwKmlInArea() {
  const b = _dwBbox(); if (!b) return [];
  return (layers || []).map(l => ({ l, n: _dwKmlFeatBoxes(l).filter(f => f[2] >= b.minLng && f[0] <= b.maxLng && f[3] >= b.minLat && f[1] <= b.maxLat).length })).filter(x => x.n > 0);
}
function _dwKmlIncIds() {
  const off = new Set(DW.kmlOff || []), on = new Set(DW.kmlOn || []);
  return _dwKmlInArea().filter(x => on.has(x.l.id) || (!off.has(x.l.id) && (typeof lvis === 'function' ? lvis(x.l) : x.l.visible))).map(x => x.l.id);
}
function _dwKmlIncToggle(id, on) {
  DW.kmlOff = (DW.kmlOff || []).filter(x => x !== id); DW.kmlOn = (DW.kmlOn || []).filter(x => x !== id);
  (on ? DW.kmlOn : DW.kmlOff).push(id); _dwSave();
  const n = document.getElementById('dw-kml-n'); if (n) n.textContent = _dwKmlIncIds().length;
}
function _dwKmlIncHtml() {
  const list = DW.kmlInc ? _dwKmlInArea() : [], sel = new Set(DW.kmlInc ? _dwKmlIncIds() : []);
  return `<div style="margin-top:10px;border:1px solid var(--bd);border-radius:var(--rs);padding:8px 10px">
    <label style="display:flex;gap:6px;align-items:center;font-size:12px;cursor:pointer;text-transform:none;font-weight:600;margin:0">
      <input type="checkbox" ${DW.kmlInc ? 'checked' : ''} onchange="DW.kmlInc=this.checked;_dwSave();openDEMPanel(2)" style="width:auto;margin:0">
      🗂 Добавить слои KML, попадающие в область</label>
    <div style="font-size:10.5px;color:var(--tx3);margin:3px 0 0 22px">Отдельным файлом KML_layers.dxf в той же системе координат, что рельеф и подложка; берутся объекты, задевающие область (целиком).</div>
    ${DW.kmlInc ? (list.length ? `<div style="margin:6px 0 0 22px;font-size:11px;color:var(--tx2)">Отмечено слоёв: <b id="dw-kml-n">${sel.size}</b> из ${list.length} (по умолчанию — видимые на карте)</div>
      <div style="margin:4px 0 0 22px;max-height:170px;overflow:auto">${list.map(x => `<label style="display:flex;gap:6px;align-items:center;font-size:12px;padding:2px 0;cursor:pointer;text-transform:none;font-weight:500;margin:0">
        <input type="checkbox" ${sel.has(x.l.id) ? 'checked' : ''} onchange="_dwKmlIncToggle(${jsq(x.l.id)},this.checked)" style="width:auto;margin:0">
        <span style="width:11px;height:11px;border-radius:3px;background:${escAttr(x.l.color || '#666')};flex-shrink:0"></span>
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.l.name)}</span><span style="color:var(--tx3);font-size:10px">${x.n} об.</span></label>`).join('')}</div>`
      : `<div style="margin:6px 0 0 22px;font-size:11px;color:var(--tx3)">${_dwBbox() ? 'В этой области нет объектов слоёв KML' : 'Сначала выберите область (шаг 1)'}</div>`) : ''}
  </div>`;
}
