// ═══════════════════════════════════════════════════════════
// hydro-q.js — подвкладки «📈 Расходы (Прил. Г, Д)» и «📉 Мин. сток (Прил. К)» вкладки «Гидрология».
// Площадь водосбора — 📡 по рельефу «Спутника» (водосбор от точки створа) или ввод; fл, fб, fо и δ — ввод.
// Расходы Q1–10 % можно отдать в гидравлику створа (источник «🧮 расчёт»).
// Приложение Г — водотоки (по одному на № створа), Д — ложбины по трассам с ПК, К — минимальный сток.
// ═══════════════════════════════════════════════════════════
const HY_QF = [['A', 'A, км²', 70], ['KCv', 'KCv', 50], ['fl', 'fл, %', 45], ['fb', 'fб, %', 45], ['fo', 'fо, %', 45], ['dl', 'δл', 42], ['db', 'δб', 42], ['do', 'δо', 42]];
const hyIsLog = r => r.kind === 'ложбина';
function hyQmaxOf(r) { return hydroQmax((r.data || {}).qmax || {}, HY.norms); }
function hyQminOf(r) { return hydroQmin((r.data || {}).qmax || {}, HY.norms); }
// Q для гидравлики: из расчёта, если выбран источник «расчёт»
function hyQForHyd(r) { const d = r.data || {}; if ((d.src || {}).Q === 'calc') { const q = hyQmaxOf(r); return q.ok ? q.Q : {}; } return d.Q || {}; }

function hyQmaxHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет створов — добавьте их на вкладке «Створы».</div>';
  const N = HY.norms.qmax;
  let n = 0;
  const body = hyOrdered().map(g => (g.route ? `<tr class="hy-grp"><td colspan="${7 + HY_QF.length + HYDRO_QMAX_P.length}">${esc(g.route)}</td></tr>` : '') + g.items.map(r => {
    const q = (r.data || {}).qmax || {}, res = hyQmaxOf(r), calc = ((r.data || {}).src || {}).Q === 'calc';
    return `<tr><td class="c">${++n}</td><td>${esc(r.name || '')}</td><td class="c">${esc(r.num || '')}</td><td>${esc(r.pk || '')}</td>
      ${HY_QF.map(([k, , w]) => `<td><div style="display:flex;gap:2px"><input style="width:${w}px" value="${escAttr(q[k] ?? '')}" placeholder="${k === 'KCv' && res.ok ? res.KCv : k[0] === 'd' ? '1' : k[0] === 'f' ? '0' : ''}" onchange="hyQSetF(${jsq(r.id)},'${k}',this.value)">${k === 'A' ? `<button class="btn bs bxs" onclick="hyBasin(${jsq(r.id)})" title="📡 Водосбор по рельефу от точки створа">📡</button>` : ''}</div></td>`).join('')}
      ${HYDRO_QMAX_P.map(p => `<td class="r">${res.ok ? res.Q[p] : ''}</td>`).join('')}
      <td class="c">${res.ok ? `<input type="checkbox" ${calc ? 'checked' : ''} onchange="hyQToHyd(${jsq(r.id)},this.checked)" title="Расходы → в гидравлику створа (уровни 1–10 %)">` : ''}</td><td class="c">${(q.src || {}).A === 'sputnik' ? '<span title="Площадь — по рельефу «Спутника»">📡</span>' : ''}</td></tr>`;
  }).join('')).join('');
  return `<div class="hy-bar"><div class="vl-hint" style="margin:0;flex:1">Q = K₀·h₀·Kp·μ·δл·δб·δо·A/(A + ${N.A1.value})^${N.n.value}; h₀ = ${N.h0.value} мм, K₀ = ${N.K0.value}, Cv = ${N.Cv.value}·KCv, Cs/Cv = ${N.CsCv.value}; Kp — Пирсон III (СП 33-101-2003). Параметры — «⚙ Нормативы».</div>
      <button class="btn bs bsm" onclick="hyExportQ('G','xlsx')">📤 Прил. Г</button><button class="btn bs bsm" onclick="hyExportQ('G','docx')">📄 Г</button>
      <button class="btn bs bsm" onclick="hyExportQ('D','xlsx')">📤 Прил. Д</button><button class="btn bs bsm" onclick="hyExportQ('D','docx')">📄 Д</button></div>
    ${[N.n, N.mu, N.kcv].some(x => x.verified === false) ? '<div class="hy-warn">⚠ Показатель n, μ и KCv подобраны по Приложению Г отчёта — сверьте с методикой в «⚙ Нормативах».</div>' : ''}
    <div class="hy-scroll"><table class="hy-tbl hy-in"><thead><tr><th>№</th><th>Водоток</th><th>Створ</th><th>ПК</th>${HY_QF.map(([, l]) => `<th>${l}</th>`).join('')}${HYDRO_QMAX_P.map(p => `<th>Q${p}, м³/с</th>`).join('')}<th title="Отдать расходы в гидравлику">→ Ж</th><th></th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="vl-hint" style="margin-top:6px">Пустые KCv, δ, f — по умолчанию (KCv — по площади). Площадь, введённая у одного створа, подставляется в створы с тем же № и водотоком, где она пуста. В Прил. Г — водотоки (по одному на № створа), в Прил. Д — ложбины по трассам.</div>`;
}
function hyQminHtml() {
  const rows = hyQUnique(r => !hyIsLog(r));
  if (!rows.length) return '<div class="empty" style="padding:40px">Нет водотоков с площадью водосбора — задайте её на подвкладке «Расходы».</div>';
  return `<div class="hy-bar"><div class="vl-hint" style="margin:0;flex:1">Минимальные 30-суточные расходы летне-осенней межени: Q = a·A^b по обеспеченности (коэффициенты — «⚙ Нормативы»). Зимой сток отсутствует.</div>
      <button class="btn bs bsm" onclick="hyExportQ('K','xlsx')">📤 Прил. К — Excel</button><button class="btn bs bsm" onclick="hyExportQ('K','docx')">📄 Word</button></div>
    ${HY.norms.qmin.ab.verified === false ? '<div class="hy-warn">⚠ Коэффициенты подобраны по Приложению К отчёта (в нём Q95% больше Q80% — проверьте столбцы). Замените на переходные коэффициенты методики [14] в «⚙ Нормативах».</div>' : ''}
    <div class="hy-scroll"><table class="hy-tbl" style="width:auto"><thead><tr><th>В прил.</th><th>№ створа</th><th>Водоток</th><th>A, км²</th>${HYDRO_QMIN_P.map(p => `<th>Q${p}, м³/с</th>`).join('')}</tr></thead><tbody>
    ${rows.map(r => { const q = hyQminOf(r), off = ((r.data || {}).qmax || {}).qminOff; return `<tr style="cursor:default"><td class="c"><input type="checkbox" ${off ? '' : 'checked'} onchange="hyQSetF(${jsq(r.id)},'qminOff',!this.checked)"></td><td class="c">${esc(r.num || '')}</td><td>${esc(r.name || '')}</td><td class="r">${q.ok ? q.A : ''}</td>${HYDRO_QMIN_P.map(p => `<td class="r">${q.ok ? q.Q[p] : ''}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
// по одному створу на № (первый по порядку) — как в Приложениях Г и К
function hyQUnique(filter) {
  const seen = new Set(), out = [];
  hyOrdered().forEach(g => g.items.forEach(r => { if (!filter(r)) return; const k = (r.num || r.id) + '|' + (r.name || ''); if (seen.has(k)) return; seen.add(k); out.push(r); }));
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
// 📡 водосбор по рельефу (нужен GDAL и ArcticDEM на сервере)
async function hyBasin(id) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  if (r.lat == null) { toast('Сначала укажите точку створа на карте (карточка створа → 📍)', 'err'); return; }
  const km = await new Promise(ok => {
    showModal('📡 Водосбор по рельефу', `<div class="vl-hint">Водосбор строится по рельефу ArcticDEM от точки створа (точка «притягивается» к руслу в пределах 100 м). Рамка поиска — не больше 1500 км²; для больших рек введите площадь вручную.</div>
      <div class="fg"><label>Размер рамки вокруг створа, км</label><select id="hy-bs-km">${[5, 10, 20, 30].map(v => `<option ${v === 10 ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`,
      [{ label: 'Отмена', cls: 'bs', fn: () => { closeModal(); ok(null); } }, { label: '📡 Построить', cls: 'bp', fn: () => { const v = +document.getElementById('hy-bs-km').value; closeModal(); ok(v); } }]);
  });
  if (!km) return;
  const dLat = km / 2 / 111.32, dLng = km / 2 / (111.32 * Math.cos(r.lat * Math.PI / 180)), bbox = { minLat: r.lat - dLat, maxLat: r.lat + dLat, minLng: r.lng - dLng, maxLng: r.lng + dLng };
  toast('⏳ Водосбор по рельефу… (может занять минуту)', 'ok');
  const resp = await fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'watershed', bbox, point: [r.lng, r.lat], snap_m: 100 }) }).catch(() => null);
  const j = resp ? await resp.json().catch(() => ({})) : {};
  if (!resp || !resp.ok || !j.stats) { toast('Водосбор не построен: ' + (j.error || 'нужен GDAL и тайлы ArcticDEM на сервере') + ' — введите площадь вручную', 'err'); return; }
  const A = +(+j.stats.area_km2).toFixed(2);
  // упирается в рамку — водосбор может быть больше
  let edge = false;
  try { const xs = [], ys = []; const walk = c => { if (typeof c[0] === 'number') { xs.push(c[0]); ys.push(c[1]); } else c.forEach(walk); }; (j.polygon.features || []).forEach(f => walk(f.geometry.coordinates));
    const tl = 0.003; edge = Math.min(...xs) - bbox.minLng < tl || bbox.maxLng - Math.max(...xs) < tl || Math.min(...ys) - bbox.minLat < tl || bbox.maxLat - Math.max(...ys) < tl; } catch (e) {}
  const q = (r.data = r.data || {}).qmax = Object.assign({}, r.data.qmax, { A }); (q.src = q.src || {}).A = 'sputnik'; q.basin = j.polygon;
  await hySaveData(r, `📡 Водосбор: A = ${A} км² (сетка ${j.stats.res} м${j.stats.shift_m ? `, точка сдвинута к руслу на ${Math.round(j.stats.shift_m)} м` : ''})${edge ? ' — упирается в рамку, возьмите рамку больше' : ''}`);
}

// ── выгрузки Г, Д, К ──
async function hyExportQ(which, fmt) {
  const N = HY.norms.qmax, f = v => (v == null || v === '' ? '' : String(v));
  let title, head, rows = [], widths, fn;
  if (which === 'G' || which === 'D') {
    const isD = which === 'D';
    title = isD ? 'Приложение Д Расчетные максимальные расходы воды по пересекаемым ложбинам' : 'Приложение Г Расчетные максимальные расходы воды по пересекаемым водотокам';
    head = ['№ пп.', '№ створа', ...(isD ? ['ПК'] : []), 'Название водного объекта', 'Площадь водосбора, км²', 'fл,%', 'fб,%', 'fо,%', 'h0, мм', 'К₀', 'Сv', 'Cs/Cv', 'KCv', 'δл', 'δб', 'δо', ...HYDRO_QMAX_P.map(p => `Q ${p}, м³/с`)];
    let n = 0;
    const one = r => { const q = (r.data || {}).qmax || {}, s = hyQmaxOf(r); return [String(++n), r.num || '-', ...(isD ? [r.pk || ''] : []), r.name || '', f(q.A), f(q.fl ?? 0), f(q.fb ?? 0), f(q.fo ?? 0), f(N.h0.value), f(N.K0.value), f(N.Cv.value), f(N.CsCv.value), s.ok ? hyF(s.KCv) : '', f(q.dl ?? 1), f(q.db ?? 1), f(q.do ?? 1), ...HYDRO_QMAX_P.map(p => (s.ok ? String(s.Q[p]) : ''))]; };
    if (isD) hyOrdered().forEach(g => { const it = g.items.filter(hyIsLog); if (!it.length) return; if (g.route) rows.push({ group: g.route }); it.forEach(r => rows.push(one(r))); });
    else hyQUnique(r => !hyIsLog(r)).forEach(r => rows.push(one(r)));
    widths = head.map((h, i) => (i === (isD ? 3 : 2) ? 14 : i < 2 ? 4 : 5));
    fn = _hyFileName(isD ? 'Приложение Д' : 'Приложение Г');
  } else {
    title = 'Приложение К Расчетные значения минимальных расходов воды';
    head = ['№ створа', 'Водоток', 'А, км²', ...HYDRO_QMIN_P.map(p => `Q мин. 30-сут. летне-осенней межени ${p}, м³/с`)];
    hyQUnique(r => !hyIsLog(r) && !((r.data || {}).qmax || {}).qminOff).forEach(r => { const s = hyQminOf(r); if (s.ok) rows.push([r.num || '', r.name || '', f(s.A), ...HYDRO_QMIN_P.map(p => String(s.Q[p]))]); });
    widths = [5, 16, 7, 9, 9, 9, 9]; fn = _hyFileName('Приложение К');
  }
  if (!rows.some(Array.isArray)) { toast('Нет строк для выгрузки', 'err'); return; }
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'docx') {
    const r = await fetch(`${API}/export/docx-table`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: fn, title, head, rows, after: [HY_NOTE_P], landscape: true, widths }) });
    if (!r.ok) { toast('Не удалось сформировать Word', 'err'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = fn + '.docx'; document.body.appendChild(a); a.click(); a.remove(); toast('📄 ' + title.split(' ').slice(0, 2).join(' ') + ' — Word', 'ok'); return;
  }
  const nC = head.length, aoa = [[title], head], merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nC - 1 } }];
  rows.forEach(r => { if (Array.isArray(r)) aoa.push(r.map(v => (v !== '' && /^-?\d+(\.\d+)?(e-?\d+)?$/.test(v) ? +v : v))); else { merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([r.group]); } });
  merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([HY_NOTE_P]);
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!merges'] = merges; ws['!cols'] = widths.map(w => ({ wch: Math.max(6, w * 1.6) })); ws['!rows'] = [{ hpt: 20 }, { hpt: 42 }];
  const thin = { style: 'thin', color: { rgb: '000000' } }, border = { top: thin, bottom: thin, left: thin, right: thin };
  for (let R = 1; R < aoa.length - 1; R++) for (let C = 0; C < nC; C++) { const ref = XLSX.utils.encode_cell({ r: R, c: C }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; const grp = R > 1 && aoa[R].length === 1; ws[ref].s = { border, font: { sz: 9, bold: R === 1 || grp }, alignment: { horizontal: grp ? 'left' : 'center', vertical: 'center', wrapText: true } }; }
  ws.A1.s = { font: { bold: true, sz: 11 } };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, which === 'K' ? 'Прил. К' : which === 'D' ? 'Прил. Д' : 'Прил. Г'); XLSX.writeFile(wb, fn + '.xlsx'); toast('📤 Выгружено в Excel', 'ok');
}
