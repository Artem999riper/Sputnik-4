// ═══════════════════════════════════════════════════════════
// sat-classify.js — примерное оконтуривание по спутниковому снимку (подложка
// Esri через /api/export-tiles): вода, лес, луг (яркая трава, поймы), открытый
// грунт (пески, отсыпки, площадки), остальное — болото / открытая тундра.
// Без нейросетей: признаки пикселя — яркость, «зелёность» (2G−R−B), насыщенность,
// шероховатость (разброс яркости в окне ~8 м); пороги подбираются по самому снимку
// (Оцу, процентили), поэтому работает на разных снимках и сезонах.
// Дальше — сглаживание, удаление мелочи (меньше заданной площади), контуры по
// границам пикселей, упрощение (Дуглас–Пекер) и сглаживание углов.
// С рельефом ArcticDEM (opts.dem, сервер /api/dem/grid): вода и болото — низко над «основанием» и гладко,
// лес — выше или шероховат: тени крон не принимаются за воду, тёмная хвоя — за болото.
// Точность — примерная (±1–3 пикселя снимка, тени, облака, сезон) — для ориентира.
// ═══════════════════════════════════════════════════════════
const SATC = { WATER: 1, FOREST: 2, MEADOW: 3, BARE: 4, BOG: 5, SAND: 6, ROAD: 7, FILL: 8 };
const SATC_SIT = { 1: 'lake', 2: 'forest', 3: 'meadow', 4: 'bare', 5: 'bog', 6: 'sand', 8: 'fill' };
const SATC_NAME = { 1: 'вода', 2: 'лес', 3: 'луг', 4: 'открытый грунт', 5: 'болото', 6: 'песок', 8: 'отсыпка' };

// Оцу: порог, лучше всего делящий гистограмму на две группы
function _satOtsu(hist, lo, hi) {
  let tot = 0, sum = 0; for (let i = lo; i <= hi; i++) { tot += hist[i]; sum += i * hist[i]; }
  let wB = 0, sB = 0, best = lo, bv = -1;
  for (let i = lo; i <= hi; i++) {
    wB += hist[i]; if (!wB) continue; const wF = tot - wB; if (!wF) break;
    sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > bv) { bv = v; best = i; }
  }
  return best;
}
function _satPct(hist, n, p) { let a = 0; const t = n * p; for (let i = 0; i < hist.length; i++) { a += hist[i]; if (a >= t) return i; } return hist.length - 1; }
// скользящее среднее (box) через интегральное изображение
function _satBox(src, W, H, r) {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { s += src[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + s; } }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      out[y * W + x] = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0)); } }
  return out;
}

// скользящий минимум/максимум в окне (2r+1)² — раздельно по строкам и столбцам, монотонная очередь, O(N)
function _satMinMax(src, W, H, r, isMax) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), q = new Int32Array(Math.max(W, H));
  const better = isMax ? (a, b) => a >= b : (a, b) => a <= b;
  const pass = (get, set, n, m) => {
    for (let line = 0; line < m; line++) {
      let h = 0, t = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) { const v = get(line, i); while (t > h && better(v, get(line, q[t - 1]))) t--; q[t++] = i; }
        const c = i - r; if (c < 0) continue;
        while (q[h] < c - r) h++;
        set(line, c, get(line, q[h]));
      }
    }
  };
  pass((y, x) => src[y * W + x], (y, x, v) => { tmp[y * W + x] = v; }, W, H);
  pass((x, y) => tmp[y * W + x], (x, y, v) => { out[y * W + x] = v; }, H, W);
  return out;
}
// признаки рельефа (ArcticDEM, поверхность) на рабочей сетке: шероховатость (разброс высот в окне ~10 м:
// кроны — шероховатые, вода и болото — гладкие) и высота над «основанием» (морфологическое открытие
// окном ~150 м: вода и болото — у основания, лес и постройки — выше)
function _satDemFeat(dem, W, H, wm) {
  if (!dem || !dem.z) return null;
  let z = dem.z;
  if (dem.w !== W || dem.h !== H) {   // к рабочей сетке — ближайший
    const o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = z[Math.min(dem.h - 1, Math.floor(y * dem.h / H)) * dem.w + Math.min(dem.w - 1, Math.floor(x * dem.w / W))];
    z = o;
  }
  const N = W * H, ok = new Uint8Array(N); let nv = 0, sum = 0;
  for (let j = 0; j < N; j++) if (z[j] > -9000 && Number.isFinite(z[j])) { ok[j] = 1; nv++; sum += z[j]; }
  if (nv < N * 0.5) return null;
  const zf = new Float32Array(N), z2 = new Float32Array(N), mean = sum / nv;
  for (let j = 0; j < N; j++) { zf[j] = ok[j] ? z[j] : mean; z2[j] = zf[j] * zf[j]; }
  const rr = Math.max(1, Math.round(5 / wm)), m1 = _satBox(zf, W, H, rr), m2 = _satBox(z2, W, H, rr), rough = new Float32Array(N);
  for (let j = 0; j < N; j++) rough[j] = Math.sqrt(Math.max(0, m2[j] - m1[j] * m1[j]));
  const R = Math.max(2, Math.round(75 / wm)), base = _satMinMax(_satMinMax(zf, W, H, R, false), W, H, R, true), hrel = new Float32Array(N);
  for (let j = 0; j < N; j++) hrel[j] = zf[j] - base[j];
  return { ok, rough, hrel, zf };
}

// rgba — Uint8ClampedArray w×h, mpp — метров в пикселе. opts.bogOpen — открытое считать болотом;
// opts.dem = { z: Float32Array (высоты поверхности ArcticDEM, -9999 — нет), w, h } — сетка той же рамки
// → { lab: Uint8Array(W*H), W, H, k (во сколько раз уменьшено), mpp (рабочий), info }
function satClassify(rgba, w, h, mpp, opts = {}) {
  // рабочее разрешение ~2 м (шум крон, машин, бликов уходит)
  const k = Math.max(1, Math.round((opts.workM || 2) / mpp)), W = Math.floor(w / k), H = Math.floor(h / k), wm = mpp * k;
  const R = new Float32Array(W * H), G = new Float32Array(W * H), B = new Float32Array(W * H), valid = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) { const i = ((y * k + dy) * w + x * k + dx) * 4; if (rgba[i + 3] < 128) continue; r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++; }
    const j = y * W + x; if (n) { R[j] = r / n; G[j] = g / n; B[j] = b / n; valid[j] = 1; }
  }
  // мелкая фактура по ИСХОДНЫМ пикселям (окно ~5 м): кроны дают «зерно» даже в тени, вода гладкая —
  // на рабочей сетке 2 м и в окне 8 м это зерно теряется (тёмный хвойный лес принимался за воду и болото)
  const FT = new Float32Array(W * H);
  {
    const Ln = new Float32Array(w * h), Ln2 = new Float32Array(w * h);
    for (let i = 0, q = 0; i < w * h; i++, q += 4) { const v = (rgba[q] + rgba[q + 1] + rgba[q + 2]) / 3; Ln[i] = v; Ln2[i] = v * v; }
    const rf = Math.max(1, Math.round(2 / mpp)), a1 = _satBox(Ln, w, h, rf), a2 = _satBox(Ln2, w, h, rf);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0; for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) { const i = (y * k + dy) * w + x * k + dx; s += Math.sqrt(Math.max(0, a2[i] - a1[i] * a1[i])); }
      FT[y * W + x] = s / (k * k);
    }
  }
  const N = W * H, L = new Float32Array(N), L2 = new Float32Array(N), EXG = new Float32Array(N), CH = new Float32Array(N);
  for (let j = 0; j < N; j++) { const s = R[j] + G[j] + B[j] + 1; L[j] = s / 3; L2[j] = L[j] * L[j]; EXG[j] = (2 * G[j] - R[j] - B[j]) / s; const mx = Math.max(R[j], G[j], B[j]), mn = Math.min(R[j], G[j], B[j]); CH[j] = (mx - mn) / (mx + 1); }
  const rs = Math.max(1, Math.round(4 / wm)), rt = Math.max(1, Math.round(8 / wm));
  const Ls = _satBox(L, W, H, rs), Es = _satBox(EXG, W, H, rs), Cs = _satBox(CH, W, H, rs);
  const m1 = _satBox(L, W, H, rt), m2 = _satBox(L2, W, H, rt), TX = new Float32Array(N);
  for (let j = 0; j < N; j++) TX[j] = Math.sqrt(Math.max(0, m2[j] - m1[j] * m1[j]));
  // гистограммы
  const hL = new Uint32Array(256), hT = new Uint32Array(256); let nv = 0;
  for (let j = 0; j < N; j++) if (valid[j]) { hL[Math.min(255, Ls[j] | 0)]++; hT[Math.min(255, TX[j] | 0)]++; nv++; }
  if (!nv) return { lab: new Uint8Array(N), W, H, k, mpp: wm, info: {} };
  const p50 = _satPct(hL, nv, 0.5), p97 = _satPct(hL, nv, 0.97), t50 = _satPct(hT, nv, 0.5);
  const hF = new Uint32Array(256); for (let j = 0; j < N; j++) if (valid[j]) hF[Math.min(255, FT[j] | 0)]++;
  const f50 = Math.max(4, _satPct(hF, nv, 0.5)), ftW = Math.max(4, f50 * +(opts.ftW || 0.6)), ftF = Math.max(5, f50 * +(opts.ftF || 0.8));   // вода — гладкая, лес — зернистый
  // рельеф (если дан): высота над основанием и шероховатость — вода и болото низко и гладко, лес выше
  const DF = _satDemFeat(opts.dem, W, H, wm);
  // вода: тёмное и гладкое; порог — Оцу по тёмной части гистограммы, не выше 60 % медианы.
  // С рельефом потолок мягче (тёмную тайгу, принятую за воду, отсечёт высота)
  let tw = Math.min(_satOtsu(hL, 0, Math.min(255, Math.round(p50 * 1.1))), Math.round(p50 * (DF ? 0.75 : 0.6)));
  if (opts.waterK) tw = Math.round(tw * opts.waterK);
  const texW = Math.max(3, t50 * 1.6);
  const lab = new Uint8Array(N);
  // «зелёность» и яркость суши
  const hE = new Uint32Array(256), hS = new Uint32Array(256); let ns = 0;
  // рельеф: «низко и гладко» / «высоко или шероховато» (кроны, крыши)
  const HW = 1.3, RW = 0.5, HF = 1.5, RF = 0.6, BOG_L = +(opts.bogL || 0.86), BOG_T = +(opts.bogT || 1.25);
  const low = j => !DF || !DF.ok[j] || (DF.hrel[j] < HW && DF.rough[j] < RW);
  const tall = j => DF && DF.ok[j] && (DF.hrel[j] >= HF || DF.rough[j] >= RF);
  let nShadow = 0;
  for (let j = 0; j < N; j++) { if (!valid[j]) continue; // тёмная вода; мутная бурая речная вода — «незелёная», насыщенная, гладкая и темнее середины снимка
    const dark = ((Ls[j] < tw && TX[j] < texW * (DF ? 1.5 : 1) && Es[j] < (DF ? 0.2 : 0.1)) || (Es[j] < -0.015 && Cs[j] > 0.14 && Ls[j] < p50 * 0.9 && TX[j] < texW * 2.5)) && FT[j] < ftW * 1.6
      // с рельефом: темноватое и совсем ровное у основания — тоже вода (края озёр, заросшие плёсы)
      || (DF && DF.ok[j] && Ls[j] < tw * 1.2 && DF.rough[j] < 0.12 && DF.hrel[j] < 0.5);
    if (dark && low(j) && FT[j] < ftW) { lab[j] = SATC.WATER; continue; }
    if (dark) nShadow++;   // тёмное, но высоко/шероховато — тень в лесу, не вода
    hE[Math.max(0, Math.min(255, Math.round((Es[j] + 0.2) * 400)))]++; hS[Math.min(255, Ls[j] | 0)]++; ns++; }
  // лес: зелёное и не светлое; порог зелёности — Оцу по суше, но не ниже 0,035
  const eT = Math.max(0.035, _satOtsu(hE, 0, 255) / 400 - 0.2) + (opts.forestK ? (opts.forestK - 1) * 0.03 : 0);
  const sMed = _satPct(hS, ns, 0.5), sHi = _satPct(hS, ns, 0.9);
  const bareT = Math.max(p97, sHi * 1.15, 120);
  let nW = 0, nF = 0, nM = 0, nB = 0, nO = 0;
  for (let j = 0; j < N; j++) {
    if (!valid[j]) continue;
    if (lab[j] === SATC.WATER) { nW++; continue; }
    if (Ls[j] > bareT && Cs[j] < 0.22) { lab[j] = SATC.BARE; nB++; continue; }
    // с рельефом: высоко или шероховато — лес (тёмная хвоя «незелёная» и раньше уходила в болото);
    // по снимку: тёмное и зернистое (кроны) — тоже лес, даже если рельеф сглажен
    if (tall(j) || (FT[j] > ftF && Ls[j] <= sMed * 1.05)) { lab[j] = SATC.FOREST; nF++; continue; }
    if (Es[j] > eT) {
      // тёмная зелень — лес; яркая — луг/пойма; с рельефом: зелёное, но низко и гладко — не лес
      if (Ls[j] <= sMed * 1.05 || TX[j] > t50 * 1.4) {
        if (DF && DF.ok[j] && DF.hrel[j] < 0.6 && DF.rough[j] < 0.25) { lab[j] = opts.bogOpen === false ? 0 : SATC.BOG; nO++; } else { lab[j] = SATC.FOREST; nF++; }
      } else { lab[j] = SATC.MEADOW; nM++; }
      continue;
    }
    // не зелёное и не светлое: с рельефом — болото только низко (у основания), иначе лес
    // и по цвету: болото светлее и глаже леса (тёмное шероховатое «незелёное» — тень и хвоя)
    if (DF && DF.ok[j] && (DF.hrel[j] >= HF || Ls[j] < sMed * BOG_L || TX[j] > t50 * BOG_T)) { lab[j] = SATC.FOREST; nF++; continue; }
    lab[j] = opts.bogOpen === false ? 0 : SATC.BOG; nO++;
  }
  // сглаживание: мода 3×3 дважды
  for (let pass = 0; pass < 2; pass++) {
    const cp = lab.slice();
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const c = new Uint8Array(8);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c[cp[(y + dy) * W + x + dx]]++;
      let b = cp[y * W + x], bn = c[b]; for (let q = 0; q < 8; q++) if (c[q] > bn + 1) { b = q; bn = c[q]; }
      lab[y * W + x] = b;
    }
  }
  // мелочь меньше минимальной площади — к соседнему классу
  const minPx = { 1: (opts.minWaterM2 || 300), 2: (opts.minForestM2 || 2500), 3: (opts.minMeadowM2 || 2500), 4: (opts.minBareM2 || 600), 5: (opts.minBogM2 || 5000), 0: 2500 };
  for (const c in minPx) minPx[c] = Math.max(2, minPx[c] / (wm * wm));
  _satAbsorbSmall(lab, W, H, minPx);
  const fillInfo = opts.fills === false ? null : _satFills(lab, W, H, wm, DF, opts, FT);
  return { lab, W, H, k, mpp: wm, F: { Ls, Es, TX, FT, DF, valid, eT }, info: { fills: fillInfo, tw, eT: +eT.toFixed(3), bareT, f50: +f50.toFixed(1), dem: !!DF, shadow: nShadow, share: { water: nW / nv, forest: nF / nv, meadow: nM / nv, bare: nB / nv, bog: nO / nv } } };
}
// ── дороги и просеки: узкие (3–20 м) длинные полосы, отличающиеся от земли по ОБЕ стороны ──
// Для каждой ячейки и 8 направлений: среднее по отрезку ~30 м вдоль направления и по двум параллельным
// отрезкам в 10 м слева и справа. Отклик — насколько ось отличается от обеих сторон в одну сторону
// (светлее или темнее обеих — цвет дороги не важен; берег озера даёт разные стороны — отклика нет).
// С рельефом: гладкий коридор в шероховатом лесу (просека, дорога в лесу) и насыпь (ось выше сторон).
// Дальше — тонкие гребни (подавление не-максимумов поперёк), гистерезис, сборка в линии, склейка
// разрывов (≤ 25 м по направлению), отбор по длине. Зелёный коридор в лесу — просека, иначе дорога.
function satRoads(C, opts = {}) {
  const { W, H, mpp: wm, F, lab } = C, { Ls, Es, DF, valid } = F, N = W * H;
  const half = Math.max(4, Math.round(15 / wm)), off = Math.max(3, Math.round((opts.roadOff || 10) / wm)), st = Math.max(1, Math.round(2 / wm));
  // разброс яркости «ось − окрестность» для нормировки
  const bg = _satBox(Ls, W, H, Math.max(2, Math.round(10 / wm))), hd = new Uint32Array(256); let nv = 0;
  for (let j = 0; j < N; j++) if (valid[j]) { hd[Math.min(255, Math.abs(Ls[j] - bg[j]) | 0)]++; nv++; }
  const sL = Math.max(2, _satPct(hd, nv, 0.5) * 1.4826);
  let sR = 1; const rough = DF && DF.rough, z = DF && DF.hrel;
  if (rough) { const hr = new Uint32Array(256); let n = 0; for (let j = 0; j < N; j++) if (DF.ok[j]) { hr[Math.min(255, rough[j] * 50 | 0)]++; n++; } sR = Math.max(0.05, _satPct(hr, n, 0.5) / 50); }
  const D = 8, dirs = [];
  for (let d = 0; d < D; d++) {
    const a = d * Math.PI / D, dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx, c = [], l = [], r = [];
    for (let t = -half; t <= half; t += st) {
      c.push([Math.round(t * dx), Math.round(t * dy)]);
      l.push([Math.round(t * dx + off * px), Math.round(t * dy + off * py)]);
      r.push([Math.round(t * dx - off * px), Math.round(t * dy - off * py)]);
    }
    dirs.push({ c, l, r, p: [Math.round(px), Math.round(py)] });
  }
  const score = new Float32Array(N), best = new Uint8Array(N), m = half + off + 1;
  const mean = (A, x, y, S) => { let s = 0; for (let i = 0; i < S.length; i++) s += A[(y + S[i][1]) * W + x + S[i][0]]; return s / S.length; };
  for (let y = m; y < H - m; y++) for (let x = m; x < W - m; x++) {
    const j = y * W + x; if (!valid[j] || lab[j] === SATC.WATER) continue;
    let bs = 0, bd = 0;
    for (let d = 0; d < D; d++) {
      const S = dirs[d], c = mean(Ls, x, y, S.c), l = mean(Ls, x, y, S.l), r = mean(Ls, x, y, S.r);
      let v = (c - l) * (c - r) > 0 ? Math.min(Math.abs(c - l), Math.abs(c - r)) / sL : 0;
      if (v > 0 && Math.abs(l - r) > Math.min(Math.abs(c - l), Math.abs(c - r)) * 1.5) v *= 0.3;   // стороны разные — край, а не полоса
      if (rough) {
        const rc = mean(rough, x, y, S.c), rl = mean(rough, x, y, S.l), rr = mean(rough, x, y, S.r);
        v += Math.max(0, Math.min(rl, rr) - rc) / sR * 0.6;                       // гладкий коридор среди шероховатого
        const hc = mean(z, x, y, S.c), hl = mean(z, x, y, S.l), hr = mean(z, x, y, S.r), e = Math.min(hc - hl, hc - hr);
        if (e > 0.25 && e < 4 && rc < rl + 0.2) v += Math.min(1.5, e);            // насыпь
      }
      if (v > bs) { bs = v; bd = d; }
    }
    score[j] = bs; best[j] = bd;
  }
  // тонкие гребни: максимум поперёк своего направления
  const hi = +(opts.roadHi || 3.2), lo = +(opts.roadLo || 2.0), ridge = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const j = y * W + x, v = score[j]; if (v < lo) continue;
    const [px, py] = dirs[best[j]].p;
    if (v >= score[j + py * W + px] && v >= score[j - py * W - px]) ridge[j] = v >= hi ? 2 : 1;
  }
  // гистерезис: от сильных к слабым соседям
  const keep = new Uint8Array(N), q = [];
  for (let j = 0; j < N; j++) if (ridge[j] === 2) { keep[j] = 1; q.push(j); }
  while (q.length) { const j = q.pop(), x = j % W, y = (j / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (y + dy) * W + x + dx; if ((dx || dy) && k >= 0 && k < N && ridge[k] && !keep[k]) { keep[k] = 1; q.push(k); } } }
  // компоненты → самый длинный путь (два обхода в ширину), остаток — ветки
  const seen = new Uint8Array(N), chains = [];
  const nb = j => { const x = j % W, y = (j / W) | 0, o = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && keep[yy * W + xx]) o.push(yy * W + xx); } return o; };
  const far = (start, inC) => { const prev = new Map([[start, -1]]), qq = [start]; let last = start; for (let i = 0; i < qq.length; i++) { const j = qq[i]; last = j; for (const k of nb(j)) if (inC.has(k) && !prev.has(k)) { prev.set(k, j); qq.push(k); } } return { last, prev }; };
  for (let j0 = 0; j0 < N; j0++) {
    if (!keep[j0] || seen[j0]) continue;
    const comp = []; const qq = [j0]; seen[j0] = 1;
    while (qq.length) { const j = qq.pop(); comp.push(j); for (const k of nb(j)) if (!seen[k]) { seen[k] = 1; qq.push(k); } }
    if (comp.length * wm < 20) continue;
    let rest = new Set(comp);
    for (let it = 0; it < 6 && rest.size * wm >= 20; it++) {
      const a = far(rest.values().next().value, rest).last, { last: b, prev } = far(a, rest);
      const path = []; for (let j = b; j !== -1; j = prev.get(j)) path.push(j);
      if (path.length * wm < 20) break;
      chains.push(path.map(j => [j % W + 0.5, ((j / W) | 0) + 0.5]));
      path.forEach(j => rest.delete(j));
      // соседей пути тоже убираем — иначе «двойники» рядом с осью
      path.forEach(j => nb(j).forEach(k => rest.delete(k)));
    }
  }
  // склейка разрывов: концы ближе 25 м, направления сходятся (< 35°)
  const gap = 25 / wm, dirAt = (c, end) => { const n = Math.min(c.length - 1, Math.max(2, Math.round(10 / wm))); const [a, b] = end ? [c[c.length - 1 - n], c[c.length - 1]] : [c[n], c[0]]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < chains.length; i++) for (let k = 0; k < chains.length; k++) {
      if (i === k) continue;
      for (const ei of [true, false]) for (const ek of [true, false]) {
        const A = chains[i], B = chains[k], pa = ei ? A[A.length - 1] : A[0], pb = ek ? B[B.length - 1] : B[0];
        const dd = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]); if (dd > gap) continue;
        const da = dirAt(A, ei), db = dirAt(B, ek);
        if (-(da[0] * db[0] + da[1] * db[1]) < Math.cos(35 * Math.PI / 180)) continue;   // смотрят навстречу
        if (dd > 2) { const cx = (pb[0] - pa[0]) / dd, cy = (pb[1] - pa[1]) / dd; if (da[0] * cx + da[1] * cy < 0.6) continue; }
        const a2 = ei ? A : A.slice().reverse(), b2 = ek ? B.slice().reverse() : B;
        chains[i] = a2.concat(b2); chains.splice(k, 1); merged = true; break outer;
      }
    }
  }
  const minLen = +(opts.minRoadM || 100), lines = [], cnt = { road: 0, cut: 0, len: 0, drop: 0 };
  // отсев: узкие озёра и протоки (линия у воды), ряды вагончиков и края на площадке (обе стороны — грунт),
  // обочины и канавы рядом с дорогой (параллельно более сильной линии ближе 15 м — остаётся одна)
  const wr = Math.max(1, Math.round(4 / wm)), nearW = _satBox(Float32Array.from(lab, v => (v === SATC.WATER ? 1 : 0)), W, H, wr);
  const wf = Float32Array.from(lab, v => (v === SATC.WATER ? 1 : 0)), nearW15 = _satBox(wf, W, H, Math.max(1, Math.round(15 / wm))), nearW25 = _satBox(wf, W, H, Math.max(1, Math.round(25 / wm)));
  const at = (x, y) => Math.min(H - 1, Math.max(0, y | 0)) * W + Math.min(W - 1, Math.max(0, x | 0));
  const len = c => { let L = 0; for (let i = 1; i < c.length; i++) L += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]); return L * wm; };
  const cand = chains.map(c => {
    let gsum = 0, inF = 0, w15 = 0, w25 = 0, sc = 0, w = 0, w2 = 0, w1 = 0, bare = 0, cbare = 0, dark = 0, lowz = 0, corr = 0, emb = 0, diff = 0;
    c.forEach(([x, y]) => { const j = at(x, y); sc += score[j]; if (nearW[j] > 0.05) w++; if (nearW15[j] > 0.02) w15++; if (nearW25[j] > 0.02) w25++;
      const d = dirs[best[j]], px = d.p[0] * off, py = d.p[1] * off, s1 = at(x + px, y + py), s2 = at(x - px, y - py);
      if (_isBare(lab[s1]) && _isBare(lab[s2])) bare++;
      if (nearW[s1] > 0.3 && nearW[s2] > 0.3) w2++;                    // вода по обе стороны — протока между плёсами
      if (nearW[s1] > 0.3 || nearW[s2] > 0.3) w1++;                    // вода с одной стороны — берег
      if (_isBare(lab[j])) cbare++;
      gsum += Es[j]; if (lab[s1] === SATC.FOREST && lab[s2] === SATC.FOREST) inF++;
      if (lab[s1] !== lab[s2]) diff++;                                 // по сторонам разное — край (лес|песок, песок|вода)
      if (rough && DF.ok[j]) { if (Math.min(rough[s1], rough[s2]) > rough[j] + 0.15) corr++; if (z[j] > Math.max(z[s1], z[s2]) + 0.25) emb++; }
      const dk = Ls[j] < Ls[s1] && Ls[j] < Ls[s2]; if (dk) dark++;
      if (dk && z && DF.ok[j] && z[j] < Math.min(z[s1], z[s2]) - 0.2) lowz++; });   // тёмное и ниже сторон — канава, ручей, узкое озеро
    const n = c.length;
    // прямолинейность: хорда / путь на отрезках ~80 м (медиана) — дороги и просеки прямые или плавные,
    // кромки берегов и старицы извилисты
    const sm = _satDP(c, Math.max(0.8, 1.5 / wm)), cum = [0];
    for (let i = 1; i < sm.length; i++) cum.push(cum[i - 1] + Math.hypot(sm[i][0] - sm[i - 1][0], sm[i][1] - sm[i - 1][1]) * wm);
    const rat = [], win = 80;
    for (let i = 0, k = 0; i < sm.length; i++) {
      while (k < sm.length - 1 && cum[k] - cum[i] < win) k++;
      if (cum[k] - cum[i] >= win * 0.8) rat.push(Math.hypot(sm[k][0] - sm[i][0], sm[k][1] - sm[i][1]) * wm / (cum[k] - cum[i]));
    }
    rat.sort((a, b) => a - b);
    const straight = rat.length ? rat[Math.floor(rat.length * 0.5)] : 1, straightLo = rat.length ? rat[Math.floor(rat.length * 0.2)] : 1;
    const cut = gsum / n > F.eT * 0.85 && inF > n * 0.6;
    return { c, L: len(c), cut, straight, straightLo, w15: w15 / n, w25: w25 / n, sc: sc / n, water: w / n, water2: w2 / n, water1: w1 / n, diff: diff / n, bare: bare / n, cbare: cbare / n, dark: dark / n, lowz: lowz / n, corr: corr / n, emb: emb / n };
  }).filter(o => {
    const bad = o.L < minLen || o.water2 > 0.3 || o.bare > 0.6 || o.lowz > 0.4 || (o.dark > 0.7 && o.water > 0.3)
      // тёмная полоса — дорога, только если это насыпь или гладкий коридор в лесу (иначе канава, протока, тень)
      || (o.dark > 0.6 && (rough ? o.corr + o.emb < 0.35 : o.water > 0.1))
      // вдоль берега — не дорога (пляж — тоже грунт, прибрежная трава, сплавина)
      || o.water1 > +(opts.roadShore || 0.5)
      // по сторонам разные классы — граница контуров, а не полоса
      || o.diff > +(opts.roadDiff || 0.6)
      // «дорога» у воды (ближе 15 м на четверти длины) со слабым откликом — кромка берега, а не дорога;
      // настоящая дорога вдоль реки — яркая полоса с сильным откликом
      || (!o.cut && o.w15 > +(opts.roadShoreW || 0.25) && o.sc < +(opts.roadShoreSc || 10) && o.cbare < 0.3);   // отсыпанная дорога вдоль озера (грунт на оси) остаётся
    if (bad && o.L >= minLen) cnt.drop++;
    return !bad;
  }).sort((a, b) => b.sc * (1 + b.cbare) - a.sc * (1 + a.cbare));   // главнее — сильнее отличие от сторон и грунт на оси (полотно, а не обочина)
  const acc = [], pr = (opts.roadPar || 9) / wm, occ = new Uint8Array(N);
  cand.forEach(o => {
    let near = 0; o.c.forEach(([x, y]) => { if (occ[at(x, y)]) near++; });
    if (!opts.roadNoPar && near > o.c.length * 0.5) { cnt.drop++; return; }
    acc.push(o);
    const R = Math.ceil(pr); o.c.forEach(([x, y], i) => { if (i % 2) return; for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) { const xx = (x | 0) + dx, yy = (y | 0) + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) occ[yy * W + xx] = 1; } });
  });
  acc.forEach(({ c, L, ...st }) => {
    // зелёный коридор в лесу (cut, посчитан при отборе) — просека; иначе дорога
    const cls = st.cut ? 'cutline' : 'road_dirt';
    let pts = _satDP(c, Math.max(0.8, 1.5 / wm)); if (pts.length > 2) pts = _satChaikinLine(pts);
    lines.push({ pts, cls, len: Math.round(L), w: null, st: opts.roadDebug ? Object.fromEntries(Object.entries(st).map(([k, v]) => [k, +(+v).toFixed(2)])) : undefined });
    if (cls === 'cutline') cnt.cut++; else cnt.road++; cnt.len += L;
  });
  return { lines, info: { roads: cnt.road, cutlines: cnt.cut, km: +(cnt.len / 1000).toFixed(2), dropped: cnt.drop, sL: +sL.toFixed(1) } };
}
const _isBare = v => v === SATC.BARE || v === SATC.FILL;
function _satChaikinLine(p) { const o = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(p[p.length - 1]); return o; }
// ── отсыпки и площадки: из «открытого грунта» — связные области ≥ 0,2 га, НЕ у воды (пляжи и косы —
// у воды) и либо приподнятые над окрестностью по рельефу (≥ 0,4 м), либо плотной формы (площадь / площадь
// выпуклой оболочки ≥ 0,75 — прямые края отсыпки; песчаные выдувы и косы — рваные)
function _satFills(lab, W, H, wm, DF, opts, FT) {
  const N = W * H, seen = new Uint8Array(N), minA = (+opts.minFillM2 || 2000) / (wm * wm), res = [];
  const nearWater = _satBox(Float32Array.from(lab, v => (v === SATC.WATER ? 1 : 0)), W, H, Math.max(1, Math.round(6 / wm)));
  const hull = P => { P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const h = lo.slice(0, -1).concat(up.slice(0, -1)); let a = 0; for (let i = 0; i < h.length; i++) { const q = h[i], r = h[(i + 1) % h.length]; a += q[0] * r[1] - r[0] * q[1]; } return Math.abs(a) / 2; };
  // площадку режут строения, вагончики, техника — склеиваем грунт через промежутки ~6 м (закрытие)
  const rc = Math.max(1, Math.round((+opts.fillGapM || 6) / wm)), bm = Float32Array.from(lab, v => (v === SATC.BARE ? 1 : 0));
  const dil = _satBox(bm, W, H, rc), dm = Float32Array.from(dil, v => (v > 0 ? 1 : 0)), ero = _satBox(dm, W, H, rc);
  const M = new Uint8Array(N); for (let j = 0; j < N; j++) M[j] = (bm[j] || ero[j] > 0.999) && lab[j] !== SATC.WATER ? 1 : 0;
  for (let j0 = 0; j0 < N; j0++) {
    if (!M[j0] || seen[j0]) continue;
    const comp = [j0]; seen[j0] = 1;
    for (let i = 0; i < comp.length; i++) { const j = comp[i], x = j % W, y = (j / W) | 0;
      for (const k of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, y > 0 ? j - W : -1, y < H - 1 ? j + W : -1]) if (k >= 0 && !seen[k] && M[k]) { seen[k] = 1; comp.push(k); } }
    let nb = 0; comp.forEach(j => { if (bm[j]) nb++; });
    if (nb < minA) continue;
    let edge = 0, wet = 0; const pts = [];
    comp.forEach(j => { const x = j % W, y = (j / W) | 0;
      const b = x === 0 || y === 0 || x === W - 1 || y === H - 1 || !M[j - 1] || !M[j + 1] || !M[j - W] || !M[j + W];
      if (b) { edge++; if (nearWater[j] > 0) wet++; pts.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]); } });
    const solid = comp.length / Math.max(1, hull(pts)), touchW = wet / Math.max(1, edge);
    // «прямоугольность»: направления границы (градиент сглаженной маски) по модулю 90° — у отсыпки края
    // идут в двух перпендикулярных направлениях, у песчаных выдувов и кос — во все стороны
    let rect = 0;
    { let x0 = W, y0 = H, x1 = 0, y1 = 0; comp.forEach(j => { const x = j % W, y = (j / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      const pad = 4, bw = x1 - x0 + 1 + 2 * pad, bh = y1 - y0 + 1 + 2 * pad, mk = new Float32Array(bw * bh);
      comp.forEach(j => { mk[(((j / W) | 0) - y0 + pad) * bw + (j % W) - x0 + pad] = 1; });
      const sm = _satBox(_satBox(mk, bw, bh, 1), bw, bh, 1), hb = new Float64Array(18); let tot = 0;
      for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) { const i = y * bw + x, v = sm[i]; if (v < 0.15 || v > 0.85) continue;
        const gx = sm[i + 1] - sm[i - 1], gy = sm[i + bw] - sm[i - bw], g = Math.hypot(gx, gy); if (!g) continue;
        let a = Math.atan2(gy, gx); a = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); hb[Math.min(17, Math.floor(a / (Math.PI / 36)))] += g; tot += g; }
      for (let k = 0; k < 18; k++) rect = Math.max(rect, (hb[(k + 17) % 18] + hb[k] + hb[(k + 1) % 18]) / (tot || 1)); }
    let raise = null;
    if (DF) {   // приподнятость: средняя высота внутри против кольца 10–25 м вокруг
      const inC = new Uint8Array(N); comp.forEach(j => { inC[j] = 1; });
      const r1 = Math.max(1, Math.round(10 / wm)), r2 = Math.max(2, Math.round(25 / wm));
      const ring = _satBox(Float32Array.from(inC), W, H, r2), near = _satBox(Float32Array.from(inC), W, H, r1);
      let si = 0, ni = 0, so = 0, no = 0;
      comp.forEach(j => { if (DF.ok[j]) { si += DF.zf[j]; ni++; } });
      for (let j = 0; j < N; j++) if (!inC[j] && ring[j] > 0 && near[j] === 0 && DF.ok[j] && lab[j] !== SATC.WATER) { so += DF.zf[j]; no++; }
      if (ni && no) raise = si / ni - so / no;
    }
    // площадка застроена: внутри склеенного контура «не грунт» (строения, техника) и пёстрая мелкая фактура
    let ftS = 0; comp.forEach(j => { ftS += FT ? FT[j] : 0; });
    const built = 1 - nb / comp.length, ftIn = ftS / comp.length;
    const isFill = touchW < 0.15 && ((raise != null && raise >= 0.4) || ftIn >= +(opts.fillFt || 10));   // пёстрая (техника, колеи, строения) или приподнятая — отсыпка; ровный песок — нет
    res.push({ built: +built.toFixed(2), ft: +ftIn.toFixed(1), cx: Math.round(comp.reduce((s, j) => s + j % W, 0) / comp.length), cy: Math.round(comp.reduce((s, j) => s + ((j / W) | 0), 0) / comp.length), ha: +(comp.length * wm * wm / 1e4).toFixed(2), rect: +rect.toFixed(2), solid: +solid.toFixed(2), touchW: +touchW.toFixed(2), raise: raise == null ? null : +raise.toFixed(2), fill: isFill });
    if (isFill) comp.forEach(j => { lab[j] = SATC.FILL; });
  }
  return res;
}
// связные области меньше порога своего класса перекрашиваются в самый частый соседний класс
function _satAbsorbSmall(lab, W, H, minPx) {
  for (let pass = 0; pass < 2; pass++) {
    const seen = new Int32Array(W * H).fill(-1), stack = new Int32Array(W * H);
    for (let s = 0; s < W * H; s++) {
      if (seen[s] >= 0) continue;
      const c = lab[s]; let sp = 0, n = 0; stack[sp++] = s; seen[s] = s;
      const comp = []; const nb = new Uint32Array(8);
      while (sp) {
        const p = stack[--sp]; comp.push(p); n++;
        const x = p % W, y = (p / W) | 0;
        const q4 = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
        for (const q of q4) { if (q < 0) continue; if (lab[q] === c) { if (seen[q] < 0) { seen[q] = s; stack[sp++] = q; } } else nb[lab[q]]++; }
      }
      if (n < (minPx[c] || 0)) { let b = -1, bn = 0; for (let q = 0; q < 8; q++) if (q !== c && nb[q] > bn) { bn = nb[q]; b = q; } if (b >= 0) comp.forEach(p => { lab[p] = b; }); }
    }
  }
}

// ═══ Топокарта (ГГЦ, Генштаб): классы по цвету заливок ═══════════════
// лес — зелёная заливка, вода — голубая, болото — синяя горизонтальная штриховка
// (по густоте штриховки вокруг точки), пески — розовые с точками. Тонкие линии
// (горизонтали, подписи, границы, дороги) — «пусто» и заливаются соседним классом.
// rpx — радиус окна густоты штриховки в пикселях (≈ 3–4 мм карты)
function topoClassify(rgba, w, h, opts = {}) {
  const N = w * h, base = new Uint8Array(N), hatch = new Uint8Array(N), valid = new Uint8Array(N);
  let nWhite = 0;
  for (let j = 0; j < N; j++) {
    const i = j * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 128) continue; valid[j] = 1;
    if (b > 225 && g > 195 && r < 200 && b - r > 45 && b - g < 45) base[j] = SATC.WATER;               // голубая заливка
    else if (g > 200 && g - r > 30 && g - b > 25 && r < 205) base[j] = SATC.FOREST;                   // зелёная заливка
    else if (r > 200 && r - g >= 7 && r - b >= 7 && Math.abs(g - b) < 14) base[j] = SATC.SAND;        // розоватый фон и коричневые точки — пески
    else if (r > 232 && g > 232 && b > 232) { base[j] = 9; nWhite++; }                                 // белый — открытое
    else if (b > 120 && b - (r + g) / 2 > 38 && r < 190) hatch[j] = 1;                                // синяя штриховка / линии (и размытая JPEG-ом)
    else if (r > 150 && r - b > 30 && r - g > 15) base[j] = SATC.SAND;                                 // коричневые точки песка
    // прочее (коричневые горизонтали, чёрный текст) — 0: заполнится соседями
  }
  // песок и вода — только сплошные участки: сглаженные края коричневых горизонталей и синих
  // русел на белом выглядят розовыми/голубыми — одиночные полоски отбрасываем
  { const sf = new Float32Array(N), wq = new Float32Array(N);
    for (let j = 0; j < N; j++) { sf[j] = base[j] === SATC.SAND ? 1 : 0; wq[j] = base[j] === SATC.WATER ? 1 : 0; }
    const sd = _satBox(sf, w, h, 3), wd = _satBox(wq, w, h, 2);
    for (let j = 0; j < N; j++) { if (base[j] === SATC.SAND && sd[j] < 0.35) base[j] = 0; if (base[j] === SATC.WATER && wd[j] < 0.5) base[j] = 0; } }
  // штрих болота — тонкая горизонтальная чёрточка (по высоте 1–2 пикселя, по длине ≥ 3);
  // реки и ручьи — толще или наклонные: синие пиксели с высотой ≥ 3 — не штриховка
  { const hs = hatch.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = y * w + x; if (!hs[j]) continue;
      let v = 1; for (let d = 1; d <= 3 && y - d >= 0 && hs[j - d * w]; d++) v++; for (let d = 1; d <= 3 && y + d < h && hs[j + d * w]; d++) v++;
      let hr = 1; for (let d = 1; d <= 3 && x - d >= 0 && hs[j - d]; d++) hr++; for (let d = 1; d <= 3 && x + d < w && hs[j + d]; d++) hr++;
      if (v >= 3 || hr < 3) hatch[j] = 0;
    } }
  // синие линии у воды (берег, обводка озёр, русла) — не штриховка болота
  const wf = new Float32Array(N); for (let j = 0; j < N; j++) wf[j] = base[j] === SATC.WATER ? 1 : 0;
  const nearW = _satBox(wf, w, h, 3);
  const hf = new Float32Array(N); for (let j = 0; j < N; j++) hf[j] = hatch[j] && nearW[j] < 0.02 ? 1 : 0;
  // густота штриховки: малое окно — сами пятна штрихов, большое — сплошь заштрихованные участки
  const R = Math.max(4, Math.round(opts.rpx || 22)), r1 = Math.max(2, Math.round(R / 3));
  const D = _satBox(hf, w, h, R), D1 = _satBox(hf, w, h, r1);
  const tH = opts.hatchT || 0.07;
  // заливаем «пустое» (линии, подписи, штриховку) соседними классами — несколько проходов расширения
  const lab = new Uint8Array(N);
  for (let j = 0; j < N; j++) lab[j] = base[j];
  for (let pass = 0; pass < 6; pass++) {
    let changed = 0; const cp = lab.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = y * w + x; if (cp[j] || !valid[j]) continue;
      const cnt = new Uint16Array(10); let best = 0, bn = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue; const v = cp[yy * w + xx]; if (v) { cnt[v]++; if (cnt[v] > bn) { bn = cnt[v]; best = v; } } }
      if (best) { lab[j] = best; changed++; }
    }
    if (!changed) break;
  }
  // открытое со штриховкой вокруг — болото; без — не выводится (0)
  let nW = 0, nF = 0, nB = 0, nS = 0;
  for (let j = 0; j < N; j++) {
    if (lab[j] === 9 || (!lab[j] && valid[j])) lab[j] = (D1[j] > 0.1 || D[j] > tH) ? SATC.BOG : 0;
    const c = lab[j]; if (c === 1) nW++; else if (c === 2) nF++; else if (c === 5) nB++; else if (c === 6) nS++;
  }
  // сглаживание и мелочь
  for (let pass = 0; pass < 2; pass++) {
    const cp = lab.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const c = new Uint8Array(8);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c[cp[(y + dy) * w + x + dx]]++;
      let b = cp[y * w + x], bn = c[b]; for (let q = 0; q < 8; q++) if (c[q] > bn + 1) { b = q; bn = c[q]; }
      lab[y * w + x] = b;
    }
  }
  const m = opts.mpp || 4, px2 = v => Math.max(4, v / (m * m));
  _satAbsorbSmall(lab, w, h, { 0: px2(2500), 1: px2(opts.minWaterM2 || 300), 2: px2(opts.minForestM2 || 2500), 5: px2(opts.minBogM2 || 5000), 6: px2(1500) });
  const nv = valid.reduce((s, v) => s + v, 0) || 1;
  return { lab, W: w, H: h, k: 1, mpp: m, info: { mode: 'topo', R, share: { water: nW / nv, forest: nF / nv, bog: nB / nv, sand: nS / nv } } };
}

// Контуры класса cls: границы по рёбрам пикселей → кольца (внешние против часовой
// в системе «y вверх», дырки — по часовой) → [{outer:[[x,y]…], holes:[[…]]}] в пикселях
function satVectorize(lab, W, H, cls, tol = 1.3) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === cls;
  // рёбра: внутри — слева по ходу (в координатах изображения y вниз)
  const next = new Map(), key = (x, y) => y * (W + 1) + x;
  const add = (x0, y0, x1, y1) => { const k0 = key(x0, y0); (next.get(k0) || next.set(k0, []).get(k0)).push([x1, y1]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (lab[y * W + x] !== cls) continue;
    if (!inside(x, y - 1)) add(x + 1, y, x, y);         // верхнее ребро: справа налево
    if (!inside(x, y + 1)) add(x, y + 1, x + 1, y + 1); // нижнее: слева направо
    if (!inside(x - 1, y)) add(x, y, x, y + 1);         // левое: вниз
    if (!inside(x + 1, y)) add(x + 1, y + 1, x + 1, y); // правое: вверх
  }
  const rings = [];
  for (const [k0, list] of next) {
    while (list.length) {
      const sx = k0 % (W + 1), sy = (k0 / (W + 1)) | 0, ring = [[sx, sy]];
      let [cx, cy] = list.pop(), px = sx, py = sy, guard = 0;
      while (!(cx === sx && cy === sy) && guard++ < 4e6) {
        ring.push([cx, cy]);
        const l = next.get(key(cx, cy)); if (!l || !l.length) break;
        // на «шахматном» узле — поворот влево (держим область связной по рёбрам)
        let i = 0;
        if (l.length > 1) { const dx = cx - px, dy = cy - py; i = l.findIndex(([nx, ny]) => (nx - cx) === dy && (ny - cy) === -dx); if (i < 0) i = 0; }
        const [nx, ny] = l.splice(i, 1)[0]; px = cx; py = cy; cx = nx; cy = ny;
      }
      if (ring.length >= 4) rings.push(ring);
    }
  }
  // упрощение и сглаживание углов «лесенки»
  const simp = r => { const s = _satDP(r.concat([r[0]]), tol); s.pop(); return s.length >= 3 ? _satChaikin(s) : null; };
  const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
  const outers = [], holes = [];
  rings.forEach(r => { const s = simp(r); if (!s) return; (area(r) < 0 ? outers : holes).push(s); });
  const polys = outers.map(o => ({ outer: o, holes: [] }));
  holes.forEach(h => {
    const [hx, hy] = h[0];
    const p = polys.find(pl => _satPip(hx, hy, pl.outer)); if (p) p.holes.push(h);
  });
  return polys;
}
function _satPip(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function _satDP(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) { const d = l > 1e-9 ? Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / l : Math.hypot(pts[i][0] - ax, pts[i][1] - ay); if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function _satChaikin(r) {
  const o = [];
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; o.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]); }
  return o;
}

// ── Снимок области → GeoJSON (WGS-84) ──────────────────────
// bbox {minLng…}; opts: {classes:[1..5], bogOpen, onProgress}
// источники контуров: спутник или топокарта (родной уровень тайлов — подробнее не бывает)
// подложки для распознавания — общий список для ситуации и для леса в «Убрать лес и постройки»
const SAT_SRC_OPTIONS = [['sat', '🛰 спутник Esri'], ['gsat', '🛰 спутник Google'], ['auto', '📜 топокарта — авто (подробная из доступных)'], ['ggc250', '📜 GGC 250 m (ГГЦ 1:25 000)'], ['ggc500', '📜 GGC 500 m (ГГЦ 1:50 000)'], ['ggc1000', '📜 GGC 1 km (ГГЦ 1:100 000)'], ['ggc2000', '📜 GGC 2 km (ГГЦ 1:200 000)'], ['gsh250', '📜 Topo 250 m (Генштаб 1:25 000)'], ['gsh500', '📜 Topo 500 m (Генштаб 1:50 000)'], ['gsh1000', '📜 Topo 1 km (Генштаб 1:100 000)']];
const SAT_SOURCES = {
  sat: { n: 'Спутник Esri', nz: 17 },
  gsat: { n: 'Спутник Google', nz: 18 },
  ggc250: { n: 'GGC 250 m (1:25 000)', nz: 15, topo: 1 }, ggc500: { n: 'GGC 500 m (1:50 000)', nz: 14, topo: 1 }, ggc1000: { n: 'GGC 1 km (1:100 000)', nz: 13, topo: 1 }, ggc2000: { n: 'GGC 2 km (1:200 000)', nz: 12, topo: 1 },
  gsh250: { n: 'Topo 250 m (Генштаб 1:25 000)', nz: 15, topo: 1 }, gsh500: { n: 'Topo 500 m (Генштаб 1:50 000)', nz: 14, topo: 1 }, gsh1000: { n: 'Topo 1 km (Генштаб 1:100 000)', nz: 13, topo: 1 },
};
// «авто»: самая подробная топокарта, у которой есть хотя бы 60 % тайлов области
const SAT_AUTO_ORDER = ['ggc250', 'ggc500', 'gsh500', 'ggc1000', 'gsh1000', 'ggc2000'];
async function satRecognize(bbox, opts = {}) {
  const prog = opts.onProgress || (() => {});
  if (opts.source === 'auto') {
    for (const src of SAT_AUTO_ORDER) {
      prog(`Ищу топокарту: ${SAT_SOURCES[src].n}…`);
      try { const r = await satRecognize(bbox, Object.assign({}, opts, { source: src, minCover: 0.6 })); if (r) return r; } catch (e) { if (!/покрыт/.test(e.message)) throw e; }
    }
    throw new Error('на эту область нет топокарт ГГЦ / Генштаба');
  }
  const S = SAT_SOURCES[opts.source || 'sat'] || SAT_SOURCES.sat;
  const lat0 = (bbox.minLat + bbox.maxLat) / 2;
  const tx = (lng, z) => (lng + 180) / 360 * 2 ** z, ty = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
  // уровень снимка: подробнее ~1 м/пикс, но не больше 324 тайлов (≈ 4600×4600 пикселей)
  let z = S.nz;
  for (; z > 8; z--) { const n = (Math.floor(tx(bbox.maxLng, z)) - Math.floor(tx(bbox.minLng, z)) + 1) * (Math.floor(ty(bbox.minLat, z)) - Math.floor(ty(bbox.maxLat, z)) + 1); if (n <= 324) break; }
  const mpp = 156543.034 * Math.cos(lat0 * Math.PI / 180) / 2 ** z;
  prog(`${S.n}: z${z} (~${mpp.toFixed(1)} м/пикс)…`);
  const r = await fetch(`${API}/export-tiles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox, minZoom: z, maxZoom: z, source: opts.source || 'sat' }) }).then(x => x.json());
  const x0 = Math.floor(tx(bbox.minLng, z)), y0 = Math.floor(ty(bbox.maxLat, z)), x1 = Math.floor(tx(bbox.maxLng, z)), y1 = Math.floor(ty(bbox.minLat, z));
  const nGot = r && r.tiles ? Object.keys(r.tiles).length : 0, nAll = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (!nGot) throw new Error(r && r.error === 'too_many_tiles' ? 'слишком большая область' : S.topo ? `${S.n}: область не покрыта картой (или нет интернета на сервере)` : 'снимок не загрузился (нет интернета на сервере?)');
  if (opts.minCover && nGot / nAll < opts.minCover) throw new Error(`${S.n}: покрыто только ${Math.round(nGot / nAll * 100)} % области`);
  // мозаика ровно по рамке
  const px0 = tx(bbox.minLng, z) * 256, py0 = ty(bbox.maxLat, z) * 256, pw = Math.ceil(tx(bbox.maxLng, z) * 256 - px0), ph = Math.ceil(ty(bbox.minLat, z) * 256 - py0);
  const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const b64 = r.tiles[`${z}/${x}/${y}`]; if (!b64) continue;
    jobs.push(new Promise(ok => { const im = new Image(); im.onload = () => { g.drawImage(im, x * 256 - px0, y * 256 - py0); ok(); }; im.onerror = ok; im.src = (b64.startsWith('/9j') ? 'data:image/jpeg;base64,' : 'data:image/png;base64,') + b64; }));
  }
  await Promise.all(jobs);
  // рельеф ArcticDEM той же рамки на рабочей сетке (~2 м): вода и болото — низко и гладко, лес — выше и
  // шероховат (тени в лесу больше не «вода», тёмная хвоя — не «болото»). Нет рельефа — только по цвету
  let dem = null;
  if (!S.topo && opts.dem !== false) {
    const k = Math.max(1, Math.round((opts.workM || 2) / mpp)), Wd = Math.floor(pw / k), Hd = Math.floor(ph / k);
    prog('Рельеф ArcticDEM для распознавания…');
    try {
      const dr = await fetch(`${API}/dem/grid`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox, w: Wd, h: Hd }) });
      const dj = dr.ok ? await dr.json() : null;
      if (dj && dj.z) { const bin = atob(dj.z), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); dem = { z: new Float32Array(u8.buffer), w: Wd, h: Hd }; }
    } catch (e) {}
  }
  prog(dem ? 'Распознавание по снимку и рельефу…' : 'Распознавание (только по снимку — рельеф недоступен)…');
  await new Promise(r2 => setTimeout(r2, 20));
  const res = satImageToFeatures(g.getImageData(0, 0, pw, ph).data, pw, ph, mpp,
    (px, py) => { const X = (px0 + px) / 256 / 2 ** z, Y = (py0 + py) / 256 / 2 ** z; return [+(X * 360 - 180).toFixed(7), +(Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180 / Math.PI).toFixed(7)]; },
    Object.assign({}, opts, S.topo ? { topo: true, rpx: 22 * 2 ** (z - S.nz), baseName: S.n } : { baseName: S.n, dem }));
  res.zoom = z; res.mpp = mpp; res.source = S.n; res.cover = nGot / nAll; res.dem = !!(res.info && res.info.dem);
  return res;
}
// изображение → признаки; toLL(px, py) — пиксель исходного снимка → [lng, lat]
function satImageToFeatures(rgba, w, h, mpp, toLL, opts = {}) {
  const C = opts.topo ? topoClassify(rgba, w, h, Object.assign({ mpp }, opts)) : satClassify(rgba, w, h, mpp, opts);
  // классы: для топокарты луга нет, «открытый грунт» → пески
  const asked = opts.classes || [1, 2, 3, 4, 5];
  const asked2 = asked.includes(4) && !asked.includes(8) ? asked.concat([8]) : asked;   // отсыпки — часть «открытого грунта»
  const want = (opts.topo ? [1, 2, 5].filter(c => asked.includes(c)).concat(asked.includes(4) ? [6] : []) : asked2).filter(c => c !== SATC.ROAD), feats = [];
  // дороги и просеки — линиями по оси (только по снимку, не по топокарте)
  if (!opts.topo && asked.includes(SATC.ROAD) && C.F) {
    const R = satRoads(C, opts);
    R.lines.forEach(ln => feats.push({ type: 'Feature', properties: Object.assign({ _sit: ln.cls, _src: 'снимок', _base: opts.baseName || '', name: '', 'ширина_м': ln.w }, ln.st ? { _st: ln.st } : {}),
      geometry: { type: 'LineString', coordinates: ln.pts.map(([x, y]) => toLL(x * C.k, y * C.k)) } }));
    C.info.roads = R.info;
  }
  want.forEach(cls => {
    satVectorize(C.lab, C.W, C.H, cls).forEach(p => {
      const ll = r => { const o = r.map(([x, y]) => toLL(x * C.k, y * C.k)); o.push(o[0]); return o; };
      // вода: узкое вытянутое (русла, протоки) — река, остальное — озеро (по «округлости» 4πS/P²)
      let sit = SATC_SIT[cls];
      if (cls === SATC.WATER) {
        const o = p.outer; let A = 0, P = 0; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { A += (o[j][0] - o[i][0]) * (o[j][1] + o[i][1]); P += Math.hypot(o[j][0] - o[i][0], o[j][1] - o[i][1]); }
        if (P > 30 && 4 * Math.PI * Math.abs(A / 2) / (P * P) < 0.18) sit = 'river_area';
      }
      feats.push({ type: 'Feature', properties: { _sit: sit, _src: 'снимок', _base: opts.baseName || '', name: '' }, geometry: { type: 'Polygon', coordinates: [ll(p.outer), ...p.holes.map(ll)] } });
    });
  });
  return { features: feats, info: C.info, lab: C.lab, W: C.W, H: C.H, k: C.k };
}
