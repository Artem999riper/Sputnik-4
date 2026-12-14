#!/usr/bin/env python3
"""
terrain_analysis.py — анализ рельефа ArcticDEM (высоты в БСВ-77):
  slope      — уклоны, градусы: раскраска по классам, площади, контуры крутых участков
  aspect     — экспозиция склонов (С, СВ, В … куда «смотрит» склон)
  flow       — линии стока (тальвеги): куда стекает вода, площадь водосбора у линии
  watershed  — водосбор точки (что стекает в выбранное место)
  compare    — сравнение со своей съёмкой: разница «съёмка − ArcticDEM» в точках,
               картограмма разницы и объёмы (выше / ниже)
  contours   — горизонтали с шагом interval (м), каждая 5-я — утолщённая (major)
Расчёт — в поперечном Меркаторе с осевым меридианом по центру области (метры).
Вход: params.json {mode, dem_tif, bbox, clip, cache_dir, ...}, результат — JSON в params.out.
Сток считается методом «priority-flood» (Barnes, 2014): понижения заполняются,
направления стока D8 задаются порядком затопления, площадь водосбора — накоплением.
"""
import sys, json, math, os, base64, heapq, hashlib
from osgeo import gdal, ogr, osr
import numpy as np

gdal.UseExceptions(); ogr.UseExceptions(); osr.UseExceptions()


def _srs(d):
    s = osr.SpatialReference()
    s.ImportFromEPSG(d) if isinstance(d, int) else s.ImportFromProj4(d)
    if hasattr(s, 'SetAxisMappingStrategy'):
        s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return s


class Grid:
    """Рельеф области на метрической сетке + маска «внутри области расчёта»."""
    def __init__(self, p, max_cells, min_res=2.0):
        b = p['bbox']
        self.lon0 = (b['minLng'] + b['maxLng']) / 2
        self.wgs = _srs(4326)
        self.loc = _srs(f'+proj=tmerc +lat_0=0 +lon_0={self.lon0:.6f} +k=1 +x_0=500000 +y_0=0 +ellps=WGS84 +units=m +no_defs')
        self.to_m = osr.CoordinateTransformation(self.wgs, self.loc)
        self.to_w = osr.CoordinateTransformation(self.loc, self.wgs)
        clip = p.get('clip')
        if clip and clip.get('type') == 'Polygon':
            area = ogr.CreateGeometryFromJson(json.dumps(clip))
        else:
            r = [[b['minLng'], b['minLat']], [b['maxLng'], b['minLat']], [b['maxLng'], b['maxLat']], [b['minLng'], b['maxLat']], [b['minLng'], b['minLat']]]
            area = ogr.CreateGeometryFromJson(json.dumps({'type': 'Polygon', 'coordinates': [r]}))
        area.Transform(self.to_m)
        if not area.IsValid():
            area = area.Buffer(0)
        self.area = area
        x0, x1, y0, y1 = area.GetEnvelope()
        res = max(min_res, math.sqrt(max((x1 - x0) * (y1 - y0), 1) / max_cells))
        self.res = res = math.ceil(res * 10) / 10
        ds = gdal.Warp('', p['dem_tif'], options=gdal.WarpOptions(format='MEM', dstSRS=self.loc.ExportToWkt(),
            outputBounds=(x0 - res, y0 - res, x1 + res, y1 + res), xRes=res, yRes=res, resampleAlg='bilinear', dstNodata=-9999))
        band = ds.GetRasterBand(1)
        try:
            gdal.FillNodata(band, None, max(5, int(300 / res)), 0)
        except Exception:
            pass
        self.dem = band.ReadAsArray().astype(np.float64)
        self.gt = ds.GetGeoTransform()
        self.rows, self.cols = self.dem.shape
        self.nodata = self.dem <= -9990
        self.inside = self._rasterize(area).astype(bool)

    def _mem(self, dtype=gdal.GDT_Byte, n=1):
        d = gdal.GetDriverByName('MEM').Create('', self.cols, self.rows, n, dtype)
        d.SetGeoTransform(self.gt); d.SetProjection(self.loc.ExportToWkt())
        return d

    def _rasterize(self, geom):
        m = ogr.GetDriverByName('Memory').CreateDataSource('a'); l = m.CreateLayer('a', self.loc, ogr.wkbPolygon)
        f = ogr.Feature(l.GetLayerDefn()); f.SetGeometry(geom); l.CreateFeature(f)
        d = self._mem(); gdal.RasterizeLayer(d, [1], l, burn_values=[1])
        return d.GetRasterBand(1).ReadAsArray()

    def xy(self, r, c):        # центр ячейки → метры
        return self.gt[0] + (c + 0.5) * self.gt[1], self.gt[3] + (r + 0.5) * self.gt[5]

    def to_wgs(self, x, y):
        p = self.to_w.TransformPoint(x, y)
        return [round(p[0], 7), round(p[1], 7)]

    def overlay(self, rgba):
        """RGBA-картинка (rows×cols×4) → PNG в Web Mercator + границы для карты."""
        d = self._mem(gdal.GDT_Byte, 4)
        for i in range(4):
            d.GetRasterBand(i + 1).WriteArray(rgba[:, :, i])
        w = gdal.Warp('', d, options=gdal.WarpOptions(format='MEM', dstSRS='EPSG:3857', resampleAlg='near', dstAlpha=False))
        gdal.GetDriverByName('PNG').CreateCopy('/vsimem/ov.png', w)
        f = gdal.VSIFOpenL('/vsimem/ov.png', 'rb'); gdal.VSIFSeekL(f, 0, 2); n = gdal.VSIFTellL(f); gdal.VSIFSeekL(f, 0, 0)
        data = gdal.VSIFReadL(1, n, f); gdal.VSIFCloseL(f); gdal.Unlink('/vsimem/ov.png')
        gt = w.GetGeoTransform(); W, H = w.RasterXSize, w.RasterYSize
        merc = _srs(3857); ct = osr.CoordinateTransformation(merc, self.wgs)
        a = ct.TransformPoint(gt[0], gt[3] + gt[5] * H); b = ct.TransformPoint(gt[0] + gt[1] * W, gt[3])
        return {'png': base64.b64encode(data).decode(), 'bounds': [[a[1], a[0]], [b[1], b[0]]]}

    def polygons(self, mask, attrs_of=None, min_area=0, simplify=None):
        """Маска → полигоны GeoJSON (WGS-84) с площадью."""
        d = self._mem(); bnd = d.GetRasterBand(1); bnd.WriteArray(mask.astype(np.uint8))
        m = ogr.GetDriverByName('Memory').CreateDataSource('p'); l = m.CreateLayer('p', self.loc, ogr.wkbPolygon)
        l.CreateField(ogr.FieldDefn('DN', ogr.OFTInteger))
        gdal.Polygonize(bnd, bnd, l, 0, ['8CONNECTED=8'])
        out = []
        for f in l:
            g = f.GetGeometryRef().Clone()
            try:
                g = g.Intersection(self.area)
            except Exception:
                pass
            if g is None or g.IsEmpty():
                continue
            a = g.GetArea()
            if a < min_area:
                continue
            g = g.SimplifyPreserveTopology(simplify or self.res * 0.75)
            pr = {'area_ha': round(a / 1e4, 3)}
            if attrs_of:
                pr.update(attrs_of(f.GetField('DN'), g))
            g.Transform(self.to_w)
            out.append({'type': 'Feature', 'properties': pr, 'geometry': json.loads(g.ExportToJson(['COORDINATE_PRECISION=7']))})
        return out


def _grad(G):
    z = np.where(G.nodata, np.nan, G.dem)
    gr, gc = np.gradient(z, G.res)          # по строкам (на юг) и по столбцам (на восток)
    return gr, gc


SLOPE_CLASSES = [(0, 2, '#1a9850', 'до 2° — ровно'), (2, 5, '#91cf60', '2–5°'), (5, 10, '#d9ef8b', '5–10°'),
                 (10, 15, '#fee08b', '10–15°'), (15, 25, '#fc8d59', '15–25°'), (25, 90, '#d73027', 'круче 25°')]
ASPECTS = [('С', '#3b82f6'), ('СВ', '#06b6d4'), ('В', '#10b981'), ('ЮВ', '#84cc16'), ('Ю', '#eab308'), ('ЮЗ', '#f97316'), ('З', '#ef4444'), ('СЗ', '#a855f7')]


def _hex(c):
    return [int(c[i:i + 2], 16) for i in (1, 3, 5)]


def mode_slope(p):
    G = Grid(p, 4_000_000)
    gr, gc = _grad(G)
    sl = np.degrees(np.arctan(np.hypot(gr, gc)))
    ok = G.inside & ~G.nodata & np.isfinite(sl)
    rgba = np.zeros((G.rows, G.cols, 4), np.uint8)
    classes = []
    tot = ok.sum() or 1
    for lo, hi, col, lbl in SLOPE_CLASSES:
        m = ok & (sl >= lo) & (sl < hi)
        rgba[m, :3] = _hex(col); rgba[m, 3] = 165
        classes.append({'label': lbl, 'color': col, 'from': lo, 'to': hi, 'area_ha': round(float(m.sum()) * G.res ** 2 / 1e4, 2), 'pct': round(100 * float(m.sum()) / tot, 1)})
    steep = float(p.get('steep') or 10)
    zones = G.polygons(ok & (sl >= steep), lambda dn, g: {'name': f'Уклон ≥ {steep:g}°'}, min_area=float(p.get('min_area') or 200))
    v = sl[ok]
    return {'overlay': G.overlay(rgba), 'legend': classes, 'zones': {'type': 'FeatureCollection', 'features': zones},
            'stats': {'res': G.res, 'mean': round(float(v.mean()), 2) if v.size else None, 'max': round(float(v.max()), 2) if v.size else None, 'steep': steep}}


def mode_aspect(p):
    G = Grid(p, 4_000_000)
    gr, gc = _grad(G)
    sl = np.degrees(np.arctan(np.hypot(gr, gc)))
    asp = (np.degrees(np.arctan2(-gc, gr)) + 360) % 360      # куда смотрит склон, от севера по часовой
    ok = G.inside & ~G.nodata & np.isfinite(asp)
    flat = ok & (sl < 1)
    sec = ((asp + 22.5) // 45).astype(int) % 8
    rgba = np.zeros((G.rows, G.cols, 4), np.uint8)
    tot = ok.sum() or 1
    leg = []
    for i, (nm, col) in enumerate(ASPECTS):
        m = ok & ~flat & (sec == i)
        rgba[m, :3] = _hex(col); rgba[m, 3] = 150
        leg.append({'label': nm, 'color': col, 'pct': round(100 * float(m.sum()) / tot, 1)})
    rgba[flat, :3] = [200, 200, 200]; rgba[flat, 3] = 120
    leg.append({'label': 'ровно (< 1°)', 'color': '#c8c8c8', 'pct': round(100 * float(flat.sum()) / tot, 1)})
    return {'overlay': G.overlay(rgba), 'legend': leg, 'stats': {'res': G.res}}


# ── Сток ───────────────────────────────────────────────────
def _flow(G):
    """priority-flood: возвращает (down, order) — куда течёт ячейка и порядок от устьев вверх."""
    R, C = G.rows, G.cols
    z = np.where(G.nodata | ~G.inside, -1e9, G.dem).ravel().tolist()
    inside = (G.inside & ~G.nodata).ravel().tolist()
    N = R * C
    down = [-1] * N
    closed = bytearray(N)
    # стартовые ячейки — край области (у них есть сосед снаружи или край растра)
    ins = G.inside & ~G.nodata
    core = np.zeros_like(ins)
    core[1:-1, 1:-1] = ins[1:-1, 1:-1]
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if dr or dc:
                core[1:-1, 1:-1] &= ins[1 + dr:R - 1 + dr, 1 + dc:C - 1 + dc]
    edge = np.flatnonzero((ins & ~core).ravel()).tolist()
    heap = [(z[i], i) for i in edge]
    for i in edge:
        closed[i] = 1
    heapq.heapify(heap)
    order = []
    nb = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    push, pop = heapq.heappush, heapq.heappop
    while heap:
        zc, i = pop(heap)
        order.append(i)
        r, c = divmod(i, C)
        for dr, dc in nb:
            rr, cc = r + dr, c + dc
            if rr < 0 or cc < 0 or rr >= R or cc >= C:
                continue
            j = rr * C + cc
            if closed[j] or not inside[j]:
                continue
            closed[j] = 1
            down[j] = i
            zj = z[j]
            push(heap, (zj if zj > zc else zc, j))
    return down, order


def _flow_cached(G, p):
    key = hashlib.md5(json.dumps([p.get('bbox'), p.get('clip'), G.res], sort_keys=True).encode()).hexdigest()[:16]
    fn = os.path.join(p.get('cache_dir') or '.', f'flow_{key}.npz')
    if os.path.exists(fn):
        d = np.load(fn)
        return d['down'].tolist(), d['order'].tolist()
    down, order = _flow(G)
    try:
        np.savez(fn, down=np.array(down, np.int64), order=np.array(order, np.int64))
    except Exception:
        pass
    return down, order


def _acc(down, order):
    acc = [1] * len(down)
    for i in reversed(order):
        d = down[i]
        if d >= 0:
            acc[d] += acc[i]
    return acc


def _flow_feat(coords, pts, acc, cell, res, va):
    pr = {'catchment_km2': round(acc[pts[-1]] * cell / 1e6, 3), 'length_m': round((len(pts) - 1) * res, 1)}
    if va:   # площадь водосбора в каждой вершине (поиск водотоков на трассе: площадь в месте пересечения)
        pr['acc_km2'] = [round(acc[k] * cell / 1e6, 4) for k in pts]
    return {'type': 'Feature', 'properties': pr, 'geometry': {'type': 'LineString', 'coordinates': coords}}


def mode_flow(p):
    G = Grid(p, int(p.get('max_cells') or 600_000), min_res=5.0)
    va = bool(p.get('vertex_acc'))
    down, order = _flow_cached(G, p)
    acc = _acc(down, order)
    cell = G.res ** 2
    tot_area = float(G.inside.sum()) * cell
    thr_km2 = float(p.get('threshold_km2') or 0) or max(0.02, round(tot_area / 1e6 * 0.01, 3))
    thr = max(2, int(thr_km2 * 1e6 / cell))
    C = G.cols
    stream = [a >= thr for a in acc]
    nup = [0] * len(down)
    for i, d in enumerate(down):
        if d >= 0 and stream[i] and stream[d]:
            nup[d] += 1
    lines = []
    starts = [i for i in range(len(down)) if stream[i] and nup[i] != 1]
    for s in starts:
        if nup[s] > 1:      # слияние — линии начинаются от каждого притока
            continue
        pts = [s]; i = s
        while True:
            d = down[i]
            if d < 0 or not stream[d]:
                break
            pts.append(d)
            if nup[d] > 1:
                break
            i = d
        if len(pts) < 2:
            continue
        coords = [G.to_wgs(*G.xy(*divmod(k, C))) for k in pts]
        lines.append(_flow_feat(coords, pts, acc, cell, G.res, va))
    # слияния: линии от каждого слияния вниз
    for s in [i for i in range(len(down)) if stream[i] and nup[i] > 1]:
        pts = [s]; i = s
        while True:
            d = down[i]
            if d < 0 or not stream[d]:
                break
            pts.append(d)
            if nup[d] > 1:
                break
            i = d
        if len(pts) >= 2:
            coords = [G.to_wgs(*G.xy(*divmod(k, C))) for k in pts]
            lines.append(_flow_feat(coords, pts, acc, cell, G.res, va))
    mx = max([f['properties']['catchment_km2'] for f in lines], default=0)
    for f in lines:
        a = f['properties']['catchment_km2']
        f['properties']['class'] = 3 if a >= mx * 0.3 else 2 if a >= mx * 0.05 else 1
        f['properties']['name'] = f"Сток, водосбор {a:g} км²"
    return {'lines': {'type': 'FeatureCollection', 'features': lines},
            'stats': {'res': G.res, 'threshold_km2': thr_km2, 'count': len(lines), 'area_km2': round(tot_area / 1e6, 3)}}


_NB8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def _cell_of(G, lng, lat):
    x, y, _ = G.to_m.TransformPoint(lng, lat)
    return int((y - G.gt[3]) / G.gt[5]), int((x - G.gt[0]) / G.gt[1]), x, y


def _step_m(G, i, j):
    """длина шага между соседними ячейками (по прямой или по диагонали)."""
    a, b = divmod(i, G.cols), divmod(j, G.cols)
    return G.res * (1.4142135623730951 if a[0] != b[0] and a[1] != b[1] else 1.0)


def _cells_line(G, line):
    """ячейки вдоль линии [[lng, lat], …] с шагом ~res/2 (по порядку, без повторов)."""
    pts = [G.to_m.TransformPoint(q[0], q[1])[:2] for q in line]
    out, seen = [], set()
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / (G.res / 2)))
        for k in range(n + 1):
            x, y = x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n
            r, c = int((y - G.gt[3]) / G.gt[5]), int((x - G.gt[0]) / G.gt[1])
            if 0 <= r < G.rows and 0 <= c < G.cols:
                i = r * G.cols + c
                if i not in seen and G.inside[r, c] and not G.nodata[r, c]:
                    seen.add(i); out.append(i)
    return out


def _main_stream(G, down, acc, start, stop_km2=0.05):
    """главное русло от start вверх: каждый раз — к притоку с наибольшим водосбором, пока водосбор ≥ stop_km2.
    → (длина, м; список ячеек от створа к истоку)."""
    cell = G.res ** 2 / 1e6
    path, L, i = [start], 0.0, start
    while True:
        r, c = divmod(i, G.cols); best, ba = -1, 0
        for dr, dc in _NB8:
            rr, cc = r + dr, c + dc
            if 0 <= rr < G.rows and 0 <= cc < G.cols:
                j = rr * G.cols + cc
                if down[j] == i and acc[j] > ba:
                    best, ba = j, acc[j]
        if best < 0 or ba * cell < stop_km2:
            break
        L += _step_m(G, i, best); path.append(best); i = best
    return L, path


def _downstream(G, down, acc, start, off=0):
    """от start вниз по течению до устья: впадение в более крупный водоток (приток со стороны больше нашего)
    или выход к воде без отметок (озеро, море); край области — 'edge' (дальше не видно).
    off — сколько ячеек водосбора нашей реки за пределами этой области (продолжение с прошлого участка)."""
    i, L, path, mouth = start, 0.0, [start], 'edge'
    R, C = G.rows, G.cols
    for _ in range(G.rows * G.cols):
        d = down[i]
        if d < 0:
            r, c = divmod(i, C)
            near_border = r < 3 or c < 3 or r >= R - 3 or c >= C - 3
            mouth = 'edge' if near_border else 'water'
            break
        own = acc[i] + off
        other = acc[d] - acc[i] - 1
        L += _step_m(G, i, d); path.append(d)
        if other > own:
            mouth = 'confluence'; break
        i = d
    return L, path, mouth


def _line_wgs(G, cells, maxpts=3000):
    if len(cells) < 2:
        return None
    g = ogr.Geometry(ogr.wkbLineString)
    for i in cells:
        x, y = G.xy(*divmod(i, G.cols)); g.AddPoint_2D(x, y)
    g = g.SimplifyPreserveTopology(G.res * 0.7)
    g.Transform(G.to_w)
    return json.loads(g.ExportToJson(['COORDINATE_PRECISION=6']))


def mode_watershed(p):
    G = Grid(p, int(p.get('max_cells') or 600_000), min_res=5.0)
    down, order = _flow_cached(G, p)
    acc = _acc(down, order)
    cell = G.res ** 2 / 1e6
    line = p.get('line')
    alt = None
    if line:
        # створ линией: водосбор всех русел и проток, пересекающих линию
        seeds = _cells_line(G, line)
        if not seeds:
            raise SystemExit('ERROR: линия створа вне области расчёта')
        best = max(seeds, key=lambda i: acc[i])
        x, y = G.xy(*divmod(best, G.cols)); snap_m = 0
        # русла и протоки на линии: пики водосбора вдоль линии не меньше 5 % от главного и 0,1 км²,
        # дальше 50 м друг от друга (мелкие ложбинки на склонах не считаются)
        prof = [acc[i] for i in seeds]
        thr = max(0.1 / cell, 0.05 * max(prof)); gap = max(2, int(50 / (G.res / 2)))
        peaks = [k for k in range(len(prof)) if prof[k] >= thr and (k == 0 or prof[k] >= prof[k - 1]) and (k == len(prof) - 1 or prof[k] > prof[k + 1])]
        channels, last = 0, -10 ** 9
        for k in peaks:
            if k - last >= gap: channels += 1; last = k
    else:
        lng, lat = p['point']
        r0, c0, x, y = _cell_of(G, lng, lat)
        if not (0 <= r0 < G.rows and 0 <= c0 < G.cols):
            raise SystemExit('ERROR: точка вне области расчёта')
        # притягиваем к ячейке с наибольшим водосбором в радиусе snap_m (точка «на тальвеге»):
        # щелчок чуть в стороне от ручья иначе даёт водосбор одного склона. snap_m = 0 — без притягивания
        snap_m = float(p.get('snap_m', 50) or 0)
        best = r0 * G.cols + c0

        def biggest(rad_m):
            b = r0 * G.cols + c0
            rad = max(1, int(round(rad_m / G.res)))
            for r in range(max(0, r0 - rad), min(G.rows, r0 + rad + 1)):
                for c in range(max(0, c0 - rad), min(G.cols, c0 + rad + 1)):
                    if ((r - r0) ** 2 + (c - c0) ** 2) * G.res ** 2 > rad_m ** 2:
                        continue
                    i = r * G.cols + c
                    if acc[i] > acc[b]:
                        b = i
            return b
        if snap_m > 0:
            best = biggest(snap_m)
        # рядом русло с водосбором в десятки раз больше — точка, похоже, на склоне: предложить
        # БЛИЖАЙШЕЕ место этого русла (а не самое нижнее по течению в радиусе)
        rm = max(300.0, 4 * G.res); rad = int(math.ceil(rm / G.res)); need = max(1.0 / cell, 20 * acc[best]); ai, dbest = -1, 1e18
        for r in range(max(0, r0 - rad), min(G.rows, r0 + rad + 1)):
            for c in range(max(0, c0 - rad), min(G.cols, c0 + rad + 1)):
                dd = ((r - r0) ** 2 + (c - c0) ** 2) * G.res ** 2
                if dd <= rm * rm and dd < dbest and acc[r * G.cols + c] >= need:
                    ai, dbest = r * G.cols + c, dd
        if ai >= 0:
            ax, ay = G.xy(*divmod(ai, G.cols))
            alt = {'area_km2': round(acc[ai] * cell, 3), 'dist_m': round(float(math.hypot(ax - x, ay - y)), 0), 'outlet': G.to_wgs(ax, ay)}
        seeds, channels = [best], None
    up = bytearray(len(down))
    for s in seeds:
        up[s] = 1
    for i in order:
        d = down[i]
        if d >= 0 and up[d]:
            up[i] = 1
    mask = np.frombuffer(bytes(up), dtype=np.uint8).reshape(G.rows, G.cols).astype(bool)
    polys = G.polygons(mask, lambda dn, g: {'name': 'Водосбор'}, min_area=G.res ** 2 * 4, simplify=G.res)
    area = float(mask.sum()) * G.res ** 2
    br, bc = divmod(best, G.cols)
    # длина реки до створа — главное русло от выхода вверх; путь вниз до устья (в пределах области)
    Lup, upc = _main_stream(G, down, acc, best)
    Ldn, dnc, mouth = _downstream(G, down, acc, best)
    st = {'res': G.res, 'area_km2': round(area / 1e6, 4), 'outlet_h': round(float(G.dem[br, bc]), 2),
          'snap_m': snap_m, 'shift_m': round(float(np.hypot(*(np.array(G.xy(br, bc)) - np.array([x, y])))), 1),
          'max_h': round(float(G.dem[mask].max()), 2) if mask.any() else None,
          'L_km': round(Lup / 1000, 3), 'down_km': round(Ldn / 1000, 3), 'mouth': mouth}
    if line:
        st.update({'how': 'line', 'channels': channels})
    out = {'polygon': {'type': 'FeatureCollection', 'features': polys}, 'outlet': G.to_wgs(*G.xy(br, bc)), 'stats': st,
           'main_line': _line_wgs(G, upc), 'down_line': _line_wgs(G, dnc)}
    if dnc:
        out['down_end'] = G.to_wgs(*G.xy(*divmod(dnc[-1], G.cols)))
        if len(dnc) >= 2:
            out['down_dir'] = G.to_wgs(*G.xy(*divmod(dnc[max(0, len(dnc) - 6)], G.cols)))
    if alt:
        out['alt'] = alt
    return out


def mode_downstream(p):
    """продолжение реки вниз по течению от точки (конец прошлого участка) до устья; area_km2 — водосбор нашей
    реки в этой точке (чтобы впадение в более крупный водоток определялось верно)."""
    G = Grid(p, int(p.get('max_cells') or 600_000), min_res=5.0)
    down, order = _flow_cached(G, p)
    acc = _acc(down, order)
    cell = G.res ** 2 / 1e6
    lng, lat = p['point']
    r0, c0, x, y = _cell_of(G, lng, lat)
    if not (0 <= r0 < G.rows and 0 <= c0 < G.cols):
        raise SystemExit('ERROR: точка вне области расчёта')
    best, rad = r0 * G.cols + c0, max(1, int(round(float(p.get('snap_m') or 150) / G.res)))
    for r in range(max(0, r0 - rad), min(G.rows, r0 + rad + 1)):
        for c in range(max(0, c0 - rad), min(G.cols, c0 + rad + 1)):
            i = r * G.cols + c
            if acc[i] > acc[best]:
                best = i
    off = max(0, int(float(p.get('area_km2') or 0) / cell) - acc[best])
    L, path, mouth = _downstream(G, down, acc, best, off)
    out = {'stats': {'res': G.res, 'down_km': round(L / 1000, 3), 'mouth': mouth, 'area_end_km2': round((acc[path[-1]] + off) * cell, 3)}, 'down_line': _line_wgs(G, path)}
    out['down_end'] = G.to_wgs(*G.xy(*divmod(path[-1], G.cols)))
    if len(path) >= 2:
        out['down_dir'] = G.to_wgs(*G.xy(*divmod(path[max(0, len(path) - 6)], G.cols)))
    return out


def _sample_wgs(path, pts, win=0):
    """значения растра (сетка WGS-84) в точках [(lng, lat)]; win>0 — максимум в окне ±win ячеек."""
    ds = gdal.Open(path); b = ds.GetRasterBand(1); gt = ds.GetGeoTransform(); nd = b.GetNoDataValue()
    a = b.ReadAsArray().astype(np.float64); ds = None
    R, C = a.shape; out = []
    for lng, lat in pts:
        c, r = int((lng - gt[0]) / gt[1]), int((lat - gt[3]) / gt[5])
        if not (0 <= r < R and 0 <= c < C): out.append(None); continue
        v = float(a[max(0, r - win):r + win + 1, max(0, c - win):c + win + 1].max()) if win else float(a[r, c])
        out.append(None if v <= -9990 or (nd is not None and v == nd) else v)
    return out


def _compare_ground(p, vpts):
    """съёмка против рельефа «как снято» и очищенного от леса/построек — по классам точек."""
    raw = _sample_wgs(p['dem_tif_raw'], [(q[0], q[1]) for q in vpts])
    msk = _sample_wgs(p['mask_tif'], [(q[0], q[1]) for q in vpts], 1) if p.get('mask_tif') else [0] * len(vpts)
    def S(a):
        a = np.array(a, float)
        return None if not a.size else {'n': int(a.size), 'mean': round(float(a.mean()), 2), 'rms': round(float(np.sqrt((a ** 2).mean())), 2)}
    cb, ca, ob, allb = [], [], [], []
    for (lng, lat, h, dz), zr, m in zip(vpts, raw, msk):
        if zr is None: continue
        dzr = h - zr; allb.append(dzr)
        if m: cb.append(dzr); ca.append(dz)
        else: ob.append(dz)
    return {'raw_all': S(allb), 'cleaned_before': S(cb), 'cleaned_after': S(ca), 'open': S(ob)}


def mode_compare(p):
    pts = [q for q in (p.get('points') or []) if q and len(q) >= 3 and q[2] is not None]
    if len(pts) < 3:
        raise SystemExit('ERROR: нужно минимум 3 точки съёмки с высотой')
    G = Grid(p, 4_000_000)
    zz = np.where(G.nodata, np.nan, G.dem)
    out, dzs, xy, vpts = [], [], [], []
    for lng, lat, h in pts:
        x, y, _ = G.to_m.TransformPoint(lng, lat)
        fc = (x - G.gt[0]) / G.gt[1] - 0.5; fr = (y - G.gt[3]) / G.gt[5] - 0.5
        c0, r0 = int(math.floor(fc)), int(math.floor(fr))
        if not (0 <= r0 < G.rows - 1 and 0 <= c0 < G.cols - 1):
            out.append({'type': 'Feature', 'properties': {'h': h, 'dem': None, 'dz': None}, 'geometry': {'type': 'Point', 'coordinates': [lng, lat]}}); continue
        tx, ty = fc - c0, fr - r0
        q = zz[r0:r0 + 2, c0:c0 + 2]
        dem = (q[0, 0] * (1 - tx) + q[0, 1] * tx) * (1 - ty) + (q[1, 0] * (1 - tx) + q[1, 1] * tx) * ty
        if not np.isfinite(dem):
            dem = None
        dz = None if dem is None else float(h) - float(dem)
        out.append({'type': 'Feature', 'properties': {'h': round(float(h), 3), 'dem': None if dem is None else round(float(dem), 3), 'dz': None if dz is None else round(dz, 3)},
                    'geometry': {'type': 'Point', 'coordinates': [lng, lat]}})
        if dz is not None:
            dzs.append(dz); xy.append((x, y)); vpts.append((lng, lat, float(h), dz))
    if len(dzs) < 3:
        outside = sum(1 for f in out if f['properties']['dem'] is None)
        raise SystemExit(f'ERROR: из {len(pts)} точек съёмки на рельеф ArcticDEM попали {len(dzs)} — остальные ({outside}) вне выбранной области '
                         'или там, где у ArcticDEM нет данных. Выберите область «Вокруг точек съёмки».')
    d = np.array(dzs)
    # картограмма разницы: интерполяция dz внутри выпуклой оболочки точек
    mp = ogr.Geometry(ogr.wkbMultiPoint)
    for x, y in xy:
        g = ogr.Geometry(ogr.wkbPoint); g.AddPoint_2D(x, y); mp.AddGeometry(g)
    hull = mp.ConvexHull()
    vol = {'cut': 0.0, 'fill': 0.0, 'area_ha': 0.0}
    overlay = None
    if hull.GetGeometryType() in (ogr.wkbPolygon, ogr.wkbPolygon25D) and hull.GetArea() > G.res ** 2 * 10:
        ha = hull.GetArea(); x0, x1, y0, y1 = hull.GetEnvelope()
        res = max(G.res, math.sqrt(ha / 250_000))
        W, H = max(2, int((x1 - x0) / res)), max(2, int((y1 - y0) / res))
        csv = '/vsimem/pts.csv'
        gdal.FileFromMemBuffer(csv, ('x,y,dz\n' + '\n'.join(f'{x},{y},{v}' for (x, y), v in zip(xy, dzs))).encode())
        vrt = f'<OGRVRTDataSource><OGRVRTLayer name="pts"><SrcDataSource>{csv}</SrcDataSource><GeometryType>wkbPoint</GeometryType><GeometryField encoding="PointFromColumns" x="x" y="y" z="dz"/></OGRVRTLayer></OGRVRTDataSource>'
        gdal.FileFromMemBuffer('/vsimem/pts.vrt', vrt.encode())
        rad = max(res * 3, math.sqrt(ha / max(1, len(xy))) * 3)
        gd = gdal.Grid('', '/vsimem/pts.vrt', options=gdal.GridOptions(format='MEM', outputBounds=(x0, y1, x1, y0), width=W, height=H, zfield='dz',
                       algorithm=f'invdistnn:power=2:max_points=12:radius={rad}:nodata=-9999', outputSRS=G.loc.ExportToWkt()))
        g = gd.GetRasterBand(1).ReadAsArray().astype(np.float64)
        gt = gd.GetGeoTransform()
        hm = gdal.GetDriverByName('MEM').Create('', W, H, 1, gdal.GDT_Byte); hm.SetGeoTransform(gt); hm.SetProjection(G.loc.ExportToWkt())
        m = ogr.GetDriverByName('Memory').CreateDataSource('h'); l = m.CreateLayer('h', G.loc, ogr.wkbPolygon)
        f = ogr.Feature(l.GetLayerDefn()); f.SetGeometry(hull); l.CreateFeature(f); gdal.RasterizeLayer(hm, [1], l, burn_values=[1])
        inh = hm.GetRasterBand(1).ReadAsArray().astype(bool) & (g > -9990)
        cellA = abs(gt[1] * gt[5])
        vol = {'cut': round(float(g[inh & (g < 0)].sum()) * cellA, 1), 'fill': round(float(g[inh & (g > 0)].sum()) * cellA, 1), 'area_ha': round(float(inh.sum()) * cellA / 1e4, 3)}
        lim = max(0.25, float(np.nanpercentile(np.abs(d), 95)))
        t = np.clip(g / lim, -1, 1)
        rgba = np.zeros((H, W, 4), np.uint8)
        # синий — съёмка ниже ArcticDEM, красный — выше, белый — совпадает
        rgba[..., 0] = np.where(t > 0, 255, (255 * (1 + t))).astype(np.uint8)
        rgba[..., 1] = (255 * (1 - np.abs(t))).astype(np.uint8)
        rgba[..., 2] = np.where(t < 0, 255, (255 * (1 - t))).astype(np.uint8)
        rgba[..., 3] = np.where(inh, 170, 0).astype(np.uint8)
        G2 = G; G2.gt, G2.rows, G2.cols = gt, H, W
        overlay = G2.overlay(rgba); overlay['limit'] = round(lim, 2)
    st = {'n': len(dzs), 'mean': round(float(d.mean()), 3), 'median': round(float(np.median(d)), 3), 'rms': round(float(np.sqrt((d ** 2).mean())), 3),
          'std': round(float(d.std()), 3), 'min': round(float(d.min()), 3), 'max': round(float(d.max()), 3), **vol}
    if p.get('dem_tif_raw'):
        st['ground_cmp'] = _compare_ground(p, vpts)
    return {'points': {'type': 'FeatureCollection', 'features': out}, 'overlay': overlay, 'stats': st}


def mode_contours(p):
    """Горизонтали через interval метров (БСВ-77) — для просмотра на карте."""
    step = float(p.get('interval') or 1.0)
    if not (0.1 <= step <= 500):
        raise SystemExit('ERROR: шаг горизонталей — от 0,1 до 500 м')
    G = Grid(p, int(p.get('max_cells') or 1_500_000), min_res=2.0)
    z = G.dem.copy()
    # лёгкое сглаживание 3×3 (по ячейкам с данными) — горизонтали без «лесенки» пикселей
    ok = ~G.nodata
    zz = np.where(ok, z, 0.0); w = ok.astype(np.float64)
    pz = np.pad(zz, 1, mode='edge'); pw = np.pad(w, 1, mode='edge')
    sz = sum(pz[i:i + G.rows, j:j + G.cols] for i in range(3) for j in range(3))
    sw = sum(pw[i:i + G.rows, j:j + G.cols] for i in range(3) for j in range(3))
    z = np.where(sw > 0, sz / np.maximum(sw, 1e-9), -9999.0)
    z[G.nodata] = -9999.0
    vals = z[(~G.nodata) & G.inside]
    if not vals.size:
        raise SystemExit('ERROR: в области нет данных рельефа')
    zmin, zmax = float(vals.min()), float(vals.max())
    n_est = (zmax - zmin) / step
    if n_est > 600:
        raise SystemExit(f'ERROR: перепад {zmax - zmin:.0f} м — при шаге {step:g} м выйдет {int(n_est)} горизонталей, возьмите шаг крупнее')
    d = G._mem(gdal.GDT_Float32); b = d.GetRasterBand(1); b.SetNoDataValue(-9999.0); b.WriteArray(z.astype(np.float32))
    m = ogr.GetDriverByName('Memory').CreateDataSource('c'); l = m.CreateLayer('c', G.loc, ogr.wkbLineString)
    l.CreateField(ogr.FieldDefn('id', ogr.OFTInteger)); l.CreateField(ogr.FieldDefn('h', ogr.OFTReal))
    gdal.ContourGenerate(b, step, 0.0, [], 1, -9999.0, l, 0, 1)
    out, nmaj = [], 0
    for f in l:
        g = f.GetGeometryRef().Clone()
        try:
            g = g.Intersection(G.area)
        except Exception:
            pass
        if g is None or g.IsEmpty() or g.Length() < G.res * 3:
            continue
        g = g.SimplifyPreserveTopology(G.res * 0.4)
        h = round(f.GetField('h'), 3)
        k = round(h / step)
        major = (k % 5 == 0)
        nmaj += major
        g.Transform(G.to_w)
        out.append({'type': 'Feature', 'properties': {'h': h, 'major': bool(major), 'name': f'{h:g} м'},
                    'geometry': json.loads(g.ExportToJson(['COORDINATE_PRECISION=7']))})
    return {'contours': {'type': 'FeatureCollection', 'features': out},
            'stats': {'res': G.res, 'interval': step, 'count': len(out), 'major': nmaj,
                      'hmin': round(zmin, 2), 'hmax': round(zmax, 2)}}


def main(pf):
    p = json.load(open(pf, encoding='utf-8'))
    fn = {'slope': mode_slope, 'aspect': mode_aspect, 'flow': mode_flow, 'watershed': mode_watershed, 'downstream': mode_downstream, 'compare': mode_compare, 'contours': mode_contours}.get(p.get('mode'))
    if not fn:
        raise SystemExit('ERROR: неизвестный режим')
    r = fn(p)
    json.dump(r, open(p['out'], 'w', encoding='utf-8'), ensure_ascii=False)
    print('TA_OK')


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except SystemExit as e:
        print(str(e), file=sys.stderr); sys.exit(1)
    except Exception as e:
        print(f'ERROR: {e}', file=sys.stderr); sys.exit(1)
