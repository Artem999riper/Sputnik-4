const { v4: uuid } = require('uuid');
const localDay = (d = new Date()) => { const z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };   // местная дата сервера
const { all, get, run } = require('../database');
const { required, wrap } = require('./validate');
const { trashAndDelete } = require('./realtime');

module.exports = (app, getDb, L) => {
  const db = () => getDb();

  // ── BASES ──────────────────────────────────────────────────
  app.get('/api/bases', wrap((req, res) => {
    const d = db();
    const bases = all(d, 'SELECT * FROM bases ORDER BY name');
    // По одному запросу на таблицу вместо 4 запросов на каждую базу (N+1)
    const groupByBase = (table) => {
      const m = {};
      all(d, `SELECT * FROM ${table} WHERE base_id IS NOT NULL`).forEach(r => {
        (m[r.base_id] = m[r.base_id] || []).push(r);
      });
      return m;
    };
    const w = groupByBase('pgk_workers'), mch = groupByBase('pgk_machinery'),
          eq = groupByBase('pgk_equipment'), mat = groupByBase('materials');
    res.json(bases.map(b => ({
      ...b,
      workers:   w[b.id]   || [],
      machinery: mch[b.id] || [],
      equipment: eq[b.id]  || [],
      materials: mat[b.id] || [],
    })));
  }));

  app.get('/api/bases/:id', wrap((req, res) => {
    const d = db();
    const b = get(d, 'SELECT * FROM bases WHERE id=?', [req.params.id]);
    if (!b) return res.status(404).json({ error: 'Не найдено' });
    res.json({
      ...b,
      workers:   all(d, 'SELECT * FROM pgk_workers WHERE base_id=?', [b.id]),
      machinery: all(d, 'SELECT * FROM pgk_machinery WHERE base_id=?', [b.id]),
      equipment: all(d, 'SELECT * FROM pgk_equipment WHERE base_id=?', [b.id]),
      materials: all(d, 'SELECT * FROM materials WHERE base_id=?', [b.id]),
    });
  }));

  app.post('/api/bases', wrap((req, res) => {
    const err = required(['name'], req.body);
    if (err) return res.status(400).json({ error: err });
    const id = uuid();
    const { name, lat, lng, description, user_name } = req.body;
    run(db(), 'INSERT INTO bases(id,name,lat,lng,description)VALUES(?,?,?,?,?)', [id, name, lat, lng, description || '']);
    L(null, id, 'Создана база', name, user_name);
    res.json({ id });
  }));

  app.put('/api/bases/:id', wrap((req, res) => {
    const err = required(['name'], req.body);
    if (err) return res.status(400).json({ error: err });
    const { name, lat, lng, description, user_name } = req.body;
    run(db(), 'UPDATE bases SET name=?,lat=?,lng=?,description=? WHERE id=?', [name, lat, lng, description || '', req.params.id]);
    L(null, req.params.id, 'Обновлена база', name, user_name);
    res.json({ success: true });
  }));

  app.delete('/api/bases/:id', wrap((req, res) => {
    const d = db();
    const _restore = d.transaction(() => {
    // Люди/техника/оборудование остаются «без базы»
    ['pgk_workers', 'pgk_machinery', 'pgk_equipment'].forEach(t =>
      run(d, `UPDATE ${t} SET base_id=NULL WHERE base_id=?`, [req.params.id])
    );
    // materials.base_id объявлен NOT NULL — отвязать нельзя, удаляем каскадом
    // (children сохраняются в _restore и восстанавливаются через undo)
    return trashAndDelete(d, 'bases', req.params.id, {
      children: [
        { table: 'site_bases',        fkColumn: 'base_id' },
        { table: 'materials',         fkColumn: 'base_id' },
        { table: 'materials_log',     fkColumn: 'base_id' },
        { table: 'fuel_reserves',     fkColumn: 'base_id' },
        { table: 'fuel_transactions', fkColumn: 'base_id' },
        { table: 'photos',            fkColumn: 'entity_id' },
      ],
    });
    })();
    if (!_restore) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true, _restore });
  }));

  // ── MATERIALS ──────────────────────────────────────────────
  app.post('/api/bases/:id/materials', wrap((req, res) => {
    const err = required(['name'], req.body);
    if (err) return res.status(400).json({ error: err });
    const id = uuid();
    const { name, amount, unit, min_amount, notes, category, weight } = req.body;
    run(db(), 'INSERT INTO materials(id,base_id,name,amount,unit,min_amount,notes,category,weight)VALUES(?,?,?,?,?,?,?,?,?)',
      [id, req.params.id, name, amount || 0, unit || 'шт', min_amount || 0, notes || '', category || '', weight || 0]);
    res.json({ id });
  }));

  app.put('/api/materials/:id', wrap((req, res) => {
    const err = required(['name'], req.body);
    if (err) return res.status(400).json({ error: err });
    const { name, amount, unit, min_amount, notes, category, weight } = req.body;
    run(db(), 'UPDATE materials SET name=?,amount=?,unit=?,min_amount=?,notes=?,category=?,weight=? WHERE id=?',
      [name, amount || 0, unit || 'шт', min_amount || 0, notes || '', category || '', weight || 0, req.params.id]);
    res.json({ success: true });
  }));

  app.delete('/api/materials/:id', wrap((req, res) => {
    const d = db();
    // Каскад: журнал актуализаций удаляется вместе с материалом
    const _restore = d.transaction(() => trashAndDelete(d, 'materials', req.params.id, {
      children: [{ table: 'materials_log', fkColumn: 'material_id' }],
    }))();
    if (!_restore) return res.status(404).json({ error: 'Not found' });
    res.json({ success: true, _restore });
  }));

  app.get('/api/materials/summary', wrap((req, res) => {
    const rows = all(db(), 'SELECT m.*,b.name as base_name FROM materials m JOIN bases b ON m.base_id=b.id ORDER BY m.name,b.name');
    const map = {};
    rows.forEach(r => {
      if (!map[r.name]) map[r.name] = { name: r.name, unit: r.unit, total: 0, bases: [] };
      map[r.name].total += r.amount;
      map[r.name].bases.push({ base_name: r.base_name, amount: r.amount, unit: r.unit, id: r.id });
    });
    res.json(Object.values(map));
  }));

  // ── MATERIALS ACTUALIZATION ────────────────────────────────
  app.get('/api/materials/:id/log', wrap((req, res) =>
    res.json(all(db(), 'SELECT * FROM materials_log WHERE material_id=? ORDER BY created_at DESC LIMIT 50', [req.params.id]))
  ));

  app.post('/api/materials/:id/actualize', wrap((req, res) => {
    const err = required(['new_amount'], req.body);
    if (err) return res.status(400).json({ error: err });
    const { new_amount, act_date, notes, user_name } = req.body;
    const d = db();
    const mat = get(d, 'SELECT * FROM materials WHERE id=?', [req.params.id]);
    if (!mat) return res.status(404).json({ error: 'Not found' });
    const prev = mat.amount || 0;
    const change = parseFloat(new_amount) - prev;
    const logId = uuid();
    const today = act_date || localDay();
    // Лог + обновление остатка — атомарно: либо оба, либо ничего
    d.transaction(() => {
      run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
        [logId, req.params.id, mat.base_id, prev, new_amount, change, today, notes || '', user_name || 'Система']);
      run(d, 'UPDATE materials SET amount=?,last_act_date=? WHERE id=?', [new_amount, today, req.params.id]);
    })();
    res.json({ ok: true, change });
  }));

  // ── ПЕРЕМЕСТИТЬ МАТЕРИАЛ НА ДРУГУЮ БАЗУ ───────────────────
  // Если на целевой базе уже есть такой же (имя+ед.) — количество суммируется,
  // а исходная позиция удаляется; иначе позиция просто переезжает (с историей).
  app.post('/api/materials/:id/move', wrap((req, res) => {
    const { base_id, user_name } = req.body || {};
    const qty = req.body && req.body.amount != null && req.body.amount !== '' ? parseFloat(req.body.amount) : null;
    if (!base_id) return res.status(400).json({ error: 'base_id обязателен' });
    const d = db();
    const mat = get(d, 'SELECT * FROM materials WHERE id=?', [req.params.id]);
    if (!mat) return res.status(404).json({ error: 'Not found' });
    if (mat.base_id === base_id) return res.json({ ok: true, same: true });
    const target = get(d, 'SELECT name FROM bases WHERE id=?', [base_id]);
    if (!target) return res.status(404).json({ error: 'База не найдена' });
    const src = get(d, 'SELECT name FROM bases WHERE id=?', [mat.base_id]) || {};
    const key = s => String(s || '').trim().toLowerCase();
    const twin = all(d, 'SELECT * FROM materials WHERE base_id=?', [base_id])
      .find(x => key(x.name) === key(mat.name) && key(x.unit || 'шт') === key(mat.unit || 'шт'));
    const today = localDay();
    const total = mat.amount || 0;
    // Частичный перевод: уменьшаем остаток здесь, приход — на целевой базе
    if (qty != null && isFinite(qty) && qty > 0 && qty < total) {
      let newId = twin ? twin.id : uuid();
      d.transaction(() => {
        run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
          [uuid(), mat.id, mat.base_id, total, total - qty, -qty, today, `Перевод на базу ${target.name}: ${qty} ${mat.unit || 'шт'}`, user_name || 'Система']);
        run(d, 'UPDATE materials SET amount=? WHERE id=?', [total - qty, mat.id]);
        if (twin) {
          const prev = twin.amount || 0;
          run(d, 'UPDATE materials SET amount=? WHERE id=?', [prev + qty, twin.id]);
          run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
            [uuid(), twin.id, base_id, prev, prev + qty, qty, today, `Приход при переводе с базы ${src.name || ''}`, user_name || 'Система']);
        } else {
          run(d, 'INSERT INTO materials(id,base_id,name,amount,unit,min_amount,notes,category,weight)VALUES(?,?,?,?,?,?,?,?,?)',
            [newId, base_id, mat.name, qty, mat.unit || 'шт', 0, mat.notes || '', mat.category || '', mat.weight || 0]);
          run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
            [uuid(), newId, base_id, 0, qty, qty, today, `Приход при переводе с базы ${src.name || ''}`, user_name || 'Система']);
        }
      })();
      L(null, base_id, 'Перевод материала', `${mat.name}: ${qty} ${mat.unit || 'шт'} ${src.name || ''} → ${target.name}`, user_name);
      return res.json({ ok: true, partial: true, merged: !!twin, amount: qty });
    }
    d.transaction(() => {
      if (twin) {
        const prev = twin.amount || 0, next = prev + (mat.amount || 0);
        run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
          [uuid(), twin.id, base_id, prev, next, mat.amount || 0, today, `Приход при переводе с базы ${src.name || ''}`, user_name || 'Система']);
        run(d, 'UPDATE materials SET amount=? WHERE id=?', [next, twin.id]);
        run(d, 'DELETE FROM materials_log WHERE material_id=?', [mat.id]);
        run(d, 'DELETE FROM materials WHERE id=?', [mat.id]);
      } else {
        run(d, 'UPDATE materials SET base_id=? WHERE id=?', [base_id, mat.id]);
        run(d, 'INSERT INTO materials_log(id,material_id,base_id,prev_amount,new_amount,change_amount,act_date,notes,user_name)VALUES(?,?,?,?,?,?,?,?,?)',
          [uuid(), mat.id, base_id, mat.amount || 0, mat.amount || 0, 0, today, `Перевод с базы ${src.name || ''} на ${target.name}`, user_name || 'Система']);
      }
    })();
    L(null, base_id, 'Перевод материала', `${mat.name}: ${src.name || ''} → ${target.name}`, user_name);
    res.json({ ok: true, merged: !!twin });
  }));

  // ── MERGE DUPLICATE MATERIALS ──────────────────────────────
  app.post('/api/bases/:id/materials/merge', wrap((req, res) => {
    const d = db();
    const mats = all(d, 'SELECT * FROM materials WHERE base_id=?', [req.params.id]);
    const groups = {};
    mats.forEach(m => {
      const key = m.name.trim().toLowerCase() + '||' + (m.unit || 'шт').trim().toLowerCase();
      if (!groups[key]) groups[key] = [];
      groups[key].push(m);
    });
    let merged = 0;
    // Слияние атомарно: падение посередине не оставит просуммированный остаток
    // вместе с неудалёнными дубликатами
    d.transaction(() => {
      Object.values(groups).forEach(grp => {
        if (grp.length < 2) return;
        const keep = grp[0];
        const totalAmount = grp.reduce((a, m) => a + (parseFloat(m.amount) || 0), 0);
        const maxMin = Math.max(...grp.map(m => parseFloat(m.min_amount) || 0));
        const notes = [...new Set(grp.map(m => m.notes).filter(Boolean))].join('; ');
        run(d, 'UPDATE materials SET amount=?,min_amount=?,notes=? WHERE id=?', [totalAmount, maxMin, notes, keep.id]);
        grp.slice(1).forEach(m => run(d, 'DELETE FROM materials WHERE id=?', [m.id]));
        merged += grp.length - 1;
      });
    })();
    res.json({ ok: true, merged });
  }));
};
