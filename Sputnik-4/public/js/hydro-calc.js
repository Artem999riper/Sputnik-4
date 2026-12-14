// ═══════════════════════════════════════════════════════════
// hydro-calc.js — расчёты вкладки «💧 Гидрология» (без DOM: работает и в браузере, и в Node для тестов).
//
//  • hydroScour      — наибольший размыв дна (Приложение И; ВСН 163-83, СТО ГУ ГГИ 08.29-2009):
//                      H₁ = Ув − hмакс.уч;  Dг = 0,1·kг·(H5% − Ув);  Hразм = H₁ − Dг − δг;  hразм = Zдна − Hразм
//  • hydroBankShift  — смещение берега (табл. 5.23; ВСН 163-83 п. 6.6):
//                      Lб = k·Cмакс·Тпр·(Нмакс − Н)/(Нпл − Н),  α₀ = α₁ + α₂,  k — по α₀
//  • hydroManning    — гидравлика морфоствора (Приложение Ж): по участкам W, B, Hср = W/B,
//                      V = Hср^(2/3)·√I / n (Маннинг), Q = W·V; уровни по расходам — по кривой Q(H)
//  • hydroClassify / hydroEnvelope / hydroScourSTO — схема СТО (модуль «Расчёт предельного размыва»):
//                      классификация перехода, огибающая совмещённых поперечников, ППР по СТО.
// Нормативы — HYDRO_NORMS_DEFAULT; у каждой величины source и verified (непроверенные дают предупреждение).
// ═══════════════════════════════════════════════════════════
(function (root) {
  'use strict';
  const round = (v, n = 2) => (v == null || !Number.isFinite(+v) ? v : Math.round(v * 10 ** n) / 10 ** n);
  const num = v => (v === '' || v == null ? null : Number.isFinite(+String(v).replace(',', '.')) ? +String(v).replace(',', '.') : null);
  const clone = o => JSON.parse(JSON.stringify(o));

  const NORMS = {
    scour: {
      A: { value: 0.1, source: 'ВСН 163-83, ф. Δг = 0,1·kг·(H5% − H)', verified: true },
      kg: { value: 1.3, source: 'ВСН 163-83 / СТО п. 10.13: kг = 1,3', verified: true },
      delta: { value: 0.1, source: 'ВСН 163-83 п. 8.13: погрешность глубин δг', verified: true },
      // Книга 4 Программы ИГМИ: минимальный размыв 0,5 м. В отчёте по ВСН не применяется — по умолчанию выкл.
      minDh: { value: 0.5, enabled: false, source: 'Книга 4: минимальный вертикальный размыв', verified: true },
    },
    bank: {
      periods: { value: [28, 63], source: 'ТЗ п. 9.10: срок прогноза, лет', verified: true },
      roundF: { value: 2, source: 'округление (Нмакс − Н)/(Нпл − Н) до сотых, как в отчёте', verified: true },
      // k по углу разворота излучины α₀, град (ВСН 163-83 / СТО табл. 9.6). Со скана — сверить!
      kTable: { points: [[10, 0.1], [40, 0.4], [100, 0.8], [125, 0.9], [160, 1.0], [170, 1.0], [260, 0.7]], source: 'k по α₀ (ВСН 163-83 / СТО табл. 9.6), со скана', verified: false },
    },
    manning: {
      step: { value: 0.1, source: 'шаг уровней кривых Q(H), м', verified: true },
    },
    // максимальные расходы весеннего половодья — редукционная формула (СП 529.1325800.2023, раздел 7; заменил СП 33-101-2003)
    // Q = K₀·h₀·Kp·μ·δл·δб·δо·A/(A + A₁)^n; Kp — Пирсон III по Cv·KCv и Cs/Cv
    qmax: {
      h0: { value: 300, source: 'h₀ — средний слой половодья, мм', verified: true },
      K0: { value: 0.006, source: 'K₀ — коэффициент дружности половодья', verified: true },
      Cv: { value: 0.2, source: 'Cv слоя стока', verified: true },
      CsCv: { value: 4, source: 'Cs/Cv', verified: true },
      n: { value: 0.17, source: 'n — показатель редукции (подобрано по таблице расходов прошлого отчёта)', verified: false },
      A1: { value: 1, source: 'A₁ — дополнительная площадь, км²', verified: false },
      mu: { value: { '1%': 0.98, '2%': 0.98, '3%': 0.955, '5%': 0.95, '10%': 0.925 }, source: 'μ по обеспеченности (подобрано по таблице расходов прошлого отчёта)', verified: false },
      kcv: { value: [[100, 1.25], [200, 1.15], [1e12, 1.0]], source: 'KCv по площади водосбора, км² (до … — значение; подобрано по таблице расходов прошлого отчёта)', verified: false },
    },
    // Приложение К: минимальный 30-суточный сток летне-осенней межени, Q = a·A^b (по обеспеченности)
    qmin: {
      ab: { value: { '75%': [6.157e-6, 1.658], '80%': [2.456e-6, 1.671], '95%': [4.017e-6, 1.626], '97%': [1.706e-6, 1.623] }, source: 'Q = a·A^b (подобрано по таблице минимального стока прошлого отчёта; база — 10⁻⁶·35·A^1,62 × переходные коэффициенты [14])', verified: false },
    },
    // схема СТО (модуль «Расчёт предельного размыва», norms.js)
    sto: {
      classification: {
        underwaterMinWidth: { value: 10, source: 'Книга 4, ППР/ЛППР', verified: true },
        underwaterDepthWidth: { value: 25, source: 'Книга 4, ППР/ЛППР', verified: true },
        underwaterMinDepth: { value: 1.5, source: 'Книга 4, ППР/ЛППР', verified: true },
        fullSchemeWidth: { value: 30, source: 'Книга 4, позиции СБЦ', verified: true },
      },
      dhMin: { value: 0.5, source: 'Книга 4: минимальный вертикальный размыв 0,5 м', verified: true },
      servicePeriod: { trench: { value: 25, source: 'СТО п. 4.6', verified: false }, hdd: { value: 75, source: 'СТО п. 4.6 (при ННБ — раздел 11)', verified: false } },
      ripples: { A: { value: 0.1, source: 'СТО п. 10.13, ф. 10.4', verified: false }, k_r: { value: 1.3, source: 'СТО п. 10.13', verified: false } },
      k3: { longInterval: { value: 1.2, source: 'СТО п. 10.6 (интервал > 10 лет)', verified: false }, shortOrCalc: { value: 2.0, source: 'СТО п. 10.6 (≤ 10 лет, расчёт или аналог)', verified: false }, intervalYears: { value: 10, source: 'СТО п. 10.6', verified: false } },
      browMin: { value: 20, source: 'СТО п. 10.10', verified: false },
      meanderA: { sameRiver: { value: 1.5, source: 'СТО п. 10.11', verified: false }, otherRiver: { value: 2.0, source: 'СТО п. 10.11', verified: false } },
      table96: { source: 'СТО табл. 9.6 (неполная, со скана)', verified: false, points: [[10, 0.1], [40, 0.4], [100, 0.8], [125, 0.9], [170, 1.0], [260, 0.7]] },
      table92: { source: 'СТО табл. 9.2', verified: false, H: null, d: null, V0: null },
      table93: { source: 'СТО табл. 9.3 / ф. 9.5', verified: false, H: null, d: null, V0: null },
      table94: { source: 'СТО табл. 9.4', verified: false, rows: null },
      geometry: { sideSlopeM: { value: 2, source: 'принято по умолчанию, уточнить по рис. 10.2', verified: false }, gridStep: { value: 0.5, source: 'шаг сетки огибающей, м', verified: true } },
    },
  };
  // нормативы с правками админа (app_settings.hydro_norms) поверх умолчаний
  function hydroNorms(over) {
    const n = clone(NORMS);
    const merge = (a, b) => { if (!b || typeof b !== 'object') return; Object.keys(b).forEach(k => { if (b[k] == null) return; if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], b[k]); else a[k] = b[k]; }); };
    merge(n, over);
    return n;
  }

  /* ── утилиты ── */
  function interp1(points, x) {
    if (!points || !points.length) return null;
    if (x <= points[0][0]) return points[0][1];
    const last = points[points.length - 1];
    if (x >= last[0]) return last[1];
    for (let i = 1; i < points.length; i++) {
      const [x1, y1] = points[i];
      if (x <= x1) { const [x0, y0] = points[i - 1]; return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
    }
    return last[1];
  }
  function bracket(axis, v) {
    if (v <= axis[0]) return [0, 0];
    if (v >= axis[axis.length - 1]) return [axis.length - 2, 1];
    for (let i = 1; i < axis.length; i++) if (v <= axis[i]) return [i - 1, (v - axis[i - 1]) / (axis[i] - axis[i - 1])];
    return [axis.length - 2, 1];
  }
  function interp2(table, H, d) {
    if (!table || !table.H || !table.d || !table.V0 || table.H.length < 2 || table.d.length < 2) return null;
    const [i, ti] = bracket(table.H, H), [j, tj] = bracket(table.d, d);
    const v00 = table.V0[i][j], v01 = table.V0[i][j + 1], v10 = table.V0[i + 1][j], v11 = table.V0[i + 1][j + 1];
    if ([v00, v01, v10, v11].some(v => v == null)) return null;
    return (1 - ti) * ((1 - tj) * v00 + tj * v01) + ti * ((1 - tj) * v10 + tj * v11);
  }
  const zAt = (section, x) => interp1(section.map(p => [p.x, p.Z]), x);
  const unverified = used => [...new Set(used.filter(c => c && c.verified === false).map(c => c.source))];
  const finishW = (warnings, used) => { const u = unverified(used); if (u.length) warnings.push('Использованы непроверенные нормативы: ' + u.join('; ')); return { warnings, blocking: warnings.some(w => w.startsWith('⛔')) }; };

  /* ══════════ Приложение И: наибольший размыв дна (ВСН 163-83) ══════════
     c: { Uv — отметка уровня воды в створе (на день съёмки), Zbed — отметка дна мин. в створе,
          h_max_uch — макс. глубина на участке (макроформе), H5 — отметка уровня 5 % ВП } */
  function hydroScour(c, norms) {
    const N = (norms || hydroNorms()).scour, warnings = [], used = [N.A, N.kg, N.delta];
    const Uv = num(c.Uv), Zbed = num(c.Zbed), H5 = num(c.H5);
    let hmax = num(c.h_max_uch);
    if (Uv == null) warnings.push('⛔ Нет отметки уровня воды в створе (Ув)');
    if (Zbed == null) warnings.push('⛔ Нет отметки дна в створе');
    if (H5 == null) warnings.push('⛔ Нет отметки уровня 5 % обеспеченности');
    if (warnings.length) return Object.assign({ ok: false }, finishW(warnings, used));
    const h_izm = Uv - Zbed;
    if (h_izm < -1e-9) warnings.push('Отметка дна выше уровня воды — проверьте исходные данные');
    if (hmax == null) { hmax = Math.max(0, h_izm); warnings.push('Макс. глубина на участке не задана — принята глубина в створе'); }
    else if (hmax < h_izm - 0.005) warnings.push(`Макс. глубина на участке (${round(hmax)}) меньше глубины в створе (${round(h_izm)}) — проверьте`);
    const H1 = Uv - hmax;
    let dh5 = H5 - Uv;
    if (dh5 < 0) { warnings.push('Уровень 5 % ниже уровня на день съёмки — Δг принята 0'); dh5 = 0; }
    const coef = N.A.value * N.kg.value;
    const Dg = coef * dh5;
    let Hr = H1 - Dg - N.delta.value, hr = Zbed - Hr, limited = null;
    if (N.minDh && N.minDh.enabled && hr < N.minDh.value) { used.push(N.minDh); Hr = Zbed - N.minDh.value; hr = N.minDh.value; limited = 'min'; }
    return Object.assign({ ok: true, Uv, Zbed, h_izm: round(h_izm), h_max_uch: round(hmax), H1: round(H1), H5, coef: round(coef, 3), Dg: round(Dg), delta: N.delta.value, Hr: round(Hr), hr: round(hr), limited }, finishW(warnings, used));
  }

  /* ══════════ Таблица 5.23: смещение берега (ВСН 163-83 п. 6.6) ══════════
     c: { a1, a2 — углы, °; k (необязательно — иначе по α₀); Cmax, м/год; Hmax, Hpl, H, м; periods: [лет] } */
  function hydroBankShift(c, norms) {
    const N = (norms || hydroNorms()).bank, warnings = [], used = [];
    const a1 = num(c.a1), a2 = num(c.a2), Cmax = num(c.Cmax), Hmax = num(c.Hmax), Hpl = num(c.Hpl), H = num(c.H);
    const a0 = a1 != null && a2 != null ? a1 + a2 : num(c.a0);
    let k = num(c.k);
    if (k == null) { if (a0 == null) warnings.push('⛔ Нет углов излучины α₁, α₂ (или k)'); else { k = interp1(N.kTable.points, a0); used.push(N.kTable); } }
    if (Cmax == null) warnings.push('⛔ Нет Cмакс (скорость плановых деформаций по аналогу)');
    if (Hmax == null || Hpl == null || H == null) warnings.push('⛔ Нужны глубины Нмакс, Нпл и Н');
    else if (Hpl - H <= 0) warnings.push('⛔ Нпл должна быть больше Н');
    const periods = (Array.isArray(c.periods) && c.periods.length ? c.periods : N.periods.value).map(num).filter(v => v > 0);
    if (warnings.some(w => w.startsWith('⛔'))) return Object.assign({ ok: false, a0, k: round(k, 3) }, finishW(warnings, used));
    // множитель глубин округляется до сотых до умножения — как в расчётах отчёта (табл. 5.23: 0,65 → 65,5 м)
    const f0 = (Hmax - H) / (Hpl - H), f = N.roundF && N.roundF.value != null ? round(f0, N.roundF.value) : f0;
    if (f > 1) warnings.push('Нмакс больше Нпл — множитель глубин больше 1, проверьте');
    const L = periods.map(T => ({ T, L: round(k * Cmax * T * f, 1) }));
    return Object.assign({ ok: true, a0, k: round(k, 3), f: round(f, 3), L }, finishW(warnings, used));
  }

  /* ══════════ Приложение Ж: гидравлика морфоствора (Маннинг) ══════════
     section: [{x, Z}] по возрастанию x (расстояние, м; отметка, мБС)
     segments: [{name, x0, x1, n, I}] — участки (I — уклон, ‰); без них — весь створ одним участком
     Вода в участке: между отметкой дна и уровнем H; на границе участка — вертикальная стенка (как в программах
     гидравлического расчёта). Hср = W/B, V = Hср^(2/3)·√(I/1000)/n, Q = W·V. */
  function _wetAt(section, x0, x1, H) {
    let W = 0, B = 0;
    for (let i = 1; i < section.length; i++) {
      let a = section[i - 1], b = section[i];
      if (b.x <= x0 || a.x >= x1 || b.x === a.x) continue;
      // обрезка отрезка по границам участка
      const cut = (p, q, x) => ({ x, Z: p.Z + (q.Z - p.Z) * (x - p.x) / (q.x - p.x) });
      if (a.x < x0) a = cut(a, b, x0);
      if (b.x > x1) b = cut(section[i - 1], b, x1);
      const d1 = H - a.Z, d2 = H - b.Z, dx = b.x - a.x;
      if (d1 <= 0 && d2 <= 0) continue;
      if (d1 >= 0 && d2 >= 0) { W += (d1 + d2) / 2 * dx; B += dx; continue; }
      const t = d1 / (d1 - d2), xw = dx * (d1 > 0 ? t : 1 - t), dd = d1 > 0 ? d1 : d2;   // частично затоплен
      W += dd * xw / 2; B += xw;
    }
    return { W, B };
  }
  function hydroManningAt(section, segments, H) {
    let W = 0, B = 0, Q = 0;
    const parts = segments.map(s => {
      const w = _wetAt(section, s.x0, s.x1, H);
      const h = w.B > 0 ? w.W / w.B : 0, V = h > 0 && s.n > 0 && s.I > 0 ? Math.pow(h, 2 / 3) * Math.sqrt(s.I / 1000) / s.n : 0, q = w.W * V;
      W += w.W; B += w.B; Q += q;
      return { name: s.name, W: w.W, B: w.B, h, V, Q: q };
    });
    return { H, W, B, h: B > 0 ? W / B : 0, V: W > 0 ? Q / W : 0, Q, parts };
  }
  function hydroManning(c, norms) {
    const N = (norms || hydroNorms()).manning, warnings = [];
    const section = (c.section || []).map(p => ({ x: num(p.x), Z: num(p.Z) })).filter(p => p.x != null && p.Z != null).sort((a, b) => a.x - b.x);
    if (section.length < 3) return { ok: false, warnings: ['⛔ Нет поперечника (нужно не меньше 3 точек)'], blocking: true };
    const xmin = section[0].x, xmax = section[section.length - 1].x;
    let segments = (c.segments || []).map(s => ({ name: s.name || '', x0: num(s.x0), x1: num(s.x1), n: num(s.n), I: num(s.I) }));
    if (!segments.length) segments = [{ name: '1', x0: xmin, x1: xmax, n: num(c.n), I: num(c.I) }];
    segments.forEach((s, i) => {
      if (s.x0 == null) s.x0 = xmin; if (s.x1 == null) s.x1 = xmax;
      if (!(s.n > 0)) warnings.push(`⛔ Участок ${s.name || i + 1}: не задан коэффициент шероховатости n`);
      if (!(s.I > 0)) warnings.push(`⛔ Участок ${s.name || i + 1}: не задан уклон I, ‰`);
    });
    if (warnings.some(w => w.startsWith('⛔'))) return { ok: false, warnings, blocking: true };
    const zmin = Math.min(...section.filter(p => segments.some(s => p.x >= s.x0 && p.x <= s.x1)).map(p => p.Z));
    const zEdge = Math.min(section[0].Z, section[section.length - 1].Z);
    const step = num(c.step) || N.step.value;
    const h0 = num(c.Hmin) != null ? num(c.Hmin) : Math.floor(zmin / step + 1e-9) * step;
    const h1 = num(c.Hmax) != null ? num(c.Hmax) : zEdge;
    const curve = [];
    for (let H = h0; H <= h1 + 1e-9 && curve.length < 2000; H = round(H + step, 6)) curve.push(hydroManningAt(section, segments, round(H, 6)));
    // уровни по расходам: линейно по таблице кривой Q(H), как снимают с графика
    const Qs = c.Q || {}, levels = {};
    Object.keys(Qs).forEach(p => {
      const q = num(Qs[p]); if (q == null) return;
      const top = curve[curve.length - 1];
      if (!top || q > top.Q) { warnings.push(`Q${p} = ${q} м³/с больше расхода при уровне бровки (${top ? round(top.Q) : '—'}) — створ мал, продлите поперечник`); return; }
      let i = curve.findIndex(r => r.Q >= q); if (i <= 0) i = 1;
      const a = curve[i - 1], b = curve[i], t = b.Q === a.Q ? 0 : (q - a.Q) / (b.Q - a.Q);
      const L = x => a[x] + (b[x] - a[x]) * t;
      levels[p] = { Q: q, H: round(L('H')), W: round(L('W')), V: round(L('V')), B: round(L('B')) };
    });
    const rr = r => ({ H: round(r.H), W: round(r.W), B: round(r.B), h: round(r.h), V: round(r.V), Q: round(r.Q) });
    // для листа (как в отчёте): кривые — от дна до уровня 1 % с запасом в два шага, а не до бровки
    const lvH = Object.values(levels).map(l => l.H), top = lvH.length ? Math.ceil((Math.max(...lvH) + 2 * step) / step - 1e-9) * step : Infinity;
    const shown = curve.filter(r => r.H <= top + 1e-9);
    return { ok: true, section, segments, zmin, curve: curve.map(rr), curvePart0: curve.map(r => rr(Object.assign({ H: r.H }, r.parts[0]))),
      chart: shown.map(rr), chartPart0: shown.map(r => rr(Object.assign({ H: r.H }, r.parts[0]))), levels, warnings, blocking: false };
  }

  /* ══════════ Приложения Г, Д и К: расходы ══════════ */
  // регуляризованная неполная гамма-функция P(a, x)
  function _lgamma(z) { const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7]; if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - _lgamma(1 - z); z -= 1; let x = c[0]; for (let i = 1; i < g + 2; i++) x += c[i] / (z + i); const t = z + g + 0.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x); }
  function _gammaP(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) { let s = 1 / a, t = s, n = a; for (let i = 0; i < 500; i++) { n++; t *= x / n; s += t; if (Math.abs(t) < Math.abs(s) * 1e-14) break; } return s * Math.exp(-x + a * Math.log(x) - _lgamma(a)); }
    let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; d = Math.abs(d) < 1e-300 ? 1e300 : 1 / d; c = b + an / c; h *= d * c; if (Math.abs(d * c - 1) < 1e-14) break; }
    return 1 - Math.exp(-x + a * Math.log(x) - _lgamma(a)) * h;
  }
  // модульный коэффициент Kp распределения Пирсона III (обеспеченность p — доля превышения)
  function hydroKp(p, Cv, Cs) {
    if (!(Cs > 0)) { // нормальное
      let lo = -10, hi = 10; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2, F = 0.5 * (1 + _erf(m / Math.SQRT2)); if (1 - F > p) lo = m; else hi = m; } return 1 + Cv * (lo + hi) / 2;
    }
    const a = 4 / (Cs * Cs); let lo = 0, hi = a + 60 * Math.sqrt(a) + 60;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (1 - _gammaP(a, m) > p) lo = m; else hi = m; }
    return 1 + Cv * ((lo + hi) / 2 - a) / Math.sqrt(a);
  }
  function _erf(x) { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }
  const HYDRO_QMAX_P = ['1%', '2%', '3%', '5%', '10%'], HYDRO_QMIN_P = ['75%', '80%', '95%', '97%'];
  // c: { A, KCv?, fl, fb, fo, dl, db, do } — δ по умолчанию 1
  function hydroQmax(c, norms) {
    const N = (norms || hydroNorms()).qmax, warnings = [], used = [N.n, N.A1, N.mu];
    const A = num(c.A);
    if (A == null || !(A > 0)) return { ok: false, warnings: ['⛔ Нет площади водосбора A'], blocking: true };
    let KCv = num(c.KCv);
    if (KCv == null) { KCv = (N.kcv.value.find(([lim]) => A < lim) || [0, 1])[1]; used.push(N.kcv); }
    const Cv = N.Cv.value * KCv, Cs = N.CsCv.value * Cv, d = ['dl', 'db', 'do'].map(k => num(c[k]) ?? 1).reduce((x, y) => x * y, 1);
    const red = A / Math.pow(A + N.A1.value, N.n.value), Q = {}, Kp = {};
    HYDRO_QMAX_P.forEach(p => { const k = hydroKp(parseFloat(p) / 100, Cv, Cs), mu = (N.mu.value || {})[p] ?? 1; Kp[p] = round(k, 3); Q[p] = N.K0.value * N.h0.value * k * mu * d * red; });
    const fix = v => (v >= 100 ? round(v, 0) : v >= 10 ? round(v, 1) : round(v, 2));
    Object.keys(Q).forEach(p => { Q[p] = fix(Q[p]); });
    return Object.assign({ ok: true, A, KCv, Cv: round(Cv, 3), Cs: round(Cs, 3), Kp, Q }, finishW(warnings, used));
  }
  function hydroQmin(c, norms) {
    const N = (norms || hydroNorms()).qmin, A = num(c.A);
    if (A == null || !(A > 0)) return { ok: false, warnings: ['⛔ Нет площади водосбора A'], blocking: true };
    const Q = {}; HYDRO_QMIN_P.forEach(p => { const ab = (N.ab.value || {})[p]; if (ab) { const v = ab[0] * Math.pow(A, ab[1]); Q[p] = v >= 1 ? round(v, 2) : +v.toPrecision(v >= 0.001 ? 2 : 1); } });
    return Object.assign({ ok: true, A, Q }, finishW([], [N.ab]));
  }

  /* ══════════ Схема СТО (модуль «Расчёт предельного размыва») ══════════ */
  const CLASS = { NONE: 'NONE', LPPR: 'LPPR', PPR_REDUCED: 'PPR_REDUCED', PPR_FULL: 'PPR_FULL', LPPR_RAVINE: 'LPPR_RAVINE', LAKE: 'LAKE_THERMOABRASION' };
  const CLASS_RU = { NONE: 'не определяется', LPPR: 'ЛППР', PPR_REDUCED: 'ППР (сокращённая схема)', PPR_FULL: 'ППР (полная схема)', LPPR_RAVINE: 'ЛППР дна оврага', LAKE_THERMOABRASION: 'термоабразия (озеро)' };
  function hydroClassify(c, norms) {
    const n = (norms || hydroNorms()).sto.classification, t = c.object_type;
    if (t === 'морфоствор') return { cls: CLASS.NONE, reason: 'Отдельный морфоствор — деформации не определяются' };
    if (t === 'лощина' || t === 'ложбина') return { cls: CLASS.NONE, reason: 'Лощина/падь/ложбина стока — размыв не рассчитывается', planWarning: true };
    if (t === 'овраг') return c.active_erosion ? { cls: CLASS.LPPR_RAVINE, reason: 'Овраг с активной линейной эрозией — ЛППР дна оврага' } : { cls: CLASS.NONE, reason: 'Овраг без активной линейной эрозии — размыв не определяется', planWarning: true };
    if (t === 'озеро') return { cls: CLASS.LAKE, reason: 'Озеро — оценка термоабразии' };
    if (c.has_channel === false && c.sod_covered && !c.active_erosion) return { cls: CLASS.NONE, reason: 'Русло отсутствует, сток плоскостной, дно задерновано, эрозии нет — деформации не определяются', planWarning: true };
    const B = num(c.B_ws), H = num(c.H_stv);
    if (B == null) return { cls: null, reason: '⛔ Не задана ширина по урезу (B) — класс перехода не определён' };
    if (B >= n.fullSchemeWidth.value) return { cls: CLASS.PPR_FULL, reason: `Ширина ${B} м ≥ ${n.fullSchemeWidth.value} м — полная схема` };
    const underwater = B > n.underwaterDepthWidth.value || (B >= n.underwaterMinWidth.value && B <= n.underwaterDepthWidth.value && H != null && H >= n.underwaterMinDepth.value);
    return underwater ? { cls: CLASS.PPR_REDUCED, reason: `Подводный переход (B=${B} м, H=${H} м) — ППР` } : { cls: CLASS.LPPR, reason: `Не подводный переход (B=${B} м, H=${H ?? '—'} м) — ЛППР` };
  }
  // огибающая совмещённых поперечников (по середине между урезами); пустое пересечение → null
  function hydroEnvelope(sections, step) {
    const shifted = sections.map(({ section, edgeL, edgeR }) => { const mid = (edgeL + edgeR) / 2; return section.map(p => ({ x: p.x - mid, Z: p.Z })); });
    const xmin = Math.max(...shifted.map(s => s[0].x)), xmax = Math.min(...shifted.map(s => s[s.length - 1].x));
    if (!(xmax > xmin)) return null;
    const out = [];
    for (let x = xmin; x <= xmax + 1e-9; x += step) out.push({ x: round(x, 3), Z: Math.min(...shifted.map(s => zAt(s, x))) });
    return out;
  }
  // ППР по схеме СТО (п. 9–10): глубина + гряды + огибающая, ограничения 0,5 м / скала / ручная отметка, плановый сдвиг бровок
  function hydroScourSTO(c, norms) {
    const NN = norms || hydroNorms(), S = NN.sto, warnings = [], used = [S.dhMin];
    const res = { id: c.id, pk: c.pk };
    const k = hydroClassify(c, NN);
    res.class = k.cls; res.classRu = CLASS_RU[k.cls] || '—'; res.classReason = k.reason;
    if (!k.cls) { warnings.push(k.reason); return Object.assign(res, finishW(warnings, used)); }
    if (k.planWarning) res.planNote = 'Без должной рекультивации и водоотведения/водопропуска при строительстве и эксплуатации возможна интенсификация эрозионных процессов.';
    if (k.cls === CLASS.NONE) return Object.assign(res, finishW(warnings, used), { justification: res.classReason + (res.planNote ? '. ' + res.planNote : '') });
    const Zwl = num(c.Z_wl);
    if (Zwl == null || !c.date_wl) warnings.push('⛔ Нет уровня воды на день промера (Z_wl, date_wl)');
    if (Zwl == null) return Object.assign(res, finishW(warnings, used));
    if (k.cls === CLASS.LAKE) {
      if (c.lake && c.lake.Z_slopeFoot != null) { res.Z_ppr = c.lake.Z_slopeFoot; res.planShift = c.lake.planShift || null; res.method = 'Термоабразия: отметка подошвы берегового склона котловины по промерам'; }
      else warnings.push('⛔ Не задана отметка подошвы берегового склона (lake.Z_slopeFoot)');
      return Object.assign(res, finishW(warnings, used));
    }
    if ((k.cls === CLASS.PPR_REDUCED || k.cls === CLASS.PPR_FULL) && !(c.cross_section && c.cross_section.length > 1)) warnings.push('⛔ Нет поперечника в створе — построение ППР невозможно');
    if (!c.levels || !c.levels['5%']) warnings.push('⛔ Нет расчётного уровня 5% ВП');
    // наибольшая глубина
    let mx = null;
    (c.soundings || []).forEach(p => { const z = (p.Z_wl != null ? p.Z_wl : Zwl) - p.H; if (!mx || z < mx.Z) mx = { Z: z, H: Zwl - z, from: 'промеров' }; });
    (c.long_profile || []).forEach(p => { if (!mx || p.Z < mx.Z) mx = { Z: p.Z, H: Zwl - p.Z, from: 'продольного профиля' }; });
    if (!mx) { warnings.push('⛔ Нет промеров/продольного профиля — наибольшая глубина не определена'); return Object.assign(res, finishW(warnings, used)); }
    res.Z_max = round(mx.Z); res.H_max = round(mx.H);
    const Z5 = c.levels && c.levels['5%'] ? c.levels['5%'].Z : null, H5 = Z5 != null ? Z5 - mx.Z : null, V5 = c.levels && c.levels['5%'] ? c.levels['5%'].V_avg : null;
    // неразмывающая скорость
    let v0 = null;
    if (c.V0_manual != null) v0 = { V0: c.V0_manual };
    else {
      const layers = (c.geo_layers || []).slice().sort((a, b) => b.top - a.top), layer = layers.find(l => l.bed) || layers.find(l => l.d50 != null || l.kind === 'скальный');
      if (!layer) warnings.push('Нет данных о грунте дна (d50) — проверка подвижности пропущена');
      else if (layer.kind === 'скальный') { const row = (S.table94.rows || []).find(r => r.rock === layer.lithology); if (row) v0 = { V0: row.V0, layer }; else warnings.push(`Таблица 9.4 не заполнена для «${layer.lithology}» — задайте V0 вручную`); }
      else { const t = layer.kind === 'гравий' ? S.table93 : S.table92, V0 = interp2(t, H5 ?? mx.H, layer.d50); if (V0 == null) warnings.push(`${t.source} не заполнена — задайте V0 вручную`); else { v0 = { V0, layer }; used.push(t); } }
    }
    if (v0) { res.V0 = round(v0.V0); res.V5 = V5; res.mobile = V5 != null ? V5 >= v0.V0 : null; }
    let dr = 0;
    if (k.cls !== CLASS.LPPR_RAVINE) { used.push(S.ripples.A, S.ripples.k_r); dr = H5 != null ? Math.max(0, S.ripples.A.value * S.ripples.k_r.value * (H5 - mx.H)) : 0; }
    res.dr = round(dr);
    let T = null;
    if (!c.laying_method) warnings.push('Не задан способ прокладки (траншея/ННБ) — срок прогноза не определён');
    else { T = (c.laying_method === 'ННБ' ? S.servicePeriod.hdd : S.servicePeriod.trench).value + (num(c.T_design_build) || 0); used.push(c.laying_method === 'ННБ' ? S.servicePeriod.hdd : S.servicePeriod.trench); if (c.laying_method === 'ННБ') warnings.push('ННБ: по СТО применяется раздел 11, а не 10 — проверьте схему построения'); }
    res.T_pr = T;
    let bottom = mx.Z - dr;
    if (k.cls === CLASS.PPR_FULL) {
      if (c.upstream_sections && c.upstream_sections.length) {
        const env = hydroEnvelope(c.upstream_sections, S.geometry.gridStep.value);
        if (!env) warnings.push('⛔ Поперечники выше створа не перекрываются после совмещения — огибающая не построена');
        else { const mid = (c.edges.left + c.edges.right) / 2, seasonal = num(c.seasonal_dz) || 0; bottom = env.map(p => ({ x: p.x + mid, Z: p.Z - seasonal - dr })); res.envelope = bottom; res.seasonal_dz = seasonal; }
      } else warnings.push('Полная схема: нет поперечников выше створа — огибающая не построена, принята горизонталь');
    }
    const Z0 = typeof bottom === 'number' ? bottom : Math.min(...bottom.map(p => p.Z));
    let Zbed = mx.Z;
    if (c.cross_section && c.cross_section.length) { const ch = c.edges ? c.cross_section.filter(p => p.x >= c.edges.left && p.x <= c.edges.right) : c.cross_section; if (ch.length) Zbed = Math.min(...ch.map(p => p.Z)); }
    let Zppr = Z0, dh = Zbed - Zppr; const limited = [];
    if (dh < S.dhMin.value) { if (dh < 0) warnings.push('Расчётная отметка размыва выше дна в створе — проверьте исходные данные'); Zppr = Zbed - S.dhMin.value; dh = S.dhMin.value; limited.push('min_0.5'); }
    if (res.mobile === false && !limited.length) warnings.push(`V(5%)=${V5} м/с < V0=${res.V0} м/с: грунт дна неподвижен — можно принять минимальный размыв ${S.dhMin.value} м (инженерное решение, обосновать)`);
    const hard = (c.geo_layers || []).filter(l => l.hard_to_erode && l.kind === 'скальный'), Zhard = hard.length ? Math.max(...hard.map(l => l.top)) : null;
    if (Zhard != null && Zhard > Zppr) { Zppr = Zhard; dh = Zbed - Zppr; limited.push('rock'); }
    if ((c.geo_layers || []).some(l => l.hard_to_erode && l.kind !== 'скальный')) warnings.push('Флаг «неразмываемый» проигнорирован для нескальных грунтов (Книга 4 ограничивает размыв только скальными)');
    if (c.override && c.override.Z_ppr != null) { if (!c.override.justification) warnings.push('⛔ Ручная отметка ППР без обоснования'); Zppr = c.override.Z_ppr; dh = Zbed - Zppr; limited.push('manual'); }
    Object.assign(res, { Z_bed: round(Zbed), Z_ppr: round(Zppr), dh: round(dh), limited_by: limited.length ? limited : ['none'] });
    return Object.assign(res, finishW(warnings, used));
  }

  // ── ориентировочный урез по профилю (по рельефу) ──
  // Вода в модели рельефа ArcticDEM — ровная полоса у дна (снимок отражения от воды даёт почти постоянную отметку),
  // берега над ней поднимаются. Перебираем уровень от дна вверх: ширина «затопленного» участка вокруг самой низкой
  // точки растёт рывком, когда уровень доходит до ровной полосы воды, а дальше — плавно по берегам. Берём уровень,
  // при котором прирост ширины на сантиметр наибольший, и проверяем, что там действительно ровно (разброс ≤ 0,2 м).
  // Для съёмки с настоящим дном (промеры) ровной полосы нет — тогда null, урез указывается вручную.
  function hydroGuessUrez(sec) {
    if (!Array.isArray(sec) || sec.length < 4) return null;
    const P = sec.filter(p => Number.isFinite(+p.x) && Number.isFinite(+p.Z)).map(p => ({ x: +p.x, Z: +p.Z }));
    if (P.length < 4) return null;
    let iMin = 0; P.forEach((p, i) => { if (p.Z < P[iMin].Z) iMin = i; });
    const zmin = P[iMin].Z, zmax = Math.max(...P.map(p => p.Z));
    if (zmax - zmin < 0.3) return null;
    const cross = h => {   // границы участка ниже h вокруг iMin (с интерполяцией)
      let l = iMin, r = iMin;
      while (l > 0 && P[l - 1].Z <= h) l--;
      while (r < P.length - 1 && P[r + 1].Z <= h) r++;
      const xl = l > 0 ? P[l - 1].x + (P[l].x - P[l - 1].x) * (h - P[l - 1].Z) / ((P[l].Z - P[l - 1].Z) || 1) : P[0].x;
      const xr = r < P.length - 1 ? P[r].x + (P[r + 1].x - P[r].x) * (h - P[r].Z) / ((P[r + 1].Z - P[r].Z) || 1) : P[P.length - 1].x;
      return { xl, xr, l, r, edge: l === 0 || r === P.length - 1 };
    };
    const step = 0.02, top = Math.min(zmax, zmin + Math.max(1.5, (zmax - zmin) * 0.25));
    let best = null, prevW = 0;
    for (let h = zmin + step; h <= top; h += step) {
      const c = cross(h), w = c.xr - c.xl, dw = w - prevW; prevW = w;
      if (c.edge) break;
      if (!best || dw > best.dw) best = { h, dw, c, w };
    }
    // 1) ровная полоса воды (вода в рельефе ArcticDEM): разброс до 0,15 м — уверенно
    let flat = null;
    if (best && best.w >= 3) {
      const inside = P.filter(p => p.x >= best.c.xl - 1e-6 && p.x <= best.c.xr + 1e-6);
      const spread = Math.max(...inside.map(p => p.Z)) - Math.min(...inside.map(p => p.Z));
      if (inside.length >= 3 && spread <= 0.35) {
        const Uv = inside.reduce((a, p) => a + p.Z, 0) / inside.length, c = cross(Math.max(...inside.map(p => p.Z)) + 0.005);
        flat = { Uv: round(Uv), xl: round(c.xl), xr: round(c.xr), width: round(c.xr - c.xl), spread: round(spread), how: 'flat' };
        if (spread <= 0.15) return flat;
      }
    }
    // 2) подошвы берегов: от самой низкой точки в обе стороны, пока дно пологое (уклон < 8 %); где начинается
    //    крутой берег — там примерно урез (вода стоит у подошвы берегов)
    //    уклон меряем на базе ~5 м, чтобы шум рельефа не принимался за берег
    const toe = dir => { let i = iMin;
      while (i + dir >= 0 && i + dir < P.length) {
        let j = i + dir; while (j + dir >= 0 && j + dir < P.length && Math.abs(P[j].x - P[i].x) < 5) j += dir;
        const sl = (P[j].Z - P[i].Z) / (Math.abs(P[j].x - P[i].x) || 1);
        if (sl >= 0.08) break;
        i += dir;
      }
      return i; };
    const il = toe(-1), ir = toe(1);
    if (il > 0 && ir < P.length - 1 && P[ir].x - P[il].x >= 2) {
      const Uv = (P[il].Z + P[ir].Z) / 2;
      if (Uv - zmin <= Math.max(1, (zmax - zmin) * 0.3)) return { Uv: round(Uv), xl: round(P[il].x), xr: round(P[ir].x), width: round(P[ir].x - P[il].x), spread: round(Math.abs(P[il].Z - P[ir].Z)), how: 'toe' };
    }
    // 3) полоса с разбросом до 0,35 м — если ничего лучше нет
    return flat;
  }

  const HYDRO_QDOC = 'СП 529.1325800.2023';
  // наносить ли размыв (линию Нр и глубину) на профиль — галочка в шаге «Размыв»; по умолчанию да
  const hydroScourOnProfile = d => !(d && (d.scourOnProfile === 0 || d.scourOnProfile === false || d.scourOnProfile === '0'));   // действующий свод правил по расчётным гидрологическим характеристикам
  // наносить ли урез (уровень на дату съёмки и «≈ урез по рельефу») на профиль: data.urezOnProfile 0 — нет
  const hydroUrezOnProfile = d => !(d && (d.urezOnProfile === 0 || d.urezOnProfile === false || d.urezOnProfile === '0'));
  const api = { hydroUrezOnProfile, hydroScourOnProfile, HYDRO_QDOC, hydroGuessUrez, HYDRO_NORMS_DEFAULT: NORMS, hydroNorms, hydroScour, hydroBankShift, hydroManning, hydroManningAt, hydroClassify, hydroEnvelope, hydroScourSTO, hydroKp, hydroQmax, hydroQmin, HYDRO_QMAX_P, HYDRO_QMIN_P, hydroInterp1: interp1, hydroInterp2: interp2, hydroNum: num, hydroRound: round, HYDRO_CLASS: CLASS, HYDRO_CLASS_RU: CLASS_RU };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
