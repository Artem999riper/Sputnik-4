// Скважины: «талая» с учётом сезонно-талого слоя объекта (СТС), галочка «Термометрия»; СТС в настройках объекта
const test = require('node:test'), assert = require('node:assert');
const { loadBrowser, startServer } = require('./helpers');

test('талая скважина: талые грунты глубже СТС объекта; в пределах СТС — нет', () => {
  const W = loadBrowser(['public/js/feat-sem.js'], { sites: [{ id: 's1', sts_m: 1.5 }], volByLayer: () => ({ site_id: 's1' }), fmt: x => x, layers: [], map: null, setTimeout: () => 0, setInterval: () => 0 });
  const thawed = W.get('featSemThawed'), depth = W.get('featSemThawDepth'), L = { id: 'l1' };
  const shallow = { 'разрез': '0,0–0,3 почвенно-растительный слой; 0,3–1,2 суглинок талый; 1,2–6,0 суглинок мёрзлый' };
  const deep = { 'разрез': '0,0–0,3 почвенно-растительный слой; 0,3–2,5 суглинок талый тугопластичный; 2,5–6,0 песок мёрзлый' };
  assert.strictEqual(depth(shallow), 1.2); assert.strictEqual(depth(deep), 2.5);
  assert.strictEqual(thawed(shallow, L), false, 'талые до 1,2 м при СТС 1,5 м — не «талая»');
  assert.strictEqual(thawed(deep, L), true, 'талые до 2,5 м — «талая»');
  assert.strictEqual(thawed({ 'разрез': 'суглинок талый' }, L), true, 'глубина не указана — «талая», как раньше');
  assert.strictEqual(thawed({ 'разрез': 'металлический обломок, кристаллический' }, L), false, 'не слово «талый»');
  assert.strictEqual(thawed(shallow, null), true, 'без СТС объекта — любая талость, как раньше');
  assert.strictEqual(thawed({ 'разрез': '0,0–0,4 торф; 0,4–3,0 талик' }, L), true);
  const thermo = W.get('featSemThermo');
  assert.strictEqual(thermo({ 'термометрия': 'да' }), true); assert.strictEqual(thermo({}), false); assert.strictEqual(thermo({ 'термометрия': 'нет' }), false);
  assert.ok(/ТЕРМОМЕТРИЯ/.test(W.get('featSemLine')({ 'тип': 'Скважина', 'термометрия': 'да' }, L)), 'в подсказке на карте');
  assert.ok(/талые в СТС/.test(W.get('featSemLine')(shallow, L)) && !/ТАЛАЯ/.test(W.get('featSemLine')(shallow, L)), 'в подсказке: талые в СТС, не «ТАЛАЯ»');
});

let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });
test('СТС объекта сохраняется при создании и правке', async () => {
  const id = (await S.api('POST', '/api/sites', { name: 'СТС', sts_m: '1,8' })).body.id;
  let s = (await S.api('GET', `/api/sites/${id}`)).body; assert.strictEqual(s.sts_m, 1.8);
  await S.api('PUT', `/api/sites/${id}`, { name: 'СТС', status: 'active', sts_m: '2.2' });
  s = (await S.api('GET', `/api/sites/${id}`)).body; assert.strictEqual(s.sts_m, 2.2);
  await S.api('PUT', `/api/sites/${id}`, { name: 'СТС', status: 'active', sts_m: '' });
  s = (await S.api('GET', `/api/sites/${id}`)).body; assert.strictEqual(s.sts_m, null, 'пусто — СТС не задан');
  await S.api('PUT', `/api/sites/${id}`, { name: 'СТС-2', status: 'active' });
  s = (await S.api('GET', `/api/sites/${id}`)).body; assert.strictEqual(s.sts_m, null, 'правка без поля не трогает СТС');
});
