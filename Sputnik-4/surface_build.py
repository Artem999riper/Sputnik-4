#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
surface_build.py — своя поверхность (треугольники, горизонтали, точки с отметками) → растр высот
для расчёта зон затопления (flood_zones.py) вместо ArcticDEM.

Вход (params.json):
  points_csv  — CSV «lng,lat,z» (WGS-84): вершины треугольников, горизонталей (уже сгущённых), точки
  tris_json   — необязательно: треугольники [[[lng,lat],[lng,lat],[lng,lat]], …] — граница поверхности
                (иначе — выпуклая оболочка точек)
  out_tif     — куда записать растр (поперечный Меркатор по центру, метры; -9999 — нет данных)
  out_json    — сводка: res, zmin, zmax, n, bbox (WGS-84), footprint (GeoJSON, WGS-84)

Растр — линейная интерполяция по треугольникам Делоне (gdal.Grid linear): для TIN из треугольников
повторяет его, для горизонталей — «TIN по горизонталям», как в CAD. Вне поверхности — нет данных.
"""
import sys, json, math
from osgeo import gdal, ogr, osr
import numpy as np

gdal.UseExceptions(); ogr.UseExceptions(); osr.UseExceptions()
MAX_CELLS = 9_000_000


def _srs(x, proj4=False):
    s = osr.SpatialReference()
    s.ImportFromProj4(x) if proj4 else s.ImportFromEPSG(x)
    if hasattr(s, 'SetAxisMappingStrategy'):
        s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return s


def main(pf):
    p = json.load(open(pf, encoding='utf-8'))
    a = np.loadtxt(p['points_csv'], delimiter=',', ndmin=2)
    if a.shape[0] < 3:
        raise SystemExit('ERROR: меньше трёх точек с отметками — поверхность не построить')
    lon0 = float(np.median(a[:, 0]))
    wgs = _srs(4326)
    loc = _srs(f'+proj=tmerc +lat_0=0 +lon_0={lon0:.6f} +k=1 +x_0=500000 +y_0=0 +ellps=WGS84 +units=m +no_defs', True)
    ct = osr.CoordinateTransformation(wgs, loc)
    xy = np.array(ct.TransformPoints(a[:, :2].tolist()))[:, :2]
    z = a[:, 2]
    # одинаковые точки (общие вершины треугольников) — одна
    key = np.round(xy, 2)
    _, ui = np.unique(key, axis=0, return_index=True)
    xy, z = xy[ui], z[ui]
    x0, y0 = xy.min(0); x1, y1 = xy.max(0)
    w, h = max(x1 - x0, 1.0), max(y1 - y0, 1.0)
    res = max(0.5, math.sqrt(w * h / MAX_CELLS)); res = math.ceil(res * 10) / 10
    W, H = int(math.ceil(w / res)) + 2, int(math.ceil(h / res)) + 2
    gx0, gy1 = x0 - res, y1 + res
    csv = '/vsimem/surf_pts.csv'
    gdal.FileFromMemBuffer(csv, ('x,y,z\n' + '\n'.join(f'{px:.3f},{py:.3f},{pz:.4f}' for (px, py), pz in zip(xy, z))).encode())
    vrt = (f'<OGRVRTDataSource><OGRVRTLayer name="surf_pts"><SrcDataSource>{csv}</SrcDataSource><GeometryType>wkbPoint</GeometryType>'
           '<GeometryField encoding="PointFromColumns" x="x" y="y" z="z"/></OGRVRTLayer></OGRVRTDataSource>')
    gdal.FileFromMemBuffer('/vsimem/surf_pts.vrt', vrt.encode())
    g = gdal.Grid('', '/vsimem/surf_pts.vrt', options=gdal.GridOptions(format='MEM', outputBounds=(gx0, gy1, gx0 + W * res, gy1 - H * res),
                  width=W, height=H, outputType=gdal.GDT_Float32, algorithm='linear:radius=0:nodata=-9999', outputSRS=loc.ExportToWkt()))
    Z = g.GetRasterBand(1).ReadAsArray().astype(np.float32)
    gt = g.GetGeoTransform()
    # граница: треугольники (их объединение — без «перемычек» через вогнутые края) или выпуклая оболочка
    mem = ogr.GetDriverByName('Memory').CreateDataSource('fp'); lyr = mem.CreateLayer('fp', loc, ogr.wkbPolygon)
    tris = []
    if p.get('tris_json'):
        try: tris = json.load(open(p['tris_json'], encoding='utf-8'))
        except Exception: tris = []
    if tris:
        for t in tris:
            q = [ct.TransformPoint(c[0], c[1])[:2] for c in t[:3]]
            ring = ogr.Geometry(ogr.wkbLinearRing)
            for c in q + [q[0]]: ring.AddPoint_2D(*c)
            pg = ogr.Geometry(ogr.wkbPolygon); pg.AddGeometry(ring)
            f = ogr.Feature(lyr.GetLayerDefn()); f.SetGeometry(pg); lyr.CreateFeature(f)
        md = gdal.GetDriverByName('MEM').Create('', W, H, 1, gdal.GDT_Byte); md.SetGeoTransform(gt); md.SetProjection(loc.ExportToWkt())
        gdal.RasterizeLayer(md, [1], lyr, burn_values=[1], options=['ALL_TOUCHED=TRUE'])
        Z[md.GetRasterBand(1).ReadAsArray() == 0] = -9999
    ok = Z > -9990
    if ok.sum() < 4:
        raise SystemExit('ERROR: поверхность не построилась — проверьте систему координат и отметки')
    drv = gdal.GetDriverByName('GTiff')
    o = drv.Create(p['out_tif'], W, H, 1, gdal.GDT_Float32, ['COMPRESS=LZW', 'TILED=YES'])
    o.SetGeoTransform(gt); o.SetProjection(loc.ExportToWkt())
    ob = o.GetRasterBand(1); ob.SetNoDataValue(-9999); ob.WriteArray(Z); ob.FlushCache()
    # контур поверхности для карты (WGS-84): маска на грубой сетке → полигоны
    k = max(1, int(round(max(W, H) / 600)))
    R, C = (H + k - 1) // k, (W + k - 1) // k
    pad = np.zeros((R * k, C * k), bool); pad[:H, :W] = ok
    co = (pad.reshape(R, k, C, k).mean(axis=(1, 3)) > 0.3).astype(np.uint8)
    cm = gdal.GetDriverByName('MEM').Create('', C, R, 1, gdal.GDT_Byte)
    cm.SetGeoTransform((gt[0], gt[1] * k, 0, gt[3], 0, gt[5] * k)); cm.SetProjection(loc.ExportToWkt())
    cb = cm.GetRasterBand(1); cb.WriteArray(co)
    pm = ogr.GetDriverByName('Memory').CreateDataSource('pm'); pl = pm.CreateLayer('pm', loc, ogr.wkbPolygon); pl.CreateField(ogr.FieldDefn('v', ogr.OFTInteger))
    gdal.Polygonize(cb, cb, pl, 0, [])
    to_w = osr.CoordinateTransformation(loc, wgs)
    feats, big = [], None
    for f in pl:
        if f.GetField('v') != 1: continue
        gg = f.GetGeometryRef().Clone().SimplifyPreserveTopology(res * k)
        if big is None or gg.GetArea() > big[0]: big = (gg.GetArea(), len(feats))
        gg.Transform(to_w)
        feats.append({'type': 'Feature', 'properties': {}, 'geometry': json.loads(gg.ExportToJson(['COORDINATE_PRECISION=7']))})
    zz = Z[ok]
    lo = a[:, :2].min(0); hi = a[:, :2].max(0)
    out = {'res': res, 'zmin': round(float(zz.min()), 3), 'zmax': round(float(zz.max()), 3), 'n': int(len(z)), 'cells': int(ok.sum()),
           'area_m2': round(float(ok.sum()) * res * res, 1),
           'bbox': {'minLng': float(lo[0]), 'minLat': float(lo[1]), 'maxLng': float(hi[0]), 'maxLat': float(hi[1])},
           'footprint': {'type': 'FeatureCollection', 'features': feats}, 'main': big[1] if big else None}
    json.dump(out, open(p.get('out_json') or p['out'], 'w', encoding='utf-8'))


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except SystemExit as e:
        print(str(e), file=sys.stderr); sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        print(f'ERROR: {e}', file=sys.stderr); sys.exit(1)
