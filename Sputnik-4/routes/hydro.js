// ═══════════════════════════════════════════════════════════
// routes/hydro.js — вкладка «💧 Гидрология»: створы пересечений водотоков по объекту.
// Створ = строка hydro_crossings; все исходные данные (с источником каждой величины:
// «Спутник» / загрузка / вручную) — в data_json. Расчёты — в браузере (public/js/hydro-calc.js).
//   GET    /api/hydro/crossings?site=…      — створы объекта
//   POST   /api/hydro/crossings             — новый створ
//   PUT    /api/hydro/crossings/:id         — частично (поля, которых нет в запросе, остаются)
//   DELETE /api/hydro/crossings/:id         — с отменой (undo)
//   POST   /api/hydro/import                — пакет створов {site_id, rows:[…], replace}
//   GET/PUT /api/hydro/norms                — нормативы (правит только админ)
//   GET    /api/hydro/crossings/:id/history — история правок (кто, когда, что); POST …/restore {hist} — вернуть состояние
// ═══════════════════════════════════════════════════════════
const { v4: uuid } = require('uuid');
const { all, get, run } = require('../database');
const { wrap } = require('./validate');
const { trashAndDelete } = require('./realtime');

const FIELDS = ['site_id', 'route_name', 'num', 'name', 'kind', 'pk', 'lat', 'lng', 'sort'];
const clip = (v, n = 200) => (v == null ? '' : String(v).slice(0, n));
const fnum = v => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const dataStr = d => { const s = typeof d === 'string' ? d : JSON.stringify(d || {}); if (s.length > 5e6) throw Object.assign(new Error('Слишком большие данные створа (больше 5 МБ)'), { status: 400 }); JSON.parse(s); return s; };

// что поменялось — по-русски, для истории правок
const HIST_TOP = { name: 'название', num: 'номер створа', kind: 'тип', pk: 'ПК', route_name: 'трасса', lat: 'точка на карте', lng: 'точка на карте', site_id: 'объект' };
const HIST_DATA = { section: 'поперечник', section_line: 'поперечник', section_note: 'поперечник', soundings: 'промеры', snd_ref: 'промеры', Uv: 'уровень воды', Uv_date: 'дата съёмки',
  Zbed: 'отметка дна', h_max_uch: 'наибольшая глубина', H5: 'Н5%', segments: 'участки (ПК, уклон, n)', Q: 'расходы', qmax: 'водосбор и расходы', bank: 'смещение берега', note: 'примечание', sheet: 'масштаб листа', hyd_step: 'шаг расчёта', scourOnProfile: 'размыв на профиле', urezOnProfile: 'урез на профиле', norms: 'коэффициенты методики' };
const HIST_SNAP_MIN = 10, HIST_KEEP = 300, HIST_SNAP_KEEP = 40;
const uname = req => { let n = (req.get && req.get('X-User-Name')) || ''; try { n = decodeURIComponent(n); } catch (e) {} return String(n || (req.body || {}).user_name || '').trim().slice(0, 120); };
const jsonEq = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
function histChanged(cur, next) {
  const out = new Set();
  Object.keys(HIST_TOP).forEach(f => { if (f in next && String(next[f] ?? '') !== String(cur[f] ?? '')) out.add(HIST_TOP[f]); });
  if (next.data_json != null) {
    let a = {}, b = {}; try { a = JSON.parse(cur.data_json || '{}'); } catch (e) {} try { b = JSON.parse(next.data_json || '{}'); } catch (e) {}
    new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if (k !== 'src' && !jsonEq(a[k], b[k])) out.add(HIST_DATA[k] || k); });
    if (!out.size && !jsonEq(a.src, b.src)) out.add('источники данных');
  }
  return [...out];
}

module.exports = (app, getDb, L, { isAdmin } = {}) => {
  const db = () => getDb();
  const out = r => { if (!r) return r; let d = {}; try { d = JSON.parse(r.data_json || '{}'); } catch (e) {} const o = Object.assign({}, r, { data: d }); delete o.data_json; return o; };

  app.get('/api/hydro/crossings', wrap((req, res) => {
    const site = req.query.site;
    const rows = site ? all(db(), 'SELECT * FROM hydro_crossings WHERE site_id=? ORDER BY sort, created_at', [site])
      : all(db(), 'SELECT * FROM hydro_crossings ORDER BY site_id, sort, created_at');
    res.json(rows.map(out));
  }));

  const insert = (d, b, sortBase) => {
    const id = uuid();
    run(d, `INSERT INTO hydro_crossings(id,site_id,route_name,num,name,kind,pk,lat,lng,sort,data_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [id, clip(b.site_id, 100) || null, clip(b.route_name), clip(b.num, 40), clip(b.name), clip(b.kind, 40) || 'водоток', clip(b.pk, 40),
       fnum(b.lat), fnum(b.lng), b.sort != null ? +b.sort || 0 : sortBase, dataStr(b.data)]);
    return id;
  };

  app.post('/api/hydro/crossings', wrap((req, res) => {
    const b = req.body || {};
    if (!b.site_id) return res.status(400).json({ error: 'Не выбран объект' });
    const d = db(), mx = get(d, 'SELECT MAX(sort) AS m FROM hydro_crossings WHERE site_id=?', [b.site_id]);
    const id = insert(d, b, ((mx && mx.m) || 0) + 1);
    L(b.site_id, null, 'Гидрология: новый створ', [b.num && 'створ ' + b.num, b.name].filter(Boolean).join(' — '), b.user_name);
    res.json({ id });
  }));

  app.put('/api/hydro/crossings/:id', wrap((req, res) => {
    const d = db(), cur = get(d, 'SELECT * FROM hydro_crossings WHERE id=?', [req.params.id]);
    if (!cur) return res.status(404).json({ error: 'Створ не найден' });
    const b = req.body || {}, set = [], p = [];
    FIELDS.forEach(f => {
      if (!(f in b)) return;
      set.push(f + '=?');
      p.push(f === 'lat' || f === 'lng' ? fnum(b[f]) : f === 'sort' ? (+b[f] || 0) : f === 'site_id' ? (clip(b[f], 100) || null) : clip(b[f], f === 'num' || f === 'pk' || f === 'kind' ? 40 : 200));
    });
    let dj = null; if ('data' in b) { dj = dataStr(b.data); set.push('data_json=?'); p.push(dj); }
    if (!set.length) return res.json({ success: true });
    const next = {}; FIELDS.forEach(f => { if (f in b) next[f] = b[f]; }); if (dj != null) next.data_json = dj;
    const changed = histChanged(cur, next);
    set.push("updated_at=datetime('now')");
    run(d, `UPDATE hydro_crossings SET ${set.join(',')} WHERE id=?`, [...p, req.params.id]);
    if (changed.length) histAdd(d, cur, uname(req), changed.join(', '), false);
    res.json({ success: true });
  }));

  // запись истории; состояние ДО правки — если последнее старше 10 мин, другой человек или force
  function histAdd(d, cur, user, changed, force) {
    const last = get(d, 'SELECT user, at FROM hydro_history WHERE crossing_id=? AND snap IS NOT NULL ORDER BY id DESC LIMIT 1', [cur.id]);
    const old = !last || force || last.user !== user || get(d, `SELECT (julianday('now') - julianday(?)) * 1440 AS m`, [last.at]).m >= HIST_SNAP_MIN;
    run(d, 'INSERT INTO hydro_history(crossing_id, user, changed, snap) VALUES(?,?,?,?)', [cur.id, user, changed, old ? JSON.stringify(cur) : null]);
    run(d, `DELETE FROM hydro_history WHERE crossing_id=? AND id NOT IN (SELECT id FROM hydro_history WHERE crossing_id=? ORDER BY id DESC LIMIT ${HIST_KEEP})`, [cur.id, cur.id]);
    run(d, `UPDATE hydro_history SET snap=NULL WHERE crossing_id=? AND snap IS NOT NULL AND id NOT IN (SELECT id FROM hydro_history WHERE crossing_id=? AND snap IS NOT NULL ORDER BY id DESC LIMIT ${HIST_SNAP_KEEP})`, [cur.id, cur.id]);
  }
  app.get('/api/hydro/crossings/:id/history', wrap((req, res) => {
    res.json(all(db(), 'SELECT id, at, user, changed, snap IS NOT NULL AS has_snap FROM hydro_history WHERE crossing_id=? ORDER BY id DESC', [req.params.id]).map(h => Object.assign(h, { has_snap: !!h.has_snap })));
  }));
  // вернуть водоток к состоянию до правки hist (сама возвращаемая версия тоже попадает в историю — можно передумать)
  app.post('/api/hydro/crossings/:id/restore', wrap((req, res) => {
    const d = db(), cur = get(d, 'SELECT * FROM hydro_crossings WHERE id=?', [req.params.id]);
    const h = cur && get(d, 'SELECT * FROM hydro_history WHERE id=? AND crossing_id=?', [+(req.body || {}).hist, req.params.id]);
    if (!cur || !h || !h.snap) return res.status(404).json({ error: 'Версия не найдена' });
    const s = JSON.parse(h.snap);
    const tx = d.transaction(() => {
      histAdd(d, cur, uname(req), `возврат к состоянию на ${h.at}`, true);
      run(d, `UPDATE hydro_crossings SET route_name=?, num=?, name=?, kind=?, pk=?, lat=?, lng=?, data_json=?, updated_at=datetime('now') WHERE id=?`,
        [s.route_name || '', s.num || '', s.name || '', s.kind || 'водоток', s.pk || '', s.lat, s.lng, s.data_json || '{}', cur.id]);
    });
    tx();
    L(cur.site_id, null, 'Гидрология: возврат версии', [cur.num && 'створ ' + cur.num, cur.name].filter(Boolean).join(' — '), uname(req));
    res.json({ success: true });
  }));

  app.delete('/api/hydro/crossings/:id', wrap((req, res) => {
    const _restore = trashAndDelete(db(), 'hydro_crossings', req.params.id);
    if (!_restore) return res.status(404).json({ error: 'Створ не найден' });
    res.json({ success: true, _restore });
  }));

  // пакет створов (из Excel): одной транзакцией; replace — заменить все створы объекта
  app.post('/api/hydro/import', wrap((req, res) => {
    const { site_id, rows, replace } = req.body || {};
    if (!site_id) return res.status(400).json({ error: 'Не выбран объект' });
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'Нет строк' });
    if (rows.length > 5000) return res.status(400).json({ error: 'Слишком много строк (больше 5000)' });
    const d = db();
    let n = 0;
    d.transaction(() => {
      if (replace) run(d, 'DELETE FROM hydro_crossings WHERE site_id=?', [site_id]);
      const mx = get(d, 'SELECT MAX(sort) AS m FROM hydro_crossings WHERE site_id=?', [site_id]);
      let base = (mx && mx.m) || 0;
      rows.forEach(r => { if (!r || !(r.name || r.num || r.pk)) return; insert(d, Object.assign({}, r, { site_id }), ++base); n++; });
    })();
    L(site_id, null, replace ? 'Гидрология: импорт створов с заменой' : 'Гидрология: импорт створов', `${n} створов`, req.body.user_name);
    res.json({ ok: true, added: n });
  }));

  // ── общая длина реки по OpenStreetMap: линии waterway с этим названием рядом с точкой ──
  // есть отношение waterway=river — сумма его путей (главное русло); нет — связная цепочка путей с тем же
  // названием в 60 км. Кэш в памяти на сутки. Нет сети / нет в OSM — понятная ошибка (клиент считает по рельефу).
  const _rl = new Map();
  const hav = (a, b) => { const R = 6371008.8, r = Math.PI / 180, dp = (b.lat - a.lat) * r, dl = (b.lon - a.lon) * r; const h = Math.sin(dp / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const wlen = g => { let s = 0; for (let i = 1; i < (g || []).length; i++) s += hav(g[i - 1], g[i]); return s; };
  async function overpass(q) {
    const urls = (() => { try { return require('../ground').OVERPASS; } catch (e) { return ['https://overpass-api.de/api/interpreter']; } })();
    let last = null;
    for (const url of urls) {
      try {
        const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 90000);
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ac.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'PurGeoKom-Sputnik/2 (survey planning)' } });
        clearTimeout(tm);
        if (r.ok) return await r.json();
        last = new Error('OpenStreetMap: ' + r.status);
      } catch (e) { last = e; }
    }
    throw Object.assign(new Error('OpenStreetMap недоступен с сервера' + (last && last.message ? ` (${last.message})` : '')), { status: 503 });
  }
  // длина по названию рядом с точкой: отношение waterway → его пути; нет — цепочка путей с тем же названием (150 км)
  async function _rlByName(name, lat, lng) {
    const nm = name.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const j1 = await overpass(`[out:json][timeout:90];way(around:3000,${lat},${lng})["waterway"]["name"="${nm}"]->.w;rel(bw.w)["type"="waterway"]->.r;.r out geom;.w out ids;`);
    const near = (j1.elements || []).filter(e => e.type === 'way');
    if (!near.length) return null;
    const rel = (j1.elements || []).find(e => e.type === 'relation' && (e.tags || {}).waterway && (e.tags || {}).waterway !== 'riverbank');
    if (rel) {
      const ways = (rel.members || []).filter(m => m.type === 'way' && !['side_stream', 'tributary', 'spring', 'mouth', 'source'].includes(m.role || '') && Array.isArray(m.geometry));
      if (ways.length) return { km: +(ways.reduce((s, m) => s + wlen(m.geometry), 0) / 1000).toFixed(2), source: 'osm', how: 'relation', ways: ways.length, osm: rel.tags.name || name };
    }
    const R = 150000;
    const j2 = await overpass(`[out:json][timeout:120];way(around:${R},${lat},${lng})["waterway"]["name"="${nm}"];out geom;`);
    const ws = (j2.elements || []).filter(e => e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length > 1);
    const k = p => p.lat.toFixed(6) + ',' + p.lon.toFixed(6), byEnd = new Map();
    ws.forEach((w, i) => [w.geometry[0], w.geometry[w.geometry.length - 1]].forEach(p => { const kk = k(p); (byEnd.get(kk) || byEnd.set(kk, []).get(kk)).push(i); }));
    const start = ws.findIndex(w => near.some(n => n.id === w.id));
    if (start < 0) return null;
    const seen = new Set([start]), st = [start];
    while (st.length) { const w = ws[st.pop()]; [w.geometry[0], w.geometry[w.geometry.length - 1]].forEach(p => (byEnd.get(k(p)) || []).forEach(i => { if (!seen.has(i)) { seen.add(i); st.push(i); } })); }
    const km = [...seen].reduce((s, i) => s + wlen(ws[i].geometry), 0) / 1000;
    // цепочка доходит до края поиска — река длиннее
    const o = { lat, lon: lng }, far = [...seen].some(i => ws[i].geometry.some(p => hav(o, p) > R * 0.97));
    return { km: +km.toFixed(2), source: 'osm', how: 'ways', ways: seen.size, osm: name, partial: far };
  }
  app.post('/api/hydro/river-length', wrap(async (req, res) => {
    const b = req.body || {}, name = String(b.name || '').trim().slice(0, 120), lat = +b.lat, lng = +b.lng;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!name && !b.nearest)) return res.status(400).json({ error: 'Нужны название реки (или nearest) и точка' });
    const key = (name.toLowerCase() || '*near') + '|' + lat.toFixed(3) + '|' + lng.toFixed(3), c = _rl.get(key);
    if (c && Date.now() - c.t < 86400000) return res.json(c.v);
    try {
      let v = name ? await _rlByName(name, lat, lng) : null;
      // по названию не нашлось (или его нет) — ближайший к точке водоток OSM с названием (до 1,5 км)
      if (!v && b.nearest) {
        const j = await overpass(`[out:json][timeout:60];way(around:1500,${lat},${lng})["waterway"~"^(river|stream|canal)$"]["name"];out tags center;`);
        const ws = (j.elements || []).filter(e => e.center && e.tags && e.tags.name).sort((a, b2) => hav({ lat, lon: lng }, a.center) - hav({ lat, lon: lng }, b2.center) - (a.tags.waterway === 'river' ? 300 : 0) + (b2.tags.waterway === 'river' ? 300 : 0));
        for (const w of ws.slice(0, 3)) { v = await _rlByName(w.tags.name, lat, lng); if (v) { v.nearest = true; break; } }
      }
      if (!v) return res.status(404).json({ error: name ? `В OpenStreetMap рядом с точкой нет водотока «${name}»` : 'В OpenStreetMap рядом с точкой нет водотоков с названием' });
      _rl.set(key, { t: Date.now(), v }); if (_rl.size > 500) _rl.delete(_rl.keys().next().value);
      res.json(v);
    } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
  }));

  app.get('/api/hydro/norms', wrap((req, res) => {
    const r = get(db(), "SELECT value FROM app_settings WHERE key='hydro_norms'");
    let v = {}; try { v = JSON.parse((r && r.value) || '{}'); } catch (e) {}
    res.json(v);
  }));
  app.put('/api/hydro/norms', wrap((req, res) => {
    if (!(isAdmin && isAdmin(req))) return res.status(403).json({ error: 'Нормативы меняет только администратор' });
    const s = JSON.stringify(req.body || {});
    if (s.length > 1e6) return res.status(400).json({ error: 'Слишком большие нормативы' });
    run(db(), "INSERT INTO app_settings(key,value) VALUES('hydro_norms',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [s]);
    res.json({ success: true });
  }));
};
