# -*- coding: utf-8 -*-
# Проверка ground_filter.py на синтетике: долина со склонами (земля) + лес (кроны 10–18 м, просветы)
# + дом 30×30 м высотой 8 м + кусты 2 м. Печатает JSON с ошибками «земли» по классам.
import sys, os, json, math, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import numpy as np
from osgeo import gdal, osr
import ground_filter as G

rng = np.random.default_rng(7)
lat0, lng0 = 68.75, 72.0
H, W = 600, 600                                   # ~1,2 × 1,2 км при 2 м
dy_deg, dx_deg = 2 / 110540, 2 / (111320 * math.cos(math.radians(lat0)))
yy, xx = np.mgrid[0:H, 0:W].astype(np.float64) * 2.0
# земля: общий уклон 0,5 %, долина (тальвег по x = 600 м) глубиной 12 м, бугор
ground = 50 + 0.005 * yy + 12 * (1 - np.exp(-((xx - 600) / 150) ** 2)) * -1 + 3 * np.exp(-(((xx - 250) / 80) ** 2 + ((yy - 900) / 80) ** 2))
dsm = ground.copy()
cls = np.zeros((H, W), np.uint8)                  # 0 тундра, 1 лес, 2 дом, 3 кусты
# лес: прямоугольник 700–1100 × 200–700 м, кроны кругами (просветы ~ 25 %)
forest = (xx > 700) & (xx < 1100) & (yy > 200) & (yy < 700)
canopy = np.zeros((H, W))
for _ in range(1400):
    cx, cy, r, h = rng.uniform(700, 1100), rng.uniform(200, 700), rng.uniform(3, 6), rng.uniform(10, 18)
    m = (xx - cx) ** 2 + (yy - cy) ** 2 < r * r
    canopy[m] = np.maximum(canopy[m], h * np.sqrt(1 - ((xx[m] - cx) ** 2 + (yy[m] - cy) ** 2) / (r * r)))
dsm[forest] += canopy[forest]; cls[forest] = 1
# дом
house = (xx > 300) & (xx < 330) & (yy > 300) & (yy < 330)
dsm[house] += 8; cls[house] = 2
# цех 90 × 60 м высотой 12 м и насыпь дороги (2 м, верх 10 м, откосы 1:1,5) — цех убрать, насыпь оставить
plant = (xx > 120) & (xx < 210) & (yy > 120) & (yy < 180)
dsm[plant] += 12; cls[plant] = 6
d_emb = np.abs(yy - 260.0)
emb = np.clip(2 - np.maximum(0, d_emb - 5) / 1.5, 0, 2) * ((xx > 60) & (xx < 560))
ground += emb; dsm += emb; cls[(emb > 0) & (cls == 0)] = 7
# кусты 2 м пятнами в тундре
for _ in range(60):
    cx, cy = rng.uniform(100, 500), rng.uniform(800, 1150)
    m = (xx - cx) ** 2 + (yy - cy) ** 2 < 4 ** 2
    dsm[m] += 2; cls[m] = 3
# сплошной полог без просветов (тайга): 80–480 × 400–760 м, кроны 14–17 м
dense = (xx > 80) & (xx < 480) & (yy > 400) & (yy < 760)
dsm[dense] += 15 + rng.normal(0, 1.0, dense.sum()); cls[dense] = 4
# голые бугры 1–2 м (без леса) — под ложным «лесом по снимку» не должны срезаться: 520–680 × 820–1080 м
bumps = (xx > 520) & (xx < 680) & (yy > 820) & (yy < 1080)
for _ in range(25):
    cx, cy, r, hb = rng.uniform(540, 660), rng.uniform(840, 1060), rng.uniform(8, 15), rng.uniform(1, 2)
    m = (xx - cx) ** 2 + (yy - cy) ** 2 < r * r
    ground[m] += hb * (1 - ((xx[m] - cx) ** 2 + (yy[m] - cy) ** 2) / (r * r)); dsm[m] = ground[m]
cls[bumps & (cls == 0)] = 5
dsm += rng.normal(0, 0.15, dsm.shape)            # шум ArcticDEM

d = tempfile.mkdtemp(prefix='gsyn_')
src = os.path.join(d, 'dsm.tif'); dst = os.path.join(d, 'g.tif')
ds = gdal.GetDriverByName('GTiff').Create(src, W, H, 1, gdal.GDT_Float32)
ds.SetGeoTransform((lng0, dx_deg, 0, lat0, 0, -dy_deg))
s = osr.SpatialReference(); s.ImportFromEPSG(4326); ds.SetProjection(s.ExportToWkt())
ds.GetRasterBand(1).WriteArray(dsm.astype(np.float32)); ds.GetRasterBand(1).SetNoDataValue(-9999); ds = None
conf = None
if 'confgap' in sys.argv:   # контур по подложке на лесу с просветами (700–1100 × 200–700 м), без OSM и «щётки»
    def ll(x, y): return [lng0 + x / 2 * dx_deg, lat0 - y / 2 * dy_deg]
    conf = [{'type': 'Polygon', 'coordinates': [[ll(705, 205), ll(1095, 205), ll(1095, 695), ll(705, 695), ll(705, 205)]]}]
elif 'conf' in sys.argv:   # контур леса «по снимку» — чуть внутри массива (как у распознавания)
    def ll(x, y): return [lng0 + x / 2 * dx_deg, lat0 - y / 2 * dy_deg]
    conf = [{'type': 'Polygon', 'coordinates': [[ll(86, 406), ll(474, 406), ll(474, 754), ll(86, 754), ll(86, 406)]]},
            {'type': 'Polygon', 'coordinates': [[ll(520, 820), ll(680, 820), ll(680, 1080), ll(520, 1080), ll(520, 820)]]}]   # ложный «лес» на голых буграх
st = G.run({'src': src, 'dst': dst, 'auto': 'noauto' not in sys.argv, 'mask_out': os.path.join(d, 'm.geojson'), 'areas_conf': conf, 'canopy_step': 0 if 'force' in sys.argv else None,
           'strength': next((float(a[9:]) for a in sys.argv if a.startswith('strength=')), None)})
gds = gdal.Open(dst); g = gds.GetRasterBand(1).ReadAsArray().astype(np.float64); gds = None
inner = np.zeros((H, W), bool); inner[30:-30, 30:-30] = True
def err(m, a):
    e = (a - ground)[m & inner]
    return {'mean': round(float(e.mean()), 2), 'p90': round(float(np.percentile(np.abs(e), 90)), 2)}
out = {'stats': st,
       # тундра дальше 8 м от объектов (у зданий срезается кайма — «юбка» размытой стены)
       'tundra_changed_max': round(float(np.abs(g - dsm)[(cls == 0) & inner & ~G._dil_bool(cls != 0, 4, 4)].max()), 3),
       'bumps_changed_max': round(float(np.abs(g - dsm)[(cls == 5) & inner].max()), 3),
       'tundra_changed_pct': round(100 * float((np.abs(g - dsm)[(cls == 0) & inner] > 0.05).mean()), 2),
       'forest_before': err(cls == 1, dsm), 'forest_after': err(cls == 1, g),
       'house_before': err(cls == 2, dsm), 'house_after': err(cls == 2, g),
       'plant_before': err(cls == 6, dsm), 'plant_after': err(cls == 6, g),
       'emb_changed_max': round(float(np.abs(g - dsm)[(cls == 7) & inner].max()), 3),
       'shrub_after': err(cls == 3, g), 'dense_before': err(cls == 4, dsm), 'dense_after': err(cls == 4, g),
       'mask_polys': len(json.load(open(os.path.join(d, 'm.geojson')))['features'])}
print(json.dumps(out, ensure_ascii=False))
