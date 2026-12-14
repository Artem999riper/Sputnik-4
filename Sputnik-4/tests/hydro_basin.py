# -*- coding: utf-8 -*-
# Водосбор по рельефу на синтетике (terrain_analysis.py): долина главной реки (течёт на юг по x = 1000 м),
# приток с северо-востока (впадает на y = 800 м) и отдельный ручей по x = 1700 м.
# Печатает JSON: точка на склоне → маленький водосбор + «рядом русло» (alt); линия створа поперёк двух
# русел → сумма; длина главного русла до створа; путь вниз по притоку до впадения в главную реку.
import sys, os, json, math, tempfile, io, contextlib
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import numpy as np
from osgeo import gdal, osr
import terrain_analysis as T

R = 5.0; N = 400                                   # 2 × 2 км, ячейка 5 м
yy, xx = np.mgrid[0:N, 0:N].astype(float) * R
Y = (N - 1) * R - yy                               # y — на север (строка 0 — север)
X = xx


def dseg(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - t * vx, py - ay - t * vy)


main = np.abs(X - 1000)
trib = dseg(X, Y, 1000, 800, 1500, 1300)
east = np.where(Y < 1600, np.abs(X - 1700), 1e9)                 # отдельный ручей (своя долина, водораздел ~ x = 1350)
z = 20 + 0.002 * Y + 0.03 * np.minimum(np.minimum(main, trib), east)
z += np.random.default_rng(3).normal(0, 0.01, z.shape)

d = tempfile.mkdtemp(prefix='hyb_')
tif = os.path.join(d, 'dem.tif')
ds = gdal.GetDriverByName('GTiff').Create(tif, N, N, 1, gdal.GDT_Float32)
ds.SetGeoTransform((500000, R, 0, 7600000, 0, -R))
sr = osr.SpatialReference(); sr.ImportFromEPSG(32643); ds.SetProjection(sr.ExportToWkt())
ds.GetRasterBand(1).WriteArray(z.astype(np.float32)); ds.GetRasterBand(1).SetNoDataValue(-9999); ds = None
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326)
try: wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); sr.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
except Exception: pass
ct = osr.CoordinateTransformation(sr, wgs)
x0, y1 = 500000, 7600000; y0 = y1 - N * R
ll = lambda x, y: list(ct.TransformPoint(x0 + x, y0 + y)[:2])      # местные метры → [lng, lat]
cs = [ll(30, 30), ll(1970, 30), ll(1970, 1970), ll(30, 1970)]
bbox = {'minLng': min(c[0] for c in cs), 'maxLng': max(c[0] for c in cs), 'minLat': min(c[1] for c in cs), 'maxLat': max(c[1] for c in cs)}
base = {'dem_tif': tif, 'bbox': bbox, 'cache_dir': d}
q = lambda **k: T.mode_watershed(dict(base, **k))
with contextlib.redirect_stderr(io.StringIO()):
    on = q(point=ll(1000, 600))                    # на главном русле ниже притока
    slope = q(point=ll(1110, 600))                 # в 110 м на склоне
    ln = q(line=[ll(800, 600), ll(1800, 600)])     # поперёк долины и ручья
    east = q(point=ll(1700, 600))
    dn = T.mode_downstream(dict(base, point=ll(1250, 1050), snap_m=60))
out = {'on_km2': on['stats']['area_km2'], 'slope_km2': slope['stats']['area_km2'], 'alt': slope.get('alt'),
       'on_alt': on.get('alt'), 'line_km2': ln['stats']['area_km2'], 'east_km2': east['stats']['area_km2'],
       'channels': ln['stats'].get('channels'), 'L_km': on['stats']['L_km'], 'main_line': bool(on.get('main_line')),
       'down_km': dn['stats']['down_km'], 'mouth': dn['stats']['mouth'], 'on_mouth': on['stats']['mouth']}
print(json.dumps(out))
