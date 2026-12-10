// Кэш ArcticDEM: пустая (испорченная) вырезка в dem_tiles больше не «накрывает» территорию —
// откладывается в *.tif.bad, и выгрузка/профиль берут данные из ArcticDEM («валидных пикселей: 0%»)
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
let gdalOk = true; try { execFileSync('gdal_create', ['--version'], { stdio: 'ignore' }); } catch (e) { gdalOk = false; }
test('пустой тайл кэша откладывается, полный — используется', { skip: !gdalOk && 'нет GDAL' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demc_'));
  const mk = (name, burn, ul) => execFileSync('gdal_create', ['-of', 'GTiff', '-outsize', '40', '40', '-bands', '1', '-ot', 'Float32', '-burn', String(burn), '-a_nodata', '-9999', '-a_srs', 'EPSG:4326', '-a_ullr', ...ul.map(String), path.join(dir, name)], { stdio: 'ignore' });
  mk('dem_71.900_68.730_71.950_68.760.tif', -9999, [71.9, 68.76, 71.95, 68.73]);      // пустая вырезка
  mk('dem_71.800_68.700_72.000_68.800.tif', 12.5, [71.8, 68.8, 72.0, 68.7]);          // нормальный тайл
  const D = require('../dem-processor.js');
  const prev = D.getDemTilesDir(); D.setDemTilesDir(dir);
  try {
    const bb = { minLng: 71.91, maxLng: 71.94, minLat: 68.735, maxLat: 68.755 };
    const t = await D._test.resolveTiles(bb);
    assert.ok(t.isLocal && t.length === 1 && /71\.800/.test(t[0]), 'берётся только непустой тайл кэша');
    assert.ok(fs.existsSync(path.join(dir, 'dem_71.900_68.730_71.950_68.760.tif.bad')), 'пустой отложен в .bad');
    assert.ok(/71\.800/.test(D._test.findCovering(bb)), 'выгрузка находит непустой тайл');
    // кэш не накрывает всю область — локальные тайлы не берутся (дальше — ArcticDEM)
    const t2 = await D._test.resolveTiles({ minLng: 71.95, maxLng: 72.1, minLat: 68.75, maxLat: 68.85 });
    assert.ok(!t2.isLocal, 'частичное покрытие кэшем — не локально');
  } finally { D.setDemTilesDir(prev); fs.rmSync(dir, { recursive: true, force: true }); }
});

// профиль высот по тайлам в полярной проекции ArcticDEM (EPSG:3413): рамка вырезки — в градусах
let pyOk = false; for (const py of ['python3.12', 'python3']) { try { execFileSync(py, ['-c', 'from osgeo import gdal'], { stdio: 'ignore' }); pyOk = py; break; } catch (e) {} }
test('профиль высот по тайлу EPSG:3413 (как ArcticDEM) — высоты есть', { skip: !(gdalOk && pyOk) && 'нет GDAL/Python' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dem3413_'));
  execFileSync(pyOk, ['-c', `
from osgeo import gdal, osr
import numpy as np
osr.UseExceptions()
s=osr.SpatialReference(); s.ImportFromEPSG(3413)
w=osr.SpatialReference(); w.ImportFromEPSG(4326); w.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
x,y,_=osr.CoordinateTransformation(w,s).TransformPoint(71.93,68.74)
ds=gdal.GetDriverByName('GTiff').Create(r'${path.join(dir, 'arctic_3413.tif').replace(/\\/g, '/')}',600,600,1,gdal.GDT_Float32)
ds.SetGeoTransform((x-3000,10,0,y+3000,0,-10)); ds.SetProjection(s.ExportToWkt())
b=ds.GetRasterBand(1); b.WriteArray(np.full((600,600),12.5,dtype=np.float32)); b.SetNoDataValue(-9999); ds=None`], { stdio: 'ignore' });
  const D = require('../dem-processor.js'), prev = D.getDemTilesDir(); D.setDemTilesDir(dir);
  try {
    const r = await D.getElevationProfile([{ lat: 68.7405, lng: 71.925 }, { lat: 68.7405, lng: 71.935 }]);
    assert.ok(r && r.values.length === 2 && r.values.every(v => v != null && Math.abs(v - 12.5) < 30), JSON.stringify(r));
  } finally { D.setDemTilesDir(prev); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('анализ рельефа: рельеф качается в разрешении сетки расчёта, а не полный 2 м', () => {
  const d = require('../dem-processor.js');
  const sq = km => { const dl = km / 2 / 111.32, dg = km / 2 / (111.32 * Math.cos(68.74 * Math.PI / 180)); return { minLat: 68.74 - dl, maxLat: 68.74 + dl, minLng: 71.9 - dg, maxLng: 71.9 + dg }; };
  assert.strictEqual(d.analysisRes('watershed', sq(4)), 0, 'малая область — полный 2 м');
  assert.ok(d.analysisRes('watershed', sq(16)) >= 8, '16 × 16 км — 10 м-мозаика');
  const r32 = d.analysisRes('watershed', sq(32)); assert.ok(r32 > 15 && r32 < 30, '32 × 32 км — ~20 м: ' + r32);
  assert.strictEqual(d.analysisRes('slope', sq(16)), 0, 'уклоны и горизонтали — полный 2 м');
  assert.strictEqual(d.analysisRes('contours', sq(32)), 0);
});
