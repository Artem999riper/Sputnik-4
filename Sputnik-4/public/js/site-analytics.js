// ═══════════════════════════════════════════════════════════
// site-analytics.js — по объекту:
//   • прогноз окончания по текущему темпу (по каждому виду работ и в целом)
//     с предупреждением о срыве срока по договору;
//   • отметка «простой из-за погоды» в журнале объекта (видна в отчёте).
// ═══════════════════════════════════════════════════════════
// темп — средний за рабочий день: сделано / дни, когда было выполнение (см. siteForecast)
const _sfDay = d => new Date(String(d).slice(0, 10) + 'T00:00:00');
const _sfIso = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const _sfFmt = iso => iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '—';

// → { vols:[{id,name,unit,plan,done,rate,daysLeft,finish}], finish, end, lateDays, noData }
function siteForecast(o, today) {
  const now = _sfDay(today || _sfIso(Date.now())).getTime();
  const fact = (o.vol_progress || []).filter(p => !['plan', 'act'].includes(p.row_type || 'fact') && !p.hidden && p.work_date);
  const vols = (o.volumes || []).filter(v => +v.amount > 0).map(v => {
    const rows = fact.filter(p => p.volume_id === v.id);
    const done = rows.reduce((s, p) => s + (+p.completed || 0), 0), plan = +v.amount;
    if (done >= plan) return { id: v.id, name: v.name, unit: v.unit, plan, done, rate: null, daysLeft: 0, finish: rows.length ? rows.map(p => p.work_date).sort().pop() : null, complete: true };
    // темп — средний за рабочий день: сделано / число дней, когда было выполнение (> 0);
    // выходные, простои и пересменки темп не занижают
    const wd = new Set(rows.filter(p => +p.completed > 0).map(p => String(p.work_date).slice(0, 10))).size;
    const rate = wd ? done / wd : 0;
    if (!(rate > 0)) return { id: v.id, name: v.name, unit: v.unit, plan, done, rate: 0, wd: 0, daysLeft: null, finish: null };
    const daysLeft = Math.ceil((plan - done) / rate);
    return { id: v.id, name: v.name, unit: v.unit, plan, done, rate, wd, daysLeft, finish: _sfIso(now + daysLeft * 864e5) };
  });
  const open = vols.filter(v => !v.complete);
  const noData = open.some(v => v.finish == null);
  const finish = open.length ? (noData ? null : open.map(v => v.finish).sort().pop()) : (vols.length ? vols.map(v => v.finish).filter(Boolean).sort().pop() || null : null);
  const end = (o.end_date || '').slice(0, 10) || null;
  const lateDays = finish && end ? Math.round((_sfDay(finish) - _sfDay(end)) / 864e5) : null;
  return { vols, finish, end, lateDays, noData, allDone: vols.length > 0 && !open.length };
}
function siteForecastHtml(o) {
  const f = siteForecast(o);
  if (!f.vols.length) return '';
  let head, cls = '';
  if (f.allDone) head = `✅ Все объёмы выполнены${f.finish ? ' (' + _sfFmt(f.finish) + ')' : ''}`;
  else if (f.noData) head = '📈 Прогноз: по части видов работ ещё нет факта — темп не определить';
  else if (f.lateDays != null && f.lateDays > 0) { head = `🚨 При текущем темпе окончание <b>${_sfFmt(f.finish)}</b> — позже срока (${_sfFmt(f.end)}) на <b>${f.lateDays} дн.</b>`; cls = 'al-c'; }
  else if (f.lateDays != null) head = `📈 При текущем темпе окончание <b>${_sfFmt(f.finish)}</b> — в срок (${_sfFmt(f.end)}), запас ${-f.lateDays} дн.`;
  else head = `📈 При текущем темпе окончание <b>${_sfFmt(f.finish)}</b>`;
  const n = (v, d = 1) => (+v).toLocaleString('ru-RU', { maximumFractionDigits: d });
  head += ` <a href="#" onclick="event.preventDefault();siteForecastChart('${escAttr(o.id)}')" style="white-space:nowrap;font-weight:700" title="График: факт, план до срока и прогноз по текущему темпу">📈 график</a>`;
  return `<div class="ic full ${cls}" style="margin-bottom:8px"><div style="font-size:11px">${head}</div>
    <details style="margin-top:4px"><summary style="cursor:pointer;font-size:10px;color:var(--acc)">по видам работ (темп — в среднем за рабочий день)</summary>
    <table style="width:100%;font-size:10px;margin-top:4px;border-collapse:collapse">${f.vols.map(v => `<tr style="border-top:1px solid var(--bd)">
      <td style="padding:2px 4px">${esc(v.name)}</td><td style="text-align:right;white-space:nowrap">${n(v.done)} / ${n(v.plan)} ${esc(v.unit || '')}</td>
      <td style="text-align:right;white-space:nowrap;color:var(--tx3)">${v.complete ? 'готово' : v.rate ? n(v.rate, 2) + '/дн.' : 'нет факта'}</td>
      <td style="text-align:right;white-space:nowrap;${f.end && v.finish && v.finish > f.end ? 'color:var(--red);font-weight:700' : ''}">${v.complete ? '✅' : v.finish ? _sfFmt(v.finish) : '—'}</td></tr>`).join('')}</table></details></div>`;
}

// Простой из-за погоды → журнал объекта (виден в «Журнале» и в отчёте для заказчика)
// День — любой (по умолчанию сегодня; из «📆 За день» — тот день), или период «с — по»:
// тогда по записи на каждый день. Запись начинается с даты простоя — по ней отчёт берёт
// только простои своего периода.
function _dtSet(k) { const d = new Date(); d.setDate(d.getDate() - k); const v = _sfIso(d.getTime()); document.getElementById('dt-d').value = v; const t = document.getElementById('dt-to'); if (t && t.value && t.value < v) t.value = v; }
function siteDowntime(siteId, day) {
  const today = _sfIso(Date.now()), d0 = day || today;
  showModal('⛔ Простой из-за погоды', `<div class="fgr fone">
    <div class="fg"><label>За какой день</label><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      <input id="dt-d" type="date" value="${d0}" max="${today}" style="max-width:170px">
      <button type="button" class="btn bs bxs" onclick="_dtSet(0)">сегодня</button><button type="button" class="btn bs bxs" onclick="_dtSet(1)">вчера</button><button type="button" class="btn bs bxs" onclick="_dtSet(2)">позавчера</button></div>
      <label style="display:flex;gap:6px;align-items:center;margin-top:6px;font-weight:500;text-transform:none"><input type="checkbox" id="dt-per" style="width:auto;margin:0" onchange="document.getElementById('dt-tow').style.display=this.checked?'flex':'none'"> несколько дней подряд</label>
      <div id="dt-tow" style="display:none;gap:6px;align-items:center;margin-top:4px">по <input id="dt-to" type="date" value="${d0}" max="${today}" style="max-width:170px"> <small style="color:var(--tx3)">— запись на каждый день</small></div></div>
    <div class="fg"><label>Причина</label><select id="dt-r"><option>Сильный ветер</option><option>Метель / снегопад</option><option>Дождь / распутица</option><option>Мороз</option><option>Туман / нет видимости</option><option>Гроза</option><option>Паводок</option><option>Другое</option></select></div>
    <div class="fg"><label>Сколько часов</label><input id="dt-h" type="number" min="0.5" step="0.5" value="8"></div>
    <div class="fg"><label>Примечание</label><input id="dt-n" placeholder="Например: порывы 22 м/с, бригада на базе"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '💾 Записать', cls: 'bp', fn: async () => {
      const d = document.getElementById('dt-d').value || today, r = document.getElementById('dt-r').value, h = document.getElementById('dt-h').value, nt = document.getElementById('dt-n').value.trim();
      const per = document.getElementById('dt-per').checked, to = per ? (document.getElementById('dt-to').value || d) : d;
      if (to < d) { toast('«По» раньше «с» — проверьте даты', 'err'); return; }
      const days = []; for (let t = new Date(d + 'T12:00:00'); _sfIso(t.getTime()) <= to && days.length < 62; t.setDate(t.getDate() + 1)) days.push(_sfIso(t.getTime()));
      let ok = 0;
      for (const x of days) {
        const res = await fetch(`${API}/sites/${siteId}/log`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'Простой из-за погоды', details: `${_sfFmt(x)} · ${r} · ${h} ч${nt ? ' · ' + nt : ''}`, user_name: un() }) });
        if (res.ok) ok++;
      }
      if (!ok) return;
      closeModal(); toast(days.length > 1 ? `Простой записан: ${ok} дн. (${_sfFmt(d)} — ${_sfFmt(to)})` : `Простой за ${_sfFmt(d)} записан в журнал объекта`, 'ok');
      try { if (typeof refreshCurrent === 'function') refreshCurrent(); } catch (e) {}
    } }]);
}

// ═══ 📈 График по темпу: накопленный факт, план до срока, прогноз по текущему темпу ═══
// Ось Y — % выполнения (для «всех работ» — среднее по видам работ), ось X — даты.
// Факт — ступеньками по дням; план — прямая от начала работ до срока по договору;
// прогноз — от сегодняшнего % до 100 % в день прогнозного окончания (темп — в среднем за день, когда было выполнение).
let _sfcO = null;
async function siteForecastChart(siteId, volId) {
  let o = (typeof currentObj !== 'undefined' && currentObj && currentObj.id === siteId) ? currentObj : null;
  if (!o) { try { o = await fetch(`${API}/sites/${siteId}`).then(r => r.json()); } catch (e) { return; } }
  _sfcO = o;
  const f = siteForecast(o), vols = f.vols;
  if (!vols.length) { toast('У объекта нет объёмов с планом', 'warn'); return; }
  const sel = volId || '';
  showModal(`📈 Темп и прогноз — ${esc(o.name || '')}`, `<div style="width:100%">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
      <select id="sfc-v" onchange="siteForecastChart('${escAttr(siteId)}',this.value)" style="max-width:360px"><option value="">Все работы (среднее, %)</option>${vols.map(v => `<option value="${escAttr(v.id)}" ${v.id === sel ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
      <span style="font-size:11px;color:var(--tx3)">темп — в среднем за рабочий день (дни, когда было выполнение); выходные и простои его не занижают</span></div>
    <div id="sfc-svg">${_sfcSvg(o, f, sel)}</div>
    ${_sfcTable(f)}</div>`, [{ label: 'Закрыть', cls: 'bs', fn: closeModal }]);
  const m = document.getElementById('modal'); if (m) m.style.width = 'min(880px, 95vw)';   // график — шире обычного окна
}
function _sfcSeries(o, f, volId) {
  const fact = (o.vol_progress || []).filter(p => !['plan', 'act'].includes(p.row_type || 'fact') && !p.hidden && p.work_date);
  const vs = volId ? f.vols.filter(v => v.id === volId) : f.vols;
  const dates = [...new Set(fact.filter(p => vs.some(v => v.id === p.volume_id)).map(p => p.work_date.slice(0, 10)))].sort();
  const acc = {}; vs.forEach(v => { acc[v.id] = 0; });
  const pts = dates.map(d => {
    fact.filter(p => p.work_date.slice(0, 10) === d && acc[p.volume_id] != null).forEach(p => { acc[p.volume_id] += +p.completed || 0; });
    const pct = vs.reduce((s, v) => s + Math.min(1, acc[v.id] / v.plan), 0) / vs.length * 100;
    return { d, pct };
  });
  const finish = volId ? (vs[0] && vs[0].finish) : f.finish;
  const nowPct = vs.reduce((s, v) => s + Math.min(1, v.done / v.plan), 0) / vs.length * 100;
  return { pts, finish, nowPct, vs };
}
function _sfcSvg(o, f, volId) {
  const S = _sfcSeries(o, f, volId), W = 800, H = 330, L = 44, R = 14, T = 14, B = 46;
  const today = _sfIso(Date.now()), start = (o.start_date || '').slice(0, 10) || (S.pts[0] && S.pts[0].d) || today, end = f.end;
  const all = [start, today, end, S.finish, S.pts.length ? S.pts[0].d : null].filter(Boolean).sort();
  const t0 = _sfDay(all[0]).getTime(), t1 = Math.max(_sfDay(all[all.length - 1]).getTime() + 3 * 864e5, t0 + 7 * 864e5);
  const X = d => L + (_sfDay(d).getTime() - t0) / (t1 - t0) * (W - L - R), Y = p => T + (100 - p) / 100 * (H - T - B);
  let g = '';
  for (let p = 0; p <= 100; p += 25) g += `<line x1="${L}" x2="${W - R}" y1="${Y(p)}" y2="${Y(p)}" stroke="#e5e7eb"/><text x="${L - 5}" y="${Y(p) + 4}" font-size="10" text-anchor="end" fill="#64748b">${p}%</text>`;
  // подписи дат — ~8 штук по оси
  const step = Math.max(1, Math.ceil((t1 - t0) / 864e5 / 8));
  for (let t = t0; t <= t1; t += step * 864e5) { const d = _sfIso(t), x = X(d); g += `<line x1="${x}" x2="${x}" y1="${H - B}" y2="${H - B + 4}" stroke="#94a3b8"/><text x="${x}" y="${H - B + 16}" font-size="10" text-anchor="middle" fill="#64748b">${d.slice(8, 10)}.${d.slice(5, 7)}</text>`; }
  // у правого края подпись — слева от линии, чтобы не обрезалась
  const vline = (d, c, lab, dy) => d ? `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${H - B}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${X(d) > W - 110 ? X(d) - 3 : X(d) + 3}" text-anchor="${X(d) > W - 110 ? 'end' : 'start'}" y="${T + 10 + (dy || 0)}" font-size="10" fill="${c}" font-weight="700">${lab} ${_sfFmt(d).slice(0, 5)}</text>` : '';
  // план: прямая от начала до срока
  const plan = end && start < end ? `<line x1="${X(start)}" y1="${Y(0)}" x2="${X(end)}" y2="${Y(100)}" stroke="#2563eb" stroke-width="2" stroke-dasharray="7 4"/>` : '';
  // факт: ступеньки
  let fp = `M${X(start)},${Y(0)}`; S.pts.forEach(q => { fp += ` H${X(q.d)} V${Y(q.pct)}`; }); fp += ` H${X(today)}`;
  // прогноз: от сегодня до 100 %
  const fc = S.finish && S.nowPct < 100 ? `<line x1="${X(today)}" y1="${Y(S.nowPct)}" x2="${X(S.finish)}" y2="${Y(100)}" stroke="#ea580c" stroke-width="2.5" stroke-dasharray="3 3"/><circle cx="${X(S.finish)}" cy="${Y(100)}" r="4" fill="#ea580c"/>` : '';
  const late = end && S.finish && S.finish > end;
  const leg = (c, d, t, x) => `<line x1="${x}" x2="${x + 22}" y1="${H - 12}" y2="${H - 12}" stroke="${c}" stroke-width="2.5" ${d ? `stroke-dasharray="${d}"` : ''}/><text x="${x + 26}" y="${H - 8}" font-size="11" fill="#334155">${t}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#fff;border:1px solid var(--bd);border-radius:8px">
    ${g}<line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#94a3b8"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#94a3b8"/>
    ${plan}<path d="${fp}" fill="none" stroke="#16a34a" stroke-width="3"/>${fc}
    ${vline(today, '#475569', 'сегодня', 0)}${vline(end, '#dc2626', 'срок', 12)}${S.finish && S.nowPct < 100 ? vline(S.finish, late ? '#dc2626' : '#ea580c', 'прогноз', 24) : ''}
    ${leg('#16a34a', '', `факт — ${S.nowPct.toFixed(0)}%`, L)}${end ? leg('#2563eb', '7 4', 'план до срока', L + 150) : ''}${fc ? leg('#ea580c', '3 3', `прогноз по темпу${late ? ` — опоздание ${Math.round((_sfDay(S.finish) - _sfDay(end)) / 864e5)} дн.` : ''}`, L + 290) : ''}
  </svg>`;
}
// таблица: темп сейчас и какой нужен, чтобы успеть к сроку
function _sfcTable(f) {
  const n = (v, d = 1) => (+v).toLocaleString('ru-RU', { maximumFractionDigits: d });
  const left = f.end ? Math.max(1, Math.round((_sfDay(f.end) - _sfDay(_sfIso(Date.now()))) / 864e5)) : null;
  return `<table class="ccat-t" style="margin-top:8px"><thead><tr><th>Вид работ</th><th>Сделано</th><th title="Сделано ÷ число дней, когда было выполнение">Темп за рабочий день</th>${f.end ? `<th>Нужно, чтобы успеть к ${_sfFmt(f.end).slice(0, 5)}</th>` : ''}<th>Прогноз окончания</th></tr></thead><tbody>
    ${f.vols.map(v => { const need = left && !v.complete ? (v.plan - v.done) / left : null, bad = need && v.rate != null && v.rate < need;
      return `<tr><td>${esc(v.name)}</td><td class="n">${n(v.done)} / ${n(v.plan)} ${esc(v.unit || '')}</td><td class="n">${v.complete ? 'готово' : v.rate ? n(v.rate, 2) + '/дн.' + `<small style="color:var(--tx3)"> · ${v.wd} раб. дн.</small>` : 'нет факта'}</td>
        ${f.end ? `<td class="n" style="${bad ? 'color:#dc2626;font-weight:700' : ''}">${v.complete ? '—' : need ? n(need, 2) + '/дн.' + (bad && v.rate ? ` (×${n(need / v.rate, 1)})` : '') : '—'}</td>` : ''}
        <td class="n" style="${f.end && v.finish && v.finish > f.end ? 'color:#dc2626;font-weight:700' : ''}">${v.complete ? '✅' : v.finish ? _sfFmt(v.finish) : '—'}</td></tr>`; }).join('')}
  </tbody></table>${left ? `<div style="font-size:11px;color:var(--tx3);margin-top:4px">До срока ${left} дн. «Нужно» — сколько делать в день с сегодняшнего (каждый день, без простоев), чтобы закончить к сроку; красным — где темп ниже. Прогноз считает, что дальше работают каждый день с таким же темпом.</div>` : ''}`;
}
