// Поверхность треугольниками (TIN, 3DFACE) с раскраской по высотам: цвета палитры и перенос в DXF 2000
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
let pyOk = false; for (const py of ['python3.12', 'python3']) { try { execFileSync(py, ['-c', 'from osgeo import gdal; import numpy'], { stdio: 'ignore' }); pyOk = py; break; } catch (e) {} }

test('палитра TIN: низ — синий, верх — коричневый, по пути разные цвета AutoCAD', { skip: !pyOk && 'нет Python с GDAL' }, () => {
  const out = execFileSync(pyOk, ['-c', `
import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..'))})
import dem_export as d
a = d._aci_table(); c = [d.tin_color(t / 10, a) for t in range(11)]
print(json.dumps({'c': c, 'rgb0': a[c[0]], 'rgb1': a[c[-1]]}))`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const r = JSON.parse(out.trim().split(/\r?\n/).pop());
  assert.ok(r.rgb0[2] > r.rgb0[0] && r.rgb0[2] > r.rgb0[1], 'низ — синий: ' + r.rgb0);
  assert.ok(r.rgb1[0] > r.rgb1[2] && r.rgb1[0] < 200, 'верх — коричневый/тёмно-оранжевый: ' + r.rgb1);
  assert.ok(new Set(r.c).size >= 6, 'градиент — не меньше 6 разных цветов: ' + r.c);
});

test('3DFACE из R12 переносится в DXF 2000 (с ситуацией) — AcDbFace, слой, цвет, вершины', () => {
  const { Dxf2000 } = require('../dxf2000');
  const D = new Dxf2000(); D.addLayer('POVERHNOST_TIN', 8, 'Continuous');
  const pairs = [['0', '3DFACE'], ['8', 'POVERHNOST_TIN'], ['62', '150'],
    ['10', '1'], ['20', '2'], ['30', '10.5'], ['11', '6'], ['21', '2'], ['31', '11'], ['12', '6'], ['22', '7'], ['32', '12'], ['13', '6'], ['23', '7'], ['33', '12']];
  D.addEntities(pairs);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tin_')), 't.dxf'); D.write(f);
  const t = fs.readFileSync(f, 'latin1');
  const i = t.indexOf('\n3DFACE'); assert.ok(i > 0, 'есть 3DFACE');
  const seg = t.slice(i, i + 600);
  assert.ok(/AcDbFace/.test(seg) && /POVERHNOST_TIN/.test(seg), 'подкласс и слой');
  assert.ok(/\n\s*62\r?\n\s*150/.test(seg), 'цвет по высоте сохранён');
  assert.ok(/\n\s*32\r?\n\s*12/.test(seg) && /\n\s*13\r?\n\s*6/.test(seg), 'все вершины с отметками');
});
