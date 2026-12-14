// ═══════════════════════════════════════════════════════════
// hydro-q.js — расходы: шаг «🌧 Расходы» карточки водотока и сводные таблицы максимальных расходов и минимального стока.
// Площадь водосбора — 📡 по рельефу «Спутника» (водосбор от точки створа) или ввод; fл, fб, fо и δ — ввод.
// Расходы Q1–10 % можно отдать в гидравлику створа (источник «🧮 расчёт»).
// Ведомости: водотоки (по одному на № створа), ложбины по трассам с ПК, минимальный сток.
// ═══════════════════════════════════════════════════════════
const HY_QF = [['A', 'A, км²', 70], ['KCv', 'KCv', 50], ['fl', 'fл, %', 45], ['fb', 'fб, %', 45], ['fo', 'fо, %', 45], ['dl', 'δл', 42], ['db', 'δб', 42], ['do', 'δо', 42]];
const hyIsLog = r => r.kind === 'ложбина';
function hyQmaxOf(r) { return hydroQmax((r.data || {}).qmax || {}, hyNormsOf(r)); }
function hyQminOf(r) { return hydroQmin((r.data || {}).qmax || {}, hyNormsOf(r)); }
// Q для гидравлики: из расчёта, если выбран источник «расчёт»
function hyQForHyd(r) {
  const d = r.data || {}, s = (d.src || {}).Q;
  if (['manual', 'import'].includes(s)) return d.Q || {};
  const q = hyQmaxOf(r); if (q.ok) return q.Q;
  return s === 'calc' ? {} : (d.Q || {});
}

function hyQmaxHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет водотоков.</div>';
  const N = HY.norms.qmax;
  let n = 0;
  const body = hyOrdered().map(g => (g.route ? `<tr class="hy-grp"><td colspan="${7 + HY_QF.length + HYDRO_QMAX_P.length}">${esc(g.route)}</td></tr>` : '') + g.items.map(r => {
    const q = (r.data || {}).qmax || {}, res = hyQmaxOf(r), calc = ((r.data || {}).src || {}).Q === 'calc';
    return `<tr><td class="c">${++n}</td><td>${esc(r.name || '')}</td><td class="c">${esc(r.num || '')}</td><td>${esc(r.pk || '')}</td>
      ${HY_QF.map(([k, , w]) => `<td><div style="display:flex;gap:2px"><input style="width:${w}px" value="${escAttr(q[k] ?? '')}" placeholder="${k === 'KCv' && res.ok ? res.KCv : k[0] === 'd' ? '1' : k[0] === 'f' ? '0' : ''}" onchange="hyQSetF(${jsq(r.id)},'${k}',this.value)">${k === 'A' ? `<button class="btn bs bxs" onclick="hyBasin(${jsq(r.id)})" title="📡 Водосбор по рельефу от точки створа">📡</button>` : ''}</div></td>`).join('')}
      ${HYDRO_QMAX_P.map(p => `<td class="r">${res.ok ? res.Q[p] : ''}</td>`).join('')}
      <td class="c">${res.ok ? `<input type="checkbox" ${calc ? 'checked' : ''} onchange="hyQToHyd(${jsq(r.id)},this.checked)" title="Расходы → в гидравлику створа (уровни 1–10 %)">` : ''}</td><td class="c">${(q.src || {}).A === 'sputnik' ? '<span title="Площадь — по рельефу «Спутника»">📡</span>' : ''}</td></tr>`;
  }).join('')).join('');
  return `<div class="hy-bar"><div class="vl-hint" style="margin:0;flex:1">Q = K₀·h₀·Kp·μ·δл·δб·δо·A/(A + ${N.A1.value})^${N.n.value}; h₀ = ${N.h0.value} мм, K₀ = ${N.K0.value}, Cv = ${N.Cv.value}·KCv, Cs/Cv = ${N.CsCv.value}; Kp — Пирсон III (${HYDRO_QDOC}). Параметры — «⚙ Нормативы».</div>
      <button class="btn bs bsm" onclick="hyOutOpen()">📦 Выгрузки</button></div>
    ${[N.n, N.mu, N.kcv].some(x => x.verified === false) ? '<div class="hy-warn">⚠ Показатель n, μ и KCv подобраны по таблицам прошлого отчёта — сверьте с методикой в «⚙ Нормативах».</div>' : ''}
    <div class="hy-scroll"><table class="hy-tbl hy-in"><thead><tr><th>№</th><th>Водоток</th><th>Створ</th><th>ПК</th>${HY_QF.map(([, l]) => `<th>${l}</th>`).join('')}${HYDRO_QMAX_P.map(p => `<th>Q${p}, м³/с</th>`).join('')}<th title="Отдать расходы в гидравлику">→ Ж</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="vl-hint" style="margin-top:6px">Пустые KCv, δ, f — по умолчанию (KCv — по площади). Площадь, введённая у одного створа, подставляется в створы с тем же № и водотоком, где она пуста. В ведомость по водотокам — по одному на № створа, ложбины — отдельной ведомостью по трассам.</div>`;
}
function hyQminHtml() {
  const rows = hyQUnique(r => !hyIsLog(r));
  if (!rows.length) return '<div class="empty" style="padding:40px">Нет водотоков с площадью водосбора — задайте её на шаге «Расходы» карточки водотока.</div>';
  return `<div class="hy-bar"><div class="vl-hint" style="margin:0;flex:1">Минимальные 30-суточные расходы летне-осенней межени: Q = a·A^b по обеспеченности (коэффициенты — «⚙ Нормативы»). Зимой сток отсутствует.</div>
      <button class="btn bs bsm" onclick="hyOutOpen()">📦 Выгрузки</button></div>
    ${HY.norms.qmin.ab.verified === false ? '<div class="hy-warn">⚠ Коэффициенты подобраны по таблице прошлого отчёта (в нём Q95% больше Q80% — проверьте столбцы). Замените на переходные коэффициенты методики [14] в «⚙ Нормативах».</div>' : ''}
    <div class="hy-scroll"><table class="hy-tbl" style="width:auto"><thead><tr><th>В прил.</th><th>№ створа</th><th>Водоток</th><th>A, км²</th>${HYDRO_QMIN_P.map(p => `<th>Q${p}, м³/с</th>`).join('')}</tr></thead><tbody>
    ${rows.map(r => { const q = hyQminOf(r), off = ((r.data || {}).qmax || {}).qminOff; return `<tr style="cursor:default"><td class="c"><input type="checkbox" ${off ? '' : 'checked'} onchange="hyQSetF(${jsq(r.id)},'qminOff',!this.checked)"></td><td class="c">${esc(r.num || '')}</td><td>${esc(r.name || '')}</td><td class="r">${q.ok ? q.A : ''}</td>${HYDRO_QMIN_P.map(p => `<td class="r">${q.ok ? q.Q[p] : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
// по одному створу на № (первый по порядку) — как в ведомостях расходов
function hyQUnique(filter, rows) {
  const seen = new Set(), out = [];
  hyOrdered(rows).forEach(g => g.items.forEach(r => { if (!filter(r)) return; const k = (r.num || r.id) + '|' + (r.name || ''); if (seen.has(k)) return; seen.add(k); out.push(r); }));
  return out;
}
async function hyQSetF(id, k, v) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  const set = (row, val, src) => { const q = (row.data = row.data || {}).qmax = Object.assign({}, row.data.qmax); if (val === '' || val == null) delete q[k]; else q[k] = val; if (src) (q.src = q.src || {})[k] = src; };
  let val = v;
  if (typeof v === 'string') { const x = v.trim().replace(',', '.'); val = x === '' ? '' : (Number.isFinite(+x) ? +x : x); }
  set(r, val, k === 'A' ? 'manual' : null);
  const jobs = [r];
  if (k === 'A' && val !== '') HY.rows.forEach(o => { if (o !== r && o.num && o.num === r.num && o.name === r.name && ((o.data || {}).qmax || {}).A == null) { set(o, val, 'manual'); jobs.push(o); } });
  for (const o of jobs.slice(1)) await fetch(`${API}/hydro/crossings/${encodeURIComponent(o.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: o.data }) });
  hySaveData(r);
}
function hyQToHyd(id, on) { const r = HY.rows.find(x => x.id === id); if (!r) return; const d = r.data = r.data || {}; (d.src = d.src || {}).Q = on ? 'calc' : 'manual'; if (on) { const q = hyQmaxOf(r); if (q.ok) d.Q = Object.assign({}, q.Q); } hySaveData(r, on ? 'Расходы → в гидравлику створа' : 'Расходы гидравлики — вручную'); }
// 📡 водосбор по рельефу — расчёт как «Водосбор точки» (Анализ рельефа): POST /api/dem/analysis mode=watershed.
// Порядок: «По рельефу» → щелчок по карте (место водосбора) → «определить автоматически» (область растёт,
// пока бассейн не перестанет упираться в её край) или «задать область вручную» (прямоугольник, полигон, контур слоя).
function hyBasin(id) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  HY._bsPt = null;
  hyDrawLine('🏞 <b>Щёлкните на карте место водосбора</b> — створ перехода, трубу, устье.', pts => {
    if (pts && pts.length) _hyBasinChoose(id, [pts[0][1], pts[0][0]]);
  }, { min: 1, max: 1, ban2: '<b>ЛКМ</b> — точка водосбора · <b>Esc</b> или <b>ПКМ</b> — отмена' + (r.lat != null ? ` · <a href="#" onclick="_hyBasinAtCrossing(${jsq(id)});return false">взять точку створа</a>` : '') });
}
function _hyBasinAtCrossing(id) {
  const r = HY.rows.find(x => x.id === id); if (!r || r.lat == null) return;
  if (_hyDraw) _hyDraw(false);
  setTimeout(() => _hyBasinChoose(id, [r.lng, r.lat]), 20);
}
// окно выбора: автоматически или своя область
function _hyBasinChoose(id, pt) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  HY._bsPt = { id, pt };
  if (HY._bsMk) { try { map.removeLayer(HY._bsMk); } catch (e) {} }
  try { HY._bsMk = L.circleMarker([pt[1], pt[0]], { radius: 7, color: '#fff', weight: 2, fillColor: '#b45309', fillOpacity: 1 }).bindTooltip('место водосбора', { direction: 'top' }).addTo(map); } catch (e) {}
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_basin') || '{}'); } catch (e) {}
  showModal('🏞 Водосбор по рельефу', `<div class="hyd">
    <div class="hyd-help">Точка: ${pt[1].toFixed(5)}, ${pt[0].toFixed(5)}. Водосбор — вся площадь, с которой вода стекает в эту точку (по рельефу ArcticDEM, до водоразделов).</div>
    <div class="fg"><label>Притянуть точку к руслу</label><select id="hy-bs-snap">${[[0, 'нет — ровно в точке'], [50, 'до 50 м'], [100, 'до 100 м'], [200, 'до 200 м']].map(([v, t]) => `<option value="${v}" ${(o.snap ?? 50) == v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <div class="vl-hint">Если точка чуть в стороне от русла, водосбор выйдет крошечным (только склон). Притягивание ищет рядом место с наибольшим стоком.</div></div>
    <div class="hy-bs-ch">
      <button class="hy-bs-big" id="hy-bs-auto" onclick="_hyBasinAuto()"><b>🔎 Определить автоматически</b><span>Считаю в области вокруг точки и увеличиваю её, пока весь бассейн не поместится (до 128 × 128 км; чем больше область, тем грубее сетка рельефа — до ~80 м).</span></button>
      <div class="hy-bs-big hy-bs-man"><b>▭ Задать область вручную</b><span>Нарисуйте область, внутри которой лежит весь бассейн (до 20 000 км²).</span>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px"><button class="btn bs bxs" onclick="_hyBasinArea('rect')">▭ Прямоугольник</button><button class="btn bs bxs" onclick="_hyBasinArea('polygon')">⬠ Полигон</button><button class="btn bs bxs" onclick="_hyBasinArea('kml')">📂 Контур слоя</button></div></div>
    </div>
    <div id="hy-bs-st" class="hyp-ok" style="min-height:18px"></div></div>`,
    [{ label: 'Закрыть', cls: 'bs', fn: _hyBasinClose }, { label: '📍 Другая точка', cls: 'bs', fn: () => { _hyBasinClose(); hyBasin(id); } }]);
  hyWide(620);
}
function _hyBasinClose() {
  if (HY._bsAc) HY._bsAc.abort();
  if (HY._bsMk) { try { map.removeLayer(HY._bsMk); } catch (e) {} HY._bsMk = null; }
  closeModal();
}
function _hyBasinSnap() {
  const el = document.getElementById('hy-bs-snap'), snap = el ? +el.value : 50;
  try { localStorage.setItem('hydro_basin', JSON.stringify({ snap })); } catch (e) {}
  return snap;
}
// область вручную — инструменты «Рельефа»; по окончании рисования сразу расчёт
function _hyBasinArea(kind) {
  const c = HY._bsPt; if (!c) return;
  c.snap = _hyBasinSnap(); if (HY._bsAc) HY._bsAc.abort();
  const go = () => _hyBasinCalc(c, { bbox: _demBbox, clip: _demClip || null });
  if (kind === 'kml') { _flPick(nm => { if (nm && _demBbox) go(); else _hyBasinChoose(c.id, c.pt); }); return; }
  closeModal();
  window._floodAreaCb = () => { if (_demBbox) go(); };
  if (kind === 'rect') demStartDraw(); else demStartPolygon();
  toast('Нарисуйте область вокруг всего бассейна — после этого водосбор посчитается сам', 'ok');
}
function _hyBasinAuto() { const c = HY._bsPt; if (!c) return; c.snap = _hyBasinSnap(); _hyBasinCalc(c, null); }
// квадрат km × km вокруг точки
function _hyBasinSq(pt, km) {
  const dLat = km / 2 / 111.32, dLng = km / 2 / (111.32 * Math.cos(pt[1] * Math.PI / 180));
  return { minLat: pt[1] - dLat, maxLat: pt[1] + dLat, minLng: pt[0] - dLng, maxLng: pt[0] + dLng };
}
// касается ли контур водосбора края области (тогда бассейн, возможно, обрезан)
function hyBasinTouchesEdge(fc, bbox, res) {
  const xs = [], ys = []; const walk = c => { if (typeof c[0] === 'number') { xs.push(c[0]); ys.push(c[1]); } else c.forEach(walk); };
  ((fc && fc.features) || []).forEach(f => f.geometry && walk(f.geometry.coordinates));
  if (!xs.length) return false;
  const tl = Math.max(0.0005, (res || 20) / 111320 * 2), cl = Math.cos((bbox.minLat + bbox.maxLat) / 2 * Math.PI / 180) || 1;
  return Math.min(...xs) - bbox.minLng < tl / cl || bbox.maxLng - Math.max(...xs) < tl / cl || Math.min(...ys) - bbox.minLat < tl || bbox.maxLat - Math.max(...ys) < tl;
}
// ход загрузки и расчёта рельефа: какой шаг, полоса, время, «сервер молчит N с — это нормально»
const HY_PROG_STEPS = [[0, 'Поиск тайлов'], [15, 'Загрузка рельефа ArcticDEM'], [28, 'Высоты в БСВ-77'], [70, 'Расчёт по рельефу']];
function hyProgHtml(P) {
  const mmss = ms => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const cur = HY_PROG_STEPS.reduce((k, [p], i) => (P.pct >= p ? i : k), 0), quiet = Date.now() - P.tm;
  const dl = cur === 1;
  return `<div class="hy-prog">
    <div class="hy-prog-h"><b>⏳ Идёт расчёт водосбора</b>${P.where ? ` · ${esc(P.where)}` : ''}<span>прошло ${mmss(Date.now() - P.t0)}</span></div>
    <div class="hy-prog-s">${HY_PROG_STEPS.map(([, t], i) => `<span class="${i < cur ? 'ok' : i === cur ? 'on' : ''}">${i < cur ? '✓' : i + 1} ${t}</span>`).join('')}</div>
    <div class="hy-bar"><i style="width:${Math.max(2, Math.min(100, P.pct))}%"></i></div>
    <div class="hy-prog-t">${esc(P.text || '')}</div>
    <div class="vl-hint">${dl ? 'Сервер скачивает рельеф из интернета (ArcticDEM). Большая область может грузиться несколько минут — это нормально, окно можно не трогать. ' : ''}${quiet > 15000 ? `Сервер работает, новых сообщений ${mmss(quiet)} — ${dl ? 'идёт скачивание' : 'идёт расчёт'}, ждите. ` : ''}<a href="#" onclick="HY._bsAc&&HY._bsAc.abort();return false">Отменить</a></div></div>`;
}
const HY_BS_SIZES = [4, 8, 16, 32, 64, 128];   // км; 128 × 128 ≈ 16 400 км² — предел сервера для водосбора 20 000 км² (сетка грубее: ~80 м)
// расчёт: area=null — автоматически (растущая область), иначе {bbox, clip}
async function _hyBasinCalc(c, area) {
  const r = HY.rows.find(x => x.id === c.id); if (!r) return;
  if (!document.getElementById('hy-bs-st')) _hyBasinChoose(c.id, c.pt);
  const st = () => document.getElementById('hy-bs-st'), say = t => { const e = st(); if (e) e.innerHTML = t; };
  const btns = () => document.querySelectorAll('.hy-bs-ch button,#mft .btn');
  btns().forEach(b => { if (!/Закрыть/.test(b.textContent)) b.disabled = true; });
  // ход расчёта: шаги, полоса, сколько прошло и когда сервер последний раз сообщал о себе
  const P = HY._bsProg = { t0: Date.now(), tm: Date.now(), pct: 0, text: 'Отправка запроса…', where: '' };
  const draw = () => say(hyProgHtml(P));
  const sse = new EventSource(`${location.origin}/api/events?aux=1`);
  sse.onmessage = e => { try { const d = JSON.parse(e.data); if (d.type === 'flood_progress' || (d.type === 'dem_progress' && !d.job)) { P.pct = +d.pct || 0; P.text = d.text; P.tm = Date.now(); draw(); } } catch (x) {} };
  const tick = setInterval(draw, 1000);
  HY._bsAc = new AbortController();
  const sizes = area ? [null] : HY_BS_SIZES;
  let res = null, bbox = null, edge = false, err = '', km = null;
  try {
    for (const [k, s] of sizes.entries()) {
      km = s; bbox = area ? area.bbox : _hyBasinSq(c.pt, s);
      Object.assign(P, { pct: 0, text: 'Отправка запроса…', tm: Date.now(), where: area ? 'в заданной области' : `область ${s} × ${s} км${k ? ` — попытка ${k + 1} из ${sizes.length}: в ${sizes[k - 1]} × ${sizes[k - 1]} км бассейн не поместился` : ''}` });
      draw();
      const resp = await fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'watershed', bbox, clip: area ? area.clip : null, point: c.pt, snap_m: c.snap }), signal: HY._bsAc.signal });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j.stats) { err = j.error || 'нужен GDAL и тайлы ArcticDEM на сервере'; break; }
      res = j; edge = hyBasinTouchesEdge(j.polygon, bbox, j.stats.res);
      if (!edge || area) break;
    }
  } catch (e) { err = e.name === 'AbortError' ? 'отменено' : e.message; }
  finally { clearInterval(tick); sse.close(); HY._bsAc = null; HY._bsProg = null; btns().forEach(b => { b.disabled = false; }); }
  if (area && typeof demClearDraw === 'function') try { demClearDraw(); } catch (e) {}
  if (!res || err) { say(`<span style="color:#b45309">Водосбор не построен: ${esc(String(err || 'нет ответа').replace(/[.\s]+$/, ''))}. Задайте другую область или введите площадь вручную.</span>`); return; }
  const S = res.stats, A = +(+S.area_km2).toFixed(3);
  const q = (r.data = r.data || {}).qmax = Object.assign({}, r.data.qmax, { A: A >= 10 ? +A.toFixed(1) : A }); (q.src = q.src || {}).A = 'sputnik';
  q.basin = res.polygon;
  q.basin_stats = { area_km2: A, point: c.pt, outlet: res.outlet, outlet_h: S.outlet_h, max_h: S.max_h, shift_m: S.shift_m, res: S.res, snap: c.snap, edge: !!edge, how: area ? 'area' : 'auto', km: area ? null : km, at: localDay() };
  _hyBasinClose();
  await hySaveData(r, `🏞 Водосбор: ${A} км²${edge ? (area ? ' — упирается в край заданной области: площадь может быть больше' : ' — бассейн больше 128 × 128 км: задайте область вручную или введите площадь') : ''}`);
  hyBasinShow(r.id);
}
// результат «Водосбора точки» из окна «Анализ рельефа» (если его открыли для водотока) → в водоток
async function hyBasinFromTA(j) {
  const id = HY._basinTarget, r = id && HY.rows.find(x => x.id === id); if (!r || !j || !j.stats || !j.polygon) return;
  const S = j.stats, A = +(+S.area_km2).toFixed(3);
  const q = (r.data = r.data || {}).qmax = Object.assign({}, r.data.qmax, { A: A >= 10 ? +A.toFixed(1) : A }); (q.src = q.src || {}).A = 'sputnik';
  q.basin = j.polygon; q.basin_stats = { area_km2: A, outlet: j.outlet, outlet_h: S.outlet_h, max_h: S.max_h, shift_m: S.shift_m, res: S.res, snap: S.snap_m, how: 'area', at: localDay(), by: 'terrain' };
  await hySaveData(r, `🏞 Водосбор ${A} км² записан в водоток «${r.name || 'без названия'}»`);
}
// 🗑 удалить посчитанный водосбор (площадь «по рельефу» тоже; введённая вручную остаётся)
async function hyBasinDel(id) {
  const r = HY.rows.find(x => x.id === id), q = r && (r.data || {}).qmax; if (!q || !q.basin) return;
  if (!(await confirmDlg('Удалить посчитанный водосбор?' + ((q.src || {}).A === 'sputnik' ? '\nПлощадь водосбора, взятая из него, тоже очистится.' : ''), { okLabel: 'Удалить' }))) return;
  delete q.basin; delete q.basin_stats;
  if ((q.src || {}).A === 'sputnik') { delete q.A; delete q.src.A; }
  if (HY.basinShow === id) HY.basinShow = null;
  await hySaveData(r, '🗑 Водосбор удалён');
}
// контур водосбора на карте (вместе с точками водотоков)
function hyBasinLayer(r) {
  const q = (r.data || {}).qmax || {}, b = q.basin, st = q.basin_stats || {}; if (!b || typeof L === 'undefined') return null;
  const g = L.layerGroup([L.geoJSON(b, { style: { color: '#0369a1', weight: 2.5, fillColor: '#38bdf8', fillOpacity: 0.18 } }).bindTooltip(`Водосбор ${st.area_km2 ?? q.A} км²`, { sticky: true })]);
  if (st.outlet) {
    g.addLayer(L.circleMarker([st.outlet[1], st.outlet[0]], { radius: 7, color: '#fff', weight: 2, fillColor: '#0369a1', fillOpacity: 1 }).bindTooltip('створ водосбора', { direction: 'top' }));
    if (st.shift_m > (st.res || 0) && r.lat != null) g.addLayer(L.polyline([[r.lat, r.lng], [st.outlet[1], st.outlet[0]]], { color: '#0369a1', dashArray: '4 4', weight: 1.5 }));
  }
  return g;
}
function hyBasinShow(id) {
  const r = HY.rows.find(x => x.id === id), lay = r && hyBasinLayer(r); if (!lay) return;
  HY.basinShow = id; hyMarkers();
  try { map.fitBounds(L.geoJSON(r.data.qmax.basin).getBounds().pad(0.1)); } catch (e) {}
}
function _hyBasinFeats(r) {
  const q = r.data.qmax || {}, st = q.basin_stats || {}, nm = `Водосбор — ${r.name || 'водоток'}${r.num ? ' (створ ' + r.num + ')' : ''}`;
  const feats = ((q.basin && q.basin.features) || []).map(f => ({ type: 'Feature', geometry: f.geometry, properties: { name: nm, 'Площадь, км²': st.area_km2 ?? q.A, 'Отметка в створе, м': st.outlet_h, 'Наивысшая точка, м': st.max_h } }));
  if (st.outlet) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: st.outlet }, properties: { name: 'Створ водосбора', 'Отметка, м': st.outlet_h } });
  return { feats, nm };
}
async function hyBasinSaveLayer(id) {
  const r = HY.rows.find(x => x.id === id); if (!r || !(r.data.qmax || {}).basin) return;
  const { feats, nm } = _hyBasinFeats(r), name = (prompt('Название слоя:', nm) || '').trim(); if (!name) return;
  const resp = await fetch(`${API}/layers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, color: '#0369a1', geojson: JSON.stringify({ type: 'FeatureCollection', features: feats }) }) });
  if (!resp.ok) return;
  const nid = ((await resp.json().catch(() => ({}))) || {}).id;
  layers = asArr(await fetch(`${API}/layers`).then(x => x.json()).catch(() => layers), layers);
  if (typeof igmiMark === 'function') await igmiMark(nid);   // водосбор — во вкладку «💧 ИГМИ» панели слоёв
  try { renderLP(); renderLayerGroups(); } catch (e) {}
  toast(`💾 Слой «${name}» создан (Слои → 💧 ИГМИ)`, 'ok');
}
function hyBasinExport(id) {
  const r = HY.rows.find(x => x.id === id); if (!r || !(r.data.qmax || {}).basin) return;
  const { feats, nm } = _hyBasinFeats(r);
  kmlExportDialog([{ key: 'all', label: nm, parts: [{ name: 'ВОДОСБОР', color: '#0369a1', features: feats }] }], nm.replace(/[^\wа-яё0-9.,-]+/gi, '_'));
}

// ── выгрузки Г, Д, К ──
async function hyExportQ(which, fmt) {
  if (!(await hyReadyGate(which === 'G' ? 'qmaxG' : which === 'D' ? 'qmaxD' : 'qmin', which === 'K' ? 'Неготовые в таблицу не попадут.' : undefined))) return;
  const N = HY.norms.qmax, f = v => (v == null || v === '' ? '' : String(v));
  let title, head, rows = [], widths, fn;
  if (which === 'G' || which === 'D') {
    const isD = which === 'D';
    title = hyTitle(isD ? 'qmaxD' : 'qmaxG');
    head = ['№ пп.', '№ створа', ...(isD ? ['ПК'] : []), 'Название водного объекта', 'Площадь водосбора, км²', 'fл,%', 'fб,%', 'fо,%', 'h0, мм', 'К₀', 'Сv', 'Cs/Cv', 'KCv', 'δл', 'δб', 'δо', ...HYDRO_QMAX_P.map(p => `Q ${p}, м³/с`)];
    let n = 0;
    const one = r => { const q = (r.data || {}).qmax || {}, s = hyQmaxOf(r), N = hyNormsOf(r).qmax; return [String(++n), r.num || '-', ...(isD ? [r.pk || ''] : []), r.name || '', f(q.A), f(q.fl ?? 0), f(q.fb ?? 0), f(q.fo ?? 0), f(N.h0.value), f(N.K0.value), f(N.Cv.value), f(N.CsCv.value), s.ok ? hyF(s.KCv) : '', f(q.dl ?? 1), f(q.db ?? 1), f(q.do ?? 1), ...HYDRO_QMAX_P.map(p => (s.ok ? String(s.Q[p]) : ''))]; };
    if (isD) hyOrdered(hyOutRows()).forEach(g => { const it = g.items.filter(hyIsLog); if (!it.length) return; if (g.route) rows.push({ group: g.route }); it.forEach(r => rows.push(one(r))); });
    else hyQUnique(r => !hyIsLog(r), hyOutRows()).forEach(r => rows.push(one(r)));
    widths = head.map((h, i) => (i === (isD ? 3 : 2) ? 14 : i < 2 ? 4 : 5));
    fn = _hyFileName(isD ? 'Макс. расходы — ложбины' : 'Макс. расходы — водотоки');
  } else {
    title = hyTitle('qmin');
    head = ['№ створа', 'Водоток', 'А, км²', ...HYDRO_QMIN_P.map(p => `Q мин. 30-сут. летне-осенней межени ${p}, м³/с`)];
    hyQUnique(r => !hyIsLog(r) && !((r.data || {}).qmax || {}).qminOff, hyOutRows()).forEach(r => { const s = hyQminOf(r); if (s.ok) rows.push([r.num || '', r.name || '', f(s.A), ...HYDRO_QMIN_P.map(p => String(s.Q[p]))]); });
    widths = [5, 16, 7, 9, 9, 9, 9]; fn = _hyFileName('Минимальный сток');
  }
  if (!rows.some(Array.isArray)) { toast('Нет строк для выгрузки', 'err'); return; }
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'docx') {
    const r = await fetch(`${API}/export/docx-table`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: fn, title, head, rows, after: hyTitle('note') ? [hyTitle('note')] : [], landscape: true, widths }) });
    if (!r.ok) { toast('Не удалось сформировать Word', 'err'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = fn + '.docx'; document.body.appendChild(a); a.click(); a.remove(); toast('📄 Выгружено в Word', 'ok'); return;
  }
  const nC = head.length, aoa = [[title], head], merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nC - 1 } }];
  rows.forEach(r => { if (Array.isArray(r)) aoa.push(r.map(v => (v !== '' && /^-?\d+(\.\d+)?(e-?\d+)?$/.test(v) ? +v : v))); else { merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([r.group]); } });
  merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([hyTitle('note')]);
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!merges'] = merges; ws['!cols'] = widths.map(w => ({ wch: Math.max(6, w * 1.6) })); ws['!rows'] = [{ hpt: 20 }, { hpt: 42 }];
  const thin = { style: 'thin', color: { rgb: '000000' } }, border = { top: thin, bottom: thin, left: thin, right: thin };
  for (let R = 1; R < aoa.length - 1; R++) for (let C = 0; C < nC; C++) { const ref = XLSX.utils.encode_cell({ r: R, c: C }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; const grp = R > 1 && aoa[R].length === 1; ws[ref].s = { border, font: { sz: 9, bold: R === 1 || grp }, alignment: { horizontal: grp ? 'left' : 'center', vertical: 'center', wrapText: true } }; }
  ws.A1.s = { font: { bold: true, sz: 11 } };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, which === 'K' ? 'Мин. сток' : which === 'D' ? 'Расходы — ложбины' : 'Расходы — водотоки'); XLSX.writeFile(wb, fn + '.xlsx'); toast('📤 Выгружено в Excel', 'ok');
}
