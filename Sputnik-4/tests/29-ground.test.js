// «Земля» вместо крон и крыш: ground_filter.py на синтетике (долина, лес с просветами, дом, кусты)
// и настройки очистки (/api/dem/ground)
const test = require('node:test'), assert = require('node:assert');
const path = require('path'), { execFileSync } = require('child_process');
const { startServer } = require('./helpers');

let pyOk = false; for (const py of ['python3.12', 'python3']) { try { execFileSync(py, ['-c', 'from osgeo import gdal; import numpy'], { stdio: 'ignore' }); pyOk = py; break; } catch (e) {} }

test('фильтр земли: лес и дом срезаны, тундра и склоны долины не тронуты', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const out = execFileSync(pyOk, [path.join(__dirname, 'ground_synth.py')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });
  const r = JSON.parse(out.trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  assert.strictEqual(r.tundra_changed_max, 0, 'тундра и склоны без изменений');
  assert.ok(r.forest_before.mean > 2 && Math.abs(r.forest_after.mean) < 0.5, `лес: было ${r.forest_before.mean} м, стало ${r.forest_after.mean} м`);
  assert.ok(r.forest_after.p90 < 1, 'лес: 90 % точек ближе 1 м к земле');
  assert.ok(Math.abs(r.house_after.mean) < 0.5, `дом: ${r.house_after.mean} м`);
  assert.ok(r.stats.pct > 1 && r.stats.dh_mean > 5, 'статистика убранного');
  assert.ok(r.mask_polys > 0, 'контуры убранного для карты');
});

test('фильтр земли: скользящий минимум совпадает с прямым перебором', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const out = execFileSync(pyOk, ['-c', `
import sys, numpy as np; sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..'))})
import ground_filter as g
a = np.random.default_rng(1).random((9, 50)).astype(np.float32); ok = True
for r in (1, 2, 3, 7, 12, 30):
    m = g._filt1(a, r, 1, np.fmin, np.inf)
    ref = np.array([[a[i, max(0, j - r):j + r + 1].min() for j in range(50)] for i in range(9)])
    ok = ok and np.allclose(m, ref)
print('OK' if ok else 'BAD')`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.strictEqual(out.trim().split(/\r?\n/).pop(), 'OK');
});

let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });

test('настройки очистки: по умолчанию вкл., области «чистить / не чистить» сохраняются', async () => {
  let r = await S.api('GET', '/api/dem/ground');
  if (r.body.unavailable) return;   // без DEM-процессора — нечего проверять
  assert.strictEqual(r.body.on, true);
  const poly = [[72, 68.75], [72.01, 68.75], [72.01, 68.76], [72, 68.75]];
  r = await S.api('PUT', '/api/dem/ground', { areas: { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { mode: 'skip' }, geometry: { type: 'Polygon', coordinates: [poly] } },
    { type: 'Feature', properties: { mode: 'что-то' }, geometry: { type: 'Polygon', coordinates: [poly] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [72, 68.75] } }] } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.areas.features.map(f => f.properties.mode), ['skip', 'add'], 'точки отброшены, режим — только add/skip');
  r = await S.api('PUT', '/api/dem/ground', { on: false });   // тесты ходят с локального адреса — администратор
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.on, false);
  assert.strictEqual((await S.api('GET', '/api/dem/ground')).body.on, false);
  assert.strictEqual((await S.api('POST', '/api/dem/ground-mask', { bbox: {} })).status, 400, 'без области — 400');
});
