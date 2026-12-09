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
