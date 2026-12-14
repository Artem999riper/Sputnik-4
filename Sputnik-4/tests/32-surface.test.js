// Своя поверхность для зон затопления (surface.js + surface_build.py + flood_zones.py surface):
// DXF с треугольниками (3DFACE) и с горизонталями (LWPOLYLINE с отметкой) в UTM — долина
// z = 10 + 0,05·|x − ось|; уровень 12 м → затоплена полоса ±40 м вдоль оси (80 × 200 м = 16 000 м²).
const test = require('node:test'), assert = require('node:assert');
const { startServer } = require('./helpers');
const SURF = require('../surface');

const X0 = 500000, Y0 = 7600000, N = 20, D = 10;   // 200 × 200 м, ячейка 10 м
const zAt = x => 10 + 0.05 * Math.abs(x - (X0 + 100));
const G = (c, v) => `${c}\n${v}\n`;
const wrap = ents => G(0, 'SECTION') + G(2, 'ENTITIES') + ents + G(0, 'ENDSEC') + G(0, 'EOF');
function tinDxf() {
  let s = '';
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = X0 + i * D, y = Y0 + j * D, q = [[x, y], [x + D, y], [x + D, y + D], [x, y + D]];
    s += G(0, '3DFACE') + G(8, 'TIN') + q.map(([a, b], k) => G(10 + k, a) + G(20 + k, b) + G(30 + k, zAt(a))).join('');
  }
  // рамка листа на нуле — не должна попасть в поверхность
  s += G(0, 'LWPOLYLINE') + G(8, 'РАМКА') + G(90, 4) + G(70, 1) + [[X0 - 50, Y0 - 50], [X0 + 250, Y0 - 50], [X0 + 250, Y0 + 250], [X0 - 50, Y0 + 250]].map(([a, b]) => G(10, a) + G(20, b)).join('');
  return wrap(s);
}
function contourDxf() {
  let s = '';
  for (let h = 10; h <= 15.0001; h += 0.5) {
    const dx = (h - 10) / 0.05;
    const xs = dx ? [X0 + 100 - dx, X0 + 100 + dx] : [X0 + 100];
    xs.forEach(x => { s += G(0, 'LWPOLYLINE') + G(8, 'ГОРИЗОНТАЛИ') + G(90, 2) + G(70, 0) + G(38, h.toFixed(2)) + G(10, x) + G(20, Y0) + G(10, x) + G(20, Y0 + 200); });
  }
  return wrap(s);
}

test('разбор DXF: треугольники, горизонтали, рамка на нуле отброшена; текст X Y Z', () => {
  const t = SURF.parseSurfaceDXF(tinDxf());
  assert.strictEqual(t.st.faces, N * N); assert.strictEqual(t.tris.length, 2 * N * N); assert.strictEqual(t.st.flat, 1, 'рамка без отметок не берётся');
  const c = SURF.parseSurfaceDXF(contourDxf());
  assert.ok(c.st.lines >= 20 && c.pts.length > 200, 'горизонтали сгущены: ' + c.pts.length);
  assert.ok(c.pts.every(p => p[2] >= 10 && p[2] <= 15.01), 'отметки — из высоты полилинии');
  const x = SURF.parseXYZ('1 500000,5 7600000 12,3\n2;500010;7600000;12.8\n# комментарий\n500020\t7600000\t13', false);
  assert.deepStrictEqual(x.pts, [[500000.5, 7600000, 12.3], [500010, 7600000, 12.8], [500020, 7600000, 13]]);
  assert.deepStrictEqual(SURF.parseXYZ('7600000 500000 5', true).pts[0], [500000, 7600000, 5], 'X — север: меняются местами');
});

let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });
for (const [kind, dxf] of [['треугольники', tinDxf], ['горизонтали', contourDxf]]) {
  test(`затопление по своей поверхности (${kind}): уровень 12 м — полоса ±40 м`, async () => {
    const r = await S.api('POST', '/api/dem/surface', { dxfText: dxf(), crs: 'utm:43', name: kind });
    if (r.status === 503) return;   // нет GDAL
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const m = r.body;
    assert.ok(Math.abs(m.zmin - 10) < 0.2 && Math.abs(m.zmax - 15) < 0.2, `высоты 10…15: ${m.zmin}…${m.zmax}`);
    assert.ok(m.footprint.features.length >= 1 && m.bbox.minLng < m.bbox.maxLng);
    const f = await S.api('POST', '/api/dem/flood', { bbox: m.bbox, surface: m.id, level: 12, minArea: 10 });
    assert.strictEqual(f.status, 200, JSON.stringify(f.body));
    const a = f.body.stats.flood_m2;
    assert.ok(a > 16000 * 0.85 && a < 16000 * 1.15, 'затоплено ≈ 16 000 м²: ' + a);
    assert.ok(Math.abs(f.body.stats.depth_max - 2) < 0.2, 'наибольшая глубина ≈ 2 м: ' + f.body.stats.depth_max);
    assert.strictEqual(f.body.stats.surface, true);
  });
}
test('затопление: поверхность, которой уже нет на сервере — понятная ошибка', async () => {
  const f = await S.api('POST', '/api/dem/flood', { bbox: { minLat: 68, maxLat: 68.01, minLng: 75, maxLng: 75.01 }, surface: 'nope', level: 12 });
  if (f.status === 503) return;
  assert.strictEqual(f.status, 410); assert.ok(/загрузите файл заново/.test(f.body.error));
});
test('загруженные поверхности: в списке (кто, когда), удаляются', async () => {
  const r = await S.api('POST', '/api/dem/surface', { dxfText: tinDxf(), crs: 'utm:43', name: 'долина.dxf' }, { 'X-User-Name': encodeURIComponent('Иванов') });
  if (r.status === 503) return;
  const L = (await S.api('GET', '/api/dem/surfaces')).body;
  const s = L.find(x => x.id === r.body.id);
  assert.ok(s && s.name === 'долина.dxf' && s.who === 'Иванов' && s.at && s.footprint, 'в списке с именем, автором, датой и контуром');
  assert.strictEqual((await S.api('DELETE', '/api/dem/surfaces/' + s.id)).status, 200);
  assert.ok(!(await S.api('GET', '/api/dem/surfaces')).body.some(x => x.id === s.id), 'удалена');
  assert.strictEqual((await S.api('POST', '/api/dem/flood', { bbox: r.body.bbox, surface: s.id, level: 12 })).status, 410, 'по удалённой — понятная ошибка');
});
