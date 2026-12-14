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
  assert.ok(r.plant_before.mean > 10 && Math.abs(r.plant_after.mean) < 0.5, `цех 90×60 м (больше окна 40 м) убран целиком: было ${r.plant_before.mean}, стало ${r.plant_after.mean} м`);
  assert.ok(r.emb_changed_max < 0.1, 'насыпь дороги (пологие откосы) не тронута: ' + r.emb_changed_max);
  assert.ok(r.stats.pct > 1 && r.stats.dh_mean > 5, 'статистика убранного');
  assert.ok(r.mask_polys > 0, 'контуры убранного для карты');
});

test('фильтр земли: сплошной лес без просветов — по контуру леса «по снимку»', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const run = a => JSON.parse(execFileSync(pyOk, [path.join(__dirname, 'ground_synth.py'), ...a.split(' ')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 }).trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  const a = run('x'), b = run('conf');
  assert.ok(a.dense_after.mean > 10, 'без контура сплошной полог не срезается (нет просветов)');
  assert.ok(b.dense_after.mean < 4, `с контуром по снимку: ${b.dense_after.mean} м (было ${b.dense_before.mean} м)`);
  assert.strictEqual(b.tundra_changed_max, 0, 'тундра без изменений');
  assert.ok(b.bumps_changed_max < 1, 'ложный «лес» на голых буграх (кроны в рельефе нет) — рельеф почти не тронут: ' + b.bumps_changed_max);
  assert.strictEqual(b.stats.conf_nocanopy, 1, 'у контура без крон высота у опушки ниже порога');
  const c = run('conf force');
  assert.strictEqual(c.stats.canopy_min, 0); assert.ok(c.stats.pct > b.stats.pct, 'порог 0 — срезается больше');
  assert.ok(c.bumps_changed_max > b.bumps_changed_max, 'с порогом 0 вычитается и малая высота у опушки');
});

test('лес по подложке с просветами: земля по отметкам, пробившим до земли (кроны вычищены)', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const r = JSON.parse(execFileSync(pyOk, [path.join(__dirname, 'ground_synth.py'), 'confgap', 'noauto'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 }).trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  assert.ok(r.stats.gap_pts > 1000, 'найдены отметки земли в лесу: ' + r.stats.gap_pts);
  assert.ok(Math.abs(r.forest_after.mean) < 0.5 && r.forest_after.p90 < 1, `лес: было ${r.forest_before.mean} м, стало ${r.forest_after.mean} м (90 % — ${r.forest_after.p90} м)`);
  assert.strictEqual(r.tundra_changed_max, 0, 'тундра без изменений');
});

test('здания, размытые как в ArcticDEM, убираются; насыпь дороги и пологий холм — нет', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const r = JSON.parse(execFileSync(pyOk, [path.join(__dirname, 'ground_bld.py'), '3'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 180000 }).trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  assert.ok(r.bld_max.every(v => v < 1.2), 'на месте зданий (6–10 м) остаток меньше 1,2 м: ' + r.bld_max);
  assert.strictEqual(r.emb_changed, 0, 'насыпь не тронута'); assert.strictEqual(r.hill_changed, 0, 'холм не тронут');
});
test('ползунок «Строения»: сильнее — убираются и одиночные дома, насыпь и холм — нет; слабее — только явные цеха', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const run = st => JSON.parse(execFileSync(pyOk, [path.join(__dirname, 'ground_bld.py'), '3', String(st)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 180000 }).trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  const r100 = run(100), r0 = run(0);
  assert.ok(r100.small_max.every(v => v < 0.5), 'дома ~12×15 м при силе 100 убраны: ' + r100.small_max);
  assert.ok(r100.bld_max.every(v => v < 1.2), 'крупные тоже: ' + r100.bld_max);
  assert.strictEqual(r100.emb_changed, 0, 'насыпь не тронута'); assert.strictEqual(r100.hill_changed, 0, 'холм не тронут');
  assert.ok(r0.bld_max.some(v => v > 4), 'при силе 0 размытые здания 6–10 м не трогаются: ' + r0.bld_max);
});
test('сила строений: в хэше кэша и в данных для сервера (обычная 50 — как раньше)', () => {
  const G = require('../ground');
  assert.strictEqual(G.normExtra(null), null); assert.strictEqual(G.normExtra({ features: [] }), null, 'обычная сила без контуров — ничего');
  assert.strictEqual(G.normExtra({ features: [], strength: 80 }).strength, 80);
  assert.strictEqual(G.normExtra({ features: [], strength: 500 }).strength, 100, 'не больше 100');
  const f = [{ type: 'Feature', properties: { kind: 'forest_sat' }, geometry: { type: 'Polygon', coordinates: [[[1, 1], [2, 1], [2, 2], [1, 1]]] } }];
  assert.strictEqual(G.areasHash({ features: f, canopy_step: 2.5 }), G.areasHash({ features: f, canopy_step: 2.5, strength: 50 }), 'обычная сила — прежний ключ кэша');
  assert.notStrictEqual(G.areasHash({ features: [], strength: 50 }), G.areasHash({ features: [], strength: 80 }), 'другая сила — другой ключ');
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/ground-ui.js'], { DW: { groundStrength: 85, groundSat: false } });
  return W.get('groundAreasFor')({ minLat: 1, maxLat: 2, minLng: 1, maxLng: 2 }).then(a => {
    assert.ok(a && a.strength === 85, 'в выгрузку идёт положение ползунка');
    assert.ok(/〰 Показать горизонтали/.test(W.get('groundWizardHtml')()), 'кнопка в мастере');
  });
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

test('распознавание по снимку с рельефом: тень в лесу — не вода, тёмная хвоя — не болото', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/sat-classify.js']);
  const w = 200, h = 200, rgba = new Uint8ClampedArray(w * h * 4), z = new Float32Array(100 * 100);
  let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let c = [70 + rnd() * 30, 120 + rnd() * 30, 60 + rnd() * 20];                       // лес — зелёный
    if (x < 60 && y < 60) c = [30, 38, 34];                                               // озеро — тёмное
    if (x > 120 && y > 120 && x < 180 && y < 180) c = [32 + rnd() * 6, 40 + rnd() * 6, 34];  // тень в лесу — тоже тёмная
    if (x < 80 && y > 120) c = [95 + rnd() * 10, 95 + rnd() * 10, 85 + rnd() * 8];        // тёмная хвоя «незелёная»
    rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255;
  }
  for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) {
    const lake = x < 30 && y < 30;
    z[y * 100 + x] = lake ? 10 : 10.5 + (x < 15 || y < 15 ? 0 : 0) + 6 + (rnd() - 0.5) * 3;  // кроны 15–18 м над водой, шероховато
  }
  const cls = (dem, px, py) => { const r = W.get('satClassify')(rgba, w, h, 1, { dem, minWaterM2: 50, minForestM2: 50, minBogM2: 50 }); return r.lab[Math.floor(py / r.k) * r.W + Math.floor(px / r.k)]; };
  const dem = { z, w: 100, h: 100 };
  assert.strictEqual(cls(dem, 20, 20), 1, 'озеро — вода');
  assert.strictEqual(cls(dem, 150, 150), 2, 'тень в лесу — лес (с рельефом)');
  assert.notStrictEqual(cls(null, 150, 150), 2, 'без рельефа тень — не лес (вода или болото)');
  assert.strictEqual(cls(dem, 40, 160), 2, 'тёмная хвоя — лес (с рельефом)');
});

test('дороги по снимку: узкая длинная полоса — дорога, узкое озеро с рельефом — нет', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/sat-classify.js']);
  const w = 400, h = 300, rgba = new Uint8ClampedArray(w * h * 4), z = new Float32Array((w / 2) * (h / 2));
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const road = (x, y) => Math.abs(y - (60 + x * 0.15)) < 4;          // дорога 8 м, чуть наискось, на всю ширину
  const lake = (x, y) => Math.abs(y - 220) < 5 && x > 60 && x < 340;  // узкое длинное озеро
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let c = [60 + rnd() * 40, 110 + rnd() * 40, 50 + rnd() * 25];
    if (road(x, y)) c = [190 + rnd() * 15, 175 + rnd() * 15, 140 + rnd() * 10];
    if (lake(x, y)) c = [28, 36, 32];
    rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255;
  }
  for (let y = 0; y < h / 2; y++) for (let x = 0; x < w / 2; x++) z[y * (w / 2) + x] = lake(x * 2, y * 2) ? 10 : road(x * 2, y * 2) ? 11 : 15 + rnd() * 3;
  const run = dem => JSON.parse(JSON.stringify(W.get('satImageToFeatures')(rgba, w, h, 1, (px, py) => [px, -py], { classes: [1, 7], dem })));
  const r = run({ z, w: w / 2, h: h / 2 }), lines = r.features.filter(f => f.geometry.type === 'LineString');
  const roadL = lines.filter(f => f.geometry.coordinates.every(([x, y]) => Math.abs(-y - (60 + x * 0.15)) < 6));
  assert.ok(roadL.length >= 1, 'дорога найдена');
  const L = roadL.reduce((s, f) => s + f.geometry.coordinates.reduce((a, p, i, c) => a + (i ? Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0), 0);
  assert.ok(L > 250, `длина найденной дороги ${Math.round(L)} м (полоса ~400 м)`);
  assert.strictEqual(roadL[0].properties._sit, 'road_dirt', 'светлая полоса — дорога, не просека');
  assert.ok(!lines.some(f => f.geometry.coordinates.some(([x, y]) => Math.abs(-y - 220) < 8 && x > 80 && x < 320)), 'узкое озеро — не дорога');
});

test('снимок без рельефа: тёмный зернистый лес (кроны) — не вода и не болото, гладкая вода — вода', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/sat-classify.js']);
  const w = 240, h = 160, rgba = new Uint8ClampedArray(w * h * 4);
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let c;
    if (x < 120) { const crown = ((x >> 2) + (y >> 2)) % 2 ? 85 : 30; c = [crown * 0.7 + rnd() * 10, crown + rnd() * 10, crown * 0.9 + rnd() * 10]; }   // кроны и тени между ними
    else if (y < 80) c = [22 + rnd() * 3, 30 + rnd() * 3, 40 + rnd() * 3];        // вода — тёмная и гладкая
    else c = [110 + rnd() * 8, 115 + rnd() * 8, 85 + rnd() * 6];                   // открытое
    rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = 255;
  }
  const r = W.get('satClassify')(rgba, w, h, 1, { minWaterM2: 50, minForestM2: 50, minBogM2: 50 });
  const at = (px, py) => r.lab[Math.floor(py / r.k) * r.W + Math.floor(px / r.k)];
  assert.strictEqual(at(180, 40), 1, 'гладкая тёмная — вода');
  assert.strictEqual(at(60, 80), 2, 'тёмная зернистая — лес');
});

test('сообщение: лес по подложке найден, но крон в рельефе нет — не «не найдено»', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/ground-ui.js'], { DW: {} });
  const h = W.get('groundStatHtml');
  assert.ok(/Лес по подложке найден: <b>3<\/b> контуров \(4,2 га\).*крон нет/.test(h({ pct: 0, conf: 3, conf_ha: 4.2, conf_nocanopy: 3 })), 'найден, но не срезан');
  assert.ok(/не найдены/.test(h({ pct: 0, conf: 0 })), 'контуров нет — не найдены');
  assert.ok(/убраны/.test(h({ pct: 12, conf: 2, area_ha: 3, dh_mean: 9 })), 'убраны');
});
