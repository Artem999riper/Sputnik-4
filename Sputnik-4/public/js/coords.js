// ═══════════════════════════════════════════════════════════
// СИСТЕМА КООРДИНАТ — виджет в углу карты
// Реализация через proj4js, параметры из Proj4.Defines.pas (SASPlanet)
//
// СК-42 / МСК-86/89 (Красовского):
//   towgs84 = 23.57,-140.95,-79.8,0,0.35,0.79,-0.22   (ГОСТ Р 51794-2008)
//   Зоны: ЦМ = 60.05 + 6*(N-1), y_0 = -5811057.63, x_0 = N*1e6+500000
//
// ГСК-2011 (ГОСТ 32453-2017):
//   towgs84 = 0.013,-0.092,-0.03,-0.001738,0.003559,-0.004263,0.0074
//   a=6378136.5, rf=298.2564151
//   Зоны: ЦМ = 6*N-3 (стандарт), y_0 = 0, x_0 = N*1e6+500000
//
// Нотация вывода: X = northing, Y = easting (российская геодезия / AutoCAD)
// Точность: МСК < 0.3м, ГСК < 0.2м (верифицировано по эталонным точкам)
// ═══════════════════════════════════════════════════════════

let coordSys = 'wgs';
let wgsFormat = 'dec'; // 'dec' | 'dms' — переключается повторным кликом WGS-84

// ── Proj4 строки (из Proj4.Defines.pas SASPlanet) ─────────
const _WGS84 = '+proj=longlat +datum=WGS84 +no_defs';

// МСК-86/89: ЦМ = 60.05 + 6*(N-1), y_0 = -5811057.63
function _mskProj(zone) {
  const lon_0 = 60.05 + 6 * (zone - 1);
  const x_0   = zone * 1000000 + 500000;
  return `+proj=tmerc +lat_0=0 +lon_0=${lon_0} +k=1 +x_0=${x_0} +y_0=-5811057.63` +
         ` +ellps=krass +towgs84=23.57,-140.95,-79.8,0,0.35,0.79,-0.22 +units=m +no_defs`;
}
function _mskZone(lon) {
  return Math.round((lon - 60.05) / 6) + 1;
}

// ГСК-2011: ЦМ = 6*N-3 (стандарт), y_0 = 0
function _gskProj(zone) {
  const lon_0 = zone * 6 - 3;
  const x_0   = zone * 1000000 + 500000;
  return `+proj=tmerc +lat_0=0 +lon_0=${lon_0} +k=1 +x_0=${x_0} +y_0=0` +
         ` +a=6378136.5 +rf=298.2564151` +
         ` +towgs84=0.013,-0.092,-0.03,-0.001738,0.003559,-0.004263,0.0074 +units=m +no_defs`;
}
function _gskZone(lon) {
  return Math.floor(lon / 6) + 1;
}

// ── Конвертеры ─────────────────────────────────────────────
function wgsToMsk(lat, lon) {
  const zone = _mskZone(lon);
  const [easting, northing] = proj4(_WGS84, _mskProj(zone), [lon, lat]);
  return { northing, easting, zone };
}

function wgsToGsk(lat, lon) {
  const zone = _gskZone(lon);
  const [easting, northing] = proj4(_WGS84, _gskProj(zone), [lon, lat]);
  return { northing, easting, zone };
}

function mskToWgs(northing, easting, zone) {
  const [lon, lat] = proj4(_mskProj(zone), _WGS84, [easting, northing]);
  return { lat, lon };
}

function gskToWgs(northing, easting, zone) {
  const [lon, lat] = proj4(_gskProj(zone), _WGS84, [easting, northing]);
  return { lat, lon };
}

// ── Региональные МСК: МСК-66 (Свердловская обл.) и МСК-72 (Тюменская обл.) ──
// Эллипсоид Красовского, датум Пулково-1942 (towgs84 как у МСК-86).
// Параметры зон (осевые меридианы, ложный восток/север) сверены по нескольким
// источникам (параметры MapInfo .prj / gis-lab / кадастровые):
//   МСК-66: y_0 = -5911057.63; ЦМ зоны 1 = 60.05°, шаг = ширина зоны
//   МСК-72: y_0 = -5811057.63; ЦМ зоны 1 = 63.05°, шаг = ширина зоны
//   (параметры сверены по geobridge.ru)
//   Ложный восток x_0 = N·1e6 + 500000, где N — номер зоны (кодируется префиксом Y).
function _msk66Proj(zone, w) {
  const lon_0 = 60.05 + w * (zone - 1), x_0 = zone * 1e6 + 500000;
  return `+proj=tmerc +lat_0=0 +lon_0=${lon_0} +k=1 +x_0=${x_0} +y_0=-5911057.63` +
         ` +ellps=krass +towgs84=23.57,-140.95,-79.8,0,0.35,0.79,-0.22 +units=m +no_defs`;
}
function _msk72Proj(zone, w) {
  const lon_0 = 63.05 + w * (zone - 1), x_0 = zone * 1e6 + 500000;
  return `+proj=tmerc +lat_0=0 +lon_0=${lon_0} +k=1 +x_0=${x_0} +y_0=-5811057.63` +
         ` +ellps=krass +towgs84=23.57,-140.95,-79.8,0,0.35,0.79,-0.22 +units=m +no_defs`;
}
// МСК-11 (Республика Коми): 9 трёхградусных зон. Отличия от 66/72:
//   ЦМ зоны 1 = 41°02′ (41.03333°), ложный восток = N·1e6 + 400000, y_0 = -6211057.628.
function _msk11Proj(zone, w) {
  const lon_0 = 41.03333333 + 3 * (zone - 1), x_0 = zone * 1e6 + 400000;
  return `+proj=tmerc +lat_0=0 +lon_0=${lon_0} +k=1 +x_0=${x_0} +y_0=-6211057.628` +
         ` +ellps=krass +towgs84=23.57,-140.95,-79.8,0,0.35,0.79,-0.22 +units=m +no_defs`;
}
// crsKey → { построитель proj, ширина зоны в градусах }
const MSK_REGIONAL = {
  msk66_3: { proj: _msk66Proj, w: 3 },
  msk72_3: { proj: _msk72Proj, w: 3 },
  msk72_6: { proj: _msk72Proj, w: 6 },
  msk11_3: { proj: _msk11Proj, w: 3 },
};
function isRegionalMsk(crsKey) { return Object.prototype.hasOwnProperty.call(MSK_REGIONAL, crsKey); }
// Номер зоны кодируется префиксом Y (восток): floor(east / 1e6).
function _mskRegionalZone(easting) { return Math.max(1, Math.floor(easting / 1e6)); }
// Пересчёт МСК-66/72 (X=север, Y=восток, метры) → WGS-84.
function mskRegionalToWgs(northing, easting, crsKey) {
  const d = MSK_REGIONAL[crsKey];
  if (!d) return null;
  const zone = _mskRegionalZone(easting);
  const [lon, lat] = proj4(d.proj(zone, d.w), _WGS84, [easting, northing]);
  return { lat, lon, zone };
}

// ── Полный справочник МСК (все регионы РФ, 2001 и 2008) ─────
// Данные из Trimble GeoDB (Russia/MSK/2001 и /2008): по региону — список зон
// {z, lon(ЦМ, град), x0(ложный восток), y0(ложный север)}. Проекция одинакова
// для 2001/2008; различается только датум (towgs84). Эллипсоид Красовского.
let MSK_FULL = null;
async function loadMskFull() {
  if (MSK_FULL) return MSK_FULL;
  try { MSK_FULL = await fetch('/msk-zones.json').then(r => r.json()); }
  catch (e) { MSK_FULL = { regions: {}, datums: {} }; }
  return MSK_FULL;
}
// crsKey вида "mskfull:<регион>:<датум>" (напр. "mskfull:11:2008")
function isMskFull(crsKey) { return typeof crsKey === 'string' && crsKey.indexOf('mskfull:') === 0; }
function _mskFullProjStr(reg, datumId, easting) {
  if (!MSK_FULL || !MSK_FULL.regions) return null;
  const zones = MSK_FULL.regions[reg];
  if (!zones || !zones.length) return null;
  const zoneNo = Math.max(1, Math.floor(easting / 1e6));
  let zrec = zones.find(z => Math.floor(z.x0 / 1e6) === zoneNo) || zones[0];
  const tw = (MSK_FULL.datums && MSK_FULL.datums[datumId]) || MSK_FULL.datums['2008'] ||
             [23.57, -140.95, -79.8, 0, 0.35, 0.79, -0.22];
  const ellps = MSK_FULL.ellps || 'krass';
  return `+proj=tmerc +lat_0=0 +lon_0=${zrec.lon} +k=1 +x_0=${zrec.x0} +y_0=${zrec.y0}` +
         ` +ellps=${ellps} +towgs84=${tw.join(',')} +units=m +no_defs`;
}
// Пересчёт МСК (любой регион) X=север, Y=восток → WGS-84. crsKey = "mskfull:reg:datum".
function mskFullToWgs(northing, easting, crsKey) {
  const parts = crsKey.split(':');            // ['mskfull', reg, datum]
  const projStr = _mskFullProjStr(parts[1], parts[2] || '2008', easting);
  if (!projStr) return null;
  const [lon, lat] = proj4(projStr, _WGS84, [easting, northing]);
  return { lat, lon, zone: Math.max(1, Math.floor(easting / 1e6)) };
}
// Прямой пересчёт WGS-84 → МСК выбранного региона. Зона выбирается по долготе
// курсора (ближайший осевой меридиан среди зон региона).
function _mskFullPickZone(reg, lng) {
  const zs = MSK_FULL && MSK_FULL.regions && MSK_FULL.regions[reg];
  if (!zs || !zs.length) return null;
  let best = zs[0], bd = Infinity;
  for (const z of zs) { const d = Math.abs(z.lon - lng); if (d < bd) { bd = d; best = z; } }
  return best;
}
function wgsToMskFull(lat, lng, reg, datumId) {
  const z = _mskFullPickZone(reg, lng);
  if (!z) return null;
  const tw = (MSK_FULL.datums && MSK_FULL.datums[datumId || '2008']) ||
             (MSK_FULL.datums && MSK_FULL.datums['2008']) ||
             [23.57, -140.95, -79.8, 0, 0.35, 0.79, -0.22];
  const ellps = MSK_FULL.ellps || 'krass';
  const proj = `+proj=tmerc +lat_0=0 +lon_0=${z.lon} +k=1 +x_0=${z.x0} +y_0=${z.y0}` +
               ` +ellps=${ellps} +towgs84=${tw.join(',')} +units=m +no_defs`;
  const [easting, northing] = proj4(_WGS84, proj, [lng, lat]);
  return { northing, easting, zone: z.z, region: reg };
}

// ── UTM / WGS-84 (только северное полушарие) ───────────────
// Зона по долготе: 6°-полосы, зона 1 начинается с 180°з.д. EPSG 326xx.
function utmZoneFromLng(lng) {
  let z = Math.floor((((lng % 360) + 540) % 360) / 6) + 1;
  if (z < 1) z = 1; if (z > 60) z = 60;
  return z;
}
function _utmProj(zone) { return `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`; }
// WGS-84 → UTM (север). Возвращает {northing, easting, zone}. Зона авто по долготе.
function wgsToUtm(lat, lng) {
  const zone = utmZoneFromLng(lng);
  const [easting, northing] = proj4(_WGS84, _utmProj(zone), [lng, lat]);
  return { northing, easting, zone };
}
// UTM (север) X=север, Y=восток, зона явно → WGS-84.
function utmToWgs(northing, easting, zone) {
  const [lon, lat] = proj4(_utmProj(zone), _WGS84, [easting, northing]);
  return { lat, lon };
}
function isUtm(crsKey) { return typeof crsKey === 'string' && crsKey.indexOf('utm:') === 0; }

// ── Форматирование ─────────────────────────────────────────
function formatWGS(lat, lon) {
  const latH = lat >= 0 ? 'N' : 'S';
  const lonH = lon >= 0 ? 'E' : 'W';
  if (wgsFormat === 'dms') {
    return `${_toDMS(Math.abs(lat))} ${latH}&nbsp;&nbsp;${_toDMS(Math.abs(lon))} ${lonH}`;
  }
  return `${Math.abs(lat).toFixed(6)}° ${latH}&nbsp;&nbsp;${Math.abs(lon).toFixed(6)}° ${lonH}`;
}
function _toDMS(deg) {
  const d = Math.floor(deg);
  const mFloat = (deg - d) * 60;
  const m = Math.floor(mFloat);
  const s = ((mFloat - m) * 60).toFixed(2);
  return `${d}°${String(m).padStart(2,'0')}′${String(s).padStart(5,'0')}″`;
}

function formatProjected(c) {
  return `<span style="color:var(--tx3);font-size:10px">(зона ${c.zone})</span>&nbsp;` +
         `X:&nbsp;<b>${c.northing.toFixed(2)}</b>&nbsp;&nbsp;` +
         `Y:&nbsp;<b>${c.easting.toFixed(2)}</b>`;
}
function formatProjectedFull(c) {
  return `<span style="color:var(--tx3);font-size:10px">МСК-${c.region} з${c.zone}</span>&nbsp;` +
         `X:&nbsp;<b>${c.northing.toFixed(2)}</b>&nbsp;&nbsp;` +
         `Y:&nbsp;<b>${c.easting.toFixed(2)}</b>`;
}
// Выбранный регион МСК для плашки координат (запоминается).
let coordMskRegion = (function(){ try { return localStorage.getItem('sputnik_msk_region') || '86'; } catch(e){ return '86'; } })();

// ── Виджет ─────────────────────────────────────────────────
function initCoordsWidget() {
  if (typeof proj4 === 'undefined') {
    console.warn('coords.js: proj4 not loaded');
    return;
  }

  const wrap = document.createElement('div');
  wrap.id = 'coord-widget';
  wrap.innerHTML = `
    <div id="coord-sys-btns">
      <button class="csb on" data-s="wgs" onclick="setCoordSys('wgs')">WGS-84</button>
      <button class="csb"    data-s="msk" onclick="setCoordSys('msk')">МСК</button>
      <button class="csb"    data-s="gsk" onclick="setCoordSys('gsk')">ГСК-2011</button>
      <button class="csb"    data-s="utm" onclick="setCoordSys('utm')">UTM</button>
      <select id="coord-msk-reg" title="Регион МСК" style="display:none;font-family:inherit;font-size:10px;font-weight:700;border:1.5px solid var(--bd);border-radius:4px;background:var(--s2);color:var(--tx2);padding:2px 3px;cursor:pointer"></select>
    </div>
    <div id="coord-display">— наведите курсор на карту —</div>
    <div id="map-scale-display" title="Масштаб карты"></div>
  `;
  document.body.appendChild(wrap);
  // Загружаем справочник МСК и наполняем список регионов
  if (typeof loadMskFull === 'function') {
    loadMskFull().then(() => {
      const sel = document.getElementById('coord-msk-reg');
      if (!sel || !MSK_FULL || !MSK_FULL.regions) return;
      const regs = Object.keys(MSK_FULL.regions).sort((a,b)=>parseInt(a,10)-parseInt(b,10));
      if (!regs.includes(coordMskRegion)) coordMskRegion = regs[0] || '86';
      sel.innerHTML = regs.map(r=>`<option value="${r}"${r===coordMskRegion?' selected':''}>МСК-${r}</option>`).join('');
      sel.onchange = function(){ coordMskRegion = sel.value; try{ localStorage.setItem('sputnik_msk_region', coordMskRegion); }catch(e){} };
    }).catch(()=>{});
  }

  const style = document.createElement('style');
  style.textContent = `
    #coord-widget {
      position: fixed;
      bottom: 28px;
      left: calc(var(--sw) + 10px);
      z-index: 1200;
      background: rgba(255,255,255,0.93);
      border: 1px solid var(--bd);
      border-radius: 7px;
      box-shadow: var(--shm);
      padding: 5px 8px 5px 8px;
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      color: var(--tx2);
      pointer-events: auto;
      backdrop-filter: blur(4px);
      user-select: none;
    }
    #coord-sys-btns { display: flex; gap: 2px; flex-shrink: 0; }
    .csb {
      background: var(--s2);
      border: 1.5px solid var(--bd);
      border-radius: 4px;
      font-family: inherit;
      font-size: 10px;
      font-weight: 700;
      color: var(--tx3);
      padding: 2px 7px;
      cursor: pointer;
      transition: all .15s;
      white-space: nowrap;
    }
    .csb:hover { border-color: var(--acc); color: var(--acc); }
    .csb.on    { background: var(--acc); border-color: var(--acc); color: #fff; }
    #coord-display {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--tx);
      font-variant-numeric: tabular-nums;
      min-width: 240px;
      letter-spacing: 0.01em;
    }
    #coord-display b { font-weight: 700; }
    #map-scale-display {
      font-size: 11px;
      font-weight: 700;
      color: var(--tx);
      white-space: nowrap;
      padding-left: 6px;
      border-left: 1.5px solid var(--bd);
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.01em;
    }
  `;
  document.head.appendChild(style);
  updateCoordWidgetVisibility();
}

function updateCoordWidgetVisibility() {
  const widget = document.getElementById('coord-widget');
  if (!widget) return;
  const pages = ['pgk-page','kam-page','smg-page','gruz-page','gtasks-page','dash-page',
                  'workers-page','machinery-page','equipment-page','materials-page','field-page','brigades-page',
                  'mto-page','conv-page','hydro-page'];
  const anyOpen = pages.some(id => {
    const el = document.getElementById(id);
    return el && el.classList.contains('show');
  });
  widget.style.display = anyOpen ? 'none' : 'flex';
}

function setCoordSys(sys) {
  if (sys === 'wgs' && coordSys === 'wgs') {
    wgsFormat = wgsFormat === 'dec' ? 'dms' : 'dec';
    const btn = document.querySelector('.csb[data-s="wgs"]');
    if (btn) btn.textContent = wgsFormat === 'dms' ? 'WGS-84 °′″' : 'WGS-84';
    return;
  }
  coordSys = sys;
  document.querySelectorAll('.csb').forEach(b => b.classList.toggle('on', b.dataset.s === sys));
  const sel = document.getElementById('coord-msk-reg');
  if (sel) sel.style.display = (sys === 'msk') ? '' : 'none';
}

function _updateMapScale(lat) {
  const el = document.getElementById('map-scale-display');
  if (!el || !mapReady()) return;
  const zoom = map.getZoom();
  const useLat = (lat !== undefined) ? lat : map.getCenter().lat;
  const mPerPx = 156543.03392 * Math.cos(useLat * Math.PI / 180) / Math.pow(2, zoom);
  const denom = Math.round(mPerPx * 3779.53);
  el.textContent = `1 : ${denom.toLocaleString('ru')} z${zoom}`;
}

function onMapMouseMove(e) {
  const disp = document.getElementById('coord-display');
  if (!disp) return;
  const { lat, lng } = e.latlng;
  try {
    if      (coordSys === 'wgs') disp.innerHTML = formatWGS(lat, lng);
    else if (coordSys === 'msk') {
      // Полный справочник МСК: регион выбран в списке, зона — по долготе курсора.
      let c = null;
      if (MSK_FULL && MSK_FULL.regions && typeof wgsToMskFull === 'function') c = wgsToMskFull(lat, lng, coordMskRegion);
      disp.innerHTML = c ? formatProjectedFull(c) : formatProjected(wgsToMsk(lat, lng));
    }
    else if (coordSys === 'gsk') disp.innerHTML = formatProjected(wgsToGsk(lat, lng));
    else if (coordSys === 'utm') { const c = wgsToUtm(lat, lng); disp.innerHTML = `<span style="color:var(--tx3);font-size:10px">UTM ${c.zone}N</span>&nbsp;X:&nbsp;<b>${c.northing.toFixed(2)}</b>&nbsp;&nbsp;Y:&nbsp;<b>${c.easting.toFixed(2)}</b>`; }
  } catch(err) {
    disp.textContent = 'Ошибка конвертации';
  }
  _updateMapScale(lat);
}

function attachCoordsToMap() {
  if (!mapReady()) { setTimeout(attachCoordsToMap, 300); return; }
  map.on('mousemove', onMapMouseMove);
  map.on('mouseout', () => {
    const disp = document.getElementById('coord-display');
    if (disp) disp.innerHTML = '— наведите курсор на карту —';
    _updateMapScale();
  });
  map.on('zoomend moveend', () => _updateMapScale());
  setTimeout(_updateMapScale, 500);
}

document.addEventListener('DOMContentLoaded', () => {
  initCoordsWidget();
  attachCoordsToMap();
  const observer = new MutationObserver(updateCoordWidgetVisibility);
  ['pgk-page','kam-page','smg-page','gruz-page','gtasks-page','dash-page'].forEach(id => {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
});
