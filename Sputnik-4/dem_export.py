# ═══════════════════════════════════════════════════════════
# dem_export.py — генерация DXF R12 из ArcticDEM
# Запускается из OSGeo4W Python: python dem_export.py <params.json>
# Выходной DXF R12 — максимальная совместимость AutoCAD/Robur
#
# ИСПРАВЛЕНИЕ: имена слоёв только Latin (AutoCAD R12 не читает UTF-8),
#              файл записывается в cp1252 (Windows ANSI),
#              окончания строк CRLF, после EOF — перевод строки.
# ═══════════════════════════════════════════════════════════

import sys, os, json, math, random
from osgeo import gdal, ogr, osr
import numpy as np

# ── Имена слоёв (только ASCII — R12 не поддерживает UTF-8) ─
LAYER_CONTOURS = 'GORIZONTALI'   # горизонтали
LAYER_LABELS   = 'PODPISI'       # подписи высот
LAYER_POINTS   = 'TOCHKI_VYSOT'  # точки сетки высот
BLOCK_POINT    = 'OTMETKA'
LAYER_TIN      = 'POVERHNOST_TIN'  # поверхность треугольниками (3DFACE), цвет — по высоте

# палитра «низ → верх»: синий, голубой, зелёный, жёлтый, оранжевый, коричневый
TIN_STOPS = [(0.0, (37, 99, 235)), (0.2, (6, 182, 212)), (0.4, (34, 197, 94)), (0.6, (250, 204, 21)), (0.8, (234, 88, 12)), (1.0, (120, 53, 15))]


def _aci_table():
    """приближённые RGB цветов AutoCAD (ACI 1–255): 1–9 базовые, 10–249 — оттенки по 15° с градациями."""
    t = {1: (255, 0, 0), 2: (255, 255, 0), 3: (0, 255, 0), 4: (0, 255, 255), 5: (0, 0, 255), 6: (255, 0, 255), 7: (255, 255, 255), 8: (128, 128, 128), 9: (192, 192, 192)}
    import colorsys
    vals = [1.0, 1.0, 0.65, 0.65, 0.5, 0.5, 0.3, 0.3, 0.15, 0.15]
    for i in range(10, 250):
        h, sub = (i - 10) // 10, (i - 10) % 10
        r, g, b = colorsys.hsv_to_rgb(h * 15 / 360.0, 1.0 if sub % 2 == 0 else 0.5, vals[sub])
        t[i] = (int(r * 255), int(g * 255), int(b * 255))
    for i, v in zip(range(250, 256), (51, 91, 132, 173, 214, 255)): t[i] = (v, v, v)
    return t


def tin_color(t, aci):
    """t ∈ [0,1] → ближайший цвет ACI по палитре TIN_STOPS."""
    t = min(1.0, max(0.0, t))
    for k in range(1, len(TIN_STOPS)):
        if t <= TIN_STOPS[k][0]:
            (t0, c0), (t1, c1) = TIN_STOPS[k - 1], TIN_STOPS[k]
            u = (t - t0) / (t1 - t0); rgb = tuple(c0[i] + (c1[i] - c0[i]) * u for i in range(3)); break
    return min(aci, key=lambda i: sum((aci[i][j] - rgb[j]) ** 2 for j in range(3)) if i >= 10 else 1e9)       # блок отметки высоты: точка + атрибут H

def run(params_file):
    with open(params_file, 'r', encoding='utf-8') as f:
        p = json.load(f)

    contours_gpkg = p['contours_gpkg']   # горизонтали
    reproj_tif    = p['reproj_tif']       # перепроецированный растр
    output_dxf    = p['output_dxf']       # выходной DXF
    interval      = float(p.get('interval', 2)) or 2.0
    if interval < 0.01: interval = 0.01
    grid_step_m   = float(p.get('grid_step_m', 20))  # шаг в метрах
    # Подписываем каждую 2-ю горизонталь; при сечении меньше 1 м — каждую 5-ю
    # (утолщённую, как в топографии), иначе подписи сливаются
    label_every   = 5 if interval < 1 - 1e-9 else 2
    label_step    = interval * label_every
    # Подпись высоты: столько знаков после запятой, сколько в шаге (2 → «120», 0.5 → «120.5», 0.25 → «120.25»)
    _dec = 0
    while _dec < 3 and abs(interval * 10 ** _dec - round(interval * 10 ** _dec)) > 1e-6:
        _dec += 1
    def _fmt_elev(v):
        return f"{round(v / interval) * interval:.{_dec}f}"
    text_height   = float(p.get('text_height', 5))
    # Разброс положения точек в плане (имитация ручного полевого съёма)
    # jitter_min_m — минимальное смещение (мёртвая зона: точки не ближе этого к узлу сетки)
    # jitter_max_m — максимальное смещение (точки не дальше этого от узла сетки)
    # Если оба = 0 → строгая сетка
    jitter_min_m  = float(p.get('jitter_min_m', 0))
    jitter_max_m  = float(p.get('jitter_max_m', 0))

    print(f"[PY] contours: {contours_gpkg}")
    print(f"[PY] raster:   {reproj_tif}")
    print(f"[PY] output:   {output_dxf}")
    print(f"[PY] interval={interval}m, grid={grid_step_m}m, label_step={label_step}m, jitter={jitter_min_m}..{jitter_max_m}m")
    print(f"[PY] Layers: {LAYER_CONTOURS}, {LAYER_LABELS}, {LAYER_POINTS}")

    # ── DXF R12 writer ────────────────────────────────────
    # Используем список строк и записываем через CRLF
    lines = []

    def g(code, val):
        # Группа: код (выравнен вправо до 3 символов) + значение
        lines.append(f"{str(code).rjust(3)}")
        lines.append(str(val))

    # HEADER
    g(0,'SECTION'); g(2,'HEADER')
    g(9,'$ACADVER'); g(1,'AC1009')       # R12 — максимальная совместимость
    g(9,'$INSUNITS'); g(70,6)             # метры
    g(9,'$TEXTSIZE'); g(40,text_height)
    g(0,'ENDSEC')

    # TABLES
    g(0,'SECTION'); g(2,'TABLES')

    g(0,'TABLE'); g(2,'LTYPE'); g(70,1)
    g(0,'LTYPE'); g(2,'CONTINUOUS'); g(70,64)
    g(3,'Solid line'); g(72,65); g(73,0); g(40,0.0)
    g(0,'ENDTAB')

    g(0,'TABLE'); g(2,'LAYER'); g(70,3)
    tin = p.get('tin') or {}
    for name, color in [(LAYER_CONTOURS,5),(LAYER_LABELS,2),(LAYER_POINTS,3)] + ([(LAYER_TIN, 8)] if tin.get('on') else []):
        g(0,'LAYER'); g(2,name); g(70,0); g(62,color); g(6,'CONTINUOUS')
    g(0,'ENDTAB')

    g(0,'TABLE'); g(2,'STYLE'); g(70,1)
    g(0,'STYLE'); g(2,'STANDARD'); g(70,0); g(40,0); g(41,1.0)
    g(50,0); g(71,0); g(42,text_height); g(3,'txt'); g(4,'')
    g(0,'ENDTAB')

    g(0,'ENDSEC')

    # BLOCKS: отметка высоты — блок OTMETKA (точка + атрибут H). Точка и подпись высоты
    # в CAD — один объект; значение высоты — в атрибуте H (видно в «Свойствах», извлекается
    # в таблицу), Z вставки — сама высота.
    th_pt  = text_height * 0.45
    off_pt = text_height * 0.4
    g(0,'SECTION'); g(2,'BLOCKS')
    for bn in ('*MODEL_SPACE', '*PAPER_SPACE'):
        g(0,'BLOCK'); g(8,'0'); g(2,bn); g(70,0); g(10,'0.0'); g(20,'0.0'); g(30,'0.0'); g(3,bn)
        g(0,'ENDBLK'); g(8,'0')
    g(0,'BLOCK'); g(8,LAYER_POINTS); g(2,BLOCK_POINT); g(70,2); g(10,'0.0'); g(20,'0.0'); g(30,'0.0'); g(3,BLOCK_POINT)
    g(0,'POINT'); g(8,LAYER_POINTS); g(10,'0.0'); g(20,'0.0'); g(30,'0.0')
    g(0,'ATTDEF'); g(8,LAYER_POINTS)
    g(10,f"{off_pt:.3f}"); g(20,f"{off_pt:.3f}"); g(30,'0.0'); g(40,f"{th_pt:.3f}")
    g(1,''); g(3,'H'); g(2,'H'); g(70,0)
    g(0,'ENDBLK'); g(8,LAYER_POINTS)
    g(0,'ENDSEC')

    # ENTITIES
    g(0,'SECTION'); g(2,'ENTITIES')

    # ── Горизонтали ────────────────────────────────────────
    ds_contours = ogr.Open(contours_gpkg)
    if ds_contours is None:
        raise RuntimeError(f"Не удалось открыть {contours_gpkg}")

    lyr = ds_contours.GetLayer(0)
    feat_count = lyr.GetFeatureCount()
    print(f"[PY] Contour features: {feat_count}")

    label_count = 0
    for feat in lyr:
        elev = feat.GetField('elevation')
        if elev is None:
            continue
        elev = float(elev)
        geom = feat.GetGeometryRef()
        if geom is None:
            continue

        # Поддержка LineString и MultiLineString
        gt = geom.GetGeometryType()
        if gt in (ogr.wkbLineString, ogr.wkbLineString25D,
                  ogr.wkbLineStringM, ogr.wkbLineStringZM):
            sub_geoms = [geom]
        elif gt in (ogr.wkbMultiLineString, ogr.wkbMultiLineString25D):
            sub_geoms = [geom.GetGeometryRef(i) for i in range(geom.GetGeometryCount())]
        else:
            continue

        for sg in sub_geoms:
            n = sg.GetPointCount()
            if n < 2:
                continue
            pts = [(sg.GetX(i), sg.GetY(i), sg.GetZ(i) if sg.Is3D() else elev)
                   for i in range(n)]

            # LINE сегменты
            for i in range(n - 1):
                x1,y1,z1 = pts[i]
                x2,y2,z2 = pts[i+1]
                g(0,'LINE')
                g(8,LAYER_CONTOURS); g(62,5)
                g(10,f"{x1:.3f}"); g(20,f"{y1:.3f}"); g(30,f"{z1:.3f}")
                g(11,f"{x2:.3f}"); g(21,f"{y2:.3f}"); g(31,f"{z2:.3f}")

            # Подпись каждой второй горизонтали. Номер горизонтали считаем от шага
            # (а не от целых метров) — иначе при шаге < 1 м (0.1, 0.25…) деление на ноль.
            k = int(round(elev / interval))
            if k % label_every == 0:
                mid = pts[len(pts)//2]
                p1  = pts[max(0, len(pts)//2 - 1)]
                p2  = pts[min(len(pts)-1, len(pts)//2 + 1)]
                ang = math.degrees(math.atan2(p2[1]-p1[1], p2[0]-p1[0]))
                mx, my, mz = mid
                g(0,'TEXT')
                g(8,LAYER_LABELS); g(62,2)
                g(10,f"{mx:.3f}"); g(20,f"{my:.3f}"); g(30,f"{mz:.3f}")
                g(40,f"{text_height:.3f}")
                g(1,_fmt_elev(elev))
                g(50,f"{ang:.1f}")
                g(72,1)   # центрирование
                g(11,f"{mx:.3f}"); g(21,f"{my:.3f}"); g(31,f"{mz:.3f}")
                label_count += 1

    ds_contours = None
    print(f"[PY] Labels written: {label_count}")

    # ── Точки сетки высот ─────────────────────────────────
    point_count = 0
    if grid_step_m > 0:
        ds_raster = gdal.Open(reproj_tif)
        if ds_raster:
            band = ds_raster.GetRasterBand(1)
            gt_r = ds_raster.GetGeoTransform()
            nodata = band.GetNoDataValue()
            pix_w = abs(gt_r[1])   # размер пикселя X в единицах СК
            pix_h = abs(gt_r[5])   # размер пикселя Y

            xsize = ds_raster.RasterXSize
            ysize = ds_raster.RasterYSize

            # Определяем единицы СК: градусы или метры
            # Получаем WKT проекции растра и проверяем IsGeographic
            srs_wkt = ds_raster.GetProjection()
            srs_obj = osr.SpatialReference()
            srs_obj.ImportFromWkt(srs_wkt)
            is_geographic = bool(srs_obj.IsGeographic())

            if is_geographic:
                # СК в градусах (WGS84 EPSG:4326, ГСК-2011 EPSG:4326 и т.п.)
                # Пересчитываем шаг в градусы через масштаб меридиана
                # 1° широты ≈ 111320 м; 1° долготы = 111320 * cos(lat) м
                center_lat = ds_raster.GetGeoTransform()[3] + ysize * ds_raster.GetGeoTransform()[5] / 2
                m_per_deg_lat = 111320.0
                m_per_deg_lon = 111320.0 * math.cos(math.radians(abs(center_lat)))
                step_px_x = max(1, int(round(grid_step_m / (pix_w * m_per_deg_lon))))
                step_px_y = max(1, int(round(grid_step_m / (pix_h * m_per_deg_lat))))
                print(f"[PY] Geographic SRS: 1deg_lon={m_per_deg_lon:.0f}m, 1deg_lat={m_per_deg_lat:.0f}m")
            else:
                # СК в метрах (МСК, СК-42, WGS84/UTM и т.п.)
                step_px_x = max(1, int(round(grid_step_m / pix_w)))
                step_px_y = max(1, int(round(grid_step_m / pix_h)))

            print(f"[PY] Grid: {xsize}x{ysize} px, step={step_px_x}x{step_px_y} px, is_geo={is_geographic}")
            print(f"[PY] Pixel size: {pix_w:.8f} x {pix_h:.8f} units/px")

            th_sm = text_height * 0.45
            off   = text_height * 0.4

            for row in range(0, ysize, step_px_y):
                for col in range(0, xsize, step_px_x):
                    arr = band.ReadAsArray(col, row, 1, 1)
                    if arr is None:
                        continue
                    z = float(arr[0, 0])
                    if nodata is not None and abs(z - nodata) < 1e-6:
                        continue
                    if z < -9000:
                        continue
                    # Координаты центра пикселя
                    x = gt_r[0] + (col + 0.5) * gt_r[1] + (row + 0.5) * gt_r[2]
                    y = gt_r[3] + (col + 0.5) * gt_r[4] + (row + 0.5) * gt_r[5]

                    # Разброс в плане с мёртвой зоной — имитация ручного полевого съёма
                    # Точка смещается на расстояние от jitter_min_m до jitter_max_m
                    # в случайном направлении (равномерно по углу).
                    # Мёртвая зона: если min > 0, точки никогда не остаются строго на узле сетки.
                    if jitter_max_m > 0:
                        j_min = min(jitter_min_m, jitter_max_m)
                        j_max = jitter_max_m
                        # Случайный радиус в диапазоне [j_min, j_max]
                        radius = random.uniform(j_min, j_max)
                        # Случайный угол — равномерно по всем направлениям
                        angle  = random.uniform(0, 2 * math.pi)
                        x += radius * math.cos(angle)
                        y += radius * math.sin(angle)

                    # отметка — вставка блока OTMETKA с атрибутом H (высота)
                    g(0,'INSERT'); g(8,LAYER_POINTS); g(62,3); g(66,1); g(2,BLOCK_POINT)
                    g(10,f"{x:.3f}"); g(20,f"{y:.3f}"); g(30,f"{z:.3f}")
                    g(0,'ATTRIB'); g(8,LAYER_POINTS); g(62,3)
                    g(10,f"{x+off:.3f}"); g(20,f"{y+off:.3f}"); g(30,f"{z:.3f}")
                    g(40,f"{th_sm:.3f}"); g(1,f"{z:.2f}"); g(2,'H'); g(70,0)
                    g(0,'SEQEND'); g(8,LAYER_POINTS)
                    point_count += 1

            ds_raster = None
        print(f"[PY] Grid points written: {point_count}")

    # ── поверхность треугольниками (3DFACE) — по желанию: регулярная сетка, ячейка = 2 треугольника ──
    tin_info = None
    if tin.get('on') and p.get('tin_tif'):
        ds_t = gdal.Open(p['tin_tif']); bt = ds_t.GetRasterBand(1); gt_t = ds_t.GetGeoTransform()
        Zt = bt.ReadAsArray().astype(float); ndt = bt.GetNoDataValue(); ds_t = None
        okt = np.isfinite(Zt) & (Zt > -9000) & ((Zt != ndt) if ndt is not None else True)
        px = abs(gt_t[1]); step = float(tin.get('step') or 0)
        if step <= 0:   # авто: не больше ~300 тыс. треугольников, «круглый» шаг
            need = math.sqrt(okt.sum() * px * px * 2 / 300000.0)
            step = next((v for v in (2, 5, 10, 20, 25, 50, 100, 200) if v >= need), 200)
        k = max(1, int(round(step / px)))
        Zs, Os = Zt[::k, ::k], okt[::k, ::k]
        vz = Zs[Os]
        if vz.size >= 4:
            zlo, zhi = float(np.percentile(vz, 1)), float(np.percentile(vz, 99))
            if zhi - zlo < 0.01: zhi = zlo + 0.01
            aci = _aci_table(); cache = {}
            def col(z):
                q = int(round((z - zlo) / (zhi - zlo) * 40))
                if q not in cache: cache[q] = tin_color(q / 40.0, aci)
                return cache[q]
            R, C = Zs.shape; nt = 0
            X = lambda j: gt_t[0] + (j * k + 0.5) * gt_t[1]
            Y = lambda i: gt_t[3] + (i * k + 0.5) * gt_t[5]
            def face(a, b, c):
                nonlocal nt
                zm = (a[2] + b[2] + c[2]) / 3
                g(0, '3DFACE'); g(8, LAYER_TIN); g(62, col(zm))
                for n, v in enumerate((a, b, c, c)):
                    g(10 + n, f'{v[0]:.3f}'); g(20 + n, f'{v[1]:.3f}'); g(30 + n, f'{v[2]:.3f}')
                nt += 1
            for i in range(R - 1):
                for j in range(C - 1):
                    q = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
                    v = [(X(jj), Y(ii), float(Zs[ii, jj])) if Os[ii, jj] else None for ii, jj in q]
                    if v[0] and v[1] and v[2]: face(v[0], v[1], v[2])
                    if v[0] and v[2] and v[3]: face(v[0], v[2], v[3])
                    elif v[0] and v[1] and v[3] and not v[2]: face(v[0], v[1], v[3])
            tin_info = {'faces': nt, 'step': step, 'zmin': round(zlo, 2), 'zmax': round(zhi, 2),
                        'legend': [[round(zlo + (zhi - zlo) * t, 2), list(c)] for t, c in TIN_STOPS]}
            print(f"[PY] TIN: {nt} faces, step {step} m, z {zlo:.2f}..{zhi:.2f}")
    if p.get('info_json'):
        with open(p['info_json'], 'w', encoding='utf-8') as fi: json.dump({'tin': tin_info}, fi)

    g(0,'ENDSEC')
    g(0,'EOF')

    # ── Записываем DXF ────────────────────────────────────
    # ВАЖНО: кодировка cp1252 (Windows ANSI), окончания строк CRLF
    # AutoCAD R12 не поддерживает UTF-8 — только ASCII/cp1252
    dxf_text = '\r\n'.join(lines) + '\r\n'

    with open(output_dxf, 'w', encoding='cp1252', errors='replace', newline='') as f:
        f.write(dxf_text)

    size = os.path.getsize(output_dxf)
    print(f"[PY] DXF written: {output_dxf} ({size} bytes)")
    print(f"[PY] DONE: {feat_count} contours, {label_count} labels, {point_count} grid points")
    return True

if __name__ == '__main__':
    if len(sys.argv) != 2:
        print("Usage: python dem_export.py params.json")
        sys.exit(1)
    try:
        run(sys.argv[1])
    except Exception as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
