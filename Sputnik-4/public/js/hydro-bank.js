// ═══════════════════════════════════════════════════════════
// hydro-bank.js — подвкладка «↔️ Берега (табл. 5.23)»: смещение береговой линии в створе излучины
// (ВСН 163-83 п. 6.6): Lб = k·Cмакс·Тпр·(Нмакс − Н)/(Нпл − Н), α₀ = α₁ + α₂, k — по α₀ (нормативы).
// 📡 «Спутник»: по линии русла на карте — углы α₁ (до вершины) и α₂ (от вершины), шаг излучины
// и удаление вершины от трассы. Текст для главы — с подставленными числами (можно править).
// ═══════════════════════════════════════════════════════════
const HY_SIDES = ['Оба', 'Левый', 'Правый'];
function hyBankOf(r) {
  const b = (r.data || {}).bank;
  if (!b || !b.on) return null;
  return hydroBankShift(b, HY.norms);
}
function hyBankHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет створов — добавьте их на вкладке «Створы».</div>';
  if (!HY.bsel || !HY.rows.some(r => r.id === HY.bsel)) HY.bsel = (HY.rows.find(r => (r.data || {}).bank && r.data.bank.on) || HY.rows[0]).id;
  let n = 0;
  const list = hyOrdered().map(g => (g.route ? `<div class="hy-lg">${esc(g.route)}</div>` : '') + g.items.map(r => {
    const on = (r.data || {}).bank && r.data.bank.on, res = on ? hyBankOf(r) : null;
    const st = !on ? '<span style="color:var(--tx3)" title="Плановые деформации не рассчитываются">—</span>' : res.blocking ? `<span title="${escAttr(res.warnings.join('\n'))}">⛔</span>` : res.warnings.length ? `<span title="${escAttr(res.warnings.join('\n'))}">⚠️</span>` : '✅';
    return `<div class="hy-li${r.id === HY.bsel ? ' on' : ''}" onclick="HY.bsel=${jsq(r.id)};hyRender()"><span>${++n}. ${r.num ? 'створ ' + esc(r.num) + ' — ' : ''}${esc(r.name || '')}</span>${st}</div>`;
  }).join('')).join('');
  const nOn = HY.rows.filter(r => (r.data || {}).bank && r.data.bank.on).length;
  return `<div class="hy-split"><div class="hy-side">${list}
      <div style="padding:8px;display:flex;flex-direction:column;gap:5px">
        <button class="btn bs bsm" onclick="hyExportBank('xlsx')" ${nOn ? '' : 'disabled'}>📤 Табл. 5.23 — Excel</button>
        <button class="btn bs bsm" onclick="hyExportBank('docx')" ${nOn ? '' : 'disabled'}>📄 Табл. 5.23 — Word</button>
        <button class="btn bs bsm" onclick="hyExportBankText()" ${nOn ? '' : 'disabled'} title="Абзацы про излучины с подставленными числами">📝 Текст главы — Word</button></div></div>
    <div class="hy-main">${hyBankMain(HY.rows.find(r => r.id === HY.bsel))}</div></div>`;
}
function hyBankMain(r) {
  const b = Object.assign({ on: false, side: 'Оба' }, (r.data || {}).bank), src = b.src || {}, N = HY.norms.bank;
  const head = `<div class="hy-h2">${r.num ? 'Створ ' + esc(r.num) + ' — ' : ''}${esc(r.name || '')}</div>
    <label style="display:flex;gap:6px;align-items:center;text-transform:none;font-weight:600;font-size:13px;margin-bottom:8px"><input type="checkbox" ${b.on ? 'checked' : ''} onchange="hyBankSet('on',this.checked)"> Рассчитывать плановые деформации (смещение берега) для этого створа</label>`;
  if (!b.on) return head + '<div class="vl-hint">Обычно — только для створов, где при обследовании отмечены признаки плановых деформаций (излучины, подмыв берегов). Для остальных линия максимального смещения берега проводится до характерных форм рельефа.</div>';
  const res = hydroBankShift(b, HY.norms), a0 = res.a0;
  const inp = (k, l, u, o = {}) => `<div class="fg"><label>${l}${u ? ', ' + u : ''}${src[k] === 'sputnik' ? ' <span class="hy-src">📡 Спутник</span>' : ''}</label><input value="${escAttr(b[k] ?? '')}" ${o.ph ? `placeholder="${escAttr(o.ph)}"` : ''} onchange="hyBankSet('${k}',this.value)"></div>`;
  const Lmax = res.ok ? Math.max(...res.L.map(x => x.L)) : null;
  return head + `<div class="hy-box"><div class="hy-bt" style="display:flex;align-items:center">Излучина<span style="flex:1"></span>
      <button class="btn bs bxs" onclick="hyBankMeasure()" title="Провести линию по оси русла через излучину: от точки перегиба на входе через вершину до перегиба на выходе">📡 Измерить по карте</button></div>
      <div class="hy-grid3">${inp('a1', 'α₁', '°')}${inp('a2', 'α₂', '°')}<div class="fg"><label>α₀ = α₁ + α₂, °</label><input value="${a0 ?? ''}" disabled></div>
        ${inp('k', 'k (пусто — по α₀)', '', { ph: res.k != null ? String(res.k) : '' })}${inp('step_m', 'Шаг излучины', 'м')}${inp('apex_m', 'Удаление вершины от трассы', 'м')}</div>
      ${N.kTable.verified === false ? '<div class="hy-wl">⚠ Таблица k по α₀ не сверена с оригиналом ВСН 163-83 / СТО табл. 9.6 — проверьте в «⚙ Нормативах».</div>' : ''}</div>
    <div class="hy-box"><div class="hy-bt">Скорость деформаций и глубины</div>
      <div class="hy-grid3">${inp('Cmax', 'Cмакс', 'м/год')}${inp('analog', 'Река-аналог', '', { ph: 'р. Хальмарьяха' })}
        <div class="fg"><label>Берег</label><select onchange="hyBankSet('side',this.value)">${HY_SIDES.map(s => `<option ${b.side === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        ${inp('Hmax', 'Нмакс (в расчётном поперечнике)', 'м')}${inp('Hpl', 'Нпл (в пределах излучины)', 'м')}${inp('H', 'Н (средняя двух смежных перекатов)', 'м')}</div></div>
    <div class="hy-box"><div class="hy-bt">Результат</div>
      ${res.ok ? `<div class="hy-res">${res.L.map(x => `<span>Тпр = ${x.T} лет: <b>Lб = ${hyF(x.L, 1)} м</b></span>`).join('')}<span>k = ${res.k}</span><span>(Нмакс − Н)/(Нпл − Н) = ${res.f}</span></div>` : ''}
      ${res.warnings.length ? `<div class="hy-wl">${res.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
      <div class="vl-hint">Сроки прогноза (${N.periods.value.join(' и ')} лет) — в «⚙ Нормативах».</div></div>
    <div class="hy-box"><div class="hy-bt" style="display:flex;align-items:center">Текст для главы<span style="flex:1"></span>${b.text ? '<button class="btn bs bxs" onclick="hyBankSet(\'text\',\'\')" title="Вернуть автоматический текст">↺ Заново</button>' : ''}</div>
      <div class="fg"><label>Как пересекается излучина</label><input value="${escAttr(b.pos ?? '')}" placeholder="практически в углу выхода излучины, в 126 м от вершины" onchange="hyBankSet('pos',this.value)"></div>
      <textarea rows="5" style="width:100%;font-size:12.5px" onchange="hyBankSet('text',this.value)">${esc(b.text || hyBankText(r, res, Lmax))}</textarea></div>`;
}
// автоматический абзац (как в отчёте)
function hyBankText(r, res, Lmax) {
  const b = (r.data || {}).bank || {}, nm = String(r.name || '').replace(/^р\.\s*/i, 'Река ').replace(/^пр\.\s*/i, 'Протока ');
  const parts = [`${nm} (створ-${r.num || '—'}) пересекается ${b.pos || 'на участке излучины'}.`];
  const step = hyN(b.step_m), apex = hyN(b.apex_m);
  if (step != null && Lmax != null) parts.push(`Шаг излучины составляет ${hyF(step, 0)} м, ${step > Lmax ? `что превышает принятое отступление берега, равное ${hyF(Lmax, 1)} м, поэтому возможность образования прорыва и спрямление излучины маловероятны` : `что не превышает принятого отступления берега (${hyF(Lmax, 1)} м), поэтому возможны прорыв перешейка и спрямление излучины`}.`);
  if (apex != null && Lmax != null) parts.push(`Вершина излучины удалена от трасс на ${hyF(apex, 0)} м, ${apex <= Lmax * 2 ? 'поэтому приближение вершины к трассам возможно, что негативно повлияет на устойчивость или нормальные условия эксплуатации размещаемых сооружений' : 'поэтому сооружения не подвержены негативному влиянию деформационных процессов, нарушающих устойчивость или нормальные условия эксплуатации размещаемых сооружений'}.`);
  return parts.join(' ').replace(/(\d)\.(\d)/g, '$1,$2');   // в тексте — десятичная запятая
}
function hyBankSet(k, v) {
  const r = HY.rows.find(x => x.id === HY.bsel); if (!r) return;
  const d = r.data = r.data || {}, b = d.bank = Object.assign({ side: 'Оба' }, d.bank);
  if (k === 'on') b.on = !!v;
  else if (['analog', 'side', 'pos', 'text'].includes(k)) b[k] = String(v);
  else { const x = String(v).trim().replace(',', '.'); if (x === '') delete b[k]; else b[k] = Number.isFinite(+x) ? +x : x; (b.src = b.src || {})[k] = 'manual'; }
  hySaveData(r);
}
// 📡 линия по оси русла через излучину: вершина — дальше всего от хорды; α₁/α₂ — поворот направления до/после вершины
function hyBankGeom(ll) {
  const lat0 = ll[0][0] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540, P = ll.map(p => [p[1] * kx, p[0] * ky]);
  const A = P[0], B = P[P.length - 1], cl = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
  let ai = 1, best = -1;
  for (let i = 1; i < P.length - 1; i++) { const d = Math.abs((B[0] - A[0]) * (A[1] - P[i][1]) - (A[0] - P[i][0]) * (B[1] - A[1])) / cl; if (d > best) { best = d; ai = i; } }
  const hd = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
  const turn = (i0, i1) => { let s = 0; for (let i = i0 + 1; i < i1; i++) { let t = hd(P[i], P[i + 1]) - hd(P[i - 1], P[i]); while (t > Math.PI) t -= 2 * Math.PI; while (t < -Math.PI) t += 2 * Math.PI; s += t; } return Math.abs(s * 180 / Math.PI); };
  // поворот до вершины включает половину излома в вершине — делим его пополам
  let tA = hd(P[ai], P[ai + 1]) - hd(P[ai - 1], P[ai]); while (tA > Math.PI) tA -= 2 * Math.PI; while (tA < -Math.PI) tA += 2 * Math.PI;
  const a1 = turn(0, ai) + Math.abs(tA) * 90 / Math.PI, a2 = turn(ai, P.length - 1) + Math.abs(tA) * 90 / Math.PI;
  return { a1: Math.round(a1), a2: Math.round(a2), step: Math.round(cl), apex: ll[ai] };
}
function hyBankMeasure() {
  const r = HY.rows.find(x => x.id === HY.bsel); if (!r) return;
  hyDrawLine('📡 Проведите ось русла через излучину: вход (перегиб) → вершина → выход (перегиб), 5–15 точек', ll => {
    if (!ll || ll.length < 3) { if (ll) toast('Нужно не меньше 3 точек', 'err'); return; }
    const g = hyBankGeom(ll), d = r.data = r.data || {}, b = d.bank = Object.assign({ side: 'Оба', on: true }, d.bank), src = b.src = b.src || {};
    Object.assign(b, { a1: g.a1, a2: g.a2, step_m: g.step }); src.a1 = src.a2 = src.step_m = 'sputnik';
    const pk = typeof hyPkAt === 'function' ? hyPkAt(g.apex[0], g.apex[1]) : null;
    if (pk) { b.apex_m = Math.round(pk.dist); src.apex_m = 'sputnik'; }
    b.line = ll;
    hySaveData(r, `📡 Излучина: α₁ = ${g.a1}°, α₂ = ${g.a2}°, шаг ${g.step} м${pk ? `, вершина в ${Math.round(pk.dist)} м от «${pk.layer}»` : ''} — проверьте`);
  });
}

// ── выгрузки ──
function _hyBankRows() {
  const N = HY.norms.bank, sup = ['¹', '²', '³', '⁴', '⁵'], rows = [];
  hyOrdered().forEach(g => g.items.forEach(r => {
    const b = (r.data || {}).bank; if (!b || !b.on) return;
    const s = hydroBankShift(b, HY.norms), nm = `${r.name || ''}${r.num ? ` (створ-${r.num})` : ''}`;
    (s.ok ? s.L : N.periods.value.map(T => ({ T, L: null }))).forEach((x, i) => rows.push([nm, String(b.a1 ?? ''), String(b.a2 ?? ''), String(s.a0 ?? ''), s.k != null ? String(s.k) : '', hyF(b.Hmax), hyF(b.Hpl), hyF(b.H, 1), hyF(b.Cmax, 1), b.analog || '', x.L != null ? hyF(x.L, 1) + (sup[i] || '') : '', b.side || 'Оба']));
  }));
  return rows;
}
function _hyBankNotes() { const sup = ['¹', '²', '³', '⁴', '⁵']; return ['Примечание:', ...HY.norms.bank.periods.value.map((T, i) => `${sup[i] || ''}- период прогноза составляет ${plRu(T, 'год', 'года', 'лет')};`), 'Нумерация створов соответствует Приложению П']; }
const HY_BANK_HEAD = ['Водоток', 'α₁,˚', 'α₂,˚', 'α₀,˚', 'k', 'Нмакс, м', 'Нпл, м', 'Н, м', 'Cmax, м/год', 'Cmax аналог', 'Lб, м', 'Берег'];
async function hyExportBank(fmt) {
  const rows = _hyBankRows(); if (!rows.length) { toast('Нет створов с плановыми деформациями', 'err'); return; }
  const title = 'Таблица 5.23 – Результаты расчета максимального смещения берега', notes = _hyBankNotes(), fn = _hyFileName('Таблица 5.23');
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'docx') {
    const r = await fetch(`${API}/export/docx-table`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: fn, title, head: HY_BANK_HEAD, rows, after: notes, landscape: true, widths: [17, 5, 5, 5, 5, 6, 6, 6, 8, 15, 6, 8] }) });
    if (!r.ok) { toast('Не удалось сформировать Word', 'err'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = fn + '.docx'; document.body.appendChild(a); a.click(); a.remove(); toast('📄 Таблица 5.23 — Word', 'ok'); return;
  }
  const aoa = [[title], HY_BANK_HEAD, ...rows, ...notes.map(n => [n])], ws = XLSX.utils.aoa_to_sheet(aoa), nC = HY_BANK_HEAD.length;
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nC - 1 } }, ...notes.map((n, i) => ({ s: { r: 2 + rows.length + i, c: 0 }, e: { r: 2 + rows.length + i, c: nC - 1 } }))];
  ws['!cols'] = [24, 6, 6, 6, 6, 8, 8, 7, 10, 18, 9, 9].map(w => ({ wch: w }));
  const thin = { style: 'thin', color: { rgb: '000000' } }, border = { top: thin, bottom: thin, left: thin, right: thin };
  for (let R = 1; R < 2 + rows.length; R++) for (let C = 0; C < nC; C++) { const ref = XLSX.utils.encode_cell({ r: R, c: C }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; ws[ref].s = { border, font: { sz: 9, bold: R === 1 }, alignment: { horizontal: C === 0 || C === 9 ? 'left' : 'center', vertical: 'center', wrapText: true } }; }
  ws.A1.s = { font: { bold: true, sz: 11 } };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Табл. 5.23'); XLSX.writeFile(wb, fn + '.xlsx'); toast('📤 Таблица 5.23 — Excel', 'ok');
}
function hyExportBankText() {
  const ps = [];
  hyOrdered().forEach(g => g.items.forEach(r => { const b = (r.data || {}).bank; if (!b || !b.on) return; const s = hydroBankShift(b, HY.norms); ps.push(b.text || hyBankText(r, s, s.ok ? Math.max(...s.L.map(x => x.L)) : null)); }));
  if (!ps.length) { toast('Нет створов с плановыми деформациями', 'err'); return; }
  _srWord(ps.map(p => `<p style="text-indent:1.25cm;text-align:justify;font-size:12pt">${esc(p)}</p>`).join(''), _hyFileName('Плановые деформации — текст'));
}
