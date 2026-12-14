// ═══ «Земля» вместо крон и крыш (ArcticDEM в лесу и застройке) ═══════════════════════
// Обёртка над ground_filter.py: маска из OSM (лес, кустарник, здания, жилая/промзона — кэш на диске,
// 30 дней), области «чистить / не чистить», заданные вручную (app_settings.dem_ground_areas), и
// включатель (app_settings.dem_ground, по умолчанию — вкл.). Вызывается из dem-processor.js после
// загрузки рельефа: выгрузки, анализ, затопление, профили — всё получает уже очищенную поверхность.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CFG = { on: true, areas: { type: 'FeatureCollection', features: [] } };
let _cacheDir = null;
function setGroundConfig(c) {
  if (!c) return;
  if (c.on != null) CFG.on = !!c.on;
  if (c.areas && Array.isArray(c.areas.features)) CFG.areas = c.areas;
}
function getGroundConfig() { return { on: CFG.on, areas: CFG.areas }; }
function setGroundCacheDir(d) { _cacheDir = d; }
// включено ли для запроса: явный параметр запроса важнее общей настройки
function groundWanted(v) { return v === true || v === 'true' || v === 1 || v === '1' ? true : v === false || v === 'false' || v === 0 || v === '0' ? false : CFG.on; }
// сила очистки 0…100 (ползунок в мастере; 50 — обычная)
function strengthOf(extra) { const v = extra && extra.strength != null && extra.strength !== '' ? +extra.strength : NaN; return isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 50; }
// доп. данные очистки из запроса (лес по снимку, ситуация, порог леса, сила) — одинаково во всех маршрутах
function normExtra(a) {
  if (!a || typeof a !== 'object') return null;
  const feats = Array.isArray(a.features) ? a.features.slice(0, 5000) : [];
  const st = strengthOf(a);
  if (!feats.length && st === 50 && a.canopy_step == null) return null;
  return { type: 'FeatureCollection', features: feats, source: String(a.source || '').slice(0, 200), canopy_step: a.canopy_step, strength: st };
}
function areasHash(extra) { const st = strengthOf(extra); return crypto.createHash('md5').update(JSON.stringify(CFG.areas.features || []) + (extra ? JSON.stringify([extra.features || extra, extra.canopy_step]) : '') + (st !== 50 ? '|s' + st : '')).digest('hex').slice(0, 8); }

// ── OSM: полигоны леса/построек ячейками 0,05° (кэш на диске; ошибка — 10 мин не спрашиваем) ──
const CELL = 0.05;
let _osmFailAt = 0;
const _osmMem = new Map();
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
function _kindOf(t) {
  if (t.building && t.building !== 'no') return 'building';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.natural === 'scrub') return 'scrub';
  if (/^(residential|industrial|commercial|retail|garages)$/.test(t.landuse || '')) return 'urban';
  return null;
}
async function _fetchCell(i, j) {
  const key = `${i}_${j}`;
  if (_osmMem.has(key)) return _osmMem.get(key);
  const dir = _cacheDir || path.join(require('os').tmpdir(), 'pgk_osm_ground');
  const file = path.join(dir, `osm_ground_${key}.json`);
  try { const st = fs.statSync(file); if (Date.now() - st.mtimeMs < 30 * 86400000) { const v = JSON.parse(fs.readFileSync(file, 'utf8')); _osmMem.set(key, v); return v; } } catch (e) {}
  if (Date.now() - _osmFailAt < 600000) return null;
  const b = { minLat: i * CELL, minLng: j * CELL, maxLat: (i + 1) * CELL, maxLng: (j + 1) * CELL };
  const bb = `${b.minLat},${b.minLng},${b.maxLat},${b.maxLng}`;
  const q = `[out:json][timeout:60];(way["natural"~"^(wood|scrub)$"](${bb});relation["natural"~"^(wood|scrub)$"](${bb});way["landuse"~"^(forest|residential|industrial|commercial|retail|garages)$"](${bb});relation["landuse"~"^(forest|residential|industrial)$"](${bb});way["building"](${bb}););out body;>;out skel qt;`;
  for (const url of OVERPASS) {
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 30000);
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ac.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'PurGeoKom-Sputnik/2 (survey planning)' } });
      clearTimeout(tm);
      if (!r.ok) continue;
      const gj = require('./situation').osmToGeoJSON(await r.json());
      const feats = [];
      (gj.features || []).forEach(f => {
        const g = f.geometry; if (!g || !/Polygon/.test(g.type)) return;
        const k = _kindOf(f.properties || {}) || ({ building: 'building', forest: 'forest', scrub: 'scrub' })[(f.properties || {})._sit];
        if (k) feats.push({ type: 'Feature', properties: { kind: k }, geometry: g });
      });
      const v = { type: 'FeatureCollection', features: feats };
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(v)); } catch (e) {}
      _osmMem.set(key, v); if (_osmMem.size > 200) _osmMem.delete(_osmMem.keys().next().value);
      return v;
    } catch (e) {}
  }
  _osmFailAt = Date.now();
  return null;
}
async function osmMask(bbox) {
  const i0 = Math.floor(bbox.minLat / CELL), i1 = Math.floor(bbox.maxLat / CELL), j0 = Math.floor(bbox.minLng / CELL), j1 = Math.floor(bbox.maxLng / CELL);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > 64) return { features: [], skipped: 'область велика для OSM-маски — только по рельефу' };
  const feats = []; let ok = 0, miss = 0;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const v = await _fetchCell(i, j); if (v) { ok++; feats.push(...v.features); } else miss++; }
  return { features: feats, cells: ok, miss };
}

// ── очистка растра: src → dst (тот же формат/сетка), статистика ──
async function groundify({ src, dst, bbox, python, env, exec, maskOut, maskTif, log, onProgress, extra, signal }) {
  onProgress && onProgress(0, 'OpenStreetMap: лес и здания…');
  const osm = await osmMask(bbox).catch(() => ({ features: [] }));
  const dir = path.dirname(dst), mf = path.join(dir, 'ground_osm.geojson'), pf = path.join(dir, 'ground_params.json');
  const feats = (CFG.areas.features || []).filter(f => f && f.geometry);
  // из запроса (мастер выгрузки): лес по снимку и рельефу (уверенно — внутри срезается всё, кроме просветов)
  // и лес/кустарник/здания из слоя «Ситуация»
  const ex = ((extra && extra.features) || []).filter(f => f && f.geometry && /Polygon/.test(f.geometry.type));
  const conf = ex.filter(f => (f.properties || {}).kind === 'forest_sat'), satSrc = String((extra && extra.source) || '').slice(0, 200);
  const exAdd = ex.filter(f => (f.properties || {}).kind !== 'forest_sat').map(f => ({ type: 'Feature', properties: { kind: ['building', 'scrub'].includes((f.properties || {}).kind) ? f.properties.kind : 'forest' }, geometry: f.geometry }));
  fs.writeFileSync(mf, JSON.stringify({ type: 'FeatureCollection', features: (osm.features || []).concat(exAdd) }));
  fs.writeFileSync(pf, JSON.stringify({ src, dst, mask_geojson: mf, auto: true, mask_out: maskOut || null, mask_tif: maskTif || null, areas_conf: conf, strength: strengthOf(extra), canopy_step: extra && extra.canopy_step != null && isFinite(+extra.canopy_step) ? Math.max(0, Math.min(30, +extra.canopy_step)) : null,
    areas_add: feats.filter(f => (f.properties || {}).mode !== 'skip'), areas_skip: feats.filter(f => (f.properties || {}).mode === 'skip') }));
  // запуск с чтением хода (stderr: PROGRESS <pct> <текст>) — проценты в окне расчёта
  const r = await new Promise((resolve, reject) => {
    const ch = require('child_process').spawn(python, [path.join(__dirname, 'ground_filter.py'), pf], { env, signal: signal || undefined });
    let out = '', err = '', buf = '';
    const tm = setTimeout(() => { try { ch.kill(); } catch (e) {} }, 900000);
    ch.stdout.on('data', d => { out += d; });
    ch.stderr.on('data', d => { buf += d; const ls = buf.split(/\r?\n/); buf = ls.pop();
      ls.forEach(l => { const m = /^PROGRESS (\d+) (.*)$/.exec(l); if (m) { if (onProgress) onProgress(+m[1], m[2]); } else err += l + '\n'; }); });
    ch.on('error', e => { clearTimeout(tm); reject(e); });
    ch.on('close', code => { clearTimeout(tm); if (code === 0) resolve({ stdout: out, stderr: err }); else { const e = new Error(err.split('\n').filter(Boolean).pop() || 'ground_filter: код ' + code); e.stderr = err; reject(e); } });
  });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop();
  const st = line ? JSON.parse(line) : {};
  st.osm_note = osm.skipped || (osm.miss ? 'OSM недоступен — маска только по рельефу' : '');
  st.sat = conf.length; st.sit = exAdd.length; st.sat_src = satSrc;
  log && log.push(`Лес/постройки: убрано ${st.pct}% площади (${st.area_ha} га), высота убранного в среднем ${st.dh_mean} м; OSM-полигонов ${st.osm}${st.osm_note ? ' (' + st.osm_note + ')' : ''}; по снимку ${conf.length}, из ситуации ${exAdd.length}`);
  return st;
}

module.exports = { OVERPASS, strengthOf, normExtra, setGroundConfig, getGroundConfig, setGroundCacheDir, groundWanted, areasHash, groundify, osmMask };
