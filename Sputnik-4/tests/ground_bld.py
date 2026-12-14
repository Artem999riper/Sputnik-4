# Здания, размытые как в ArcticDEM (стены — склоны ~17–40°), против насыпи дороги и пологого холма.
# Печатает JSON: остаток над землёй на месте зданий и изменение насыпи/холма после ground_filter.run
import sys, os, math, json, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import ground_filter as G
H = W = 400; dx = dy = 2.0
yy, xx = np.mgrid[0:H, 0:W].astype(float) * 2
ground = 15 + 0.002 * xx
def box(x0, x1, y0, y1, h): return ((xx > x0) & (xx < x1) & (yy > y0) & (yy < y1)) * h
dsm = ground.copy()
blds = [box(100, 190, 100, 160, 8), box(300, 340, 300, 330, 6), box(500, 620, 200, 260, 10)]
# одиночные дома ~12×15 м высотой 5 м (без OSM): при обычной силе — не трогаются (мельче 300 м²), при сильной — убираются
small = [box(200, 212, 420, 435, 5), box(420, 435, 150, 162, 5), box(700, 712, 80, 95, 5)]
b = sum(blds) + sum(small)
# сглаживание, как у ArcticDEM (стереосопоставление размывает стены): гаусс ~4 м
def blur(a, s):
    k = np.exp(-np.arange(-3 * s, 3 * s + 1) ** 2 / (2 * s * s)); k /= k.sum()
    a = np.apply_along_axis(lambda r: np.convolve(r, k, 'same'), 1, a); return np.apply_along_axis(lambda c: np.convolve(c, k, 'same'), 0, a)
sig = float(sys.argv[1]) if len(sys.argv) > 1 else 3
strength = float(sys.argv[2]) if len(sys.argv) > 2 else 50
dsm = dsm + blur(b, sig)
# насыпь дороги 2,5 м, откосы 1:1,5, и пологий холм 4 м на 80 м
emb = np.clip(2.5 - np.maximum(0, np.abs(yy - 600) - 6) / 1.5, 0, 2.5) * ((xx > 40) & (xx < 760)); dsm += emb; ground += emb
hill = 4 * np.exp(-(((xx - 650) / 45) ** 2 + ((yy - 500) / 45) ** 2)); dsm += hill; ground += hill
dsm += np.random.default_rng(1).normal(0, 0.1, dsm.shape)
valid = np.ones(dsm.shape, bool)
g = np.hypot(*np.gradient(dsm, 2, 2))
# весь фильтр: остаток над землёй на месте зданий
import tempfile, os
from osgeo import gdal, osr
d = tempfile.mkdtemp(); src = os.path.join(d, 's.tif'); dst = os.path.join(d, 'g.tif')
ds = gdal.GetDriverByName('GTiff').Create(src, W, H, 1, gdal.GDT_Float32); ds.SetGeoTransform((500000, 2, 0, 7600000, 0, -2))
sr = osr.SpatialReference(); sr.ImportFromEPSG(32643); ds.SetProjection(sr.ExportToWkt()); ds.GetRasterBand(1).WriteArray(dsm.astype(np.float32)); ds.GetRasterBand(1).SetNoDataValue(-9999); ds = None
import io, contextlib
with contextlib.redirect_stderr(io.StringIO()): G.run({'src': src, 'dst': dst, 'auto': True, 'strength': strength})
gd = gdal.Open(dst); g2 = gd.GetRasterBand(1).ReadAsArray().astype(float); gd = None
res = {'bld_max': [round(float((g2 - ground)[blur(bb, sig) > 0.3].max()), 2) for bb in blds],
       'small_max': [round(float((g2 - ground)[blur(bb, sig) > 0.3].max()), 2) for bb in small],
       'emb_changed': round(float(np.abs(g2 - dsm)[emb > 0.2].max()), 3), 'hill_changed': round(float(np.abs(g2 - dsm)[hill > 0.5].max()), 3)}
print(json.dumps(res))
