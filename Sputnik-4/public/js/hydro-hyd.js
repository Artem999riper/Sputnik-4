// ═══════════════════════════════════════════════════════════
// hydro-hyd.js — поперечник и уровни (шаги «📐 Поперечник» и «🌊 Уровни» карточки водотока).
// Поперечник створа — 📡 по рельефу «Спутника» (линия на карте → высоты ArcticDEM, БСВ-77)
// или 📥/✏️ таблицей (Пикет / Плюс / Отметка или Расстояние / Отметка; вставка из Excel).
// Промеры русла (глубины от уровня воды) накладываются на поперечник: рельеф дно под водой не видит.
// Участки (начало, конец, уклон ‰, n) → кривые Q, W, V(H) по Маннингу → уровни по расходам 1–10 %.
// Уровень 5 % с источником «🧮 расчёт» уходит в размыв (Приложение И).
// ═══════════════════════════════════════════════════════════
const HY_P = ['1%', '2%', '3%', '5%', '10%'];
// поперечник с наложенными промерами
function hySectionOf(d) {
  let sec = Array.isArray(d.section) ? d.section.map(p => ({ x: +p.x, Z: +p.Z })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.Z)).sort((a, b) => a.x - b.x) : [];
  const Uv = hyN(d.Uv), snd = Array.isArray(d.soundings) ? d.soundings.map(p => ({ x: +p.x, Z: Uv != null ? Uv - +p.H : NaN })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.Z)).sort((a, b) => a.x - b.x) : [];
  if (snd.length >= 2) { const a = snd[0].x, b = snd[snd.length - 1].x; sec = sec.filter(p => p.x < a || p.x > b).concat(snd).sort((p, q) => p.x - q.x); }
  return sec;
}
function hyHydOf(r) {
  const d = (r && r.data) || {}, sec = hySectionOf(d);
  if (sec.length < 3) return null;
  return hydroManning({ section: sec, segments: d.segments || [], Q: typeof hyQForHyd === 'function' ? hyQForHyd(r) : (d.Q || {}), step: d.hyd_step }, hyNormsOf(r));
}
// Н5% для размыва: из уровней (шаг «Уровни»), если не введён вручную / не загружен
function hyDataForScour(r) {
  const d = Object.assign({}, r.data || {}), s = (d.src || {}).H5;
  if (!['manual', 'import'].includes(s) || d.H5 == null) { const h = hyHydOf(r); if (h && h.ok && h.levels['5%'] && (s === 'calc' || s == null || d.H5 == null)) d.H5 = h.levels['5%'].H; }
  return d;
}

// ── сохранение данных створа (полностью data — сервер хранит как есть) ──
async function hySaveData(r, msg) {
  const resp = await fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: r.data }) });
  if (!resp.ok) return false;
  hyRender(); if (msg) toast(msg, 'ok'); return true;
}
const hySelRow = () => HY.rows.find(r => r.id === HY.sel);
function hyParseX(v) { v = String(v || '').trim(); if (!v) return ''; const m = v.replace(/^пк/i, '').match(/^(-?\d+)\s*\+\s*([\d.,]+)$/); if (m) return +m[1] * 100 + +m[2].replace(',', '.'); const x = +v.replace(',', '.'); return Number.isFinite(x) ? x : ''; }
function hySegSet(i, k, v) {
  const r = hySelRow(); if (!r) return; const d = r.data = r.data || {};
  d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }];
  const s = d.segments[i]; if (!s) return;
  s[k] = k === 'name' ? v : k === 'x0' || k === 'x1' ? hyParseX(v) : (v.trim() === '' ? '' : +v.replace(',', '.'));
  if (k === 'I') { (d.src = d.src || {})['I' + i] = 'manual'; delete s.slope_line; delete s.slope_how; delete s.slope_len; delete s.slope_dz; }   // введён руками — линия на карте больше не источник
  hySaveData(r);
}
// 📈 границы участка по профилю: мышь по профилю или по оси — у курсора ПК, щелчок — «от ПК», затем «до ПК»
function hySegPick(i, which) {
  const r = hySelRow(); if (!r) return; const d = r.data || {}, sec = hySectionOf(d);
  if (sec.length < 2) { toast('Сначала задайте поперечник (шаг «Поперечник»)', 'err'); hyGo('section'); return; }
  const g = ((d.segments && d.segments.length) ? d.segments : [{}])[i] || {}, num = v => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
  HY._segPick = { i, x0: num(g.x0), x1: num(g.x1), act: which || 'x0' };
  HY._segSt = {};
  showModal(`📈 Участок ${i + 1}: границы по профилю`, `<div class="hyd">
    <div class="hy-snd-tip">🖱 Ведите мышь по профилю или по оси расстояний — у курсора виден <b>ПК</b>. <b>Щёлкните</b> — назначить выделенную границу; затем вторую. Рядом с точкой профиля или границей другого участка — притягивается к ней.</div>
    <div id="hy-seg-pk" class="hy-seg-pk"></div>
    <div id="hy-seg-chart" class="hy-snd-chart"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '💾 Применить', cls: 'bp', fn: () => {
      const P = HY._segPick; let a = P.x0, b = P.x1;
      if (a != null && b != null && a > b) [a, b] = [b, a];
      const rr = hySelRow(), dd = rr.data = rr.data || {};
      dd.segments = (dd.segments && dd.segments.length) ? dd.segments : [{ name: '1' }];
      const s = dd.segments[P.i]; if (!s) return;
      s.x0 = a == null ? '' : a; s.x1 = b == null ? '' : b;
      closeModal(); hySaveData(rr, `Участок ${P.i + 1}: ${a == null ? 'начало' : 'ПК ' + hyPkFmt(a)} — ${b == null ? 'конец' : 'ПК ' + hyPkFmt(b)}`);
    } }]);
  hyWide(900); _hySegPickDraw();
}
function _hySegPickDraw() {
  const r = hySelRow(), P = HY._segPick; if (!r || !P) return;
  const d = r.data || {}, sec = hySectionOf(d), segs = (d.segments || []);
  const zAt = q => { if (q <= sec[0].x) return sec[0].Z; for (let k = 1; k < sec.length; k++) if (q <= sec[k].x) { const u = sec[k - 1], w = sec[k]; return u.Z + (w.Z - u.Z) * (q - u.x) / (w.x - u.x || 1); } return sec[sec.length - 1].Z; };
  // граница соседнего участка или точка профиля в 8 px — притянуть к ней (участки стыкуются без зазора); иначе — с точностью 0,1 м
  const cand = segs.flatMap((g, k) => k === P.i ? [] : [g.x0, g.x1]).filter(v => v !== '' && v != null && Number.isFinite(+v)).map(v => ({ x: +v, t: 'граница участка' })).concat(sec.map(p => ({ x: p.x, t: 'точка профиля' })));
  const snap = (q, h) => { const x = Math.min(sec[sec.length - 1].x, Math.max(sec[0].x, q.x)); let best = null, bd = 8; cand.forEach(c => { const dd = Math.abs(h.X(c.x) - q.sx); if (dd < bd || (dd === bd && best && best.t !== 'граница участка')) { bd = dd; best = c; } }); return best ? { x: best.x, snap: best.t } : { x: Math.round(x * 10) / 10, snap: '' }; };
  const chip = (k, t) => `<button class="hy-seg-chip ${P.act === k ? 'on' : ''}" onclick="HY._segPick.act='${k}';_hySegPickDraw()">${t}: <b>${P[k] == null ? (k === 'x0' ? 'начало поперечника' : 'конец поперечника') : 'ПК ' + hyPkFmt(P[k])}</b>${P[k] != null ? ` <span onclick="event.stopPropagation();HY._segPick.${k}=null;_hySegPickDraw()" title="Сбросить — до края поперечника">✕</span>` : ''}</button>`;
  document.getElementById('hy-seg-pk').innerHTML = chip('x0', 'От ПК') + chip('x1', 'До ПК') + `<span class="hyn-note">сейчас щелчок назначит «${P.act === 'x0' ? 'от' : 'до'} ПК»</span>`;
  const lbl = (h, x, t, c, y) => h.mk('text', { x: h.X(x) + 4, y, 'font-size': 12, 'font-weight': 'bold', fill: c, stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' }, h.g).textContent = t;
  hyIChart({ box: 'hy-seg-chart', st: HY._segSt, start: 'full', axis: true, w: 900, h: 380, tip: 'колёсико — масштаб · перетащите — сдвиг',
    data: () => ({ key: 1, sec, Uv: hyN(d.Uv) }),
    draw: h => {
      // другие участки — серые границы
      segs.forEach((g, k) => { if (k === P.i) return; [g.x0, g.x1].forEach(v => { if (v !== '' && v != null && Number.isFinite(+v)) { h.mk('line', { x1: h.X(+v), x2: h.X(+v), y1: h.pt, y2: h.H - h.pb, stroke: '#9ca3af', 'stroke-dasharray': '4 4' }, h.g); lbl(h, +v, `уч. ${k + 1}`, '#6b7280', h.pt + 14); } }); });
      const a = P.x0 != null ? P.x0 : sec[0].x, b = P.x1 != null ? P.x1 : sec[sec.length - 1].x;
      h.mk('rect', { x: Math.min(h.X(a), h.X(b)), y: h.pt, width: Math.abs(h.X(b) - h.X(a)), height: h.H - h.pt - h.pb, fill: '#0891b2', opacity: 0.08 }, h.g);
      [['x0', '#16a34a', 'от'], ['x1', '#dc2626', 'до']].forEach(([k, c, t]) => { if (P[k] == null) return;
        h.mk('line', { x1: h.X(P[k]), x2: h.X(P[k]), y1: h.pt, y2: h.H - h.pb, stroke: c, 'stroke-width': 2 }, h.g);
        lbl(h, P[k], `${t} ПК ${hyPkFmt(P[k])}`, c, h.pt + (k === 'x0' ? 30 : 46)); });
    },
    hover: (q, h) => { const s = snap(q, h); return { x: s.x, z: zAt(s.x), vline: true, atCursor: true, cursor: 'pointer', text: `ПК ${hyPkFmt(s.x)}${s.snap ? ' · ' + s.snap : ''} · отм. ${hyF(zAt(s.x))}` }; },
    click: (q, h) => { const s = snap(q, h); P[P.act] = s.x; P.act = P.act === 'x0' ? 'x1' : 'x0'; _hySegPickDraw(); } });
}
function hySegAdd() { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }]; d.segments.push({ name: String(d.segments.length + 1), x0: '', x1: '', I: '', n: '' }); hySaveData(r); }
function hySegDel(i) { const r = hySelRow(); if (!r) return; r.data.segments.splice(i, 1); hySaveData(r); }
function hyQSet(p, v) { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.Q = d.Q || {}; const x = +String(v).replace(',', '.'); if (String(v).trim() === '' || !Number.isFinite(x)) delete d.Q[p]; else d.Q[p] = x; (d.src = d.src || {}).Q = 'manual'; hySaveData(r); }
function hyUseH5(on) { const r = hySelRow(); if (!r) return; const d = r.data = r.data || {}; d.src = d.src || {}; if (on) { const h = hyHydOf(r); d.src.H5 = 'calc'; if (h && h.levels['5%']) d.H5 = h.levels['5%'].H; } else d.src.H5 = 'manual'; hySaveData(r, on ? 'Н5% из гидравлики — в размыв' : 'Н5% — снова вручную'); }

// ── поперечник таблицей и промеры: разбор строк из Excel (табуляция, «;», пробелы) ──
function hyParseRows(txt, fmt) {
  const pts = [], bad = [];
  String(txt || '').split(/\r?\n/).forEach((line, n) => {
    const raw = line.trim(); if (!raw) return;
    const c = raw.split(/\t|;|\s+/).map(v => v.trim()).filter(Boolean).map(v => v.replace(',', '.'));
    if (!/\d/.test(c[0] || '')) { if (n > 0 || !/[а-яa-z]/i.test(raw)) bad.push([n + 1, raw]); return; }   // первая строка с буквами — заголовок
    let x, Z;
    if (/^(пк)?\s*-?\d+\s*\+/i.test(c[0])) { x = hyParseX(c[0]); Z = +c[1]; }
    else if (fmt === '3') { x = +c[0] * 100 + +c[1]; Z = +c[2]; }
    else { x = +c[0]; Z = +c[1]; }
    if (Number.isFinite(x) && Number.isFinite(Z)) pts.push({ x, Z }); else bad.push([n + 1, raw]);
  });
  return { pts: pts.sort((a, b) => a.x - b.x), bad };
}
function hyParsePairs(txt, three) { return hyParseRows(txt, three ? '3' : '2').pts; }
const HY_SEC_EX = { '2': '0\t7.50\n10\t7.00\n83\t4.50\n324\t4.00\n571\t3.31\n630\t4.00\n816\t4.50\n1066\t7.50', '3': '0\t0.00\t7.50\n0\t10.00\t7.00\n0\t83.00\t4.50\n3\t24.00\t4.00\n5\t71.00\t3.31\n6\t30.00\t4.00\n8\t16.00\t4.50\n10\t66.00\t7.50' };
// ── шаг и сглаживание профиля (окно «📈 Профиль») ──
// характерные точки, которые не двигаются: края, самая низкая точка (дно), урезы на уровне Uv
function hyProfKeyPts(pts, Uv) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0], pts[pts.length - 1], pts.reduce((m, p) => (p.Z < m.Z ? p : m), pts[0])];
  if (Uv != null && Number.isFinite(Uv)) for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i];
    if ((a.Z - Uv) * (b.Z - Uv) < 0) out.push({ x: +(a.x + (Uv - a.Z) / (b.Z - a.Z) * (b.x - a.x)).toFixed(2), Z: +Uv.toFixed(2) }); }
  return out;
}
// точки через равный шаг (линейная интерполяция); keep — характерные точки добавляются как есть
function hyResample(pts, step, keep) {
  if (!(step > 0) || pts.length < 2) return pts.slice();
  const x0 = pts[0].x, x1 = pts[pts.length - 1].x, n = Math.min(20000, Math.floor((x1 - x0) / step + 1e-9));
  const zAt = q => { for (let i = 1; i < pts.length; i++) if (q <= pts[i].x) { const a = pts[i - 1], b = pts[i]; return a.Z + (b.Z - a.Z) * (q - a.x) / (b.x - a.x || 1); } return pts[pts.length - 1].Z; };
  const out = []; for (let k = 0; k <= n; k++) { const x = x0 + k * step; out.push({ x: +x.toFixed(2), Z: +zAt(x).toFixed(2) }); }
  if (out[out.length - 1].x < x1 - 1e-6) out.push({ x: +x1.toFixed(2), Z: +pts[pts.length - 1].Z.toFixed(2) });
  (keep || []).forEach(p => { const tol = step * 0.2; const j = out.findIndex(q => Math.abs(q.x - p.x) <= tol); if (j >= 0) out[j] = { x: p.x, Z: p.Z }; else out.push({ x: p.x, Z: p.Z }); });
  return out.sort((a, b) => a.x - b.x).filter((p, i, a) => !i || p.x - a[i - 1].x > 1e-6);
}
// сглаживание: среднее с весом по расстоянию (треугольное окно ±w м); keep — точки, которые не двигаются
function hySmooth(pts, w, keep) {
  if (!(w > 0) || pts.length < 3) return pts.slice();
  const fixed = new Set((keep || []).map(p => p.x.toFixed(2)));
  return pts.map((p, i) => {
    if (!i || i === pts.length - 1 || fixed.has(p.x.toFixed(2))) return p;
    let s = 0, sw = 0;
    for (let j = i; j >= 0 && p.x - pts[j].x < w; j--) { const k = 1 - (p.x - pts[j].x) / w; s += pts[j].Z * k; sw += k; }
    for (let j = i + 1; j < pts.length && pts[j].x - p.x < w; j++) { const k = 1 - (pts[j].x - p.x) / w; s += pts[j].Z * k; sw += k; }
    return { x: p.x, Z: +(s / sw).toFixed(2) };
  });
}
// шаг и сглаживание вместе: o = { step, smooth: 0..3, keep: true }
const HY_SMOOTH = [['нет', 0], ['слабое', 1.5], ['среднее', 3], ['сильное', 6]];
function hyProfTransform(pts, o, Uv) {
  if (pts.length < 2) return pts.slice();
  const key = o.keep ? hyProfKeyPts(pts, Uv) : [];
  let out = o.step > 0 ? hyResample(pts, o.step, key) : pts.slice();
  if (!(o.step > 0) && key.length) { key.forEach(k => { if (!out.some(p => Math.abs(p.x - k.x) < 0.005)) out.push({ x: k.x, Z: k.Z }); }); out.sort((a, b) => a.x - b.x); }
  const f = (HY_SMOOTH[o.smooth] || HY_SMOOTH[0])[1];
  if (f > 0) {
    const dx = out.slice(1).map((p, i) => p.x - out[i].x).sort((a, b) => a - b), med = dx[Math.floor(dx.length / 2)] || 1;
    out = hySmooth(out, f * Math.max(med, o.step || 0), key);
  }
  return out;
}
// 📈 Профиль: поперечник правится на графике (щелчок — точка, перетаскивание точки — отметка, ПКМ — удалить)
// и таблицей (вставка из Excel); pre — точки из импорта файла
function hySectionTable(pre, note) {
  const r = hySelRow(); if (!r) return; const d = r.data || {};
  const src = pre || (d.section || []).map(p => ({ x: +p.x, Z: +p.Z }));
  const txt = src.map(p => `${(+p.x).toFixed(2)}\t${(+p.Z).toFixed(2)}`).join('\n');
  HY._secSt = {}; HY._secNote = note || ''; HY._secOrig = txt; HY._secHist = { u: [], r: [] }; HY._secNoteOrig = d.section_note || '';
  let tf = {}; try { tf = JSON.parse(localStorage.getItem('hydro_prof_tf') || '{}'); } catch (e) {}
  HY._secTf = { step: 0, smooth: 0, keep: tf.keep !== false, lastStep: tf.step || 1, lastSmooth: tf.smooth || 0 };
  showModal('📈 Профиль поперечника', `<div class="hyd">
    <div class="hyd-help"><b>Поперечник</b> — отметки земли поперёк реки в створе, от левого берега к правому.${pre ? ` <b>Загружено из файла: ${plRu(pre.length, 'точка', 'точки', 'точек')}</b> — проверьте и нажмите «Применить».` : ''}</div>
    <div class="hy-snd-tip" style="display:flex;gap:8px;align-items:center"><span style="flex:1">🖱 <b>Щёлкните</b> на графике — новая точка · <b>перетащите точку</b> вверх-вниз — её отметка · <b>ПКМ</b> по точке — удалить · <b>Ctrl+Z</b> — отменить</span>
      <button class="btn bs bxs" id="hy-sec-u" onclick="hySecHist(-1)" title="Отменить (Ctrl+Z)" disabled>↶</button><button class="btn bs bxs" id="hy-sec-r" onclick="hySecHist(1)" title="Вернуть (Ctrl+Y)" disabled>↷</button></div>
    <div id="hy-sec-chart" class="hy-snd-chart"></div>
    <div class="hy-sec-tools">
      <b>⚙ Шаг и сглаживание</b>
      <label>Шаг точек <select id="hy-sec-step" onchange="_hySecTf()">${[[0, 'как есть'], [0.5, '0,5 м'], [1, '1 м'], [2, '2 м'], [5, '5 м'], [10, '10 м'], [20, '20 м'], [50, '50 м'], ['c', 'свой…']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
      <label>Сглаживание <select id="hy-sec-sm" onchange="_hySecTf()">${HY_SMOOTH.map(([t], i) => `<option value="${i}">${t}</option>`).join('')}</select></label>
      <label title="Края профиля, самая низкая точка (дно) и урезы на уровне воды не сдвигаются"><input type="checkbox" id="hy-sec-keep" ${HY._secTf.keep ? 'checked' : ''} onchange="_hySecTf()"> не трогать дно и урезы</label>
      <span id="hy-sec-tfinfo" class="hyn-note"></span>
      <button class="btn bp bxs" id="hy-sec-tfok" onclick="_hySecTfApply()" disabled title="Применить к точкам и сразу сохранить в водоток">✓ Применить и сохранить</button>
      <a href="#" id="hy-sec-undo" onclick="_hySecUndo();return false" style="display:none">вернуть исходный</a>
    </div>
    <div id="hy-sec-prev"></div>
    <details class="hyp-det" ${src.length ? '' : 'open'}><summary>Таблица точек (вставка из Excel)</summary>
    <div class="hyd-fmt">
      <label class="hyd-card"><input type="radio" name="hy-fmt" value="2" checked onchange="HY._secSt={};hySecPrev()"><b>Расстояние · Отметка</b><code>0   7.50\n83  4.50\n571 3.31</code><span>расстояние от начала створа, м · отметка, мБС</span></label>
      <label class="hyd-card"><input type="radio" name="hy-fmt" value="3" onchange="HY._secSt={};hySecPrev()"><b>Пикет · Плюс · Отметка</b><code>0  0.00  7.50\n0  83.00 4.50\n5  71.00 3.31</code><span>как в таблице «Топографические данные по профилю»</span></label></div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px"><b style="font-size:12px">Точки поперечника:</b><a href="#" onclick="document.getElementById('hy-sec-txt').value=HY_SEC_EX[(document.querySelector('input[name=hy-fmt]:checked')||{}).value||'2'];HY._secSt={};hySecPrev();return false">вставить пример</a></div>
    <textarea id="hy-sec-txt" rows="8" placeholder="Вставьте сюда столбцы из Excel (Ctrl+V)" oninput="HY._secSt={};hySecPrev()">${esc(txt)}</textarea></details></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: _hySecCancel }, { label: '📂 Импорт файла…', cls: 'bs', fn: () => hySectionImport() }, { label: '💾 Сохранить и закрыть', cls: 'bp', fn: () => _hySecSave(true) }]);
  HY._secPre = !!pre;
  hyWide(900); hySecPrev();
}
// предпросмотр шага/сглаживания: оранжевая линия поверх профиля, пока не нажато «Применить к профилю»
function _hySecTf() {
  const T = HY._secTf, se = document.getElementById('hy-sec-step');
  if (se.value === 'c') { const v = parseFloat(String(prompt('Шаг точек, м:', T.lastStep) || '').replace(',', '.')); if (v > 0) { if (![...se.options].some(o => +o.value === v)) se.add(new Option(`${String(v).replace('.', ',')} м`, v), se.options[se.options.length - 1]); se.value = v; } else se.value = T.step || 0; }
  T.step = +se.value || 0; T.smooth = +document.getElementById('hy-sec-sm').value || 0; T.keep = document.getElementById('hy-sec-keep').checked;
  try { localStorage.setItem('hydro_prof_tf', JSON.stringify({ keep: T.keep, step: T.step || T.lastStep, smooth: T.smooth })); } catch (e) {}
  _hySecTfCalc(); _hySecChart();
}
// пересчёт предпросмотра (и после правки точек)
function _hySecTfCalc() {
  const T = HY._secTf; if (!T || !document.getElementById('hy-sec-tfok')) return;
  const pts = _hySecPts(), on = (T.step > 0 || T.smooth > 0) && pts.length >= 2;
  T.prev = on ? hyProfTransform(pts, T, hyN((hySelRow().data || {}).Uv)) : null;
  const inf = document.getElementById('hy-sec-tfinfo');
  if (inf) inf.innerHTML = T.prev ? `было ${pts.length} → станет ${T.prev.length} точек · отклонение до ${hyF(Math.max(...pts.map(p => Math.abs(p.Z - _hyZAt(T.prev, p.x)))))} м` : '';
  document.getElementById('hy-sec-tfok').disabled = !T.prev;
}
const _hyZAt = (pts, q) => { if (q <= pts[0].x) return pts[0].Z; for (let i = 1; i < pts.length; i++) if (q <= pts[i].x) { const a = pts[i - 1], b = pts[i]; return a.Z + (b.Z - a.Z) * (q - a.x) / (b.x - a.x || 1); } return pts[pts.length - 1].Z; };
// сохранить поперечник из окна «Профиль» (close — закрыть окно; how — что сделано, в примечание)
function _hySecSave(close, how) {
  const r = hySelRow(); if (!r) return false; const d = r.data = r.data || {};
  const pts = _hySecPts(), pre = HY._secPre;
  if (pts.length < 3) { toast('Нужно не меньше 3 точек', 'err'); return false; }
  const same = (d.section || []).length === pts.length && pts.every((p, i) => Math.abs(p.x - d.section[i].x) < 0.005 && Math.abs(p.Z - d.section[i].Z) < 0.005);
  if (same && !pre) { if (close) closeModal(); return true; }
  d.section = pts;
  const was = (d.src || {}).section;
  (d.src = d.src || {}).section = pre ? 'import' : (was && was !== 'manual' ? was : 'manual');
  const base = pre ? (HY._secNote || '') : String(d.section_note || '').replace(/ · (правлен вручную|шаг [^·]+|сглаживание [^·]+)/g, '');
  d.section_note = how === '' ? HY._secNoteOrig : [base, how || (pre ? '' : 'правлен вручную')].filter(Boolean).join(' · ');   // '' — возврат к исходному
  if (pre) { delete d.section_line; HY._secPre = false; HY._secNote = d.section_note; }
  if (close) closeModal();
  hySaveData(r, `📈 Поперечник сохранён: ${plRu(pts.length, 'точка', 'точки', 'точек')}${how ? ' (' + how + ')' : ''}`);
  return true;
}
// «Отмена» — если точки изменены и не сохранены, спросить
async function _hySecCancel() {
  const r = hySelRow(), d = (r && r.data) || {}, pts = _hySecPts();
  const same = (d.section || []).length === pts.length && pts.every((p, i) => Math.abs(p.x - d.section[i].x) < 0.005 && Math.abs(p.Z - d.section[i].Z) < 0.005);
  if (!same && pts.length >= 3 && await confirmDlg('Изменения профиля не сохранены. Сохранить?', { okLabel: '💾 Сохранить', cancelLabel: 'Выйти без сохранения', danger: false })) { _hySecSave(true); return; }
  closeModal();
}
function _hySecTfApply() {
  const T = HY._secTf; if (!T.prev) return;
  const how = [T.step > 0 ? `шаг ${String(T.step).replace('.', ',')} м` : '', T.smooth > 0 ? `сглаживание ${HY_SMOOTH[T.smooth][0]}` : ''].filter(Boolean).join(', ');
  _hySecWrite(T.prev); T.prev = null;
  document.getElementById('hy-sec-step').value = 0; document.getElementById('hy-sec-sm').value = 0; T.step = T.smooth = 0;
  document.getElementById('hy-sec-tfok').disabled = true; document.getElementById('hy-sec-tfinfo').innerHTML = '';
  document.getElementById('hy-sec-undo').style.display = '';
  hySecPrev();
  _hySecSave(false, how);   // сразу в водоток — листы, DXF и расчёт уровней берут уже новый профиль
}
function _hySecUndo() {
  _hySecPush(document.getElementById('hy-sec-txt').value, (document.querySelector('input[name=hy-fmt]:checked') || {}).value || '2');
  document.getElementById('hy-sec-txt').value = HY._secOrig || ''; HY._secSt = {};
  document.getElementById('hy-sec-undo').style.display = 'none'; _hySecTf(); hySecPrev();
  _hySecSave(false, '');
}
// ↶ отмена правок на графике: Ctrl+Z — назад, Ctrl+Y / Ctrl+Shift+Z — вперёд
function _hySecPush(txt, fmt) { const H = HY._secHist = HY._secHist || { u: [], r: [] }; H.u.push({ txt, fmt }); if (H.u.length > 200) H.u.shift(); H.r = []; _hySecUndoBtns(); }
function hySecHist(dir) {
  const H = HY._secHist, ta = document.getElementById('hy-sec-txt'); if (!H || !ta) return;
  const from = dir < 0 ? H.u : H.r, to = dir < 0 ? H.r : H.u; if (!from.length) return;
  const cur = (document.querySelector('input[name=hy-fmt]:checked') || {}).value || '2';
  to.push({ txt: ta.value, fmt: cur });
  const st = from.pop(); ta.value = st.txt; const f = document.querySelector(`input[name=hy-fmt][value="${st.fmt}"]`); if (f) f.checked = true;
  _hySecUndoBtns(); hySecPrev();
}
function _hySecUndoBtns() { const H = HY._secHist || { u: [], r: [] }, u = document.getElementById('hy-sec-u'), r = document.getElementById('hy-sec-r'); if (u) u.disabled = !H.u.length; if (r) r.disabled = !H.r.length; }
// раньше общих Ctrl+Z карты и слоёв (фаза перехвата): пока открыт «Профиль», отмена — его
document.addEventListener('keydown', e => {
  if (!document.getElementById('hy-sec-chart') || !document.getElementById('mov').classList.contains('open') || !(e.ctrlKey || e.metaKey)) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '');
  const z = e.code === 'KeyZ', y = e.code === 'KeyY';
  if (!z && !y) return;
  e.stopImmediatePropagation();   // карта и слои не отменяют своё
  if (typing) return;              // в таблице — обычная отмена ввода
  e.preventDefault(); hySecHist(z && !e.shiftKey ? -1 : 1);
}, true);
function _hySecPts() {
  const t = document.getElementById('hy-sec-txt'); if (!t) return [];
  return hyParseRows(t.value, (document.querySelector('input[name=hy-fmt]:checked') || {}).value).pts;
}
// точки с графика → в таблицу (формат «расстояние · отметка»)
function _hySecWrite(pts) {
  const f2 = document.querySelector('input[name=hy-fmt][value="2"]'), ta = document.getElementById('hy-sec-txt');
  _hySecPush(ta.value, f2 && !f2.checked ? '3' : '2');
  if (f2) f2.checked = true;
  ta.value = pts.slice().sort((a, b) => a.x - b.x).map(p => `${+p.x.toFixed(2)}\t${+p.Z.toFixed(2)}`).join('\n');
}
function hySecPrev() {
  const el = document.getElementById('hy-sec-prev'); if (!el) return;
  const fmt = (document.querySelector('input[name=hy-fmt]:checked') || {}).value, P = hyParseRows(document.getElementById('hy-sec-txt').value, fmt), p = P.pts;
  el.innerHTML = (p.length >= 2 ? `<div class="hyp-ok">✓ Точек: ${p.length} · длина ${hyF(p[p.length - 1].x - p[0].x, 1)} м · отметки ${hyF(Math.min(...p.map(q => q.Z)))}…${hyF(Math.max(...p.map(q => q.Z)))} мБС</div>` : '<div class="hyp-todo">Пока нет точек — щёлкайте по графику слева направо, вставьте таблицу или загрузите файл.</div>')
    + (P.bad.length ? `<div class="hy-wl">Не понял строки: ${P.bad.slice(0, 5).map(([n, t]) => `${n} («${esc(t.slice(0, 30))}»)`).join(', ')}${P.bad.length > 5 ? '…' : ''} — нужны числа через табуляцию, «;» или пробел.</div>` : '');
  _hySecTfCalc(); _hySecChart();
}
function _hySecChart() {
  const r = hySelRow(); if (!r || !document.getElementById('hy-sec-chart')) return;
  const Uv = hyN((r.data || {}).Uv);
  const empty = { key: 'empty', sec: [], Uv, extra: Uv != null ? [Uv - 3, Uv + 3] : [0, 10] };
  let drag = null;   // перетаскиваемая точка: список и индекс, пока тянем
  hyIChart({ box: 'hy-sec-chart', st: HY._secSt = HY._secSt || {}, start: 'full', xMargin: 0.25, w: 900, h: 380,
    tip: 'колёсико — масштаб · перетащите фон — сдвиг',
    data: () => { const pts = drag ? drag.pts : _hySecPts(); return pts.length ? { key: 'pts', sec: pts, Uv } : empty; },
    draw: h => { const T = HY._secTf, pv = T && T.prev && T.prev.length >= 2 ? T.prev : null, pts = drag ? drag.pts : _hySecPts();
      // исходные точки (при предпросмотре — мелкие серые), поверх — оранжевая линия результата
      pts.forEach((p, i) => { const on = drag && drag.i === i;
        h.mk('circle', { cx: h.X(p.x), cy: h.Y(p.Z), r: on ? 7 : pv ? 2.2 : pts.length > 150 ? 3 : 5, fill: on ? '#f59e0b' : pv ? '#9ca3af' : '#78350f', stroke: pv ? 'none' : '#fff', 'stroke-width': 2 }, h.g); });
      if (pv) { h.mk('polyline', { points: pv.map(p => `${h.X(p.x).toFixed(1)},${h.Y(p.Z).toFixed(1)}`).join(' '), fill: 'none', stroke: '#ea580c', 'stroke-width': 2.6 }, h.g);
        if (pv.length <= 400) pv.forEach(p => h.mk('circle', { cx: h.X(p.x), cy: h.Y(p.Z), r: 3.5, fill: '#ea580c', stroke: '#fff', 'stroke-width': 1 }, h.g)); } },
    hover: (q, h) => { const pts = _hySecPts(), i = hyINear(pts, q, h);
      return i >= 0 ? { x: pts[i].x, z: pts[i].Z, cursor: 'ns-resize', text: `точка ${i + 1}: ${hyF(pts[i].x, 1)} м · ${hyF(pts[i].Z)} мБС` } : { text: `${hyF(q.x, 1)} м · ${hyF(q.z)} мБС — щёлкните, чтобы добавить` }; },
    click: q => { _hySecWrite(_hySecPts().concat([{ x: +q.x.toFixed(2), Z: +q.z.toFixed(2) }])); hySecPrev(); },
    ctx: (q, h) => { const pts = _hySecPts(), i = hyINear(pts, q, h, 14); if (i < 0) return; pts.splice(i, 1); _hySecWrite(pts); hySecPrev(); },
    grab: (q, h) => { const pts = _hySecPts(), i = hyINear(pts, q, h); if (i < 0) return null;
      drag = { pts, i };
      return { move: p => { pts[i] = { x: pts[i].x, Z: +p.z.toFixed(2) }; }, end: moved => { drag = null; if (moved) { _hySecWrite(pts); hySecPrev(); } } }; } });
}
// промеры: глубины от уровня воды; расстояние — от начала поперечника или от левого уреза
function hySoundings() {
  const r = hySelRow(); if (!r) return; const d = r.data || {};
  showModal('🌊 Промеры глубин', `<div class="hyd">
    <div class="hyd-help"><b>Промеры</b> — глубины воды, измеренные поперёк реки в створе (рейкой, лотом, эхолотом). Рельеф «Спутника» не видит дно под водой, поэтому по промерам дно вычисляется: <b>отметка дна = уровень воды − глубина</b>, и на этом участке заменяет поперечник.</div>
    <div class="hy-grid"><div class="fg"><label>Уровень воды в день промеров, мБС</label><input id="hy-snd-uv" value="${escAttr(d.Uv ?? '')}" placeholder="например 3.35" oninput="hySndPrev()"></div>
      <div class="fg"><label>Расстояние в таблице отсчитано</label><select id="hy-snd-ref" onchange="hySndPrev()"><option value="edge" ${d.snd_ref !== 'start' ? 'selected' : ''}>от левого уреза (кромки воды)</option><option value="start" ${d.snd_ref === 'start' ? 'selected' : ''}>от начала поперечника</option></select></div></div>
    <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:12px">Расстояние, м · Глубина, м</b><a href="#" onclick="document.getElementById('hy-snd-txt').value='0\\t0\\n5\\t0.6\\n10\\t1.2\\n15\\t1.9\\n20\\t1.4\\n25\\t0.7\\n30\\t0';hySndPrev();return false">вставить пример</a></div>
    <textarea id="hy-snd-txt" rows="8" placeholder="0   0\n5   0.6\n10  1.2\n…  (вставьте из Excel)" oninput="hySndPrev()">${esc((d.soundings || []).map(p => `${p.d ?? p.x}\t${p.H}`).join('\n'))}</textarea>
    <div id="hy-snd-prev"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, ...((d.soundings || []).length ? [{ label: 'Убрать промеры', cls: 'bs', fn: () => { delete r.data.soundings; closeModal(); hySaveData(r, 'Промеры убраны'); } }] : []),
     { label: '💾 Применить', cls: 'bp', fn: () => {
      const x = _hySndRead(r); if (!x) return;
      if (x.Uv == null) { toast('Укажите уровень воды в день промеров', 'err'); return; }
      if (x.pts.length < 2) { toast('Нужно не меньше 2 строк промеров', 'err'); return; }
      r.data.Uv = x.Uv; (r.data.src = r.data.src || {}).Uv = 'manual'; r.data.snd_ref = x.ref;
      r.data.soundings = x.pts; r.data.src.soundings = 'import'; closeModal(); hySaveData(r, `🌊 Промеры: ${x.pts.length}`);
    } }]);
  HY._sndSt = {}; hyWide(860); hySndPrev();
}
// смещение от левого уреза: первое место слева, где поперечник опускается ниже уровня воды
function _hySndRead(r) {
  const uv = hyN((document.getElementById('hy-snd-uv') || {}).value), ref = (document.getElementById('hy-snd-ref') || {}).value || 'edge';
  const P = hyParseRows((document.getElementById('hy-snd-txt') || {}).value, '2');
  const sec = (r.data.section || []).map(p => ({ x: +p.x, Z: +p.Z })).sort((a, b) => a.x - b.x);
  let x0 = 0, edgeOk = true;
  if (ref === 'edge') {
    edgeOk = false;
    if (uv != null) for (let i = 1; i < sec.length; i++) if (sec[i - 1].Z >= uv && sec[i].Z < uv) { x0 = sec[i - 1].x + (sec[i - 1].Z - uv) / (sec[i - 1].Z - sec[i].Z) * (sec[i].x - sec[i - 1].x); edgeOk = true; break; }
  }
  return { Uv: uv, ref, x0, edgeOk, bad: P.bad, pts: P.pts.map(p => ({ x: +(p.x + x0).toFixed(2), H: p.Z, d: p.x })) };
}
function hySndPrev() {
  const r = hySelRow(), el = document.getElementById('hy-snd-prev'); if (!r || !el) return;
  const x = _hySndRead(r), sec = (r.data.section || []).length;
  const tmp = { data: Object.assign({}, r.data, { Uv: x.Uv, soundings: x.pts }) }, merged = hySectionOf(tmp.data);
  el.innerHTML = (x.Uv == null ? '<div class="hyp-todo">Укажите уровень воды — без него глубины не превратить в отметки дна.</div>' : '')
    + (x.ref === 'edge' && x.Uv != null && sec && !x.edgeOk ? '<div class="hyp-todo">На поперечнике не нашёл левый урез на этом уровне — выберите «от начала поперечника».</div>' : '')
    + (x.pts.length ? `<div class="hyp-ok">✓ Промеров: ${x.pts.length}${x.ref === 'edge' && x.edgeOk ? ` · левый урез на ${hyF(x.x0, 1)} м поперечника` : ''} · наибольшая глубина ${hyF(Math.max(...x.pts.map(p => p.H)))} м</div>` : '')
 + (x.Uv != null && (merged.length >= 2 || x.pts.length) ? '<div class="hy-snd-tip">🖱 <b>Щёлкните на графике ниже линии воды</b> — там, где измерили глубину: промер добавится в таблицу. <b>ПКМ</b> по точке — убрать её.</div><div id="hy-snd-chart" class="hy-snd-chart"></div>' : sec ? '' : '<div class="vl-hint">Поперечника ещё нет — укажите уровень воды и вставьте промеры таблицей: они станут поперечником русла; берега добавьте по рельефу или из KML.</div>')
    + (x.bad.length ? `<div class="hy-wl">Не понял строки: ${x.bad.slice(0, 5).map(([n, t]) => `${n} («${esc(t.slice(0, 30))}»)`).join(', ')}</div>` : '');
  _hySndChart(r, x, merged);
}
// график промеров (hydro-ichart.js): щелчок ниже воды — промер в таблицу, ПКМ по точке — убрать;
// вид не меняется от щелчков: колёсико — масштаб, перетаскивание — сдвиг
// «всё русло»: урезы ± запас; по вертикали — от исходного поперечника с запасом вниз под глубокие промеры
function _hySndChan(r, x, sec) {
  const Uv = x.Uv, wet = sec.filter(p => p.Z < Uv).map(p => p.x).concat(x.pts.map(p => p.x));
  let a = sec[0].x, b = sec[sec.length - 1].x;
  if (wet.length) { const lo = Math.min(...wet), hi = Math.max(...wet), pad = Math.max(10, (hi - lo) * 0.6); a = Math.max(a, lo - pad); b = Math.min(b, hi + pad); if (b - a < 20) { a = Math.max(sec[0].x, a - 10); b = Math.min(sec[sec.length - 1].x, b + 10); } }
  const base = (r.data.section || []).map(p => +p.Z).filter(Number.isFinite), z0 = base.length ? Math.min(...base) : Math.min(...sec.map(p => p.Z)), maxH = x.pts.length ? Math.max(...x.pts.map(p => p.H)) : 0;
  const zlo = Math.min(z0 - Math.max(1.5, (Uv - z0) * 1.5), Uv - maxH - 0.5);
  const top = Math.max(Uv, ...sec.filter(p => p.x >= a && p.x <= b).map(p => p.Z));
  return { a, b, zlo, zhi: top + Math.max(0.3, (top - zlo) * 0.1) };
}
function _hySndChart(r, x, merged) {
  if (!document.getElementById('hy-snd-chart') || x.Uv == null) return;
  const Uv = x.Uv;
  let sec = merged.length >= 2 ? merged : x.pts.map(p => ({ x: p.x, Z: Uv - p.H }));
  if (sec.length < 2) sec = [{ x: 0, Z: Uv }, { x: 30, Z: Uv }];
  const rows = () => x.pts.map(p => ({ d: p.d, H: p.H }));
  const write = list => { document.getElementById('hy-snd-txt').value = list.sort((u, w) => u.d - w.d).map(p => `${+p.d.toFixed(2)}\t${+p.H.toFixed(2)}`).join('\n'); hySndPrev(); };
  const zOf = p => Uv - p.H;
  hyIChart({ box: 'hy-snd-chart', st: HY._sndSt = HY._sndSt || {}, data: () => ({ sec, Uv, key: Uv, extra: x.pts.map(zOf) }), chan: () => _hySndChan(r, x, sec),
    draw: h => x.pts.forEach(p => { h.mk('line', { x1: h.X(p.x), x2: h.X(p.x), y1: h.Y(Uv), y2: h.Y(zOf(p)), stroke: '#0891b2', 'stroke-width': 1.5 }, h.g); h.mk('circle', { cx: h.X(p.x), cy: h.Y(zOf(p)), r: 6, fill: '#0891b2', stroke: '#fff', 'stroke-width': 2 }, h.g);
      h.mk('text', { x: h.X(p.x), y: h.Y(zOf(p)) + 20, 'font-size': 12, 'text-anchor': 'middle', fill: '#0e7490', stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' }, h.g).textContent = `${p.H.toFixed(2)} м`; }),
    hover: q => q.z >= Uv ? null : { text: `${(x.ref === 'edge' ? q.x - x.x0 : q.x).toFixed(1)} м · глубина ${(Uv - q.z).toFixed(2)} м` },
    click: q => {
      if (q.z >= Uv) { toast('Щёлкните ниже линии воды — там, где измерена глубина', 'warn'); return; }
      const d = x.ref === 'edge' ? q.x - x.x0 : q.x;
      if (x.ref === 'edge' && d < 0) { toast('Левее левого уреза — щёлкните в русле', 'warn'); return; }
      write(rows().concat([{ d, H: Uv - q.z }]));
    },
    ctx: (q, h) => { const i = hyINear(x.pts, q, h, 14, zOf); if (i >= 0) write(rows().filter((_, k) => k !== i)); } });
}

// ── 📡 «Спутник»: линия на карте → высоты по рельефу ──
let _hyDraw = null;
// рисование линии на карте: сверху над картой — плашка с подсказкой и счётчиком точек (не исчезает)
// opt: { min — сколько точек нужно, max — после стольких завершить само }
function hyDrawLine(msg, done, opt = {}) {
  const inHy = document.body.classList.contains('hy-mode');   // гидрология — карта уже на экране
  if (!inHy) switchView('map');
  const min = opt.min || 2;
  if (_hyDraw) _hyDraw(false);   // незаконченное рисование — отменить, не смешивать точки
  setTimeout(() => {
    const pts = [], line = L.polyline([], { color: '#0891b2', weight: 3, dashArray: '6 4' }).addTo(map), mk = L.layerGroup().addTo(map);
    const ban = document.createElement('div'); ban.className = 'hy-ban'; document.body.appendChild(ban);
    const upd = () => { ban.innerHTML = `<div>${msg}</div><div class="hy-ban2">${opt.ban2 ? opt.ban2 : `<b>ЛКМ</b> — точка · точки можно <b>перетаскивать</b> · <b>ПКМ</b> — меню (завершить, убрать последнюю, отменить) · поставлено: <b>${pts.length}</b>${pts.length < min ? ` из ${min} нужных` : ''}`}</div>`; };
    // точки — перетаскиваемые маркеры с номером
    const redraw = () => { mk.clearLayers(); pts.forEach((p, k) => { const m = L.marker(p, { draggable: true, icon: L.divIcon({ className: 'hy-vx', html: `<span>${k + 1}</span>`, iconSize: [20, 20], iconAnchor: [10, 10] }) });
      m.on('drag', ev => { const q = ev.target.getLatLng(); pts[k] = [q.lat, q.lng]; line.setLatLngs(pts); }); m.on('contextmenu', ev => { L.DomEvent.stop(ev); onR(ev); }); mk.addLayer(m); }); line.setLatLngs(pts); upd(); };
    const fin = ok => { map.off('click', onC); map.off('dblclick', onD); document.removeEventListener('keydown', onK, true); map.getContainer().style.cursor = ''; try { map.doubleClickZoom.enable(); } catch (e) {} try { hideCtx(); } catch (e) {} map.removeLayer(line); map.removeLayer(mk); ban.remove(); _hyDraw = null; window._hyDrawUndo = null; window._hyDrawCtx = null; if (!inHy) switchView('hydro'); setTimeout(() => done(ok ? pts.slice() : null), inHy ? 0 : 150); };
    const onC = e => { pts.push([e.latlng.lat, e.latlng.lng]); redraw(); if (opt.max && pts.length >= opt.max) fin(true); };
    const onD = () => { if (pts.length >= min) fin(true); };
    const onK = e => { if (e.key === 'Escape') { e.stopPropagation(); fin(false); } if (e.key === 'Enter' && pts.length >= min) { e.stopPropagation(); fin(true); } };
    // ПКМ — меню рисования
    const onR = e => { const oe = e.originalEvent || e; if (oe.preventDefault) oe.preventDefault();
      showCtx(oe.clientX, oe.clientY, [
        pts.length >= min ? { i: '✓', l: `Завершить (${pts.length} ${pts.length === 1 ? 'точка' : pts.length < 5 ? 'точки' : 'точек'})`, f: () => fin(true) } : { i: 'ℹ️', l: `Нужно ещё точек: ${min - pts.length}`, f: () => {} },
        ...(pts.length ? [{ i: '↶', l: 'Убрать последнюю точку', f: () => window._hyDrawUndo && window._hyDrawUndo() }] : []),
        { sep: true }, { i: '✕', l: 'Отменить рисование', cls: 'dan', f: () => fin(false) }]); };
    window._hyDrawUndo = () => { pts.pop(); redraw(); };
    window._hyDrawCtx = onR;
    try { map.doubleClickZoom.disable(); } catch (e) {}
    map.getContainer().style.cursor = 'crosshair';
    map.on('click', onC); map.on('dblclick', onD); document.addEventListener('keydown', onK, true);
    _hyDraw = fin; upd();
  }, 150);
}
const _hyDist = (a, b) => { const R = 6371008.8, la1 = a[0] * Math.PI / 180, la2 = b[0] * Math.PI / 180, dl = (b[1] - a[1]) * Math.PI / 180, dp = la2 - la1; const h = Math.sin(dp / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
// точки вдоль линии с шагом step (не больше 1500) и высоты по рельефу
async function hySampleLine(ll, step) {
  let tot = 0; const seg = []; for (let i = 1; i < ll.length; i++) { const d = _hyDist(ll[i - 1], ll[i]); seg.push(d); tot += d; }
  step = Math.max(step, tot / 1500);
  const pts = []; let acc = 0;
  for (let i = 1; i < ll.length; i++) {
    const a = ll[i - 1], b = ll[i], d = seg[i - 1];
    for (let s = (i === 1 ? 0 : step - (acc % step || step)); s < d - 1e-6; s += step) { const t = d ? s / d : 0; pts.push({ lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, x: acc + s }); }
    acc += d;
  }
  pts.push({ lat: ll[ll.length - 1][0], lng: ll[ll.length - 1][1], x: tot });
  const r = await fetch(`${API}/elevation/profile`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pts.map(p => ({ lat: p.lat, lng: p.lng }))) }).then(x => x.json()).catch(() => null);
  if (!r || !Array.isArray(r.values)) return { pts: [], noServer: true, len: tot };
  return { pts: pts.map((p, i) => ({ x: p.x, Z: r.values[i] })).filter(p => p.Z != null && Number.isFinite(+p.Z)), geoid: !!r.geoidApplied, len: tot, n: pts.length, ground: r.ground || null };
}
// упрощение профиля: точки, где излом больше tol (м по высоте), — для таблицы и листа
function hySimplify(pts, tol) {
  if (pts.length <= 3) return pts;
  const keep = new Array(pts.length).fill(false); keep[0] = keep[pts.length - 1] = true;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) { const t = (pts[i].x - pts[a].x) / (pts[b].x - pts[a].x || 1), z = pts[a].Z + (pts[b].Z - pts[a].Z) * t, e = Math.abs(pts[i].Z - z); if (e > best) { best = e; bi = i; } }
    if (best > tol) { keep[bi] = true; st.push([a, bi], [bi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
// ── поперечник из готовой линии слоя KML: отметки — из Z вершин (3D-линия) или по рельефу ArcticDEM ──
function hyKmlLines() {
  const out = [];
  (layers || []).forEach(l => {
    let feats = []; try { feats = typeof _kaFeatures === 'function' ? _kaFeatures(l) : []; } catch (e) {}
    feats.forEach((f, fi) => {
      const g = f && f.geometry; if (!g) return;
      const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      parts.forEach((c, pi) => {
        if (!c || c.length < 2) return;
        let len = 0; for (let i = 1; i < c.length; i++) len += _hyDist([c[i - 1][1], c[i - 1][0]], [c[i][1], c[i][0]]);
        const hasZ = c.every(q => q.length > 2 && Number.isFinite(+q[2])) && c.some(q => +q[2] !== 0);
        const pr = f.properties || {};
        out.push({ lid: l.id, layer: l.name, fi, pi, name: String(pr.name || pr.Name || pr['Название'] || `линия ${fi + 1}${parts.length > 1 ? '.' + (pi + 1) : ''}`), coords: c, len, hasZ });
      });
    });
  });
  return out;
}
// поперечник по вершинам линии с отметками Z: расстояние вдоль линии · Z
function hyLineZSection(coords) {
  let acc = 0;
  return coords.map((q, i) => { if (i) acc += _hyDist([coords[i - 1][1], coords[i - 1][0]], [q[1], q[0]]); return { x: +acc.toFixed(2), Z: +(+q[2]).toFixed(2) }; });
}
// ближайшая к точке экрана линия (в пикселях карты); null — дальше maxPx
function hyNearestLine(latlng, lines, maxPx = 30) {
  const p = map.latLngToContainerPoint(latlng); let best = null;
  lines.forEach((ln, i) => {
    for (let k = 1; k < ln.coords.length; k++) {
      const a = map.latLngToContainerPoint([ln.coords[k - 1][1], ln.coords[k - 1][0]]), b = map.latLngToContainerPoint([ln.coords[k][1], ln.coords[k][0]]);
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0, d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
      if (d <= maxPx && (!best || d < best.d)) best = { d, i };
    }
  });
  return best ? best.i : -1;
}
let _hyKmlHi = null;
const _hyKmlHiOff = () => { if (_hyKmlHi) { try { map.removeLayer(_hyKmlHi); } catch (e) {} _hyKmlHi = null; } };
function _hyKmlHiOn(ln) { _hyKmlHiOff(); if (!ln || typeof map === 'undefined') return; _hyKmlHi = L.layerGroup([L.polyline(ln.coords.map(q => [q[1], q[0]]), { color: '#f97316', weight: 6, opacity: .85 }), L.circleMarker([ln.coords[0][1], ln.coords[0][0]], { radius: 7, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('начало', { permanent: true, direction: 'top', className: 'mlbl' })]).addTo(map); }
function hySectionFromKml(pre) {
  const r = hySelRow(); if (!r) return;
  const lines = hyKmlLines(); HY._kmlLines = lines;
  if (!lines.length) { toast('В слоях нет линий — загрузите KML с линией поперечника или проведите её на карте', 'err'); return; }
  const sel = pre != null ? pre : lines.findIndex(l => l.hasZ) >= 0 ? lines.findIndex(l => l.hasZ) : 0;
  const groups = []; lines.forEach((ln, i) => { let g = groups.find(x => x.lid === ln.lid); if (!g) groups.push(g = { lid: ln.lid, layer: ln.layer, items: [] }); g.items.push(i); });
  showModal('📂 Поперечник из линии KML', `<div class="hyd">
    <div class="hyd-help">Выберите линию поперечника из загруженных слоёв — программа возьмёт отметки вдоль неё. Если в KML у вершин есть высоты (3D-линия съёмки) — возьмёт их; иначе — по рельефу ArcticDEM. Выбранная линия подсвечивается на карте оранжевым, зелёная точка — её начало (левый берег).</div>
    <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px"><input id="hy-kl-q" placeholder="🔍 поиск по названию" oninput="_hyKmlFilter()" style="flex:1;font-size:12px;padding:5px 8px;border:1.5px solid var(--bd);border-radius:6px;background:var(--s2);color:var(--tx)">
      <button class="btn bs bsm" onclick="_hyKmlPickMap()">🖱 Щёлкнуть линию на карте</button></div>
    <div class="hy-kl" id="hy-kl">${groups.map(g => `<div class="hy-kl-g" data-n="${escAttr((g.layer || '').toLowerCase())}"><div class="hy-kl-gh">🗂 ${esc(g.layer || 'слой')}</div>${g.items.map(i => { const ln = lines[i]; return `<label class="hy-kl-i" data-n="${escAttr((ln.name + ' ' + ln.layer).toLowerCase())}"><input type="radio" name="hy-kl" value="${i}" ${i === sel ? 'checked' : ''} onchange="_hyKmlSel(${i})"><span>${esc(ln.name)}</span><span class="hyn-note">${ln.len >= 1000 ? hyF(ln.len / 1000, 2) + ' км' : hyF(ln.len, 0) + ' м'} · ${ln.coords.length} верш.${ln.hasZ ? ' · <b style="color:#15803d">есть высоты Z</b>' : ''}</span></label>`; }).join('')}</div>`).join('')}</div>
    <div id="hy-kl-opt" style="margin-top:8px"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: () => { _hyKmlHiOff(); closeModal(); } }, { label: '📐 Построить поперечник', cls: 'bp', fn: () => _hyKmlApply(r) }]);
  hyWide(640); _hyKmlSel(sel);
  const it = document.querySelector(`#hy-kl input[value="${sel}"]`); if (it) it.scrollIntoView({ block: 'nearest' });
}
function _hyKmlFilter() { const q = (document.getElementById('hy-kl-q').value || '').toLowerCase().trim(); document.querySelectorAll('#hy-kl .hy-kl-i').forEach(e => { e.style.display = !q || e.dataset.n.includes(q) ? '' : 'none'; }); document.querySelectorAll('#hy-kl .hy-kl-g').forEach(g => { g.style.display = [...g.querySelectorAll('.hy-kl-i')].some(e => e.style.display !== 'none') ? '' : 'none'; }); }
function _hyKmlSel(i) {
  const ln = (HY._kmlLines || [])[i], el = document.getElementById('hy-kl-opt'); if (!ln || !el) return;
  _hyKmlHiOn(ln);
  try { map.fitBounds(L.latLngBounds(ln.coords.map(q => [q[1], q[0]])).pad(0.6), { maxZoom: 17 }); } catch (e) {}
  el.innerHTML = `${ln.hasZ ? `<div class="hy-grid"><label class="hyd-card"><input type="radio" name="hy-kl-z" value="z" checked><b>Отметки из KML (Z)</b><span>высоты вершин линии — как в съёмке</span></label><label class="hyd-card"><input type="radio" name="hy-kl-z" value="dem"><b>По рельефу ArcticDEM</b><span>отметки земли по рельефу вдоль линии</span></label></div>` : '<div class="vl-hint">У этой линии нет высот Z — отметки возьмутся по рельефу ArcticDEM (БСВ-77).</div>'}
    <label class="hy-switch" style="margin-top:8px"><input type="checkbox" id="hy-kl-rev"><span class="hy-sw"></span>Развернуть: начать с другого конца (начало поперечника — левый берег по течению)</label>
    ${ln.len > 5000 ? '<div class="hy-wl">Линия длиннее 5 км — это точно поперечник, а не трасса?</div>' : ''}`;
}
function _hyKmlPickMap() {
  const lines = HY._kmlLines || []; closeModal();
  map.getContainer().style.cursor = 'crosshair'; toast('🖱 Щёлкните по линии поперечника на карте · Esc — отмена', 'ok');
  _hyPickFn = e => { map.off('click', _hyPickFn); _hyPickFn = null; map.getContainer().style.cursor = ''; const i = hyNearestLine(e.latlng, lines); if (i < 0) toast('Рядом с этим местом нет линии — щёлкните ближе к линии', 'err'); hySectionFromKml(i >= 0 ? i : undefined); };
  setTimeout(() => map.on('click', _hyPickFn), 50);
}
async function _hyKmlApply(r) {
  const i = +((document.querySelector('input[name=hy-kl]:checked') || {}).value), ln = (HY._kmlLines || [])[i];
  if (!ln) { toast('Выберите линию', 'err'); return; }
  const useZ = ln.hasZ && ((document.querySelector('input[name=hy-kl-z]:checked') || {}).value || 'z') === 'z', rev = !!(document.getElementById('hy-kl-rev') || {}).checked;
  const coords = rev ? ln.coords.slice().reverse() : ln.coords, ll = coords.map(q => [q[1], q[0]]);
  closeModal(); _hyKmlHiOff();
  let pts, note;
  if (useZ) { pts = hyLineZSection(coords); note = `по линии «${ln.name}» слоя «${ln.layer}», отметки из KML (Z)`; }
  else {
    toast('⏳ Отметки по рельефу вдоль линии…', 'ok');
    const s = await hySampleLine(ll, 1);
    if (s.noServer) { toast('Рельеф недоступен на сервере — у линии нет высот Z; загрузите поперечник таблицей', 'err'); return; }
    if (s.pts.length < 3) { toast('Вдоль этой линии нет данных рельефа ArcticDEM', 'err'); return; }
    pts = hySimplify(s.pts.map(p => ({ x: +p.x.toFixed(2), Z: +(+p.Z).toFixed(2) })), 0.05);
    note = `по линии «${ln.name}» слоя «${ln.layer}», отметки по рельефу ArcticDEM${s.geoid ? ' (БСВ-77)' : ''}`;
  }
  r.data = r.data || {}; r.data.section = pts; r.data.section_line = ll; (r.data.src = r.data.src || {}).section = 'kml'; r.data.section_note = note;
  hySaveData(r, `📂 Поперечник из KML: ${plRu(pts.length, 'точка', 'точки', 'точек')}`);
}
function hySectionFromMap() {
  const r = hySelRow(); if (!r) return;
  if (r.data && r.data.section && r.data.section.length && (r.data.src || {}).section !== 'sputnik') toast('Сейчас поперечник загружен — после построения по рельефу он будет заменён (поправить: «📈 Профиль»)', 'warn');
  hyDrawLine('📐 <b>Поперечник:</b> щёлкните на <b>левом берегу</b> (с запасом на пойму), затем на <b>правом</b> — линия должна пересечь реку поперёк в месте створа. Можно поставить и промежуточные точки.', async ll => {
    if (!ll) return;
    toast('⏳ Отметки по рельефу…', 'ok');
    const s = await hySampleLine(ll, 1);
    if (s.noServer) { toast('Рельеф недоступен: на сервере нет GDAL или тайлов ArcticDEM — загрузите поперечник таблицей', 'err'); return; }
    if (s.pts.length < 3) { toast('По этой линии нет данных рельефа ArcticDEM (вода или пропуск покрытия) — проведите линию по суше или загрузите поперечник таблицей', 'err'); return; }
    if (s.pts.length < s.n * 0.9) toast(`Часть линии без данных рельефа (${s.n - s.pts.length} из ${s.n} точек) — эти места пропущены`, 'warn');
    const pts = hySimplify(s.pts.map(p => ({ x: +p.x.toFixed(2), Z: +(+p.Z).toFixed(2) })), 0.05);
    r.data = r.data || {}; r.data.section = pts; r.data.section_line = ll; (r.data.src = r.data.src || {}).section = 'sputnik';
    r.data.section_note = `по рельефу ArcticDEM${s.geoid ? ', БСВ-77' : ' (без поправки геоида!)'}${s.ground && s.ground.pct > 0 ? ', лес/постройки убраны' : ''}, ${hyF(s.len, 0)} м`;
    if (r.lat == null && ll.length) { const m = ll[Math.floor(ll.length / 2)]; r.lat = m[0]; r.lng = m[1]; fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: r.lat, lng: r.lng }) }); }
    hySaveData(r, `📡 Поперечник по рельефу: ${plRu(pts.length, 'точка', 'точки', 'точек')}`);
  });
}
function hySlopeFromMap(i) {
  const r = hySelRow(); if (!r) return;
  hyDrawLine('📡 <b>Уклон:</b> ставьте точки <b>по середине реки вдоль течения</b> — сверху вниз, участок 300–1000 м через створ. По отметкам воды вдоль этой линии посчитается уклон.', ll => { if (ll) hySlopeApply(r, i, ll, 'sputnik'); });
}
// уклон по рельефу вдоль линии (МНК по отметкам — рельеф над водой шумный)
async function hySlopeCalc(ll) {
  const s = await hySampleLine(ll, 5);
  if (s.noServer || s.pts.length < 3) return { err: s.noServer ? 'Рельеф недоступен на сервере' : 'По этой линии нет данных рельефа' };
  const n = s.pts.length, mx = s.pts.reduce((a, p) => a + p.x, 0) / n, mz = s.pts.reduce((a, p) => a + p.Z, 0) / n;
  const k = s.pts.reduce((a, p) => a + (p.x - mx) * (p.Z - mz), 0) / (s.pts.reduce((a, p) => a + (p.x - mx) ** 2, 0) || 1);
  return { I: +Math.abs(k * 1000).toFixed(2), len: Math.round(s.len), dz: +(Math.abs(k) * s.len).toFixed(2) };
}
// линия сохраняется в участке (правится на карте); how — источник: sputnik (линия руками) / flowauto (по линии стока)
async function hySlopeApply(r, i, ll, how) {
  toast('⏳ Уклон по рельефу…', 'ok');
  const c = await hySlopeCalc(ll);
  if (c.err) { toast(c.err + ' — введите уклон вручную', 'err'); return; }
  const d = r.data = r.data || {}; d.segments = (d.segments && d.segments.length) ? d.segments : [{ name: '1' }];
  const sg = d.segments[i] = d.segments[i] || {};
  how = how || 'sputnik';
  Object.assign(sg, { I: c.I, slope_line: ll, slope_len: c.len, slope_dz: c.dz, slope_how: how }); (d.src = d.src || {})['I' + i] = how;
  hySaveData(r, `${how === 'flowauto' ? '🌊 Уклон по линии стока' : '📡 Уклон по рельефу'}: ${c.I} ‰ (линия ${hyF(c.len, 0)} м) — точки линии можно двигать на карте, уклон можно ввести и вручную`);
}
// 🌊 уклон без рисования: линия стока по рельефу у створа (как в «Найти на трассе») → ± L вдоль русла.
// Площадь в линиях считается только внутри квадрата расчёта (верховья за краем не видны) — порог берём малый.
async function hySlopeAuto(i) {
  const r = hySelRow(); if (!r) return;
  if (r.lat == null) { toast('У водотока нет точки на карте', 'err'); return; }
  const A = +((r.data || {}).qmax || {}).A || 0, half = hySlopeHalf(A), w = (half + 700) / 1000;
  const dLat = w / 111.32, dLng = w / (111.32 * Math.cos(r.lat * Math.PI / 180));
  const bbox = { minLng: r.lng - dLng, maxLng: r.lng + dLng, minLat: r.lat - dLat, maxLat: r.lat + dLat };
  toast('⏳ Линии стока у створа…', 'ok');
  let j = {};
  try { const resp = await fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'flow', bbox, threshold_km2: A ? Math.min(0.05, Math.max(0.005, A * 0.05)) : 0.02, vertex_acc: true }) });
    j = await resp.json().catch(() => ({})); if (!resp.ok) throw new Error(j.error || 'ошибка сервера'); }
  catch (e) { toast('Линии стока не получены: ' + e.message + ' — поставьте уклон линией 📡 или вручную', 'err'); return; }
  const feats = (j.lines && j.lines.features) || [], f = hyFlowNearest(feats, r.lat, r.lng, 150);
  if (!f) { toast('У створа (± 150 м) нет линии стока — поставьте уклон линией 📡 или вручную', 'err'); return; }
  const ll = hyFlowSlice(hyFlowPath(feats, f), r.lat, r.lng, half);
  if (!ll) { toast('Линия стока слишком короткая — поставьте уклон линией 📡 или вручную', 'err'); return; }
  hySlopeApply(r, i, ll, 'flowauto');
}
// линии уклона на карте (шаг «Уровни»): перетаскивание точки → уклон пересчитывается
function hySlopeLayer(r) {
  const segs = ((r.data || {}).segments || []); if (!segs.some(g => g.slope_line) || typeof L === 'undefined') return null;
  const g = L.layerGroup();
  segs.forEach((sg, i) => {
    if (!sg.slope_line || sg.slope_line.length < 2) return;
    const ll = sg.slope_line.map(p => p.slice()), pl = L.polyline(ll, { color: '#7c3aed', weight: 3 }).bindTooltip(`${sg.slope_how === 'flowauto' ? '🌊 ' : ''}уклон${segs.length > 1 ? ' участка ' + (i + 1) : ''}: ${hyF(sg.I)} ‰${sg.slope_len ? ` · ${sg.slope_len} м` : ''}`, { permanent: true, direction: 'center', className: 'mlbl' });
    g.addLayer(pl);
    ll.forEach((p, k) => {
      const m = L.marker(p, { draggable: true, title: 'Перетащите — уклон пересчитается', icon: L.divIcon({ className: 'hy-vx hy-vx2', html: `<span>${k === 0 ? '▲' : k === ll.length - 1 ? '▼' : k + 1}</span>`, iconSize: [20, 20], iconAnchor: [10, 10] }) });
      m.on('drag', ev => { const q = ev.target.getLatLng(); ll[k] = [q.lat, q.lng]; pl.setLatLngs(ll); });
      m.on('dragend', () => hySlopeApply(r, i, ll, 'sputnik'));
      g.addLayer(m);
    });
  });
  return g;
}
// ── лист: PDF (печать) / PNG / DXF; Word — все листы ──
function _hySheetOf(r) { const h = hyHydOf(r); return h && h.ok ? hydroSheetBuild(r, h) : null; }
async function hySheetOut(fmt) {
  const r = hySelRow(), sh = r && _hySheetOf(r); if (!sh) { toast('Нет расчёта для листа', 'err'); return; }
  const nm = `Гидравлический расчёт — ${String(r.name || '')}${r.num ? ' (створ ' + r.num + ')' : ''}`.replace(/[\\/:*?"<>|]+/g, '_');
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'dxf') { _dxfDownload(hydroSheetDxf(sh), nm + '.dxf'); toast('📐 Лист створа — DXF', 'ok'); return; }
  if (fmt === 'png') { const a = document.createElement('a'); a.href = await hydroSheetPng(sh); a.download = nm + '.png'; document.body.appendChild(a); a.click(); a.remove(); toast('🖼 Лист створа — PNG', 'ok'); return; }
  hyPrintSheets([sh], nm);
}
function hyPrintSheets(sheets, title) {
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(fr);
  const d = fr.contentDocument;
  d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4 portrait;margin:0}html,body{margin:0}svg{display:block;page-break-after:always}</style></head><body>${sheets.map(s => hydroSheetSvg(s, { mm: true })).join('')}</body></html>`); d.close();
  setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) {} setTimeout(() => fr.remove(), 60000); }, 300);
  toast('Открыта печать — выберите «Сохранить как PDF»', 'ok');
}
// Word: по каждому водотоку — читаемые графики (профиль, кривые Q/W/V) и таблицы Word, а не картинка листа
const _hyTd = 'border:1px solid #000;padding:2px 5px;font-size:9.5pt', _hyTh = _hyTd + ';background:#e7eef8;font-weight:bold;text-align:center';
function _hyWTable(head, rows, w) {
  return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:4pt 0 8pt;${w ? 'width:' + w : ''}"><tr>${head.map(h => `<td style="${_hyTh}">${h}</td>`).join('')}</tr>${rows.map(r => `<tr>${r.map((v, i) => `<td style="${_hyTd};text-align:${i ? 'right' : 'center'}">${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
}
async function hyHydWordBody(r, h) {
  const d = r.data || {}, pk = x => `${Math.floor(x / 100)}+${(x % 100).toFixed(2)}`;
  const [pPng, qPng, wPng, vPng] = await Promise.all([hydroChartPng(hydroProfileChart(r, h), 1000, 420), hydroChartPng(hydroCurveChart(h, 'Q'), 1000, 420), hydroChartPng(hydroCurveChart(h, 'W', { w: 1000, h: 360 }), 1000, 360), hydroChartPng(hydroCurveChart(h, 'V', { w: 1000, h: 360 }), 1000, 360)]);
  const lv = HY_P.filter(p => h.levels[p]), C = h.chart || h.curve, sec = h.section;
  // поперечник — в три колонки «пикет | плюс | отметка»
  const third = Math.ceil(sec.length / 3), cols = [0, 1, 2].map(k => sec.slice(k * third, (k + 1) * third));
  const secRows = Array.from({ length: third }, (_, i) => cols.flatMap(c => (c[i] ? [String(Math.floor(c[i].x / 100)), (c[i].x % 100).toFixed(2), c[i].Z.toFixed(2)] : ['', '', ''])));
  return `<p style="font-size:12pt;font-weight:bold;margin:0 0 2pt">${esc(r.name || 'Водоток')}${r.num ? ` (створ ${esc(r.num)})` : ''}</p>
    <p style="font-size:10pt;margin:0 0 6pt;color:#444">${[r.pk && 'ПК ' + esc(r.pk), r.route_name && esc(r.route_name)].filter(Boolean).join(' · ')}</p>
    <p style="text-align:center;margin:0"><img src="${pPng}" width="640" height="269"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${qPng}" width="640" height="269"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${wPng}" width="640" height="230"></p>
    <p style="text-align:center;margin:4pt 0 0"><img src="${vPng}" width="640" height="230"></p>
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Уровни и скорости при расчётных расходах</p>
    ${lv.length ? _hyWTable(['Обеспеченность', 'Расход Q, м³/с', 'Уровень H, мБС', 'Площадь W, м²', 'Ширина B, м', 'Скорость V, м/с'], lv.map(p => { const l = h.levels[p]; return [p, fx2(l.Q), fx2(l.H), fx2(l.W), fx2(l.B), fx2(l.V)]; })) : '<p style="font-size:10pt">Расходы не заданы.</p>'}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Участки расчёта</p>
    ${_hyWTable(['№', 'Название', 'Начало', 'Конец', 'Уклон I, ‰', 'Шероховатость n'], h.segments.map((g, i) => [String(i + 1), g.name && g.name !== String(i + 1) ? g.name : '', 'ПК' + pk(g.x0), 'ПК' + pk(g.x1), String(g.I), String(g.n)]))}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Кривая расходов (суммарно по участкам)</p>
    ${_hyWTable(['Уровень H, мБС', 'Площадь W, м²', 'Ширина B, м', 'Средняя глубина, м', 'Скорость V, м/с', 'Расход Q, м³/с'], C.map(c => [fx2(c.H), fx2(c.W), fx2(c.B), fx2(c.h), fx2(c.V), fx2(c.Q)]))}
    <p style="font-size:10pt;font-weight:bold;margin:6pt 0 0">Поперечник (топографические данные по профилю)${d.section_note ? ` — ${esc(d.section_note)}` : ''}</p>
    ${_hyWTable(['Пикет', 'Плюс', 'Отметка', 'Пикет', 'Плюс', 'Отметка', 'Пикет', 'Плюс', 'Отметка'], secRows)}
    <p style="font-size:9pt;color:#444">Коэффициент Шези — по формуле Маннинга (степенной коэффициент 1/6): V = R^(2/3)·√I / n, Q = W·V.</p>`;
}
const fx2 = v => (v == null || !Number.isFinite(+v) ? '' : (+v).toFixed(2));
async function hySheetsWord() {
  const list = []; hyOrdered(hyOutRows()).forEach(g => g.items.forEach(r => { const h = hyHydOf(r); if (h && h.ok) list.push([r, h]); }));
  if (!(await hyReadyGate('sheets'))) return;
  toast('⏳ Графики и таблицы гидравлического расчёта…', 'ok');
  let body = `<p style="font-weight:bold;font-size:13pt">${esc(hyTitle('sheets'))}</p>`;
  for (let i = 0; i < list.length; i++) body += (i ? '<br clear="all" style="page-break-before:always">' : '') + await hyHydWordBody(list[i][0], list[i][1]);
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  const s0 = (sites || []).find(x => x.id === HY.siteId);
  _srWord(body, `${hyTitle('sheets').slice(0, 60)} — ${String(s0 ? s0.name : '')}`.replace(/[\\/:*?"<>|]+/g, '_'));
}
// все листы «как в отчёте» — одной печатью (PDF)
function hySheetsPdf() {
  const sh = []; hyOrdered(hyOutRows()).forEach(g => g.items.forEach(r => { const s = _hySheetOf(r); if (s) sh.push(s); }));
  if (!sh.length) { hyReadyGate('sheets'); return; }
  hyPrintSheets(sh, hyTitle('sheets'));
}
