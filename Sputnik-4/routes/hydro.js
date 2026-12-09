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
// ═══════════════════════════════════════════════════════════
const { v4: uuid } = require('uuid');
const { all, get, run } = require('../database');
const { wrap } = require('./validate');
const { trashAndDelete } = require('./realtime');

const FIELDS = ['site_id', 'route_name', 'num', 'name', 'kind', 'pk', 'lat', 'lng', 'sort'];
const clip = (v, n = 200) => (v == null ? '' : String(v).slice(0, n));
const fnum = v => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const dataStr = d => { const s = typeof d === 'string' ? d : JSON.stringify(d || {}); if (s.length > 5e6) throw Object.assign(new Error('Слишком большие данные створа (больше 5 МБ)'), { status: 400 }); JSON.parse(s); return s; };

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
    if ('data' in b) { set.push('data_json=?'); p.push(dataStr(b.data)); }
    if (!set.length) return res.json({ success: true });
    set.push("updated_at=datetime('now')");
    run(d, `UPDATE hydro_crossings SET ${set.join(',')} WHERE id=?`, [...p, req.params.id]);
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
