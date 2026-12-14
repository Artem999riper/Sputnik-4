// Гидрология: формулы сверены с таблицами отчёта ИГМИ (Приложения И, Ж, табл. 5.23),
// схема СТО (модуль «Расчёт предельного размыва»), API створов
const test = require('node:test'), assert = require('node:assert');
const { startServer } = require('./helpers');
const H = require('../public/js/hydro-calc.js');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.0051, `${msg}: ${a} ≠ ${b}`);

test('Приложение И: размыв дна по ВСН 163-83 — как в отчёте', () => {
  // Ув, дно, hмакс.уч, Н5% → Н1, Dг, Нразм, hразм (строки отчёта)
  const rows = [
    [0.49, 0.24, 0.50, 4.60, -0.01, 0.53, -0.64, 0.88],
    [-0.39, -2.53, 2.50, 4.85, -2.89, 0.68, -3.67, 1.14],
    [0.40, -2.68, 3.10, 7.27, -2.70, 0.89, -3.69, 1.01],
    [0.40, -2.69, 4.16, 7.33, -3.76, 0.90, -4.76, 2.07],
    [1.65, 1.65, 0, 7.27, 1.65, 0.73, 0.82, 0.83],
    [8.33, 7.80, 0.60, 10.23, 7.73, 0.25, 7.38, 0.42],
    [19.96, 19.17, 1.20, 20.70, 18.76, 0.10, 18.56, 0.61],
  ];
  for (const r of rows) {
    const s = H.hydroScour({ Uv: r[0], Zbed: r[1], h_max_uch: r[2], H5: r[3] });
    assert.ok(s.ok && !s.blocking, JSON.stringify(s.warnings));
    near(s.H1, r[4], 'Н1'); near(s.Dg, r[5], 'Dг'); near(s.Hr, r[6], 'Нразм'); near(s.hr, r[7], 'hразм');
  }
  // нет данных — блокировка; минимум 0,5 м — только если включён
  assert.ok(H.hydroScour({ Uv: 1 }).blocking);
  const N = H.hydroNorms({ scour: { minDh: { enabled: true } } });
  const s = H.hydroScour({ Uv: 8.33, Zbed: 7.80, h_max_uch: 0.60, H5: 10.23 }, N);
  assert.strictEqual(s.hr, 0.5); assert.strictEqual(s.limited, 'min');
});

test('Табл. 5.23: смещение берега по ВСН 163-83 п. 6.6 — как в отчёте', () => {
  const a = H.hydroBankShift({ a1: 97, a2: 63, Cmax: 1.6, Hmax: 3.09, Hpl: 4.16, H: 1.1 });
  assert.strictEqual(a.a0, 160); assert.strictEqual(a.k, 1);
  assert.deepStrictEqual(a.L.map(x => x.L), [29.1, 65.5]);
  const b = H.hydroBankShift({ a1: 95, a2: 75, Cmax: 1.6, Hmax: 1.8, Hpl: 2.5, H: 1.1 });
  assert.deepStrictEqual(b.L.map(x => x.L), [22.4, 50.4]);
  assert.ok(a.warnings.some(w => /непроверенные/.test(w)), 'таблица k не сверена — предупреждение');
  assert.ok(H.hydroBankShift({ a1: 90, a2: 70, Cmax: 1, Hmax: 1, Hpl: 1, H: 1 }).blocking, 'Нпл = Н — ошибка');
});

test('Приложение Ж: гидравлика створа-5 (Маннинг, участок ПК5+71…ПК10+66) — как в отчёте', () => {
  const pk = [[0, 7.5], [10, 7], [19, 6.5], [26, 6], [34, 5.5], [50, 5], [83, 4.5], [324, 4], [536, 3.5], [571, 3.31], [603, 3.5], [630, 4], [816, 4.5], [884, 5], [898, 5.5], [911, 6], [934, 6.5], [973, 7], [1066, 7.5]];
  const m = H.hydroManning({ section: pk.map(([x, Z]) => ({ x, Z })), segments: [{ name: '1', x0: 571, x1: 1066, n: 0.2, I: 20.1 }], Hmin: 3.4, Hmax: 4.0,
    Q: { '1%': 4.92, '2%': 4.59, '3%': 4.26, '5%': 3.99, '10%': 3.53 } });
  assert.ok(m.ok, JSON.stringify(m.warnings));
  const at = h => m.curve.find(r => Math.abs(r.H - h) < 1e-6);
  // таблица «Данные по участку 1»: уровень, W, b, V, Q
  [[3.4, 0.68, 15.16, 0.09, 0.06], [3.5, 3.04, 32, 0.15, 0.45], [3.6, 6.51, 37.4, 0.22, 1.44], [3.7, 10.52, 42.8, 0.28, 2.93],
   [3.8, 15.07, 48.2, 0.33, 4.92], [3.9, 20.16, 53.6, 0.37, 7.45], [4.0, 25.79, 59, 0.41, 10.53]].forEach(([h, W, B, V, Q]) => {
    const r = at(h); near(r.W, W, 'W ' + h); near(r.B, B, 'b ' + h); near(r.V, V, 'V ' + h); near(r.Q, Q, 'Q ' + h);
  });
  // уровни по расходам: H1%=3.80, H2%=3.78, H3%=3.77, H5%=3.75, H10%=3.73; W, V
  const L = m.levels;
  [['1%', 3.80, 15.07, 0.33], ['2%', 3.78, 14.31, 0.32], ['3%', 3.77, 13.56, 0.31], ['5%', 3.75, 12.95, 0.30], ['10%', 3.73, 11.90, 0.29]].forEach(([p, h, W, V]) => {
    near(L[p].H, h, 'H' + p); near(L[p].W, W, 'W' + p); near(L[p].V, V, 'V' + p);
  });
  assert.ok(H.hydroManning({ section: pk.map(([x, Z]) => ({ x, Z })) }).blocking, 'без n и уклона — ошибка');
});

test('схема СТО: классификация, огибающая, ППР (модуль «Расчёт предельного размыва»)', () => {
  const C = H.HYDRO_CLASS;
  assert.strictEqual(H.hydroClassify({ object_type: 'водоток', B_ws: 8, H_stv: 0.6 }).cls, C.LPPR);
  assert.strictEqual(H.hydroClassify({ object_type: 'водоток', B_ws: 14, H_stv: 1.8 }).cls, C.PPR_REDUCED);
  assert.strictEqual(H.hydroClassify({ object_type: 'водоток', B_ws: 27, H_stv: 1.0 }).cls, C.PPR_REDUCED);
  assert.strictEqual(H.hydroClassify({ object_type: 'водоток', B_ws: 45, H_stv: 2 }).cls, C.PPR_FULL);
  assert.strictEqual(H.hydroClassify({ object_type: 'водоток' }).cls, null, 'без ширины — класс не определён (раньше молча ЛППР)');
  assert.strictEqual(H.hydroEnvelope([{ section: [{ x: 0, Z: 1 }, { x: 1, Z: 1 }], edgeL: 0, edgeR: 1 }, { section: [{ x: 50, Z: 1 }, { x: 51, Z: 1 }], edgeL: 0, edgeR: 1 }], 0.5), null, 'нет перекрытия — null');
  const env = H.hydroEnvelope([{ section: [{ x: 0, Z: 10 }, { x: 10, Z: 8 }, { x: 20, Z: 10 }], edgeL: 0, edgeR: 20 }, { section: [{ x: 5, Z: 10 }, { x: 10, Z: 7 }, { x: 25, Z: 10 }], edgeL: 5, edgeR: 25 }], 5);
  assert.ok(env.find(p => p.x === 0).Z <= 8);
  const N = H.hydroNorms(); N.sto.table92 = { source: 'ТЕСТ', verified: false, H: [1, 10], d: [0.1, 10], V0: [[0.43, 0.9], [0.6, 1.25]] };
  const c = { object_type: 'водоток', B_ws: 14, H_stv: 1.8, has_channel: true, process_type: 'побочневый', Z_wl: 20.0, date_wl: '2026-08-14',
    soundings: [{ x: 0, y: 0, H: 1.2 }, { x: 5, y: 2, H: 1.9 }], edges: { left: 0, right: 14 },
    cross_section: [{ x: -2, Z: 21.5 }, { x: 0, Z: 20.0 }, { x: 4, Z: 18.4 }, { x: 7, Z: 18.2 }, { x: 10, Z: 18.6 }, { x: 14, Z: 20.0 }, { x: 16, Z: 21.4 }],
    levels: { '5%': { Z: 21.8, V_avg: 0.9 } }, geo_layers: [{ top: 18.3, bottom: 15, lithology: 'песок мелкий', kind: 'песок', d50: 0.2, bed: true }], laying_method: 'траншея', T_design_build: 3 };
  const r = H.hydroScourSTO(c, N);
  assert.strictEqual(r.class, C.PPR_REDUCED); assert.strictEqual(r.Z_max, 18.1); assert.strictEqual(r.dr, 0.23);
  assert.strictEqual(r.Z_ppr, 17.7); assert.strictEqual(r.dh, 0.5); assert.deepStrictEqual(r.limited_by, ['min_0.5']); assert.strictEqual(r.T_pr, 28);
  const rock = H.hydroScourSTO(Object.assign({}, c, { geo_layers: c.geo_layers.concat([{ top: 17.9, bottom: 10, lithology: 'песчаник', kind: 'скальный', hard_to_erode: true }]) }), N);
  assert.strictEqual(rock.Z_ppr, 17.9); assert.ok(rock.limited_by.includes('rock'));
  assert.ok(H.hydroScourSTO(Object.assign({}, c, { Z_wl: null }), N).blocking, 'без уровня — блокировка, без NaN');
});

let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });
test('API створов: создание, частичная правка, импорт, удаление с отменой, нормативы', async () => {
  const site = (await S.api('POST', '/api/sites', { name: 'КС-2 — КС-3' })).body.id;
  assert.strictEqual((await S.api('POST', '/api/hydro/crossings', { name: 'ручей' })).status, 400, 'без объекта нельзя');
  const id = (await S.api('POST', '/api/hydro/crossings', { site_id: site, route_name: 'Трасса ВОЛС', name: 'р.Неяха', num: '18', pk: '384+0.28', data: { Uv: 3.2, src: { Uv: 'manual' } } })).body.id;
  assert.strictEqual((await S.api('PUT', `/api/hydro/crossings/${id}`, { pk: '384+00.28' })).status, 200);
  let rows = (await S.api('GET', `/api/hydro/crossings?site=${site}`)).body;
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].pk, '384+00.28'); assert.strictEqual(rows[0].name, 'р.Неяха', 'частичная правка не стирает поля');
  assert.strictEqual(rows[0].data.Uv, 3.2);
  const imp = await S.api('POST', '/api/hydro/import', { site_id: site, rows: [{ route_name: 'Трасса газопровода', name: 'ручей', num: '2', data: { Uv: 0.49 } }, { name: '' }, { name: 'протока', num: '4' }] });
  assert.strictEqual(imp.body.added, 2);
  assert.strictEqual((await S.api('GET', `/api/hydro/crossings?site=${site}`)).body.length, 3);
  const del = await S.api('DELETE', `/api/hydro/crossings/${id}`);
  assert.ok(del.body._restore);
  assert.strictEqual((await S.api('POST', '/api/restore', del.body._restore)).status, 200);
  rows = (await S.api('GET', `/api/hydro/crossings?site=${site}`)).body;
  assert.ok(rows.find(r => r.id === id && r.data.Uv === 3.2), 'створ вернулся с данными');
  assert.strictEqual((await S.api('POST', '/api/hydro/import', { site_id: site, rows: [{ name: 'р.Поерянг' }], replace: true })).body.added, 1);
  assert.strictEqual((await S.api('GET', `/api/hydro/crossings?site=${site}`)).body.length, 1, 'замена');
  assert.strictEqual((await S.api('PUT', '/api/hydro/norms', { scour: { kg: { value: 1.3 } } })).status, 200, 'на этом компьютере (сервере) — админ');
  assert.strictEqual((await S.api('GET', '/api/hydro/norms')).body.scour.kg.value, 1.3);
});

test('лист створа (Прил. Ж): построение, SVG и DXF', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-sheet.js']);
  const pk = [[0, 7.5], [83, 4.5], [324, 4], [536, 3.5], [571, 3.31], [603, 3.5], [630, 4], [816, 4.5], [1066, 7.5]];
  const m = W.get('hydroManning')({ section: pk.map(([x, Z]) => ({ x, Z })), segments: [{ x0: 571, x1: 1066, n: 0.2, I: 20.1 }], Q: { '1%': 4.92, '5%': 3.99 } });
  assert.ok(m.chart.length < m.curve.length && m.chart[m.chart.length - 1].H <= 4.0 + 1e-9, 'кривые на листе — до уровня 1 % с запасом');
  const sh = W.get('hydroSheetBuild')({ num: '5', kind: 'ложбина', data: {} }, m);
  assert.ok(sh.prims.length > 100); assert.strictEqual(sh.denH, 10000); assert.strictEqual(sh.denV, 100);
  const svg = W.get('hydroSheetSvg')(sh);
  assert.ok(/через ложбину \(створ–5\)/.test(svg) && /H1%=3\.80/.test(svg) && /H5%=3\.75/.test(svg));
  const dxf = W.get('hydroSheetDxf')(sh);
  assert.ok(/AC1009/.test(dxf) && /ANSI_1251/.test(dxf) && (dxf.match(/\nTEXT\n/g) || []).length > 50 && /\nEOF\n$/.test(dxf));
});

test('излучина по линии на карте: вершина, углы, шаг', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-bank.js']);
  const ll = []; for (let i = 0; i <= 16; i++) { const t = Math.PI * i / 16; ll.push([68 + 0.001 * Math.sin(t), 71 + 0.0025 * (1 - Math.cos(t))]); }
  const g = W.get('hyBankGeom')(ll);
  assert.ok(Math.abs(g.a1 - g.a2) <= 1 && g.a1 + g.a2 > 160 && g.a1 + g.a2 <= 180, `углы ${g.a1}+${g.a2}`);
  assert.ok(Math.abs(g.step - 209) < 3, 'шаг = хорда излучины');
  assert.ok(Math.abs(g.apex[0] - 68.001) < 1e-6, 'вершина — дальше всего от хорды');
});

test('Приложения Г, Д, К: расходы — как в отчёте (точность 1 %)', () => {
  const rel = (a, b, msg) => assert.ok(Math.abs(a - b) / b < 0.01, `${msg}: ${a} ≠ ${b}`);
  // A → Q1%, Q2%, Q3%, Q5%, Q10% (Приложения Г и Д)
  [[4800, [3170, 2991, 2817, 2670, 2396]], [235.6, [259, 244, 230, 218, 196]], [153, [193, 181, 169, 159, 142]], [62.8, [95.8, 89.3, 83.0, 77.7, 68.8]],
   [7.9, [16.9, 15.8, 14.6, 13.7, 12.1]], [428, [426, 402, 379, 359, 322]], [1.9, [4.92, 4.59, 4.26, 3.99, 3.53]], [2.5, [6.27, 5.85, 5.43, 5.08, 4.50]]].forEach(([A, q]) => {
    const r = H.hydroQmax({ A }); assert.ok(r.ok);
    H.HYDRO_QMAX_P.forEach((p, i) => rel(r.Q[p], q[i], `A=${A} Q${p}`));
  });
  // Пирсон III: Cs = 0 → нормальное, Kp(1 %) = 1 + 2.326·Cv
  assert.ok(Math.abs(H.hydroKp(0.01, 0.2, 0) - 1.4653) < 0.002);
  // К: 75 % и 97 %
  [[4800, 7.84, 1.61], [4220, 6.33, 1.31], [153, 0.026, 0.006]].forEach(([A, q75, q97]) => { const r = H.hydroQmin({ A }); rel(r.Q['75%'], q75, 'Q75 ' + A); assert.ok(Math.abs(r.Q['97%'] - q97) / q97 < 0.02, 'Q97 ' + A); });
  assert.ok(H.hydroQmax({}).blocking, 'без площади — ошибка');
});

test('графики гидравлики (профиль, кривые) и готовность выгрузок', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro-sheet.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-q.js', 'public/js/hydro-bank.js', 'public/js/hydro-out.js'],
    { plRu: (n, a, b, c) => n + ' ' + c, jsq: s => JSON.stringify(String(s)), API: '' });
  const sec = [[0, 7.5], [83, 4.5], [324, 4], [536, 3.5], [571, 3.31], [603, 3.5], [630, 4], [816, 4.5], [1066, 7.5]].map(([x, Z]) => ({ x, Z }));
  const full = { id: 'a', name: 'ложбина', kind: 'ложбина', pk: '150+20', data: { Uv: 3.35, Zbed: 3.31, qmax: { A: 1.9 }, section: sec, segments: [{ x0: 571, x1: 1066, I: 20.1, n: 0.2 }] } };
  const noA = { id: 'b', name: 'р. Неяха', kind: 'река', data: {} };
  const HY = W.get('HY'); HY.norms = W.get('hydroNorms')(); HY.rows = [full, noA];
  const h = W.get('hyHydOf')(full);
  assert.ok(h.ok && h.levels['5%'], 'расходы по площади → уровни');
  const prof = W.get('hydroProfileChart')(full, h), q = W.get('hydroCurveChart')(h, 'Q');
  assert.ok(/Расстояние по створу, м/.test(prof) && /УВВ 1%: 3\.80 мБС/.test(prof) && /УВВ 5%: 3\.75/.test(prof), 'профиль: оси и легенда уровней');
  assert.ok(/Кривая расходов/.test(q) && /5%: Q = 3\.98 м³\/с, H = 3\.75/.test(q), 'кривая Q: легенда уровней');
  const ready = W.get('hyReady');
  let x = ready('scour'); assert.strictEqual(x.total, 2); assert.strictEqual(x.n, 1); assert.strictEqual(x.missing[0].r.id, 'b');
  x = ready('qmaxG'); assert.strictEqual(x.total, 1); assert.strictEqual(x.n, 0); assert.deepStrictEqual([x.missing[0].step, x.missing[0].text], ['flow', 'нет площади водосбора']);
  x = ready('sheets'); assert.strictEqual(x.missing[0].step, 'section', 'без поперечника — шаг «Поперечник»');
  x = ready('bank'); assert.strictEqual(x.total, 0, 'смещение берега нигде не включено');
  x = ready('dxf'); assert.strictEqual(x.n, 1);
});

test('поперечник из линии KML (с высотами Z) и шкалы графика для увеличения', () => {
  const { loadBrowser } = require('./helpers');
  const line = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'Поперечник ПК5' }, geometry: { type: 'LineString', coordinates: [[71.93, 68.740, 7.5], [71.931, 68.740, 4.2], [71.932, 68.740, 3.3], [71.933, 68.740, 6.9]] } },
    { type: 'Feature', properties: { name: 'точка' }, geometry: { type: 'Point', coordinates: [71.9, 68.7] } },
    { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [[[71.9, 68.7], [71.91, 68.7]], [[71.92, 68.7], [71.93, 68.7]]] } }] };
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro-sheet.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js'],
    { layers: [{ id: 'L1', name: 'Съёмка', geojson: JSON.stringify(line) }], _kaFeatures: l => JSON.parse(l.geojson).features, plRu: (n, a, b, c) => n + ' ' + c });
  const ls = W.get('hyKmlLines')();
  assert.strictEqual(ls.length, 3, 'линия + две части мультилинии; точки — не линии');
  assert.ok(ls[0].hasZ && !ls[1].hasZ && ls[0].name === 'Поперечник ПК5');
  const sec = W.get('hyLineZSection')(ls[0].coords);
  assert.strictEqual(sec.length, 4); assert.strictEqual(sec[0].x, 0); assert.strictEqual(sec[2].Z, 3.3);
  assert.ok(Math.abs(sec[3].x - 3 * 40.4) < 2, 'расстояние вдоль линии, м: ' + sec[3].x);
  const svg = W.get('hydroProfileChart')({ data: {} }, { section: sec, levels: {}, segments: [] }, { w: 1200, h: 520 });
  assert.ok(/data-k="profile"/.test(svg) && /data-x0="0"/.test(svg) && /data-w="1200"/.test(svg), 'шкалы записаны в svg');
});

test('водосбор: касание края области; график промеров с заданным масштабом', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-q.js']);
  const edge = W.get('hyBasinTouchesEdge'), bbox = { minLng: 71.8, maxLng: 72.0, minLat: 68.7, maxLat: 68.8 };
  const fc = ring => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } }] });
  assert.strictEqual(edge(fc([[71.85, 68.73], [71.95, 68.73], [71.95, 68.77], [71.85, 68.73]]), bbox, 10), false, 'внутри области');
  assert.strictEqual(edge(fc([[71.8, 68.73], [71.95, 68.73], [71.95, 68.77], [71.8, 68.73]]), bbox, 10), true, 'по левому краю');
  assert.strictEqual(edge(fc([[71.85, 68.73], [71.95, 68.73], [71.95, 68.7999], [71.85, 68.73]]), bbox, 10), true, 'по верхнему краю');
  const sizes = W.get('HY_BS_SIZES'); assert.ok(sizes[sizes.length - 1] ** 2 <= 20000 && sizes[sizes.length - 1] ** 2 >= 2000, 'последняя область — водосборы в тысячи км², не больше предела сервера 20 000 км²');
  const sec = [{ x: 0, Z: 7 }, { x: 50, Z: 2 }, { x: 100, Z: 7 }];
  const svg = W.get('hydroProfileChart')({ data: { Uv: 5 } }, { section: sec, levels: {}, segments: [] }, { w: 900, h: 360, yr: [1.5, 4.5] });
  assert.ok(/data-ya="1.5"/.test(svg) && /data-yb="4.5"/.test(svg), 'точный диапазон отметок');
  assert.ok(/clip-path="url\(#hcw\d+p\)"/.test(svg), 'при масштабе профиль обрезан рамкой');
});

test('импорт поперечника из файла: разделители, столбцы, координаты, GeoJSON', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-secimp.js']);
  const J = x => JSON.parse(JSON.stringify(x)), split = t => J(W.get('hySplitTable')(t)), guess = W.get('hySecImpGuess'), pts = W.get('hySecImpPts'), HY = W.get('HY');
  assert.deepStrictEqual(split('0;7,5\n20;5,1'), [['0', '7,5'], ['20', '5,1']], '«;» и десятичная запятая');
  assert.deepStrictEqual(split('0,7.5\n20,5.1'), [['0', '7.5'], ['20', '5.1']], 'CSV с точкой');
  assert.deepStrictEqual(split('0  7,5\n20 5,1'), [['0', '7,5'], ['20', '5,1']], 'пробелы');
  const run = aoa => { HY._simp = { aoa }; guess(); return [HY._simp.mode, J(pts().pts)]; };
  let [m, p] = run([['Расстояние', 'Отметка'], ['20', '5,1'], ['0', '7,5'], ['40', '3,2']]);
  assert.strictEqual(m, 'xz'); assert.deepStrictEqual(p.map(q => [q.x, q.Z]), [[0, 7.5], [20, 5.1], [40, 3.2]], 'по возрастанию расстояния');
  [m, p] = run([['№', 'Отм.', 'Расст.'], ['1', '7.5', '0'], ['2', '5.1', '20'], ['3', '3.2', '40']]);
  assert.strictEqual(m, 'xz'); assert.deepStrictEqual(p.map(q => [q.x, q.Z]), [[0, 7.5], [20, 5.1], [40, 3.2]], 'столбцы по заголовкам');
  [m, p] = run([['ПК0+00', '7.5'], ['ПК5+71.00', '3.31'], ['10+66', '7.5']]);
  assert.strictEqual(m, 'pk1'); assert.deepStrictEqual(p.map(q => q.x), [0, 571, 1066], 'пикет+плюс в одной ячейке');
  [m, p] = run([['1', '7512300.00', '512300.00', '7.10'], ['2', '7512303.00', '512304.00', '5.00'], ['3', '7512306.00', '512308.00', '3.00']]);
  assert.strictEqual(m, 'xyz'); assert.deepStrictEqual(p.map(q => [q.x, q.Z]), [[0, 7.1], [5, 5], [10, 3]], 'расстояние по координатам');
  const gj = JSON.stringify({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[71.93, 68.74, 7.5], [71.931, 68.74, 3.3], [71.932, 68.74, 6.9]] } });
  const c = W.get('hyGeoZCoords')(gj, 'geojson'); assert.strictEqual(c.length, 3); assert.strictEqual(c[1][2], 3.3);
  assert.strictEqual(W.get('hyGeoZCoords')(JSON.stringify({ type: 'LineString', coordinates: [[71.93, 68.74], [71.931, 68.74]] }), 'geojson'), null, 'без высот — нет');
});

test('профиль: шаг точек и сглаживание, дно и урезы на месте', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js']);
  const J = x => JSON.parse(JSON.stringify(x));
  const pts = [{ x: 0, Z: 8 }, { x: 7, Z: 5 }, { x: 13, Z: 3 }, { x: 20, Z: 6 }];
  const rs = J(W.get('hyResample')(pts, 5, []));
  assert.deepStrictEqual(rs.map(p => p.x), [0, 5, 10, 15, 20], 'равный шаг, конец сохранён');
  assert.strictEqual(rs[1].Z, +(8 - 3 * 5 / 7).toFixed(2), 'отметка — по линии между точками');
  const noisy = []; for (let x = 0; x <= 100; x++) noisy.push({ x, Z: +(5 + (x % 2 ? 0.4 : -0.4)).toFixed(2) });
  noisy[50].Z = 2;   // дно
  const tf = J(W.get('hyProfTransform')(noisy, { step: 0, smooth: 2, keep: true }, 4.5));
  const rough = a => a.slice(5, 45).reduce((s, p, i, arr) => s + (i ? Math.abs(p.Z - arr[i - 1].Z) : 0), 0);
  assert.ok(rough(tf) < rough(noisy) / 4, 'зубцы сглажены');
  assert.strictEqual(tf.find(p => p.x === 50).Z, 2, 'дно не сдвинуто');
  assert.ok(tf.some(p => p.Z === 4.5), 'урез на уровне воды добавлен и сохранён');
  assert.strictEqual(tf[0].Z, noisy[0].Z); assert.strictEqual(tf[tf.length - 1].Z, noisy[100].Z, 'края не сдвинуты');
});

test('лист: подписи под профилем не теснятся, шапки таблиц переносятся, масштаб задаётся, в DXF нет «—»', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro-sheet.js']);
  const sec = []; for (let x = 0; x <= 1000; x += 2.5) sec.push({ x, Z: +(5.8 + (x > 300 && x < 380 ? -1.6 * Math.sin((x - 300) / 80 * Math.PI) : 0) + (x > 700 ? (x - 700) / 15 : 0)).toFixed(2) });
  const m = W.get('hydroManning')({ section: sec, segments: [{ x0: '', x1: '', I: 0.8, n: 0.045 }], Q: { '1%': 40, '5%': 25 } });
  const build = o => W.get('hydroSheetBuild')({ kind: 'река', num: '3', data: { Uv: 5.2, sheet: o } }, m);
  const sh = build({});
  const lbl = sh.prims.filter(q => q.t === 'text' && q.rot === -90 && q.y > 100 && q.y < 106).map(q => q.x).sort((a, b) => a - b);
  assert.ok(lbl.length > 10 && lbl.length < 60, 'подписей отметок — разумное число: ' + lbl.length);
  assert.ok(lbl.slice(1).every((x, i) => x - lbl[i] >= 2.4), 'не теснее 2,4 мм');
  const ords = sh.prims.filter(q => q.t === 'line' && Math.abs(q.x1 - q.x2) < 1e-6 && Math.abs(q.y1 - 97) < 0.01 && Math.abs(q.y2 - 109) < 0.01).length;
  assert.ok(ords <= lbl.length + 4, 'линии в таблице — только у подписанных точек');
  const head = sh.prims.filter(q => q.t === 'text' && q.y > 230 && q.y < 236 && q.x > 143).map(q => q.s);
  assert.ok(head.includes('Уровень,') && head.includes('м'), 'шапка «Уровень, м» перенесена: ' + head.join('|'));
  assert.deepStrictEqual([build({ h: 5000, v: 200 }).denH, build({ h: 5000, v: 200 }).denV], [5000, 200], 'масштаб задаётся');
  assert.ok(build({ h: 2000 }).warn.length === 1, 'предупреждение: не помещается на лист');
  assert.ok(!/[—–…]/.test(W.get('hydroSheetDxf')(sh)), 'в DXF только символы шрифтов AutoCAD');
  const txt = sh.prims.filter(q => q.t === 'text').map(q => q.s).join('|');
  assert.ok(/УВВ 1% = /.test(txt) && /УВВ 5% = /.test(txt) && /УВ \(урез\) = 5,2|УВ \(урез\) = 5\.2/.test(txt), 'на профиле листа — УВВ и урез: ' + txt.match(/УВ[^|]*/g));
  const lvl = sh.prims.filter(q => q.t === 'line' && q.c === 'b' && Math.abs(q.y1 - q.y2) < 1e-6);
  assert.ok(lvl.length > 5, 'линии УВВ (пунктир) на профиле');
});

test('поиск водотоков на трассе: куски трассы, пересечения с линиями стока, площадь в месте пересечения', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-find.js']);
  const J = x => JSON.parse(JSON.stringify(x));
  const route = [[71.90, 68.75], [72.00, 68.75]];   // ~4 км на восток
  const ch = J(W.get('hyRouteChunks')([{ c: route.concat([[72.10, 68.75]]), pk0: 1000 }], 4000));
  assert.strictEqual(ch.length, 2); assert.strictEqual(ch[0].s0, 1000); assert.ok(Math.abs(ch[1].s0 - 1000 - 4033) < 30, 'ПК начала второго куска');
  // линия стока с юга на север через x=71.95, площадь в вершинах 0,1 → 0,3
  const flow = [[71.95, 68.74], [71.95, 68.76]], X = J(W.get('hyCrossings')(flow, [0.1, 0.3], route, 1000));
  assert.strictEqual(X.length, 1); assert.ok(Math.abs(X[0].lng - 71.95) < 1e-9 && Math.abs(X[0].lat - 68.75) < 1e-9);
  assert.ok(Math.abs(X[0].A - 0.2) < 1e-6, 'площадь — по месту пересечения на линии стока');
  assert.ok(Math.abs(X[0].s - 1000 - 2016) < 20, 'ПК пересечения: ' + X[0].s);
  assert.strictEqual(J(W.get('hyCrossings')([[71.95, 68.76], [71.96, 68.77]], null, route, 0)).length, 0, 'не пересекает — пусто');
  const dd = J(W.get('hyDedupe')([{ s: 100, A: 0.1, layer: 'a' }, { s: 130, A: 0.5, layer: 'a' }, { s: 400, A: 0.2, layer: 'a' }], 60));
  assert.deepStrictEqual(dd.map(c => c.s), [130, 400], 'рядом — одно пересечение, с большей площадью');
  assert.deepStrictEqual(['ложбина', 'ручей', 'река'], [0.2, 3, 120].map(W.get('hyKindByA')));
});

test('уклон по линии стока: склейка линий через слияние, кусок ± L вдоль русла у створа', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-find.js']);
  const J = x => JSON.parse(JSON.stringify(x));
  const F = (c, A) => ({ geometry: { coordinates: c }, properties: { catchment_km2: A } });
  // главное русло с юга на север: два куска через слияние на 68.750, мелкий приток с запада в то же слияние
  const a = F([[72, 68.740], [72, 68.745], [72, 68.750]], 2), b = F([[72, 68.750], [72, 68.755], [72, 68.760]], 3), t = F([[71.99, 68.75], [72, 68.750]], 0.1);
  const feats = [t, a, b];
  const P = J(W.get('hyFlowPath')(feats, b));
  assert.strictEqual(P.c.length, 5, 'вверх — главное русло, не приток'); assert.deepStrictEqual(P.c[0], [72, 68.74]);
  assert.strictEqual(W.get('hyFlowNearest')(feats, 68.7502, 72.0005, 150), b, 'ближайшая линия у створа');
  assert.strictEqual(W.get('hyFlowNearest')(feats, 68.7502, 72.05, 150), null, 'далеко — нет');
  const ll = J(W.get('hyFlowSlice')(P, 68.75, 72, 250));
  const len = ll.reduce((s, q, i) => s + (i ? W.get('_hyDist')(ll[i - 1], q) : 0), 0);
  assert.ok(Math.abs(len - 500) < 5, 'длина 2·L: ' + len); assert.ok(ll[0][0] < ll[ll.length - 1][0], 'сверху вниз по течению');
  const e = J(W.get('hyFlowSlice')(P, 68.7405, 72, 250)), le = e.reduce((s, q, i) => s + (i ? W.get('_hyDist')(e[i - 1], q) : 0), 0);
  assert.ok(Math.abs(le - 500) < 5, 'у края линии окно сдвигается, длина та же');
  assert.deepStrictEqual([0.2, 3, 50, 200].map(W.get('hySlopeHalf')), [150, 250, 400, 600]);
});

test('проверка правдоподобия: замечания и состояние водотока', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-q.js', 'public/js/hydro-check.js']);
  const HY = W.get('HY'); HY.norms = W.get('hydroNorms')({});
  const chk = r => JSON.parse(JSON.stringify(W.get('hyChecks')(r))).map(x => x.step + ':' + x.lvl + ':' + x.text);
  const sec = [[0, 7.5], [83, 4.5], [324, 4], [571, 3.31], [630, 4], [816, 4.5], [1066, 7.5]].map(([x, Z]) => ({ x, Z }));
  // нормальный водоток — замечаний нет
  const ok = { id: 'a', kind: 'ручей', data: { section: sec, Uv: 3.6, Q: { '1%': 4.9, '5%': 4 }, src: { Q: 'manual' }, segments: [{ x0: '', x1: '', I: 1.2, n: 0.05 }], qmax: { A: 12 } } };
  assert.deepStrictEqual(chk(ok), []);
  // всё плохо
  const bad = { id: 'b', kind: 'река', data: { section: sec, Uv: 3.0, Q: { '1%': 3, '5%': 4 }, src: { Q: 'manual' }, segments: [{ x0: '', x1: '', I: 45, n: 0.5 }], qmax: { A: 0.3, src: { A: 'flowest' } } } };
  const t = chk(bad).join('\n');
  assert.ok(/scour:err:Уровень воды 3.00 не выше/.test(t), 'уровень ниже дна');
  assert.ok(/flow:err:Q5% \(4\) больше Q1%/.test(t), 'расходы не по убыванию');
  assert.ok(/мала для реки/.test(t) && /оценка по линиям стока/.test(t), 'площадь и тип');
  assert.ok(/шероховатость n = 0.5/.test(t) && /уклон 45 ‰/.test(t), 'n и уклон');
  assert.strictEqual(W.get('hyStatus')(ok), 'todo', 'без расчёта размыва — «не рассчитан»');
});

test('история правок водотока: кто, что изменено, возврат к состоянию до правки', async () => {
  const site = (await S.api('POST', '/api/sites', { name: 'История' })).body.id;
  const id = (await S.api('POST', '/api/hydro/crossings', { site_id: site, name: 'руч. А', data: { Uv: 3.1 } })).body.id;
  await S.api('PUT', `/api/hydro/crossings/${id}`, { data: { Uv: 3.5, section: [{ x: 0, Z: 5 }, { x: 10, Z: 3 }, { x: 20, Z: 5 }], src: { Uv: 'manual' } } });
  await S.api('PUT', `/api/hydro/crossings/${id}`, { name: 'руч. Б' });
  await S.api('PUT', `/api/hydro/crossings/${id}`, { name: 'руч. Б' });   // без изменений — в историю не пишется
  let h = (await S.api('GET', `/api/hydro/crossings/${id}/history`)).body;
  assert.strictEqual(h.length, 2);
  assert.strictEqual(h[0].changed, 'название'); assert.ok(/уровень воды/.test(h[1].changed) && /поперечник/.test(h[1].changed), h[1].changed);
  assert.ok(h[1].has_snap, 'первая правка — состояние до неё сохранено'); assert.ok(!h[0].has_snap, 'вторая через минуту тем же человеком — без снимка');
  await S.api('POST', `/api/hydro/crossings/${id}/restore`, { hist: h[1].id });
  const r = (await S.api('GET', `/api/hydro/crossings?site=${site}`)).body.find(x => x.id === id);
  assert.strictEqual(r.name, 'руч. А'); assert.strictEqual(r.data.Uv, 3.1); assert.ok(!r.data.section, 'вернулось состояние до первой правки');
  h = (await S.api('GET', `/api/hydro/crossings/${id}/history`)).body;
  assert.ok(/возврат/.test(h[0].changed) && h[0].has_snap, 'возврат — в истории, со снимком (можно передумать)');
});

test('импорт поперечника из DXF: полилинии, 3D, цепочки отрезков, масштабный профиль листа', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro-sheet.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-secimp.js']);
  const J = x => JSON.parse(JSON.stringify(x)), lines = t => J(W.get('hyDxfLines')(t)), conv = W.get('hyDxfToSection');
  const G = (c, v) => `${c}\n${v}\n`, wrap = ents => G(0, 'SECTION') + G(2, 'ENTITIES') + ents + G(0, 'ENDSEC') + G(0, 'EOF');
  // LWPOLYLINE в натуральную величину: X — расстояние, Y — отметка
  const lw = wrap(G(0, 'LWPOLYLINE') + G(8, 'ЗЕМЛЯ') + G(90, 3) + G(70, 0) + G(10, 100) + G(20, 7.5) + G(10, 183) + G(20, 4.5) + G(10, 671) + G(20, 3.31));
  let ls = lines(lw); assert.strictEqual(ls.length, 1); assert.strictEqual(ls[0].layer, 'ЗЕМЛЯ');
  assert.deepStrictEqual(J(conv(ls[0], { mode: 'real' })), [{ x: 0, Z: 7.5 }, { x: 83, Z: 4.5 }, { x: 571, Z: 3.31 }]);
  // 3D POLYLINE: расстояние в плане, отметка Z
  const p3 = wrap(G(0, 'POLYLINE') + G(8, 'P') + G(66, 1) + G(70, 8) + [[0, 0, 7], [3, 4, 5], [6, 8, 6]].map(([x, y, z]) => G(0, 'VERTEX') + G(8, 'P') + G(10, x) + G(20, y) + G(30, z)).join('') + G(0, 'SEQEND') + G(0, 'LINE') + G(8, 'X') + G(10, 0) + G(20, 0) + G(11, 1) + G(21, 1));
  ls = lines(p3); const e3 = ls.find(e => e.layer === 'P');
  assert.ok(e3 && e3.hasZ, '3D'); assert.deepStrictEqual(J(conv(e3, { mode: 'z', unit: 1 })), [{ x: 0, Z: 7 }, { x: 5, Z: 5 }, { x: 10, Z: 6 }]);
  // цепочка отрезков LINE (в любом порядке) — одна линия
  const ln = wrap([[[20, 2], [30, 1]], [[0, 5], [10, 4]], [[10, 4], [20, 2]]].map(([a, b]) => G(0, 'LINE') + G(8, 'L') + G(10, a[0]) + G(20, a[1]) + G(11, b[0]) + G(21, b[1])).join(''));
  ls = lines(ln); assert.strictEqual(ls.length, 1); assert.ok(ls[0].fromLines);
  assert.deepStrictEqual(J(conv(ls[0], { mode: 'real' })).map(p => p.x), [0, 10, 20, 30]);
  // DXF листа створа (масштаб 1:N/1:M, мм) → тот же поперечник
  const sec = [[0, 7.5], [83, 4.5], [324, 4], [536, 3.5], [571, 3.31], [603, 3.5], [630, 4], [816, 4.5], [1066, 7.5]].map(([x, Z]) => ({ x, Z }));
  const m = W.get('hydroManning')({ section: sec, segments: [{ x0: '', x1: '', n: 0.05, I: 1 }], Q: { '1%': 4.9 } });
  const sh = W.get('hydroSheetBuild')({ kind: 'ручей', data: {} }, m), dxf = W.get('hydroSheetDxf')(sh);
  const prof = lines(dxf).filter(e => e.mono && e.pts.length === sec.length)[0];
  assert.ok(prof, 'профиль листа найден среди линий DXF');
  const back = J(conv(prof, { mode: 'scaled', h: sh.denH, v: sh.denV, z0: 7.5 }));
  back.forEach((p, k) => { assert.ok(Math.abs(p.x - sec[k].x) < 0.6 && Math.abs(p.Z - sec[k].Z) < 0.01, `точка ${k}: ${p.x}/${p.Z}`); });
});

test('глава отчёта: текст с цифрами объекта и сводные таблицы', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-q.js', 'public/js/hydro-bank.js', 'public/js/hydro-export.js', 'public/js/hydro-check.js', 'public/js/hydro-chapter.js'],
    { hyTitle: k => ({ qmaxG: 'Расчётные максимальные расходы', qmaxD: 'Расходы по ложбинам', scour: 'Расчёт наибольшего размыва дна', qmin: 'Минимальные расходы', note: '' })[k] || '', plRu: (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c}`, sites: [{ id: 's', name: 'КС-2 — КС-3' }] });
  const HY = W.get('HY'); HY.norms = W.get('hydroNorms')({}); HY.siteId = 's';
  const sec = [[0, 7.5], [83, 4.5], [324, 4], [571, 3.31], [630, 4], [816, 4.5], [1066, 7.5]].map(([x, Z]) => ({ x, Z }));
  const full = { section: sec, Uv: 3.6, Zbed: 3.31, segments: [{ x0: '', x1: '', I: 1.2, n: 0.05 }], qmax: { A: 12 } };
  HY.rows = [
    { id: 'a', site_id: 's', route_name: 'Трасса 1', name: 'руч. Первый', num: '1', kind: 'ручей', pk: '5+00', sort: 1, data: full },
    { id: 'b', site_id: 's', route_name: 'Трасса 1', name: 'ложбина', num: '2', kind: 'ложбина', pk: '9+00', sort: 2, data: { qmax: { A: 0.4 } } },
  ];
  const h = W.get('hyChapterBody')({ n: '5', t: 'Гидрологические условия', parts: ['list', 'qmax', 'levels', 'scour', 'bank', 'qmin'] });
  assert.ok(/5 Гидрологические условия/.test(h), 'заголовок с номером раздела');
  assert.ok(/Трасса «Трасса 1» \(объект «КС-2 — КС-3»\) пересекает 2 водных объекта: 1 ручей, 1 ложбина/.test(h), 'сколько и каких водотоков');
  assert.ok(/Таблица 5\.1 — Перечень/.test(h) && /5\.1 Общие сведения/.test(h), 'нумерация таблиц и подразделов');
  assert.ok(/Площади водосборов в створах пересечений составляют от 0,40 до 12,00 км²/.test(h), 'диапазон площадей');
  assert.ok(/Расходы 1 % обеспеченности составляют/.test(h) && /руч\. Первый/.test(h), 'расходы');
  assert.ok(/Глубина наибольшего размыва составляет/.test(h) && /<!--SR-LAND-->/.test(h), 'размыв — альбомный лист');
  assert.ok(!/Плановые деформации/.test(h), 'смещение берега не считалось — раздела нет');
  assert.ok(/Расходы по ложбинам/.test(h), 'ложбины — отдельной таблицей');
  // выбрали только ручей — ложбины нет ни в тексте, ни в таблицах
  W.get('hyOutOff').call(null).add('b');
  assert.deepStrictEqual(W.get('hyOutRows')().map(r => r.id), ['a'], 'выгружаются только выбранные');
  const h2 = W.get('hyChapterBody')({ n: '5', t: 'Гидрологические условия', parts: ['list', 'qmax', 'levels', 'scour', 'bank', 'qmin'] });
  assert.ok(/пересекает 1 водный объект: 1 ручей/.test(h2) || /пересекает 1 водн/.test(h2), 'в тексте — только выбранный: ' + (h2.match(/пересекает[^.]*/) || [''])[0]);
  assert.ok(!/Расходы по ложбинам/.test(h2) && !/>ложбина</.test(h2), 'ложбины в главе нет');
  assert.strictEqual(W.get('hyOrdered')().reduce((n, g) => n + g.items.length, 0), 2, 'в списке карточек — все, как были');
});

test('ориентировочный урез по профилю: ровная полоса воды в рельефе, при съёмке дна — нет', () => {
  const sec = []; for (let x = 0; x <= 100; x += 2) { const z = x < 30 ? 2 + (30 - x) * 0.2 : x > 70 ? 2 + (x - 70) * 0.2 : 2 + Math.sin(x) * 0.05; sec.push({ x, Z: +z.toFixed(2) }); }
  const g = H.hydroGuessUrez(sec);
  assert.ok(g && Math.abs(g.Uv - 2) < 0.06, 'уровень по ровной полосе: ' + JSON.stringify(g));
  assert.ok(Math.abs(g.xl - 30) < 1.5 && Math.abs(g.xr - 70) < 1.5, 'урезы у краёв ровной полосы');
  const v = []; for (let x = 0; x <= 100; x += 5) v.push({ x, Z: 5 - Math.max(0, 4 - Math.abs(x - 50) * 0.1) });
  assert.strictEqual(H.hydroGuessUrez(v), null, 'V-образное дно (промеры) — урез не угадывается');
  const t = []; for (let x = 0; x <= 100; x += 2) { const z = x < 30 ? 2 + (30 - x) * 0.2 : x > 70 ? 2 + (x - 70) * 0.2 : 1.2 + Math.abs(x - 50) * 0.03 + Math.sin(x) * 0.1; t.push({ x, Z: +z.toFixed(2) }); }
  const gt = H.hydroGuessUrez(t);
  assert.ok(gt && gt.how === 'toe' && gt.xl < 38 && gt.xr > 62, 'пологое неровное дно — урез у подошвы берегов: ' + JSON.stringify(gt));
  const W = require('./helpers').loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js']);
  const m = W.get('hydroManning')({ section: sec, segments: [{ x0: '', x1: '', I: 1, n: 0.04 }], Q: { '1%': 20 } });
  assert.ok(/≈ урез/.test(W.get('hydroProfileChart')({ data: {} }, m, {})), 'на профиле без уровня — «≈ урез»');
  assert.strictEqual((W.get('hydroProfileChart')({ data: { Uv: 2.5 } }, m, {}).match(/>урез</g) || []).length, 2, 'с уровнем — два уреза на пересечениях');
  assert.strictEqual(H.HYDRO_QDOC, 'СП 529.1325800.2023');
});

test('размыв на профиле: линия Нр и стрелка «размыв» на графике и на листе', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro-sheet.js'], { hyScourOf: () => ({ ok: true, Hr: 0.22, hr: 1.73 }) });
  const sec = []; for (let x = 0; x <= 100; x += 2) { const z = x < 30 ? 2 + (30 - x) * 0.2 : x > 70 ? 2 + (x - 70) * 0.2 : 1.95 + Math.abs(Math.sin(x)) * 0.05; sec.push({ x, Z: +z.toFixed(2) }); }
  const m = W.get('hydroManning')({ section: sec, segments: [{ x0: '', x1: '', I: 1, n: 0.04 }], Q: { '1%': 20, '5%': 12 } });
  const r = { kind: 'ручей', num: '1', data: { Uv: 2, section: sec } };
  const svg = W.get('hydroProfileChart')(r, m, {});
  assert.ok(/Линия предельного размыва Нр: 0\.22/.test(svg) && /размыв 1\.\d+ м/.test(svg), 'график: линия и стрелка размыва');
  const txt = W.get('hydroSheetBuild')(r, m).prims.filter(q => q.t === 'text').map(q => q.s).join('|');
  assert.ok(/Линия размыва Нр = 0[.,]22/.test(txt) && /hразм = 1[.,]\d+ м/.test(txt), 'лист: линия и глубина размыва: ' + txt.match(/(размыв|hразм)[^|]*/g));
  const r0 = { kind: 'ручей', num: '1', data: { Uv: 2, section: sec, scourOnProfile: 0 } };
  assert.ok(!/предельного размыва|размыв \d/.test(W.get('hydroProfileChart')(r0, m, {})), 'галочка снята — на графике размыва нет');
  assert.ok(!/размыв|hразм/i.test(W.get('hydroSheetBuild')(r0, m).prims.filter(q => q.t === 'text').map(q => q.s).join('|')), 'галочка снята — на листе размыва нет');
  // урез: есть по умолчанию; галочка снята — нет ни уреза, ни «≈ урез по рельефу»
  assert.ok(/>урез</.test(svg) && /УВ \(урез\)/.test(txt), 'урез на графике и листе');
  const ru = { kind: 'ручей', num: '1', data: { Uv: 2, section: sec, urezOnProfile: '0' } };
  assert.ok(!/урез/.test(W.get('hydroProfileChart')(ru, m, {})), 'галочка снята — на графике уреза нет');
  assert.ok(!/урез/.test(W.get('hydroSheetBuild')(ru, m).prims.filter(q => q.t === 'text').map(q => q.s).join('|')), 'галочка снята — на листе уреза нет');
  assert.ok(!/урез/.test(W.get('hydroProfileChart')({ kind: 'ручей', num: '1', data: { section: sec, urezOnProfile: 0 } }, m, {})), 'и ≈ урез по рельефу — тоже нет');
  assert.ok(/≈ урез/.test(W.get('hydroProfileChart')({ kind: 'ручей', num: '1', data: { section: sec } }, m, {})), 'без уровня — ≈ урез по рельефу');
});

test('коэффициенты методики для водотока: поверх общих нормативов, только для него', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro-charts.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-q.js'], { toast: () => {}, hyRender: () => {}, jsq: v => JSON.stringify(String(v)) });
  const HY = W.get('HY'); HY.normsOver = {}; HY.norms = W.get('hydroNorms')({});
  const a = { id: 'a', data: { qmax: { A: 50 }, Uv: 8.33, Zbed: 7.8, h_max_uch: 0.6, H5: 10.23 } }, b = { id: 'b', data: JSON.parse(JSON.stringify({ qmax: { A: 50 }, Uv: 8.33, Zbed: 7.8, h_max_uch: 0.6, H5: 10.23 })) };
  HY.rows = [a, b];
  const q0 = W.get('hyQmaxOf')(a).Q['1%'], s0 = W.get('hyScourOf')(a).Hr;
  const saved = []; W.ctx.hySaveData = r => { saved.push(r.id); };
  W.get('hyCoefSet')('a', 'qmax', 'h0', '400');
  W.get('hyCoefSet')('a', 'scour', 'kg', '2');
  assert.strictEqual(a.data.norms.qmax.h0.value, 400); assert.deepStrictEqual(saved, ['a', 'a'], 'сохраняется водоток');
  assert.ok(W.get('hyQmaxOf')(a).Q['1%'] > q0 * 1.3, 'h₀ 400 вместо 300 — расход больше');
  assert.ok(W.get('hyScourOf')(a).Hr < s0, 'kг больше — размыв глубже');
  assert.strictEqual(W.get('hyQmaxOf')(b).Q['1%'], q0, 'у другого водотока — как было');
  const html = W.get('hyCoefBlock')(a, ['qmax', 'qmin']);
  assert.ok(/изменено для этого водотока: 1/.test(html) && /value="400"/.test(html), 'блок в шаге: изменённое отмечено');
  W.get('hyCoefSet')('a', 'qmax', 'h0', String(HY.norms.qmax.h0.value));
  assert.ok(!a.data.norms.qmax, 'вернули общее значение — запись для водотока убрана');
  W.get('hyCoefSet')('a', 'qmax', 'mu', '1:0.9 5:0.8');
  assert.strictEqual(W.get('hyNormsOf')(a).qmax.mu.value['1%'], 0.9, 'μ по обеспеченности');
  W.get('hyCoefReset')('a', ['qmax', 'scour']);
  assert.ok(!a.data.norms, 'всё как в общих');
});
test('анализ рельефа: водосбор до 20 000 км², уклоны — до 1500 км²', async () => {
  const bb = k => ({ minLat: 66, maxLat: 66 + k, minLng: 70, maxLng: 70 + k * 2.45 });   // ~ k² · 111·111·2,45·0,4 км²
  const post = b => S.api('POST', '/api/dem/analysis', b).then(r => ({ s: r.status, j: r.body || {} }));
  const a = await post({ mode: 'slope', bbox: bb(0.4) });
  if (a.s === 503) return;   // без GDAL маршрут не работает
  assert.ok(a.s === 400 && /не больше 1\s?500 км²/.test(a.j.error), 'уклоны по 2 м — до 1500 км²: ' + a.j.error);
  const w = await post({ mode: 'watershed', bbox: bb(1.6), point: [71, 66.5] });   // ~30 000 км²
  assert.ok(w.s === 400 && /20\s000/.test(w.j.error), 'водосбор больше 20 000 — нельзя: ' + w.j.error);
});

test('водосбор по рельефу: склон → «рядом русло», створ линией, длина до створа, устье', () => {
  const { execFileSync } = require('child_process'), path = require('path');
  let py = null; for (const c of ['python3.12', 'python3']) { try { execFileSync(c, ['-c', 'from osgeo import gdal; import numpy'], { stdio: 'ignore' }); py = c; break; } catch (e) {} }
  if (!py) return;
  const r = JSON.parse(execFileSync(py, [path.join(__dirname, 'hydro_basin.py')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 180000 }).trim().split(/\r?\n/).filter(l => /^\{/.test(l)).pop());
  assert.ok(r.slope_km2 < 0.05 && r.alt && r.alt.area_km2 > 1 && r.alt.dist_m < 150, 'точка на склоне — маленький водосбор и рядом русло: ' + JSON.stringify(r.alt));
  assert.ok(Math.abs(r.alt.area_km2 - r.on_km2) / r.on_km2 < 0.1, 'предложено ближайшее место русла, не ниже по течению');
  assert.strictEqual(r.on_alt, null, 'точка на русле — без предложения');
  assert.ok(r.channels === 2 && r.line_km2 >= (r.on_km2 + r.east_km2) * 0.95, 'линия створа через два русла — сумма водосборов: ' + JSON.stringify([r.line_km2, r.on_km2, r.east_km2]));
  assert.ok(r.L_km > 1.0 && r.L_km < 1.45 && r.main_line, 'длина главного русла до створа ~1,2–1,4 км: ' + r.L_km);
  assert.ok(r.mouth === 'confluence' && r.down_km > 0.15 && r.down_km < 0.45, 'приток — до впадения в главную реку: ' + r.down_km);
  assert.strictEqual(r.on_mouth, 'edge', 'главная река выходит за край области — устье дальше');
});

test('линия реки: длины по линии (до створа, общая), выгрузка — граница, створ, линии реки', () => {
  const { loadBrowser } = require('./helpers');
  const W = loadBrowser(['public/js/hydro-calc.js', 'public/js/hydro.js', 'public/js/hydro-coef.js', 'public/js/hydro-hyd.js', 'public/js/hydro-q.js']);
  const q = { basin: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[70, 66], [70.1, 66], [70.1, 66.1], [70, 66]]] } }] },
    basin_main: { type: 'LineString', coordinates: [[70.05, 66.0], [70.05, 66.09]] }, basin_down: { type: 'LineString', coordinates: [[70.05, 66.0], [70.05, 65.91]] },
    basin_stats: { area_km2: 30, outlet: [70.05, 66.0], outlet_h: 20 }, src: {} };
  W.get('_hyRiverLens')(q);
  assert.ok(Math.abs(q.L - 10.02) < 0.05 && Math.abs(q.Ltot - 20.04) < 0.1, 'длины по линиям ~10 и ~20 км: ' + [q.L, q.Ltot]);
  q.src.L = 'manual'; q.L = 12; W.get('_hyRiverLens')(q);
  assert.strictEqual(q.L, 12, 'введённая вручную длина не перетирается');
  const f = W.get('_hyBasinFeats')({ name: 'р. Тест', num: '1', data: { qmax: q } }).feats;
  assert.deepStrictEqual(f.map(x => x.geometry.type), ['Polygon', 'Point', 'LineString', 'LineString'], 'граница, створ, линии реки');
  assert.ok(/исток — створ, 12 км/.test(f[2].properties.name) && /общая длина/.test(f[3].properties.name), 'длины в подписях');
  assert.strictEqual(f[1].properties['Длина до створа, км'], 12);
});

test('DXF: линия (река, трасса) — одной полилинией, а не отрезками', () => {
  const { buildLayersDXF } = require('../dxf-writer');
  const out = buildLayersDXF({ layers: [{ name: 'РЕКА', color: 5, geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Река' }, geometry: { type: 'LineString', coordinates: [[70, 66], [70.01, 66.01], [70.02, 66.015], [70.03, 66.03]] } }] } }] });
  const s = typeof out === 'string' ? out : String(out.dxf || out.content || out);
  const ents = s.slice(s.indexOf('ENTITIES'));
  assert.ok(/\n\s*POLYLINE\s*\n/.test(ents), 'есть POLYLINE');
  assert.strictEqual((ents.match(/\n\s*VERTEX\s*\n/g) || []).length, 4, '4 вершины');
  assert.ok(!/\n\s*LINE\s*\n/.test(ents), 'без отдельных отрезков LINE');
});
