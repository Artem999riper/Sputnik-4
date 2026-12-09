// Надёжность данных: версия слоя (конфликт правок), частичные сохранения,
// запрет записи при подложенном восстановлении, отмена удаления объекта со всеми данными
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { startServer } = require('./helpers');
let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });

const fc = (...names) => JSON.stringify({ type: 'FeatureCollection', features: names.map(n => ({ type: 'Feature', properties: { name: n, _uid: n }, geometry: { type: 'Point', coordinates: [75, 66] } })) });

test('PUT /api/layers/:id — частично, rev и 409 при устаревшей версии', async () => {
  const id = (await S.api('POST', '/api/layers', { name: 'Скв', geojson: fc('1'), color: '#ff0000' })).body.id;
  const L0 = (await S.api('GET', '/api/layers')).body.find(l => l.id === id);
  // только видимость — имя, цвет и объекты не трогаются
  let r = await S.api('PUT', `/api/layers/${id}`, { visible: 0 });
  assert.strictEqual(r.status, 200);
  let L = (await S.api('GET', '/api/layers')).body.find(l => l.id === id);
  assert.strictEqual(L.name, 'Скв'); assert.strictEqual(L.color, '#ff0000'); assert.strictEqual(Number(L.visible), 0);
  assert.strictEqual(L.geojson, L0.geojson);
  // два пользователя от одной версии: второй получает 409 с актуальным слоем
  const rev = L.rev;
  r = await S.api('PUT', `/api/layers/${id}`, { geojson: fc('1', 'A'), base_rev: rev });
  assert.strictEqual(r.status, 200); assert.ok(r.body.rev !== undefined && r.body.rev !== rev, 'новая версия');
  r = await S.api('PUT', `/api/layers/${id}`, { geojson: fc('1', 'B'), base_rev: rev });
  assert.strictEqual(r.status, 409);
  assert.ok(r.body.conflict); assert.ok(String(r.body.geojson).includes('"A"'), 'в ответе — правки первого');
  // объединённое сохранение от свежей версии проходит
  r = await S.api('PUT', `/api/layers/${id}`, { geojson: fc('1', 'A', 'B'), base_rev: r.body.rev });
  assert.strictEqual(r.status, 200);
  const g = JSON.parse((await S.api('GET', '/api/layers')).body.find(l => l.id === id).geojson);
  assert.deepStrictEqual(g.features.map(f => f.properties._uid), ['1', 'A', 'B']);
  // без base_rev — как раньше (старые клиенты)
  assert.strictEqual((await S.api('PUT', `/api/layers/${id}`, { geojson: fc('1') })).status, 200);
});

test('PUT /api/pgk/workers/:id — частично: статус, техника и телефон не сбрасываются', async () => {
  const id = (await S.api('POST', '/api/pgk/workers', { name: 'Иванов', phone: '+7900', machine_id: 'm1' })).body.id;
  await S.api('PUT', `/api/pgk/workers/${id}`, { status: 'working' });
  await S.api('PUT', `/api/pgk/workers/${id}`, { name: 'Иванов И.', role: 'Буровой мастер', notes: 'н' });
  const w = (await S.api('GET', '/api/pgk/workers')).body.find(x => x.id === id);
  assert.strictEqual(w.name, 'Иванов И.'); assert.strictEqual(w.phone, '+7900'); assert.strictEqual(w.machine_id, 'm1'); assert.strictEqual(w.status, 'working');
  assert.strictEqual((await S.api('PUT', `/api/pgk/workers/${id}`, { name: '  ' })).status, 400);
  assert.strictEqual((await S.api('PUT', '/api/pgk/workers/nope', { name: 'x' })).status, 404);
});

test('отмена удаления объекта возвращает замечания и журнал', async () => {
  const sid = (await S.api('POST', '/api/sites', { name: 'Объект-У' })).body.id;
  const kid = (await S.api('POST', `/api/sites/${sid}/kameral`, { specialist_name: 'Петров' })).body.id;
  await S.api('POST', `/api/kameral/${kid}/remarks`, { text: 'Замечание 1' });
  const nLog = (await S.api('GET', '/api/log')).body.filter(l => l.site_id === sid).length;
  const del = await S.api('DELETE', `/api/sites/${sid}`);
  assert.strictEqual(del.status, 200);
  const r = await S.api('POST', '/api/restore', del.body._restore);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const site = (await S.api('GET', `/api/sites/${sid}`)).body;
  const rep = (site.kameral || site.kameral_reports || []).find(k => k.id === kid);
  assert.ok(rep, 'отчёт камеральной группы вернулся');
  assert.ok(JSON.stringify(site).includes('Замечание 1'), 'замечание вернулось');
  assert.strictEqual((await S.api('GET', '/api/log')).body.filter(l => l.site_id === sid).length >= nLog, true, 'журнал объекта вернулся');
});

test('пока подложено восстановление базы — запись отклоняется (503), чтение работает', async () => {
  const pend = path.join(S.dir, 'test.db.restore');
  fs.writeFileSync(pend, 'x');
  try {
    const r = await S.api('POST', '/api/sites', { name: 'Не сохранится' });
    assert.strictEqual(r.status, 503); assert.ok(r.body.restore_pending);
    assert.strictEqual((await S.api('GET', '/api/sites')).status, 200);
  } finally { fs.unlinkSync(pend); }
  assert.strictEqual((await S.api('POST', '/api/sites', { name: 'Сохранится' })).status, 200);
});

test('главная страница: файлы с версией, долгий кэш, тяжёлые библиотеки — по требованию', async () => {
  const r = await fetch(S.base + '/');
  const html = await r.text();
  assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
  assert.match(html, /src="js\/globals\.js\?v=\w+"/);
  assert.ok(!/<script src="vendor\/(xlsx|chart|html2canvas)/.test(html), 'библиотеки не грузятся сразу');
  const m = html.match(/window\.__ASSET_V=(\{[^<]+\})/); assert.ok(m, 'версии для отложенных библиотек');
  const V = JSON.parse(m[1]); assert.ok(V['vendor/xlsx.bundle.js']);
  const lib = await fetch(S.base + '/vendor/xlsx.bundle.js?v=' + V['vendor/xlsx.bundle.js'], { headers: { 'Accept-Encoding': 'gzip' } });
  assert.strictEqual(lib.status, 200); assert.match(lib.headers.get('cache-control'), /immutable/);
  assert.strictEqual((await fetch(S.base + '/js/globals.js')).headers.get('cache-control'), 'no-cache', 'без версии — как раньше');
  const r2 = await fetch(S.base + '/', { headers: { 'If-None-Match': r.headers.get('etag') } });
  assert.strictEqual(r2.status, 304);
});

test('полевые данные: правка скважины со слоями и УГВ сохраняется (столбцы есть в базе)', async () => {
  const Database = require('better-sqlite3');
  const db = new Database(require('path').join(S.dir, 'test.db'));
  db.prepare("INSERT INTO field_boreholes(uuid, name) VALUES('bh-1','Скв-1')").run(); db.close();
  const r = await S.api('PUT', '/api/field/boreholes/bh-1', { name: 'Скв-1', layers: [{ depth_m: 1.2, soil_type: 'песок', frozenness: 'мёрзлый', color: 'серый', ice_content: 'слабольдистый' }], ugv: [{ depth_m: 0.8, description: 'появился' }] });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const b = (await S.api('GET', '/api/field/boreholes/bh-1')).body;
  assert.ok(JSON.stringify(b).includes('слабольдистый') && JSON.stringify(b).includes('появился'));
});
