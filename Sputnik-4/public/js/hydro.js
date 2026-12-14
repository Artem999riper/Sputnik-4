// ═══════════════════════════════════════════════════════════
// hydro.js — «💧 Гидрология»: данные водотоков (створов) объекта, сводная таблица размыва, импорт из Excel,
// нормативы. Интерфейс от карты и карточка по шагам — hydro-panel.js; расчёт — hydro-calc.js.
// Каждая исходная величина помнит источник: ✏️ вручную · 📥 загружено · 📡 «Спутник» · 🧮 расчёт.
// Загруженное и введённое руками программа сама не перезаписывает.
// ═══════════════════════════════════════════════════════════
const HY = { siteId: null, rows: [], card: null, step: 'place', normsOver: null, norms: null, mapLayer: null };
const HY_KINDS = ['водоток', 'река', 'протока', 'ручей', 'ложбина', 'озеро', 'овраг'];
const HY_SRC = { manual: '✏️ вручную', import: '📥 загружено', sputnik: '📡 Спутник', calc: '🧮 расчёт', estimate: '📐 оценка по карте', profile: '📈 по урезам на профиле', flowest: '≈ по линиям стока', flowauto: '🌊 по линии стока', guess: '≈ по рельефу (ровная полоса воды)', section: '📐 из поперечника', kml: '📂 из KML' };
// поля размыва: ключ → [подпись, единица, подсказка]
const HY_SCOUR_F = [
  ['Uv', 'Отметка уровня воды в створе (Ув)', 'мБС', 'На день русловой съёмки'],
  ['Zbed', 'Отметка дна мин. в створе', 'мБС', 'Глубина в створе hизм = Ув − дно'],
  ['h_max_uch', 'Макс. глубина на участке (hмакс.уч)', 'м', 'Наибольшая глубина на пересекаемой макроформе; пусто — берётся глубина в створе'],
  ['H5', 'Отметка уровня 5 % обеспеченности (Н5%)', 'мБС', 'Из гидравлического расчёта створа или ввод'],
];
const hyN = v => (typeof hydroNum === 'function' ? hydroNum(v) : (v === '' || v == null ? null : +v));
const hyF = (v, d = 2) => (v == null || v === '' || !Number.isFinite(+v) ? '' : (+v).toFixed(d));

async function loadHydro() {
  const pg = document.getElementById('hydro-page'); if (!pg) return;
  if (!HY.norms) {
    try { HY.normsOver = await fetch(`${API}/hydro/norms`).then(r => r.ok ? r.json() : {}); } catch (e) { HY.normsOver = {}; }
    HY.norms = hydroNorms(HY.normsOver);
  }
  const list = (sites || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
  if (!HY.siteId || !list.some(s => s.id === HY.siteId)) {
    let saved = null; try { saved = localStorage.getItem('hydro_site'); } catch (e) {}
    HY.siteId = (typeof activeSiteId !== 'undefined' && activeSiteId && list.some(s => s.id === activeSiteId)) ? activeSiteId : (list.find(s => s.id === saved) || list[0] || {}).id || null;
  }
  await hyLoadRows();
  hyRender();
}
async function hyLoadRows() {
  if (!HY.siteId) { HY.rows = []; return; }
  try { HY.rows = asArr(await fetch(`${API}/hydro/crossings?site=${encodeURIComponent(HY.siteId)}`).then(r => r.json()), []); } catch (e) { HY.rows = []; }
}
function hySetSite(id) { HY.siteId = id; try { localStorage.setItem('hydro_site', id); } catch (e) {} loadHydro(); }
// порядок как в отчёте: по трассам (в порядке появления), внутри — по sort
// по трассам; rows — какие водотоки (выгрузки передают hyOutRows() — только выбранные)
function hyOrdered(rows) {
  rows = rows || HY.rows; const routes = [];
  rows.forEach(r => { const k = r.route_name || ''; if (!routes.includes(k)) routes.push(k); });
  return routes.map(k => ({ route: k, items: rows.filter(r => (r.route_name || '') === k).sort((a, b) => (a.sort || 0) - (b.sort || 0)) }));
}
// какие водотоки выгружать (окно «🎯 Выбрать водотоки…» — hydro-out.js): по объекту храним ИСКЛЮЧЁННЫЕ
const _hyOffKey = () => 'hydro_out_off_' + (HY.siteId || '');
function hyOutOff() {
  if (HY._offSite !== HY.siteId || !HY._off) { HY._offSite = HY.siteId; try { HY._off = new Set(JSON.parse(localStorage.getItem(_hyOffKey()) || '[]')); } catch (e) { HY._off = new Set(); } }
  return HY._off;
}
function hyOutRows() { const off = hyOutOff(); return off.size ? HY.rows.filter(r => !off.has(r.id)) : HY.rows; }
function _hyOffSave() { try { localStorage.setItem(_hyOffKey(), JSON.stringify([...hyOutOff()].filter(id => HY.rows.some(r => r.id === id)))); } catch (e) {} }
function hyScourOf(r) { return hydroScour(typeof hyDataForScour === 'function' ? hyDataForScour(r) : (r.data || {}), hyNormsOf(r)); }
function hyStatus(res) {
  if (!res) return '';
  if (res.blocking) return `<span title="${escAttr(res.warnings.join('\n'))}">⛔</span>`;
  if (res.warnings.length) return `<span title="${escAttr(res.warnings.join('\n'))}">⚠️</span>`;
  return '<span title="Расчёт выполнен">✅</span>';
}

// ── сводная таблица размыва (все водотоки) ──
function hyScourHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет водотоков.</div>';
  let n = 0, bad = 0;
  const body = hyOrdered().map(g => (g.route ? `<tr class="hy-grp"><td colspan="15">${esc(g.route)}</td></tr>` : '') + g.items.map(r => {
    const s = hyScourOf(r); if (s.blocking) bad++;
    const v = k => (s.ok ? hyF(s[k]) : '');
    return `<tr onclick="closeModal();HY._sumOpen=false;hyOpen(${jsq(r.id)},'scour')" class="${s.blocking ? 'hy-bad' : ''}">
      <td class="c">${++n}</td><td>${esc(r.name || '')}</td><td class="c">${esc(r.num || '')}</td><td>${esc(r.pk || '')}</td>
      <td class="r">${hyF((r.data || {}).Uv)}</td><td class="r">${hyF((r.data || {}).Zbed)}</td><td class="r">${v('h_izm')}</td><td class="r">${v('h_max_uch')}</td>
      <td class="r">${v('H1')}</td><td class="r">${hyF((r.data || {}).H5)}</td><td class="r">${v('Dg')}</td><td class="r">${s.ok ? hyF(s.delta) : ''}</td>
      <td class="r"><b>${v('Hr')}</b></td><td class="r"><b>${v('hr')}</b>${s.limited === 'min' ? '<sup title="Принят минимальный размыв">*</sup>' : ''}</td><td class="c">${hyStatus(s)}</td></tr>`;
  }).join('')).join('');
  const N = HY.norms.scour;
  return `<div class="hy-bar">
      <div class="vl-hint" style="margin:0;flex:1">Hразм = Ув − hмакс.уч − Dг − δг; Dг = ${hyF(N.A.value * N.kg.value, 2)}·(Н5% − Ув) (kг = ${N.kg.value}); δг = ${N.delta.value} м${N.minDh.enabled ? `; не меньше ${N.minDh.value} м (Книга 4)` : ''}. ВСН 163-83, СТО ГУ ГГИ 08.29-2009.</div>
      <button class="btn bs bsm" onclick="hyExportScour('xlsx')">📤 Excel</button>
      <button class="btn bs bsm" onclick="hyExportScour('docx')">📄 Word</button>
    </div>
    ${bad ? `<div class="hy-warn">Не хватает исходных данных: ${bad} — в выгрузке будут пустыми. Щелчок по строке — заполнить.</div>` : ''}
    <div class="hy-scroll"><table class="hy-tbl hy-tbl-i">
    <thead><tr><th>№ пп</th><th>Наименование водотока</th><th>№ створа</th><th>ПК</th><th>Отметка уровня воды в створе, мБС<br><i>Нств</i></th><th>Отметка дна мин. в створе, мБС<br><i>Низм</i></th><th>Макс. глубина в створе, м<br><i>hизм</i></th><th>Макс. глубина на участке, м<br><i>hмакс.уч</i></th>
      <th>Н₁ = Нств − hмакс.уч, мБС</th><th>Отметка уровня, мБС<br><i>Н5%</i></th><th>Dг = ${hyF(N.A.value * N.kg.value, 2).replace(/0+$/, '')}·(h5% − hизм)</th><th>Точность измерений, м</th><th>Нразм, мБС</th><th>hразм, м</th><th></th></tr></thead>
    <tbody>${body}</tbody></table></div>
    `;
}

let _hyPickFn = null;   // идёт выбор точки на карте (hydro-panel.js)
// ПК створа: ближайшая точка на линиях слоёв (трассах) — с учётом начального пикета слоя и _pk0 кусков
function hyPkAt(lat, lng) {
  let best = null;
  (layers || []).forEach(l => {
    let st = {}; try { st = (typeof kmlStyleOf === 'function' ? kmlStyleOf(l) : null) || {}; } catch (e) {}
    (typeof _kaFeatures === 'function' ? _kaFeatures(l) : []).forEach(f => {
      const g = f && f.geometry; if (!g) return;
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      lines.forEach(c => {
        if (!c || c.length < 2) return;
        const lat0 = lat * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540, px = lng * kx, py = lat * ky;
        let acc = 0;
        for (let k = 1; k < c.length; k++) {
          const ax = c[k - 1][0] * kx, ay = c[k - 1][1] * ky, bx = c[k][0] * kx, by = c[k][1] * ky, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, seg = Math.sqrt(L2);
          const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0, dist = Math.hypot(px - ax - t * dx, py - ay - t * dy);
          if (!best || dist < best.dist) best = { dist, s: (+st.pkStart || 0) + (+(f.properties || {})._pk0 || 0) + acc + t * seg, layer: l.name };
          acc += seg;
        }
      });
    });
  });
  return best;
}
// ── импорт: вставка из буфера / файл Excel; узнаёт столбцы (в т.ч. таблицу Приложения И) ──
const HY_COLS = [
  ['skip', '— не брать —'], ['route_name', 'Трасса'], ['name', 'Водоток'], ['num', '№ створа'], ['pk', 'ПК'], ['kind', 'Тип'],
  ['Uv', 'Ув (уровень воды), мБС'], ['Zbed', 'Отметка дна, мБС'], ['h_max_uch', 'hмакс.уч, м'], ['H5', 'Н5%, мБС'], ['Uv_date', 'Дата съёмки'],
];
function hyGuessCol(h) {
  h = String(h || '').toLowerCase().replace(/\s+/g, ' ');
  if (/^№\s*п\.?\s*п|^№ пп|^n ?пп/.test(h)) return 'skip';
  if (/^d|^δ|=|точност|разм/.test(h)) return 'skip';   // расчётные столбцы (Н₁ =, Dг =, Нразм…) — пересчитываются, не грузятся
  if (/трасс/.test(h)) return 'route_name';
  if (/наименов|водот|водн.*объект|^река/.test(h)) return 'name';
  if (/створ/.test(h) && !/уровн|дн|глуб/.test(h)) return 'num';
  if (/^пк|пикет/.test(h)) return 'pk';
  if (/^тип/.test(h)) return 'kind';
  if (/уровн.*вод|^ув\b|н\s*ств/.test(h)) return 'Uv';
  if (/отметк.*дн/.test(h)) return 'Zbed';
  if (/глубин.*участ|hмакс|h\s*макс/.test(h)) return 'h_max_uch';
  if (/^отметк.*уровн|^н\s*5|^h\s*5|уровн.*5\s*%/.test(h)) return 'H5';
  if (/дата/.test(h)) return 'Uv_date';
  return 'skip';
}
function hyImportOpen() {
  showModal('📥 Створы из Excel', `<div>
    <div class="vl-hint">Скопируйте таблицу в Excel или Word (вместе с заголовком) и вставьте сюда — или выберите файл .xlsx. Строка, где заполнена только первая ячейка («Трасса газопровода…»), становится группой-трассой. Значения загружаются с пометкой «📥 загружено».</div>
    <div style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="file" id="hy-imp-file" accept=".xlsx,.xls,.csv" onchange="hyImportFile(this)"><span style="flex:1"></span>
      <label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500"><input type="checkbox" id="hy-imp-replace"> заменить все створы объекта</label></div>
    <textarea id="hy-imp-txt" rows="5" placeholder="…или вставьте таблицу сюда (Ctrl+V)" oninput="hyImportParse()" style="width:100%;font-family:monospace;font-size:11px"></textarea>
    <div id="hy-imp-prev" style="margin-top:8px"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '📥 Загрузить', cls: 'bp', fn: () => hyImportGo() }]);
  hyWide(980);
}
async function hyImportFile(inp) {
  const f = inp.files && inp.files[0]; if (!f) return;
  try {
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }), ws = wb.Sheets[wb.SheetNames[0]];
    HY._imp = { aoa: XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }) };
    hyImportPrev();
  } catch (e) { toast('Не удалось прочитать файл: ' + e.message, 'err'); }
}
function hyImportParse() {
  const t = (document.getElementById('hy-imp-txt') || {}).value || '';
  HY._imp = { aoa: t.split(/\r?\n/).filter(s => s.trim() !== '').map(s => s.split('\t')) };
  hyImportPrev();
}
// заголовок — первая строка, где есть «водоток/наименование» или «ПК»; подзаголовки (Нств, Н5%…) дописываются к нему
function hyImportPrev() {
  const aoa = (HY._imp && HY._imp.aoa) || [], el = document.getElementById('hy-imp-prev'); if (!el) return;
  let hi = aoa.findIndex(r => r.some(c => /водот|наименов|^пк$|пикет|створ/i.test(String(c).trim())));
  if (hi < 0) hi = 0;
  const width = Math.max(0, ...aoa.map(r => r.length)), head = Array.from({ length: width }, (_, i) => String((aoa[hi] || [])[i] || '').trim());
  // подзаголовочные строки: без чисел, кроме № и пустых
  let di = hi + 1;
  while (di < aoa.length && !aoa[di].some(c => /^-?\d+([.,]\d+)?$/.test(String(c).trim())) && aoa[di].filter(c => String(c).trim()).length > 1) { aoa[di].forEach((c, i) => { if (String(c).trim()) head[i] = (head[i] + ' ' + String(c).trim()).trim(); }); di++; }
  const map = (HY._imp.map && HY._imp.map.length === width) ? HY._imp.map : head.map(hyGuessCol);
  // повторяющиеся сопоставления: Н5% — последний столбец с «отметка уровня», Ув — первый
  const seen = {}; map.forEach((m, i) => { if (m === 'skip') return; if (seen[m] != null && m !== 'H5') map[i] = 'skip'; else if (seen[m] != null && m === 'H5') map[seen[m]] = 'skip'; seen[m] = i; });
  Object.assign(HY._imp, { hi, di, head, map });
  const data = aoa.slice(di);
  el.innerHTML = !aoa.length ? '' : `<div class="hy-scroll" style="max-height:260px"><table class="hy-tbl"><thead><tr>${head.map((h, i) => `<th style="min-width:90px"><div style="font-weight:400;font-size:10px;color:var(--tx3);max-height:40px;overflow:hidden">${esc(h || '—')}</div>
      <select onchange="HY._imp.map[${i}]=this.value;hyImportPrev()" style="font-size:11px;width:100%">${HY_COLS.map(([k, l]) => `<option value="${k}" ${map[i] === k ? 'selected' : ''}>${l}</option>`).join('')}</select></th>`).join('')}</tr></thead>
    <tbody>${data.slice(0, 40).map(r => { const ne = r.filter(c => String(c).trim()); return ne.length === 1 && String(r[0] || r[1] || '').trim() && !/^-?\d/.test(String(ne[0]).trim()) ? `<tr class="hy-grp"><td colspan="${width}">${esc(ne[0])}</td></tr>` : `<tr>${head.map((_, i) => `<td class="${map[i] === 'skip' ? 'hy-skip' : ''}">${esc(r[i] ?? '')}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    <div class="vl-hint">Строк данных: ${data.filter(r => r.filter(c => String(c).trim()).length > 1).length}. Серым — столбцы, которые не загружаются.</div>`;
}
function hyImportRows() {
  const I = HY._imp; if (!I || !I.aoa) return [];
  const rows = []; let route = '';
  I.aoa.slice(I.di).forEach(r => {
    const ne = r.filter(c => String(c).trim());
    if (!ne.length) return;
    if (ne.length === 1 && !/^-?\d/.test(String(ne[0]).trim())) { if (!/примечан/i.test(ne[0])) route = String(ne[0]).trim(); return; }
    const o = { route_name: route, data: { src: {} } };
    I.map.forEach((m, i) => {
      if (m === 'skip') return; const v = String(r[i] ?? '').trim(); if (v === '') return;
      if (['route_name', 'name', 'num', 'pk', 'kind'].includes(m)) o[m] = m === 'kind' ? (HY_KINDS.find(k => v.toLowerCase().startsWith(k)) || v) : v;
      else if (m === 'Uv_date') o.data.Uv_date = v;
      else { const x = +v.replace(/\s/g, '').replace(',', '.'); if (Number.isFinite(x)) { o.data[m] = x; o.data.src[m] = 'import'; } }
    });
    if (!o.kind && o.name) { const k = HY_KINDS.find(k => o.name.toLowerCase().startsWith(k) || o.name.toLowerCase().startsWith(k.slice(0, 2) + '.')); o.kind = /^р\./i.test(o.name) ? 'река' : /^пр\./i.test(o.name) ? 'протока' : k || 'водоток'; }
    if (o.name || o.num || o.pk) rows.push(o);
  });
  return rows;
}
async function hyImportGo() {
  const rows = hyImportRows();
  if (!rows.length) { toast('Не нашёл строк со створами — проверьте сопоставление столбцов', 'err'); return; }
  const replace = !!(document.getElementById('hy-imp-replace') || {}).checked;
  if (replace && HY.rows.length && !await confirmDlg(`Заменить все ${HY.rows.length} створов объекта загруженными (${rows.length})?`)) return;
  const r = await fetch(`${API}/hydro/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site_id: HY.siteId, rows, replace, user_name: typeof un === 'function' ? un() : '' }) });
  if (!r.ok) return;
  const j = await r.json();
  closeModal(); await hyLoadRows(); hyRender(); toast(`📥 Загружено створов: ${j.added}`, 'ok');
}

// ── нормативы ──
function hyNormsOpen() {
  const N = HY.norms, adm = typeof isAdminClient === 'function' && isAdminClient(), dis = adm ? '' : 'disabled';
  const row = (id, l, o, full) => `<div class="fg"${full ? ' style="grid-column:1/-1"' : ''}><label title="${escAttr(o.source || '')}">${l}</label><input id="${id}" value="${escAttr(o.value)}" ${dis}></div>`;
  // блок: заголовок + состояние «проверено» справа; тумблер «проверено по методике» внизу
  const block = (icon, title, ok, body, swId, swText) => `<div class="hyn-b"><div class="hyn-h"><span>${icon} ${title}</span>
      <span class="hyn-st ${ok ? 'ok' : 'no'}">${ok ? '✓ проверено' : '⚠ не проверено'}</span></div>${body}
    ${swId ? `<label class="hy-switch"><input type="checkbox" id="${swId}" ${ok ? 'checked' : ''} ${dis} onchange="this.closest('.hyn-b').querySelector('.hyn-st').className='hyn-st '+(this.checked?'ok':'no');this.closest('.hyn-b').querySelector('.hyn-st').textContent=this.checked?'✓ проверено':'⚠ не проверено'"><span class="hy-sw"></span>${swText}</label>` : ''}</div>`;
  const qok = N.qmax.n.verified && N.qmax.mu.verified && N.qmax.kcv.verified;
  showModal('⚙ Нормативы гидрологических расчётов', `<div>
    <div class="vl-hint" style="margin-bottom:8px">Коэффициенты методик для всех водотоков. «Проверено» — значения сверены с текстом методики; пока не проверено, в расчётах и выгрузках стоит ⚠.${adm ? '' : ' <b>Менять может только администратор.</b>'}</div>
    ${block('⬇️', 'Размыв дна', true, `<div class="hy-grid3">${row('hn-kg', 'kг — высота гряд', N.scour.kg)}${row('hn-A', 'Множитель в Δг', N.scour.A)}${row('hn-delta', 'δг — точность глубин, м', N.scour.delta)}</div>
      <label class="hy-switch"><input type="checkbox" id="hn-min-on" ${N.scour.minDh.enabled ? 'checked' : ''} ${dis}><span class="hy-sw"></span>Не меньше минимального размыва <input id="hn-min" class="hyn-small" value="${escAttr(N.scour.minDh.value)}" ${dis}> м <span class="hyn-note">(Книга 4 Программы; по ВСН 163-83 не применяется)</span></label>`)}
    ${block('↔️', 'Смещение берега', N.bank.kTable.verified !== false, `<div class="hy-grid">${row('hn-per', 'Сроки прогноза, лет (через запятую)', { value: N.bank.periods.value.join(', '), source: N.bank.periods.source })}
      ${row('hn-k', 'k по углу разворота излучины α₀ — «угол:k» через пробел', { value: N.bank.kTable.points.map(p => p.join(':')).join(' '), source: N.bank.kTable.source }, true)}</div>`, 'hn-k-ok', 'Таблица k сверена с ВСН 163-83 / СТО (табл. 9.6)')}
    ${block('🌧', 'Максимальные расходы', qok, `<div class="hy-grid3">${row('hn-h0', 'h₀, мм', N.qmax.h0)}${row('hn-K0', 'K₀', N.qmax.K0)}${row('hn-Cv', 'Cv', N.qmax.Cv)}${row('hn-CsCv', 'Cs/Cv', N.qmax.CsCv)}${row('hn-n', 'n — редукция', N.qmax.n)}${row('hn-A1', 'A₁, км²', N.qmax.A1)}</div>
      <div class="hy-grid">${row('hn-mu', 'μ по обеспеченности — «1:0.98 2:0.98 …»', { value: Object.entries(N.qmax.mu.value).map(([p, v]) => p.replace('%', '') + ':' + v).join(' '), source: N.qmax.mu.source }, true)}
      ${row('hn-kcv', 'KCv по площади водосбора — «до площади:значение»', { value: N.qmax.kcv.value.map(([a, v]) => (a >= 1e11 ? '∞' : a) + ':' + v).join(' '), source: N.qmax.kcv.source }, true)}</div>`, 'hn-q-ok', 'n, A₁, μ и KCv сверены с методикой (' + HYDRO_QDOC + ')')}
    ${block('💧', 'Минимальный сток', N.qmin.ab.verified !== false, `<div class="hy-grid">${row('hn-qmin', `Q = a·A^b для ${HYDRO_QMIN_P.join(', ')} — «a:b» через пробел`, { value: HYDRO_QMIN_P.map(p => (N.qmin.ab.value[p] || []).join(':')).join(' '), source: N.qmin.ab.source }, true)}</div>`, 'hn-qmin-ok', 'Коэффициенты сверены с методикой')}
  </div>`, [{ label: adm ? 'Отмена' : 'Закрыть', cls: 'bs', fn: closeModal }, ...(adm ? [{ label: '↺ По умолчанию', cls: 'bs', fn: () => hyNormsSave({}) }, { label: '💾 Сохранить', cls: 'bp', fn: () => hyNormsSave() }] : [])]);
  hyWide(700);
}
// окно шире обычного (showModal сам сбрасывает ширину при следующем открытии)
function hyWide(w) { const m = document.getElementById('modal'); if (m) m.style.width = `min(${w}px, 95vw)`; }
async function hyNormsSave(over) {
  if (!over) {
    const g = id => String((document.getElementById(id) || {}).value || '').replace(',', '.').trim(), n = id => { const v = +g(id); return Number.isFinite(v) ? v : null; };
    const pts = g('hn-k').split(/\s+/).map(s => s.split(':').map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite)).sort((a, b) => a[0] - b[0]);
    over = { scour: { kg: { value: n('hn-kg') }, A: { value: n('hn-A') }, delta: { value: n('hn-delta') }, minDh: { value: n('hn-min'), enabled: !!document.getElementById('hn-min-on').checked } },
      bank: { periods: { value: g('hn-per').split(/[,;\s]+/).map(Number).filter(v => v > 0) }, kTable: { points: pts.length >= 2 ? pts : HY.norms.bank.kTable.points, verified: !!document.getElementById('hn-k-ok').checked } } };
    const qok = !!document.getElementById('hn-q-ok').checked, mu = {}, kcv = [], ab = {};
    g('hn-mu').split(/\s+/).forEach(t => { const [p, v] = t.split(':'); if (p && Number.isFinite(+v)) mu[p.replace('%', '') + '%'] = +v; });
    g('hn-kcv').split(/\s+/).forEach(t => { const [a, v] = t.split(':'); const A = a === '∞' ? 1e12 : +a; if (Number.isFinite(A) && Number.isFinite(+v)) kcv.push([A, +v]); });
    const abv = g('hn-qmin').split(/\s+/).map(t => t.split(':').map(Number)); HYDRO_QMIN_P.forEach((p, i) => { if (abv[i] && abv[i].length === 2 && abv[i].every(Number.isFinite)) ab[p] = abv[i]; });
    over.qmax = { h0: { value: n('hn-h0') }, K0: { value: n('hn-K0') }, Cv: { value: n('hn-Cv') }, CsCv: { value: n('hn-CsCv') }, n: { value: n('hn-n'), verified: qok }, A1: { value: n('hn-A1'), verified: qok },
      mu: { value: Object.keys(mu).length ? mu : HY.norms.qmax.mu.value, verified: qok }, kcv: { value: kcv.length ? kcv.sort((a, b) => a[0] - b[0]) : HY.norms.qmax.kcv.value, verified: qok } };
    over.qmin = { ab: { value: Object.keys(ab).length === HYDRO_QMIN_P.length ? ab : HY.norms.qmin.ab.value, verified: !!document.getElementById('hn-qmin-ok').checked } };
  }
  const r = await fetch(`${API}/hydro/norms`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(over) });
  if (!r.ok) return;
  HY.normsOver = over; HY.norms = hydroNorms(over); closeModal(); hyRender(); toast('Нормативы сохранены', 'ok');
}
