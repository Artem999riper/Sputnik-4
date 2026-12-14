# -*- coding: utf-8 -*-
"""
ground_filter.py — «земля» вместо крон и крыш в ArcticDEM.

ArcticDEM — модель ПОВЕРХНОСТИ (по стереоснимкам): в лесу и высоком кустарнике высоты — верхушки
деревьев, в застройке — крыши. В тундре поверхность и есть земля. Здесь поверхность чистится только там,
где лес или постройки:

  1. маска «где чистить»: полигоны OSM (лес, кустарник, здания, жилая/промзона) + «щётка» по самому
     рельефу (много ячеек заметно выше морфологического открытия — кроны, крыши) + области, добавленные
     вручную; минус области «не чистить»;
  2. фильтр земли (постепенное морфологическое открытие, PMF): окна 6 → 12 → 24 → 40 м; ячейка — не
     земля, если выше открытия больше порога (0,3 м + 0,15·окно, т.е. допускается уклон ~ 8°);
     на ровном склоне открытие точное, поэтому склоны и бровки почти не трогаются;
  3. внутри маски «не земля» убирается, пустоты заполняются по оставшимся точкам земли (просветы, опушки,
     улицы) — gdal.FillNodata + сглаживание; результат не выше исходной поверхности;
  4. исходные пустоты рельефа (вода и т.п.) остаются пустыми.

Только numpy + GDAL (scipy не нужен). Большие растры — блоками с перекрытием.
Запуск: python ground_filter.py params.json → JSON со статистикой в stdout (последняя строка).
params: src, dst, mask_geojson? (файл GeoJSON: полигоны OSM — свойство kind), areas_add?, areas_skip?
        (геометрии GeoJSON в WGS-84), auto (по умолчанию да), mask_out? (GeoJSON полигонов убранного).
"""
import sys, json, math
from osgeo import gdal, ogr, osr
import numpy as np

gdal.UseExceptions()

WINDOWS_M = (6.0, 12.0, 24.0, 40.0)   # окна открытия: кусты → кроны → группы деревьев → здания
DH0, SLOPE, DH_MAX = 0.3, 0.15, 3.0   # порог «не земля» = DH0 + SLOPE·окно, не больше DH_MAX
BLD_WINDOWS_M = (80.0, 160.0)         # крупные строения (цеха, резервуары, склады) — больше окна 40 м
BLD_DH, BLD_WALL, BLD_WALLFRAC = 2.0, 0.3, 0.5   # выше открытия на 2 м; рядом с краем — уклон ≥ 0,3 (~17°: ArcticDEM размывает стены) на ≥ половине края
BLD_HMIN, BLD_FLAT, BLD_ELONG = 3.0, 0.25, 6.0   # выше окружения ≥ 3 м (насыпи ниже), плоский верх ≥ 25 % площади, не вытянуто (длина/ширина ≤ 6)
HIGH, DENS_R, DENS = 2.0, 15.0, 0.30  # «щётка»: доля ячеек выше открытия на HIGH м в радиусе DENS_R м
BUF = {'forest': 10.0, 'scrub': 6.0, 'building': 5.0, 'urban': 0.0}
CANOPY_STEP = 2.5                     # м: контур леса по снимку срезается, если кроны у края выше земли снаружи
GAP_MIN, GAP_K, GAP_DENS = 1.0, 0.5, 0.01   # отметка земли в лесу: ниже крон рядом (±10 м) на max(1 м, ½ высоты леса); доверие — от 1 % таких ячеек
GAP_DH = 7.0                          # просвет в уверенном лесу: ниже крон вокруг (±10 м) больше чем на 7 м
FILL_M = 1000.0                       # дальше от земли пустоту не заполняем (оставляем как есть)
# сила поиска строений (ползунок в мастере выгрузки, 0…100, по умолчанию 50 — как задано выше): K — множитель
# порогов _buildings: 0 → ×2 (только явные цеха), 100 → ×0,5 (ниже, мельче, положе стены); лес (окна 6–40 м,
# «щётка») ползунок не меняет; насыпи и пологие холмы не трогаются при любой силе (тест ground_bld.py);
# с силы > 80 ищутся и строения мельче 300 м² (окно 40 м) — одиночные дома без OSM (и бугры с крутыми краями)
S = {'s': 50.0, 'k': 1.0}
def _set_strength(v):
    try: v = float(v)
    except (TypeError, ValueError): v = 50.0
    if not math.isfinite(v): v = 50.0
    v = min(100.0, max(0.0, v)); S['s'] = v; S['k'] = 2.0 ** ((50.0 - v) / 50.0)


def _shift_ext(a, k, axis, fill):
    """a, сдвинутый на k ячеек по оси (k>0 — вперёд), пустые края = fill."""
    out = np.empty_like(a); out[...] = fill
    if axis == 0:
        if k > 0: out[k:] = a[:-k]
        else: out[:k] = a[-k:]
    else:
        if k > 0: out[:, k:] = a[:, :-k]
        else: out[:, :k] = a[:, -k:]
    return out


def _filt1(a, r, axis, op, fill):
    """скользящий min/max по оси в окне [i-r, i+r]: удвоение окна, O(log r) операций."""
    if r <= 0:
        return a
    n = a.shape[axis]
    pw = [(0, 0), (0, 0)]; pw[axis] = (r, r)
    P = np.pad(a, pw, constant_values=fill)  # P[j] = a[j-r]: окно [i-r, i+r] = P[i … i+2r]
    W, m, w = 2 * r + 1, P, 1
    while w * 2 <= W:                       # m[j] = op по P[j … j+w-1]
        m = op(m, _shift_ext(m, -w, axis, fill)); w *= 2
    R = op(m, _shift_ext(m, -(W - w), axis, fill))   # два перекрывающихся окна дают P[j … j+W-1]
    return R[:n] if axis == 0 else R[:, :n]


def _erode(a, rx, ry):
    return _filt1(_filt1(a, rx, 1, np.fmin, np.inf), ry, 0, np.fmin, np.inf)


def _dilate(a, rx, ry):
    return _filt1(_filt1(a, rx, 1, np.fmax, -np.inf), ry, 0, np.fmax, -np.inf)


def _open(a, rx, ry):
    e = _erode(a, rx, ry)
    e[~np.isfinite(e)] = np.nan
    d = _dilate(np.where(np.isnan(e), -np.inf, e), rx, ry)
    d[~np.isfinite(d)] = np.nan
    return d


def _box_mean(b, rx, ry):
    """доля True в окне (2rx+1)×(2ry+1) — по интегральному изображению."""
    a = b.astype(np.float64)
    c = np.pad(a, ((ry + 1, ry), (rx + 1, rx))).cumsum(0).cumsum(1)
    s = c[2 * ry + 1:, 2 * rx + 1:] - c[:-2 * ry - 1, 2 * rx + 1:] - c[2 * ry + 1:, :-2 * rx - 1] + c[:-2 * ry - 1, :-2 * rx - 1]
    return s / ((2 * rx + 1) * (2 * ry + 1))


def _dil_bool(b, rx, ry):
    if rx <= 0 and ry <= 0:
        return b
    return _box_mean(b, max(rx, 0), max(ry, 0)) > 0


def classify(Z, dx, dy, mask_ext, skip, auto=True, conf=None, prog=None):
    """Z (float, NaN — пусто) → (removed bool, mask bool). mask_ext — заданная маска (OSM/вручную)."""
    valid = np.isfinite(Z)
    surf = np.where(valid, Z, np.nan)
    nonground = np.zeros(Z.shape, bool)
    prev = 0.0
    O = surf
    for iw, w in enumerate(WINDOWS_M):
        if prog: prog(0.5 * iw / len(WINDOWS_M), f'кроны и крыши: окно {int(w)} м')
        rx, ry = max(1, int(round(w / 2 / dx))), max(1, int(round(w / 2 / dy)))
        O = _open(surf, rx, ry)
        dh = min(DH_MAX, DH0 + SLOPE * w)
        with np.errstate(invalid='ignore'):
            nonground |= valid & np.isfinite(O) & (surf - O > dh)
        surf = np.where(np.isfinite(O), O, surf)   # следующее окно — по уже срезанной поверхности
        prev = w
    mask = mask_ext.copy()
    if auto:
        # крупные строения: объекты выше открытия большим окном, у которых край — отвесные стены
        # (у холма, бровки, насыпи дороги склон пологий — не трогаем); убираются целиком
        if prog: prog(0.55, 'крупные строения (стены)')
        bld = _buildings(Z, valid, dx, dy)
        if prog: prog(0.9, '«щётка» крон')
        if bld is not None and bld.any():
            # и «юбка» вокруг: ArcticDEM размывает стены на несколько метров — кайма 4 м тоже срезается
            nonground |= _dil_bool(bld, max(1, int(round(4 / dx))), max(1, int(round(4 / dy)))) & valid
            mask |= _dil_bool(bld, max(1, int(round(3 / dx))), max(1, int(round(3 / dy))))
        with np.errstate(invalid='ignore'):
            high = valid & np.isfinite(O) & (Z - O > HIGH)
        rx, ry = max(1, int(round(DENS_R / dx))), max(1, int(round(DENS_R / dy)))
        brush = _box_mean(high, rx, ry) > DENS
        mask |= _dil_bool(brush, max(1, int(round(6 / dx))), max(1, int(round(6 / dy))))
    # уверенный лес (контуры по подложке) обрабатывается в run(): из поверхности вычитается высота леса,
    # измеренная у опушки (_conf_with_canopy), — без «срезать всё и достроить по краям»
    mask &= ~skip
    return nonground & mask & valid, mask


def _label(m):
    """связные области (8-соседство) маски → массив номеров (0 — фон), без scipy: объединение множеств."""
    H, W = m.shape
    idx = np.flatnonzero(m.ravel())
    if not idx.size: return np.zeros(m.shape, np.int32), 0
    parent = {int(i): int(i) for i in idx}
    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    mr = m.ravel()
    for i in idx:
        i = int(i); y, x = divmod(i, W)
        for dy_, dx_ in ((-1, -1), (-1, 0), (-1, 1), (0, -1)):
            yy, xx = y + dy_, x + dx_
            if 0 <= yy < H and 0 <= xx < W:
                j = yy * W + xx
                if mr[j]:
                    a, b = find(i), find(j)
                    if a != b: parent[a] = b
    lab = np.zeros(H * W, np.int32); roots = {}
    for i in idx:
        r = find(int(i)); lab[i] = roots.setdefault(r, len(roots) + 1)
    return lab.reshape(m.shape), len(roots)


def _buildings(Z, valid, dx, dy):
    """крупные строения: выше открытия окном 80/160 м на BLD_DH и с отвесными стенами по краю."""
    zf = np.where(valid, Z, np.nan)
    if not valid.any(): return None
    fill = np.where(valid, Z, np.nanmedian(zf))
    # Kf — для высоты и крутизны: до силы 80 не ниже 2 м и ~12° (природные бугры целы); выше 80 — без защиты:
    # размытый ArcticDEM одиночный дом — гладкий бугор 2 м с уклоном 0,2, от природного не отличить
    K = S['k']; Kf = K if S['s'] > 80 else max(0.7, K)
    gy, gx = np.gradient(fill, dy, dx); steep = np.hypot(gx, gy) >= BLD_WALL * Kf
    # крутизну ищем в пределах ~6 м от края кандидата: у размытой стены самый крутой участок — выше по склону
    r6x, r6y = max(1, int(round(6 / dx))), max(1, int(round(6 / dy)))
    steep1 = _dil_bool(steep, r6x, r6y)
    # перепад поперёк края в окне ±6 м: у здания (даже размытого) — метры, у гребня/холма — плавно
    rel6 = _dilate(np.where(valid, fill, -np.inf), r6x, r6y) - _erode(np.where(valid, fill, np.inf), r6x, r6y)
    out = np.zeros(Z.shape, bool)
    amin = 300.0 * K * K   # м²: 300 при обычной силе, 75 — при самой сильной
    for w in ((40.0,) if S['s'] > 80 else ()) + BLD_WINDOWS_M:   # мелкие строения — только «очень сильно»
        rx, ry = max(1, int(round(w / 2 / dx))), max(1, int(round(w / 2 / dy)))
        O = _open(zf, rx, ry)
        with np.errstate(invalid='ignore'):
            cand = valid & np.isfinite(O) & (zf - O > BLD_DH * K) & ~out
        if cand.sum() < 10: continue
        if cand.sum() > 3_000_000: continue   # слишком много — это не строения, а рельеф
        lab, n = _label(cand)
        if not n: continue
        ero = _box_mean(cand, 1, 1) > 0.999
        edge = cand & ~ero
        cnt = np.bincount(lab.ravel(), minlength=n + 1)
        ecnt = np.bincount(lab[edge], minlength=n + 1)
        scnt = np.bincount(lab[edge & steep1], minlength=n + 1)
        ok = (cnt * dx * dy >= amin) & (ecnt > 0) & (scnt >= min(0.9, BLD_WALLFRAC * K) * np.maximum(ecnt, 1))   # от 300 м²: мельче — дело окон до 40 м
        ok[0] = False
        # по каждому кандидату: высота над окружением, плоский верх (крыша, а не купол), не вытянутость (не насыпь)
        hrel = np.where(cand, zf - O, 0)
        flat = lab.ravel()
        for k in np.flatnonzero(ok):
            ii = np.flatnonzero(flat == k)
            hk = hrel.ravel()[ii]
            if hk.max() < BLD_HMIN * Kf: ok[k] = False; continue
            # высота над землёй прямо вокруг (кольцо 4–10 м от края), а не над сглаженной большим окном:
            # бугор на гребне «выше открытия» за счёт выпуклости гребня, а над соседней землёй — всего метр-два
            yy0, xx0 = np.divmod(ii, lab.shape[1]); m4, m10 = max(1, int(round(4 / dx))), max(2, int(round(10 / dx)))
            a0, a1, b0, b1 = max(0, yy0.min() - m10 - 1), min(lab.shape[0], yy0.max() + m10 + 2), max(0, xx0.min() - m10 - 1), min(lab.shape[1], xx0.max() + m10 + 2)
            mk = lab[a0:a1, b0:b1] == k
            ring = _dil_bool(mk, m10, m10) & ~_dil_bool(mk, m4, m4) & valid[a0:a1, b0:b1]
            zk0 = zf.ravel()[ii]
            if not ring.any() or np.percentile(zk0, 95) - np.median(zf[a0:a1, b0:b1][ring]) < BLD_HMIN * Kf: ok[k] = False; continue
            ek = edge.ravel()[ii]
            if not ek.any() or np.median(rel6.ravel()[ii][ek]) < max(2.5, 0.4 * hk.max()) * Kf: ok[k] = False; continue
            zk = zf.ravel()[ii]; top = np.percentile(zk, 95)
            if (zk >= top - 1.0).mean() < min(0.9, BLD_FLAT * K): ok[k] = False; continue
            yy, xx = np.divmod(ii, lab.shape[1]); cov = np.cov(np.vstack([xx * dx, yy * dy])) if ii.size > 2 else np.eye(2)
            ev = np.linalg.eigvalsh(cov)
            if ev[0] <= 0 or math.sqrt(ev[1] / ev[0]) > BLD_ELONG / K: ok[k] = False
        out |= ok[lab]
    return out


def _geom_list(fc_or_list):
    if not fc_or_list:
        return []
    if isinstance(fc_or_list, dict):
        fc_or_list = fc_or_list.get('features', [fc_or_list]) if fc_or_list.get('type') == 'FeatureCollection' else [fc_or_list]
    out = []
    for f in fc_or_list:
        g = f.get('geometry') if isinstance(f, dict) and f.get('type') == 'Feature' else f
        if g and g.get('type') in ('Polygon', 'MultiPolygon'):
            out.append((g, (f.get('properties') or {}) if isinstance(f, dict) and f.get('type') == 'Feature' else {}))
    return out


def _rasterize(ds, geoms, srs_wgs, buf_m_by_kind=None, dx=1.0):
    """полигоны WGS-84 → маска uint8 на сетке ds (с буфером по виду)."""
    rows, cols = ds.RasterYSize, ds.RasterXSize
    out = np.zeros((rows, cols), bool)
    if not geoms:
        return out
    by = {}
    for g, pr in geoms:
        by.setdefault(pr.get('kind', ''), []).append(g)
    for kind, gs in by.items():
        mem = gdal.GetDriverByName('MEM').Create('', cols, rows, 1, gdal.GDT_Byte)
        mem.SetGeoTransform(ds.GetGeoTransform()); mem.SetProjection(ds.GetProjection())
        drv = ogr.GetDriverByName('Memory'); src = drv.CreateDataSource('m'); lyr = src.CreateLayer('p', srs_wgs, ogr.wkbUnknown)
        for g in gs:
            f = ogr.Feature(lyr.GetLayerDefn()); f.SetGeometry(ogr.CreateGeometryFromJson(json.dumps(g))); lyr.CreateFeature(f)
        gdal.RasterizeLayer(mem, [1], lyr, burn_values=[1], options=['ALL_TOUCHED=TRUE'])
        m = mem.GetRasterBand(1).ReadAsArray().astype(bool)
        b = (buf_m_by_kind or {}).get(kind, 0)
        if b > 0:
            m = _dil_bool(m, int(round(b / dx[0])), int(round(b / dx[1])))
        out |= m
    return out


def _conf_with_canopy(src, band, nd, cfs, srs_wgs, dx, dy, step_min=None):
    """Контуры леса по подложке → поле ВЫСОТЫ ЛЕСА H (м) внутри контуров. Высота меряется у опушки на каждом
    участке отдельно: средняя высота поверхности в полосе 0–10 м внутри против полосы 5–15 м снаружи (окрестность
    ~25 м), затем плавно разносится вглубь контура (FillNodata + сглаживание). Из поверхности вычитается H там,
    где H ≥ порога: кроны 15 м → срез 15 м, рельеф под лесом сохраняет форму; гребень или бугры под ложным
    «лесом» не страдают — у края ступеньки нет. Порог сравнивается с местной высотой — меняется плавно."""
    rows, cols = src.RasterYSize, src.RasterXSize
    mem = gdal.GetDriverByName('MEM').Create('', cols, rows, 1, gdal.GDT_UInt16)
    mem.SetGeoTransform(src.GetGeoTransform()); mem.SetProjection(src.GetProjection())
    ds = ogr.GetDriverByName('Memory').CreateDataSource('m'); lyr = ds.CreateLayer('p', srs_wgs, ogr.wkbUnknown)
    lyr.CreateField(ogr.FieldDefn('id', ogr.OFTInteger))
    for i, (g, _) in enumerate(cfs):
        f = ogr.Feature(lyr.GetLayerDefn()); f.SetField('id', i + 1); f.SetGeometry(ogr.CreateGeometryFromJson(json.dumps(g))); lyr.CreateFeature(f)
    gdal.RasterizeLayer(mem, [1], lyr, options=['ATTRIBUTE=id'])
    lab = mem.GetRasterBand(1).ReadAsArray()
    Hc = np.full((rows, cols), np.nan, np.float32); drop = 0; steps = []
    step_min = CANOPY_STEP if step_min is None else float(step_min)
    e10x, e10y = max(1, int(round(10 / dx))), max(1, int(round(10 / dy)))
    r5x, r5y, r15x, r15y = max(1, int(round(5 / dx))), max(1, int(round(5 / dy))), max(2, int(round(15 / dx))), max(2, int(round(15 / dy)))
    nbx, nby = max(2, int(round(25 / dx))), max(2, int(round(25 / dy)))
    for i in range(1, len(cfs) + 1):
        yy, xx = np.nonzero(lab == i)
        if not yy.size: continue
        a0, a1, b0, b1 = max(0, yy.min() - r15y - nby - 1), min(rows, yy.max() + r15y + nby + 2), max(0, xx.min() - r15x - nbx - 1), min(cols, xx.max() + r15x + nbx + 2)
        L = lab[a0:a1, b0:b1]; m = L == i
        Z = band.ReadAsArray(int(b0), int(a0), int(b1 - b0), int(a1 - a0)).astype(np.float64)
        ok = (Z > -9990) & np.isfinite(Z) & ((~np.isclose(Z, nd)) if nd is not None else True)
        inner = m & ~(_box_mean(m, e10x, e10y) > 0.999) & ok
        ring = _dil_bool(m, r15x, r15y) & ~_dil_bool(m, r5x, r5y) & (L == 0) & ok
        zz = np.where(ok, Z, 0)
        si, ni = _box_mean(np.where(inner, zz, 0), nbx, nby), _box_mean(inner, nbx, nby)
        so, no = _box_mean(np.where(ring, zz, 0), nbx, nby), _box_mean(ring, nbx, nby)
        with np.errstate(invalid='ignore', divide='ignore'):
            stp = si / ni - so / no
        seed = inner & (ni > 0) & (no > 0) & np.isfinite(stp)
        if seed.sum() < 10: drop += 1; continue
        steps.append(float(np.median(stp[seed])))
        if float(np.median(stp[seed])) < step_min: drop += 1
        # разнести высоту от опушки вглубь контура
        hm = gdal.GetDriverByName('MEM').Create('', int(b1 - b0), int(a1 - a0), 1, gdal.GDT_Float32)
        hb = hm.GetRasterBand(1); hb.SetNoDataValue(-9999)
        hb.WriteArray(np.where(seed, np.maximum(stp, 0), -9999).astype(np.float32))
        gdal.FillNodata(hb, None, max(int(a1 - a0), int(b1 - b0)), 3)
        H = hb.ReadAsArray().astype(np.float64)
        H = np.where(H > -9990, H, np.nan)
        cur = Hc[a0:a1, b0:b1]
        Hc[a0:a1, b0:b1] = np.where(m & np.isfinite(H), H, cur)
    return (Hc if np.isfinite(Hc).any() else None), drop, int((lab > 0).sum()), (round(float(np.median(steps)), 2) if steps else None), step_min


def _prog(pct, text):
    """ход расчёта для сервера (ground.js читает stderr): PROGRESS <0–100> <текст>"""
    print(f'PROGRESS {int(pct)} {text}', file=sys.stderr, flush=True)


def _cell_m(ds):
    gt = ds.GetGeoTransform()
    srs = osr.SpatialReference(wkt=ds.GetProjection()) if ds.GetProjection() else None
    if srs is None or srs.IsGeographic():
        lat = gt[3] + gt[5] * ds.RasterYSize / 2
        return abs(gt[1]) * 111320 * math.cos(math.radians(lat)), abs(gt[5]) * 110540
    return abs(gt[1]), abs(gt[5])


def run(p):
    _set_strength(p.get('strength'))
    src = gdal.Open(p['src'])
    band = src.GetRasterBand(1)
    nd = band.GetNoDataValue()
    rows, cols = src.RasterYSize, src.RasterXSize
    dx, dy = _cell_m(src)
    srs_wgs = osr.SpatialReference(); srs_wgs.ImportFromEPSG(4326)
    try: srs_wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    except Exception: pass
    osm = []
    if p.get('mask_geojson'):
        try: osm = _geom_list(json.load(open(p['mask_geojson'], encoding='utf-8')))
        except Exception: osm = []
    add = [(g, {'kind': 'add'}) for g, _ in _geom_list(p.get('areas_add'))]
    skp = [(g, {'kind': 'skip'}) for g, _ in _geom_list(p.get('areas_skip'))]
    mask_ext = _rasterize(src, osm + add, srs_wgs, BUF, (dx, dy))
    skip = _rasterize(src, skp, srs_wgs, None, (dx, dy))
    cfs = [(g, {'kind': 'conf'}) for g, _ in _geom_list(p.get('areas_conf'))]
    conf, conf_drop, conf_px, conf_step, step_used = _conf_with_canopy(src, band, nd, cfs, srs_wgs, dx, dy, p.get('canopy_step')) if cfs else (None, 0, 0, None, None)
    if conf is not None:   # и кайма 10 м вокруг — обычным фильтром (кроны за край контура)
        mask_ext |= _dil_bool(np.isfinite(conf), int(round(10 / dx)), int(round(10 / dy)))

    drv = gdal.GetDriverByName('GTiff')
    dst = drv.Create(p['dst'], cols, rows, 1, gdal.GDT_Float32, ['COMPRESS=LZW', 'BIGTIFF=IF_SAFER', 'TILED=YES'])
    dst.SetGeoTransform(src.GetGeoTransform()); dst.SetProjection(src.GetProjection())
    db = dst.GetRasterBand(1); db.SetNoDataValue(-9999)
    removed_all = np.zeros((rows, cols), bool)
    mask_all = np.zeros((rows, cols), bool)

    rmax = int(math.ceil(max(WINDOWS_M + BLD_WINDOWS_M) / 2 / min(dx, dy))) * 2 + int(math.ceil(DENS_R / min(dx, dy))) + 8
    B = 2048
    nvalid = 0
    nblk = ((rows + B - 1) // B) * ((cols + B - 1) // B); iblk = 0
    _prog(3, 'поиск крон, крыш и строений')
    for r0 in range(0, rows, B):
        for c0 in range(0, cols, B):
            iblk += 1; _prog(3 + 62 * (iblk - 1) / max(1, nblk), f'поиск крон, крыш и строений: участок {iblk} из {nblk}')
            r1, c1 = min(rows, r0 + B), min(cols, c0 + B)
            a0, b0, a1, b1 = max(0, r0 - rmax), max(0, c0 - rmax), min(rows, r1 + rmax), min(cols, c1 + rmax)
            Z = band.ReadAsArray(b0, a0, b1 - b0, a1 - a0).astype(np.float32)
            bad = (Z <= -9990) | (np.isclose(Z, nd) if nd is not None else False) | ~np.isfinite(Z)
            Z[bad] = np.nan
            rem, msk = classify(Z, dx, dy, mask_ext[a0:a1, b0:b1], skip[a0:a1, b0:b1], p.get('auto', True) is not False,
                                prog=lambda f, t: _prog(3 + 62 * ((iblk - 1) + f) / max(1, nblk), t + (f' (участок {iblk} из {nblk})' if nblk > 1 else '')))
            sl = (slice(r0 - a0, r0 - a0 + (r1 - r0)), slice(c0 - b0, c0 - b0 + (c1 - c0)))
            Zc, rc = Z[sl], rem[sl]
            removed_all[r0:r1, c0:c1] = rc; mask_all[r0:r1, c0:c1] = msk[sl]
            nvalid += int(np.isfinite(Zc).sum())
            out = np.where(np.isfinite(Zc) & ~rc, Zc, -9999).astype(np.float32)
            db.WriteArray(out, c0, r0)
    db.FlushCache()
    nrem = int(removed_all.sum())
    filled_bad = 0
    dh = []
    if nrem:
        _prog(68, 'достраиваю землю под убранным')
        gdal.FillNodata(db, None, max(10, int(FILL_M / min(dx, dy))), 0)
        _prog(80, 'сглаживание')
        db.FlushCache()
        # сглаживание заполненного (IDW даёт «звёзды»), не выше поверхности, исходные пустоты — пусто
        for r0 in range(0, rows, 512):   # полосами по 512 строк — память не растёт с шириной
            r1 = min(rows, r0 + 512); a0, a1 = max(0, r0 - 4), min(rows, r1 + 4)
            G = db.ReadAsArray(0, a0, cols, a1 - a0).astype(np.float64)
            Z = band.ReadAsArray(0, a0, cols, a1 - a0).astype(np.float64)
            bad = (Z <= -9990) | (np.isclose(Z, nd) if nd is not None else False) | ~np.isfinite(Z)
            R = removed_all[a0:a1]
            gv = np.where(G > -9990, G, np.nan)
            for _ in range(2):
                ok = np.isfinite(gv)
                s = _box_mean(np.where(ok, gv, 0), 2, 2); n = _box_mean(ok, 2, 2)
                with np.errstate(invalid='ignore', divide='ignore'):
                    sm = s / n
                gv = np.where(R & ok & (n > 0), sm, gv)
            un = R & ~np.isfinite(gv)
            gv = np.where(R & np.isfinite(gv), np.fmin(gv, Z), gv)
            gv = np.where(un, Z, gv)          # дальше FILL_M от земли — как было
            gv = np.where(bad, np.nan, gv)
            k0 = r0 - a0
            blk = gv[k0:k0 + (r1 - r0)]; zb = Z[k0:k0 + (r1 - r0)]; rb = R[k0:k0 + (r1 - r0)]
            filled_bad += int(un[k0:k0 + (r1 - r0)].sum())
            d = (zb - blk)[rb & np.isfinite(blk)]
            if d.size: dh.append(d[::max(1, d.size // 20000)])
            db.WriteArray(np.where(np.isfinite(blk), blk, -9999).astype(np.float32), 0, r0)
        db.FlushCache()
    # уверенный лес (контуры по подложке): совмещаем два способа —
    #   1) отметки, пробившие до земли (просветы, тропы, поляны): самые низкие вокруг и заметно ниже крон рядом
    #      → земля достраивается по ним (и по открытому месту вокруг контура);
    #   2) где таких отметок мало (сплошной полог) — из поверхности вычитается высота леса у опушки (H).
    #   Отметки земли остаются как есть (высота леса в просветах больше не вычитается).
    gap_n = 0; gap_share = 0.0
    if conf is not None: _prog(88, 'лес по подложке: отметки земли и высота у опушки')
    if conf is not None:
        thr = step_used if step_used is not None else CANOPY_STEP
        fin = np.isfinite(conf); yy, xx = np.nonzero(fin)
        mg = int(math.ceil(150 / min(dx, dy)))
        a0, a1, b0, b1 = max(0, yy.min() - mg), min(rows, yy.max() + mg + 1), max(0, xx.min() - mg), min(cols, xx.max() + mg + 1)
        G = db.ReadAsArray(int(b0), int(a0), int(b1 - b0), int(a1 - a0)).astype(np.float64)
        Z = band.ReadAsArray(int(b0), int(a0), int(b1 - b0), int(a1 - a0)).astype(np.float64)
        Hs = conf[a0:a1, b0:b1].astype(np.float64)
        okz = (G > -9990) & (Z > -9990) & np.isfinite(Z)
        with np.errstate(invalid='ignore'):
            cut = okz & np.isfinite(Hs) & (Hs > 0.05) & (Hs >= thr)
        if cut.any():
            r5x, r5y, r10x, r10y = max(1, int(round(5 / dx))), max(1, int(round(5 / dy))), max(1, int(round(10 / dx))), max(1, int(round(10 / dy)))
            Zi = np.where(okz, Z, np.nan)
            lo5 = _erode(np.where(okz, Z, np.inf), r5x, r5y); hi10 = _dilate(np.where(okz, Z, -np.inf), r10x, r10y)
            with np.errstate(invalid='ignore'):
                hits = cut & (Zi - lo5 < 0.3) & (hi10 - Zi >= np.maximum(GAP_MIN, GAP_K * Hs))
            gap_n = int(hits.sum()); gap_share = round(100.0 * gap_n / max(1, int(cut.sum())), 2)
            # земля по отметкам: вне контура — уже очищенная поверхность, в контуре — только отметки земли
            mem = gdal.GetDriverByName('MEM').Create('', int(b1 - b0), int(a1 - a0), 1, gdal.GDT_Float32)
            gb = mem.GetRasterBand(1); gb.SetNoDataValue(-9999)
            seed = np.where(~np.isfinite(Hs) & okz, G, np.where(hits, Z, -9999))
            gb.WriteArray(seed.astype(np.float32))
            gdal.FillNodata(gb, None, int(math.ceil(150 / min(dx, dy))), 2)
            Gg = gb.ReadAsArray().astype(np.float64); Gg = np.where(Gg > -9990, Gg, np.nan)
            # доверие к земле по отметкам: густота отметок земли в окне ~60 м (1 % ячеек — уже хорошо)
            wx, wy = max(2, int(round(30 / dx))), max(2, int(round(30 / dy)))
            w = np.clip(_box_mean(hits, wx, wy) / GAP_DENS, 0, 1)
            w = np.where(np.isfinite(Gg), w, 0)
            Gsub = Z - np.where(np.isfinite(Hs), Hs, 0)
            Gc = np.where(w > 0, w * np.nan_to_num(Gg) + (1 - w) * Gsub, Gsub)
            Gc = np.fmin(Gc, Z)
            Gc = np.where(hits, Z, Gc)                     # отметки земли — как есть
            G2 = np.where(cut, Gc, G)
            removed_all[a0:a1, b0:b1] |= cut & ~hits
            d = (Z - G2)[cut & ~hits]
            if d.size: dh.append(d[::max(1, d.size // 20000)])
            db.WriteArray(np.where(okz | (G > -9990), G2, -9999).astype(np.float32), int(b0), int(a0))
            db.FlushCache()
    dd = np.concatenate(dh) if dh else np.array([])
    nrem = int(removed_all.sum())
    st = {
        'pct': round(100.0 * nrem / max(1, nvalid), 2),
        'mask_pct': round(100.0 * int(mask_all.sum()) / max(1, rows * cols), 2),
        'area_ha': round(nrem * dx * dy / 1e4, 2),
        'dh_mean': round(float(dd.mean()), 2) if dd.size else 0,
        'dh_p90': round(float(np.percentile(dd, 90)), 2) if dd.size else 0,
        'dh_max': round(float(dd.max()), 2) if dd.size else 0,
        'osm': len(osm), 'add': len(add), 'skip': len(skp), 'conf': len(cfs), 'conf_nocanopy': conf_drop, 'conf_ha': round(conf_px * dx * dy / 1e4, 2), 'gap_pts': gap_n, 'gap_pct': gap_share, 'conf_step': conf_step, 'canopy_min': step_used,
        'unfilled_pct': round(100.0 * filled_bad / max(1, nrem), 2) if nrem else 0,
        'res': round((dx + dy) / 2, 2), 'strength': S['s'],
    }
    if p.get('mask_tif'):   # маска убранного — для сравнения со съёмкой по классам
        mt = drv.Create(p['mask_tif'], cols, rows, 1, gdal.GDT_Byte, ['COMPRESS=LZW'])
        mt.SetGeoTransform(src.GetGeoTransform()); mt.SetProjection(src.GetProjection())
        mt.GetRasterBand(1).WriteArray(removed_all.astype(np.uint8)); mt = None
    _prog(95, 'контуры убранного')
    if p.get('mask_out'):
        _polygonize(removed_all, src, dx, dy, p['mask_out'])
    dst = None
    return st


def _polygonize(rem, src, dx, dy, out):
    """контуры убранного — на сетке ~10 м, без мелочи (< 300 м²), в WGS-84."""
    k = max(1, int(round(10 / max(dx, dy))))
    rows, cols = rem.shape
    R, C = (rows + k - 1) // k, (cols + k - 1) // k
    pad = np.zeros((R * k, C * k), np.float32); pad[:rows, :cols] = rem
    coarse = (pad.reshape(R, k, C, k).mean(axis=(1, 3)) > 0.35).astype(np.uint8)
    gt = src.GetGeoTransform()
    mem = gdal.GetDriverByName('MEM').Create('', C, R, 1, gdal.GDT_Byte)
    mem.SetGeoTransform((gt[0], gt[1] * k, 0, gt[3], 0, gt[5] * k)); mem.SetProjection(src.GetProjection())
    mb = mem.GetRasterBand(1); mb.WriteArray(coarse)
    drv = ogr.GetDriverByName('Memory'); ds = drv.CreateDataSource('m')
    srs = osr.SpatialReference(wkt=src.GetProjection())
    lyr = ds.CreateLayer('p', srs, ogr.wkbPolygon); lyr.CreateField(ogr.FieldDefn('v', ogr.OFTInteger))
    gdal.Polygonize(mb, mb, lyr, 0, [])
    wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326)
    try:
        wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    except Exception: pass
    tr = osr.CoordinateTransformation(srs, wgs) if not srs.IsSame(wgs) else None
    feats = []
    cell = dx * dy * k * k
    for f in lyr:
        if f.GetField('v') != 1: continue
        g = f.GetGeometryRef().Clone()
        if g.GetArea() / (abs(gt[1] * gt[5]) * k * k) * cell < 300: continue
        g = g.SimplifyPreserveTopology(abs(gt[1]) * k * 0.5)
        if tr: g.Transform(tr)
        feats.append({'type': 'Feature', 'properties': {}, 'geometry': json.loads(g.ExportToJson())})
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(out, 'w', encoding='utf-8'))


if __name__ == '__main__':
    try:
        p = json.load(open(sys.argv[1], encoding='utf-8'))
        print(json.dumps(run(p)))
    except SystemExit as e:
        print(str(e), file=sys.stderr); sys.exit(1)
    except Exception as e:
        import traceback; traceback.print_exc()
        print(f'ERROR: {e}', file=sys.stderr); sys.exit(1)
