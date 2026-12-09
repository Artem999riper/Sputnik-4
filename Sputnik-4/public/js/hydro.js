// ═══════════════════════════════════════════════════════════
// hydro.js — вкладка «💧 Гидрология»: створы пересечений водотоков по объекту и расчёты
// гидрологической главы ИГМИ (расчёт — hydro-calc.js, выгрузки — hydro-export.js).
// Каждая исходная величина помнит источник: ✏️ вручную · 📥 загружено · 📡 «Спутник» · 🧮 расчёт.
// Загруженное и введённое руками программа сама не перезаписывает.
// ═══════════════════════════════════════════════════════════
const HY = { siteId: null, rows: [], tab: 'list', normsOver: null, norms: null, mapLayer: null };
const HY_KINDS = ['водоток', 'река', 'протока', 'ручей', 'ложбина', 'озеро', 'овраг'];
const HY_SRC = { manual: '✏️ вручную', import: '📥 загружено', sputnik: '📡 Спутник', calc: '🧮 расчёт' };
const HY_TABS = [
  ['list', '📋 Створы'], ['scour', '⬇️ Размыв (Прил. И)'],
  ['hydraulics', '🌊 Гидравлика (Прил. Ж)'], ['bank', '↔️ Берега (табл. 5.23)'],
  ['qmax', '📈 Расходы (Прил. Г, Д)'], ['qmin', '📉 Мин. сток (Прил. К)'], ['out', '📦 Выгрузка'],
];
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
function hySetTab(t) { HY.tab = t; hyRender(); }
// порядок как в отчёте: по трассам (в порядке появления), внутри — по sort
function hyOrdered() {
  const routes = [];
  HY.rows.forEach(r => { const k = r.route_name || ''; if (!routes.includes(k)) routes.push(k); });
  return routes.map(k => ({ route: k, items: HY.rows.filter(r => (r.route_name || '') === k).sort((a, b) => (a.sort || 0) - (b.sort || 0)) }));
}
function hyScourOf(r) { return hydroScour(typeof hyDataForScour === 'function' ? hyDataForScour(r) : (r.data || {}), HY.norms); }
function hyStatus(res) {
  if (!res) return '';
  if (res.blocking) return `<span title="${escAttr(res.warnings.join('\n'))}">⛔</span>`;
  if (res.warnings.length) return `<span title="${escAttr(res.warnings.join('\n'))}">⚠️</span>`;
  return '<span title="Расчёт выполнен">✅</span>';
}

function hyRender() {
  const pg = document.getElementById('hydro-page'); if (!pg) return;
  const list = (sites || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
  pg.innerHTML = `<div class="hy-wrap">
    <div class="hy-head">
      <div class="hy-title">💧 Гидрология</div>
      <select class="hy-site" onchange="hySetSite(this.value)" title="Объект">${list.length ? list.map(s => `<option value="${escAttr(s.id)}" ${s.id === HY.siteId ? 'selected' : ''}>${esc(s.name)}</option>`).join('') : '<option value="">— нет объектов —</option>'}</select>
      <div style="flex:1"></div>
      <button class="btn bp bsm" onclick="hyEdit(null)" ${HY.siteId ? '' : 'disabled'}>＋ Створ</button>
      <button class="btn bs bsm" onclick="hyImportOpen()" ${HY.siteId ? '' : 'disabled'} title="Перечень створов и исходные данные из Excel или вставкой из буфера (можно прямо таблицу Приложения И)">📥 Из Excel</button>
      <button class="btn bs bsm" onclick="hyShowOnMap()" title="Створы с координатами — на карту">🗺 На карте</button>
      <button class="btn bs bsm" onclick="hyNormsOpen()" title="Коэффициенты и таблицы методик">⚙ Нормативы</button>
    </div>
    <div class="hy-tabs">${HY_TABS.map(([k, l, soon]) => `<button class="hy-tab${HY.tab === k ? ' on' : ''}" ${soon ? `disabled title="Будет на следующем этапе (${soon})"` : `onclick="hySetTab('${k}')"`}>${l}${soon ? ` <small>${soon}</small>` : ''}</button>`).join('')}</div>
    <div class="hy-body" id="hy-body"></div>
  </div>`;
  const b = document.getElementById('hy-body');
  if (!HY.siteId) { b.innerHTML = '<div class="empty">Сначала создайте объект на карте — створы привязываются к объекту.</div>'; return; }
  b.innerHTML = HY.tab === 'scour' ? hyScourHtml() : HY.tab === 'hydraulics' ? hyHydHtml() : HY.tab === 'bank' ? hyBankHtml() : HY.tab === 'qmax' ? hyQmaxHtml() : HY.tab === 'qmin' ? hyQminHtml() : HY.tab === 'out' ? hyOutHtml() : hyListHtml();
}

// ── перечень створов ──
function hyListHtml() {
  if (!HY.rows.length) return `<div class="empty" style="padding:40px">Створов пока нет.<br><br>
    <button class="btn bp bsm" onclick="hyEdit(null)">＋ Добавить створ</button> <button class="btn bs bsm" onclick="hyImportOpen()">📥 Загрузить из Excel</button>
    <div class="vl-hint" style="max-width:520px;margin:14px auto 0">Можно вставить прямо таблицу «Приложение И» из прошлого отчёта: программа узнает столбцы и строки-заголовки трасс.</div></div>`;
  let n = 0;
  const rows = hyOrdered().map(g => (g.route ? `<tr class="hy-grp"><td colspan="11">${esc(g.route)}</td></tr>` : '') + g.items.map(r => {
    const d = r.data || {}, res = hyScourOf(r);
    return `<tr onclick="hyEdit(${jsq(r.id)})">
      <td class="c">${++n}</td><td>${esc(r.name || '')}</td><td class="c">${esc(r.num || '')}</td><td>${esc(r.pk || '')}</td><td>${esc(r.kind || '')}</td>
      <td class="r">${hyF(d.Uv)}</td><td class="r">${hyF(d.Zbed)}</td><td class="r">${hyF(d.h_max_uch)}</td><td class="r">${hyF(d.H5)}</td>
      <td class="c">${r.lat != null ? '📍' : ''}</td><td class="c">${hyStatus(res)}</td></tr>`;
  }).join('')).join('');
  return `<div class="hy-scroll"><table class="hy-tbl">
    <thead><tr><th>№</th><th>Водоток</th><th>Створ</th><th>ПК</th><th>Тип</th><th>Ув, мБС</th><th>Дно, мБС</th><th>hмакс.уч, м</th><th>Н5%, мБС</th><th title="Координаты створа">📍</th><th>Расчёт</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div class="vl-hint" style="margin-top:8px">Щелчок по строке — карточка створа. Порядок и группы — как в ведомостях отчёта (по трассам).</div>`;
}

// ── Приложение И: таблица расчёта ──
function hyScourHtml() {
  if (!HY.rows.length) return '<div class="empty" style="padding:40px">Нет створов — добавьте их на вкладке «Створы».</div>';
  let n = 0, bad = 0;
  const body = hyOrdered().map(g => (g.route ? `<tr class="hy-grp"><td colspan="15">${esc(g.route)}</td></tr>` : '') + g.items.map(r => {
    const s = hyScourOf(r); if (s.blocking) bad++;
    const v = k => (s.ok ? hyF(s[k]) : '');
    return `<tr onclick="hyEdit(${jsq(r.id)})" class="${s.blocking ? 'hy-bad' : ''}">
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
    ${bad ? `<div class="hy-warn">⛔ Не хватает исходных данных у ${plObj(bad).replace('объект', 'створ')} — они в выгрузку попадут пустыми. Щелчок по строке — заполнить.</div>` : ''}
    <div class="hy-scroll"><table class="hy-tbl hy-tbl-i">
    <thead><tr><th>№ пп</th><th>Наименование водотока</th><th>№ створа</th><th>ПК</th><th>Отметка уровня воды в створе, мБС<br><i>Нств</i></th><th>Отметка дна мин. в створе, мБС<br><i>Низм</i></th><th>Макс. глубина в створе, м<br><i>hизм</i></th><th>Макс. глубина на участке, м<br><i>hмакс.уч</i></th>
      <th>Н₁ = Нств − hмакс.уч, мБС</th><th>Отметка уровня, мБС<br><i>Н5%</i></th><th>Dг = ${hyF(N.A.value * N.kg.value, 2).replace(/0+$/, '')}·(h5% − hизм)</th><th>Точность измерений, м</th><th>Нразм, мБС</th><th>hразм, м</th><th></th></tr></thead>
    <tbody>${body}</tbody></table></div>
    <div class="vl-hint" style="margin-top:6px">Примечание: Нумерация створов соответствует Приложению П</div>`;
}

// ── карточка створа ──
function hyEdit(id) {
  const r = id ? HY.rows.find(x => x.id === id) : null;
  if (id && !r) return;
  const d = JSON.parse(JSON.stringify((r && r.data) || {})), src = d.src || {};
  HY._edit = { id, d, lat: r ? r.lat : null, lng: r ? r.lng : null };
  const routes = [...new Set(HY.rows.map(x => x.route_name).filter(Boolean))];
  const fld = ([k, l, u, hint]) => `<div class="fg"><label title="${escAttr(hint)}">${l}, ${u}</label>
    <div style="display:flex;gap:4px"><input id="hy-f-${k}" type="text" inputmode="decimal" value="${escAttr(d[k] ?? '')}" oninput="hyCardCalc('${k}')" style="flex:1">
    <select id="hy-s-${k}" title="Источник значения" style="width:118px" onchange="hyCardCalc()">${Object.entries(HY_SRC).filter(([s]) => s !== 'sputnik' && (s !== 'calc' || k === 'H5')).map(([s, t]) => `<option value="${s}" ${(src[k] || 'manual') === s ? 'selected' : ''} ${s === 'calc' ? 'title="Уровень 5 % из гидравлического расчёта створа (подвкладка «Гидравлика»)"' : ''}>${t}</option>`).join('')}</select></div></div>`;
  showModal(id ? `💧 Створ ${r.num || ''} — ${r.name || ''}` : '💧 Новый створ', `<div>
    <div class="hy-grid">
      <div class="fg" style="grid-column:1/-1"><label>Трасса (группа в ведомостях)</label><input id="hy-route" list="hy-routes" value="${escAttr(r ? r.route_name || '' : routes[0] || '')}" placeholder="например: Трасса газопровода, метанолопровода (в одной траншее)"><datalist id="hy-routes">${routes.map(x => `<option value="${escAttr(x)}">`).join('')}</datalist></div>
      <div class="fg"><label>Водоток</label><input id="hy-name" value="${escAttr(r ? r.name || '' : '')}" placeholder="р.Пойлова-Яха"></div>
      <div class="fg"><label>№ створа (по Прил. П)</label><input id="hy-num" value="${escAttr(r ? r.num || '' : '')}"></div>
      <div class="fg"><label>Тип</label><select id="hy-kind">${HY_KINDS.map(k => `<option ${r && r.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="fg"><label>ПК</label><div style="display:flex;gap:4px"><input id="hy-pk" value="${escAttr(r ? r.pk || '' : '')}" placeholder="333+29.23" style="flex:1"><button class="btn bs bsm" onclick="hyPkFromRoute()" title="ПК по линии трассы на карте (по координатам створа)">📡</button></div></div>
      <div class="fg" style="grid-column:1/-1"><label>Координаты створа</label><div style="display:flex;gap:6px;align-items:center"><span id="hy-ll" style="font-size:12px;flex:1">${HY._edit.lat != null ? `${(+HY._edit.lat).toFixed(6)}, ${(+HY._edit.lng).toFixed(6)}` : '<span style="color:var(--tx3)">не заданы</span>'}</span>
        <button class="btn bs bsm" onclick="hyPickPoint()">📍 Указать на карте</button></div></div>
    </div>
    <div class="hy-sec">⬇️ Размыв дна (Приложение И)</div>
    <div class="hy-grid">${HY_SCOUR_F.map(fld).join('')}
      <div class="fg"><label>Дата съёмки (уровня)</label><input id="hy-f-Uv_date" type="date" value="${escAttr(d.Uv_date || '')}"></div></div>
    <div id="hy-calc" class="hy-calc"></div>
    <div class="fg"><label>Примечание</label><input id="hy-note" value="${escAttr(d.note || '')}"></div>
  </div>`, [
    ...(id ? [{ label: '🗑', cls: 'bd', fn: () => hyDelete(id) }] : []),
    { label: 'Отмена', cls: 'bs', fn: closeModal },
    { label: '💾 Сохранить', cls: 'bp', fn: () => hySave() }]);
  hyWide(700); hyCardCalc();
}
// значение поменяли руками — источник «вручную»
function hyCardCalc(changed) {
  if (changed) { const s = document.getElementById('hy-s-' + changed); if (s && s.value !== 'manual') s.value = 'manual'; }
  const d = {}; HY_SCOUR_F.forEach(([k]) => { d[k] = (document.getElementById('hy-f-' + k) || {}).value; });
  const sH5 = document.getElementById('hy-s-H5'), iH5 = document.getElementById('hy-f-H5');
  if (sH5 && iH5) {
    const r = HY._edit && HY._edit.id ? HY.rows.find(x => x.id === HY._edit.id) : null, h = r && typeof hyHydOf === 'function' ? hyHydOf(r) : null, v = h && h.ok && h.levels['5%'] ? h.levels['5%'].H : null;
    iH5.readOnly = sH5.value === 'calc';
    if (sH5.value === 'calc') { iH5.value = v != null ? v : ''; d.H5 = iH5.value; if (v == null && !HY._edit._h5warn) { HY._edit._h5warn = 1; toast('У створа нет гидравлического расчёта с Q5% — заполните «Гидравлику»', 'warn'); } }
  }
  const s = hydroScour(d, HY.norms), el = document.getElementById('hy-calc'); if (!el) return;
  el.innerHTML = s.ok
    ? `<div class="hy-res"><span>hизм = <b>${hyF(s.h_izm)}</b> м</span><span>Н₁ = <b>${hyF(s.H1)}</b></span><span>Dг = <b>${hyF(s.Dg)}</b> м</span><span>δг = ${s.delta}</span><span>Нразм = <b>${hyF(s.Hr)}</b> мБС</span><span>hразм = <b>${hyF(s.hr)}</b> м</span></div>`
    + (s.warnings.length ? `<div class="hy-wl">${s.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : '')
    : `<div class="hy-wl">${s.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>`;
}
async function hySave() {
  const e = HY._edit, d = e.d; d.src = d.src || {};
  const gv = id => (document.getElementById(id) || {}).value;
  HY_SCOUR_F.forEach(([k]) => { const v = String(gv('hy-f-' + k) || '').trim().replace(',', '.'); if (v === '') delete d[k]; else d[k] = Number.isFinite(+v) ? +v : v; d.src[k] = gv('hy-s-' + k) || 'manual'; });
  d.Uv_date = gv('hy-f-Uv_date') || ''; d.note = String(gv('hy-note') || '').trim();
  const body = { site_id: HY.siteId, route_name: String(gv('hy-route') || '').trim(), name: String(gv('hy-name') || '').trim(), num: String(gv('hy-num') || '').trim(),
    kind: gv('hy-kind'), pk: String(gv('hy-pk') || '').trim(), lat: e.lat, lng: e.lng, data: d, user_name: typeof un === 'function' ? un() : '' };
  if (!body.name && !body.num && !body.pk) { toast('Укажите хотя бы водоток, № створа или ПК', 'err'); return; }
  const r = await fetch(e.id ? `${API}/hydro/crossings/${encodeURIComponent(e.id)}` : `${API}/hydro/crossings`, { method: e.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) return;
  closeModal(); await hyLoadRows(); hyRender(); toast(e.id ? 'Створ сохранён' : 'Створ добавлен', 'ok');
}
async function hyDelete(id) {
  closeModal();
  await apiDelUndo(`/hydro/crossings/${encodeURIComponent(id)}`, 'Створ удалён', async () => { await hyLoadRows(); hyRender(); });
  await hyLoadRows(); hyRender();
}

// ── точка на карте и ПК по трассе ──
let _hyPickFn = null;
function hyPickPoint() {
  const keep = HY._edit;
  // запоминаем введённое в карточке — после выбора точки она откроется снова
  const gv = id => (document.getElementById(id) || {}).value;
  keep.form = {}; ['hy-route', 'hy-name', 'hy-num', 'hy-kind', 'hy-pk', 'hy-note', 'hy-f-Uv_date'].concat(HY_SCOUR_F.flatMap(([k]) => ['hy-f-' + k, 'hy-s-' + k])).forEach(i => { keep.form[i] = gv(i); });
  closeModal(); switchView('map');
  setTimeout(() => {
    map.getContainer().style.cursor = 'crosshair';
    toast('📍 Щёлкните створ на карте · Esc — отмена', 'ok');
    _hyPickFn = ev => { map.off('click', _hyPickFn); _hyPickFn = null; map.getContainer().style.cursor = ''; keep.lat = +ev.latlng.lat.toFixed(7); keep.lng = +ev.latlng.lng.toFixed(7); hyReopen(); };
    map.on('click', _hyPickFn);
  }, 150);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _hyPickFn) { map.off('click', _hyPickFn); _hyPickFn = null; map.getContainer().style.cursor = ''; toast('Выбор точки отменён', 'ok'); hyReopen(); } });
function hyReopen() {
  const keep = HY._edit; switchView('hydro');
  setTimeout(() => {
    hyEdit(keep.id); const e = HY._edit; e.lat = keep.lat; e.lng = keep.lng; e.d = keep.d;
    Object.entries(keep.form || {}).forEach(([i, v]) => { const el = document.getElementById(i); if (el && v != null) el.value = v; });
    const ll = document.getElementById('hy-ll'); if (ll && e.lat != null) ll.textContent = `${e.lat.toFixed(6)}, ${e.lng.toFixed(6)}`;
    hyCardCalc();
  }, 200);
}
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
function hyPkFromRoute() {
  const e = HY._edit;
  if (e.lat == null) { toast('Сначала укажите створ на карте (📍)', 'err'); return; }
  const b = hyPkAt(e.lat, e.lng);
  if (!b || b.dist > 500) { toast(b ? `Ближайшая линия «${b.layer}» дальше 500 м — ПК не подставлен` : 'На карте нет линий трасс', 'err'); return; }
  const pk = Math.floor(b.s / 100) + '+' + (b.s % 100).toFixed(2).padStart(5, '0');   // как в отчёте: 333+29.23
  const el = document.getElementById('hy-pk'); if (el) el.value = pk;
  toast(`📡 ПК по линии «${b.layer}» (${Math.round(b.dist)} м от линии)`, 'ok');
}
function hyShowOnMap() {
  const pts = HY.rows.filter(r => r.lat != null && r.lng != null);
  if (!pts.length) { toast('У створов нет координат — укажите их в карточке (📍)', 'err'); return; }
  switchView('map');
  setTimeout(() => {
    try { if (HY.mapLayer) map.removeLayer(HY.mapLayer); } catch (e) {}
    HY.mapLayer = L.layerGroup(pts.map(r => L.circleMarker([r.lat, r.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#0891b2', fillOpacity: 1 })
      .bindTooltip(`💧 ${esc(r.num ? 'створ ' + r.num + ' — ' : '')}${esc(r.name || '')}${r.pk ? ' · ПК ' + esc(r.pk) : ''}`, { permanent: true, direction: 'right', className: 'mlbl' })
      .on('click', () => { switchView('hydro'); setTimeout(() => hyEdit(r.id), 200); }))).addTo(map);
    map.fitBounds(L.latLngBounds(pts.map(r => [r.lat, r.lng])).pad(0.3), { maxZoom: 15 });
    toast('💧 Створы на карте · щелчок по точке — карточка', 'ok');
  }, 150);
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
  const row = (id, l, o, hint) => `<div class="fg"><label title="${escAttr(o.source || '')}">${l}${o.verified === false ? ' <span style="color:#b45309" title="Не сверено с оригиналом">⚠ не проверено</span>' : ''}</label><input id="${id}" value="${escAttr(o.value)}" ${dis}>${hint ? `<div class="vl-hint">${hint}</div>` : ''}</div>`;
  showModal('⚙ Нормативы гидрологических расчётов', `<div>
    ${adm ? '' : '<div class="hy-warn">Менять нормативы может только администратор.</div>'}
    <div class="hy-sec">⬇️ Размыв дна (Приложение И)</div>
    <div class="hy-grid">${row('hn-kg', 'kг — коэффициент высоты гряд', N.scour.kg)}${row('hn-A', 'Множитель в Δг', N.scour.A)}${row('hn-delta', 'δг — точность измерений, м', N.scour.delta)}
      <div class="fg"><label>Минимальный размыв (Книга 4)</label><div style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="hn-min-on" ${N.scour.minDh.enabled ? 'checked' : ''} ${dis}><input id="hn-min" value="${escAttr(N.scour.minDh.value)}" style="width:70px" ${dis}> м</div><div class="vl-hint">В отчёте по ВСН 163-83 не применяется</div></div></div>
    <div class="hy-sec">↔️ Смещение берега (табл. 5.23)</div>
    <div class="hy-grid">${row('hn-per', 'Сроки прогноза, лет (через запятую)', { value: N.bank.periods.value.join(', '), source: N.bank.periods.source })}
      <div class="fg" style="grid-column:1/-1"><label>k по углу α₀ (угол:k через пробел) ${N.bank.kTable.verified === false ? '<span style="color:#b45309">⚠ не проверено — сверить с ВСН 163-83 / СТО табл. 9.6</span>' : ''}</label>
        <input id="hn-k" value="${escAttr(N.bank.kTable.points.map(p => p.join(':')).join(' '))}" ${dis}>
        <label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500;margin-top:4px"><input type="checkbox" id="hn-k-ok" ${N.bank.kTable.verified ? 'checked' : ''} ${dis}> сверено с оригиналом</label></div></div>
    <div class="hy-sec">📈 Максимальные расходы (Приложения Г, Д)</div>
    <div class="hy-grid">${row('hn-h0', 'h₀, мм', N.qmax.h0)}${row('hn-K0', 'K₀', N.qmax.K0)}${row('hn-Cv', 'Cv', N.qmax.Cv)}${row('hn-CsCv', 'Cs/Cv', N.qmax.CsCv)}${row('hn-n', 'n — показатель редукции', N.qmax.n)}${row('hn-A1', 'A₁, км²', N.qmax.A1)}
      ${row('hn-mu', 'μ по обеспеченности (1%:… через пробел)', { value: Object.entries(N.qmax.mu.value).map(([p, v]) => p.replace('%', '') + ':' + v).join(' '), verified: N.qmax.mu.verified, source: N.qmax.mu.source })}
      ${row('hn-kcv', 'KCv: «до площади:значение» через пробел', { value: N.qmax.kcv.value.map(([a, v]) => (a >= 1e11 ? '∞' : a) + ':' + v).join(' '), verified: N.qmax.kcv.verified, source: N.qmax.kcv.source })}
      <div class="fg" style="grid-column:1/-1"><label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500"><input type="checkbox" id="hn-q-ok" ${N.qmax.n.verified && N.qmax.mu.verified && N.qmax.kcv.verified ? 'checked' : ''} ${dis}> параметры сверены с методикой</label></div></div>
    <div class="hy-sec">📉 Минимальный сток (Приложение К): Q = a·A^b</div>
    <div class="fg"><label>${HYDRO_QMIN_P.join(', ')} — «a:b» через пробел ${N.qmin.ab.verified === false ? '<span style="color:#b45309">⚠ не проверено</span>' : ''}</label><input id="hn-qmin" value="${escAttr(HYDRO_QMIN_P.map(p => (N.qmin.ab.value[p] || []).join(':')).join(' '))}" ${dis}>
      <label style="display:flex;gap:5px;align-items:center;text-transform:none;font-weight:500;margin-top:4px"><input type="checkbox" id="hn-qmin-ok" ${N.qmin.ab.verified ? 'checked' : ''} ${dis}> сверено с методикой</label></div>
  </div>`, [{ label: adm ? 'Отмена' : 'Закрыть', cls: 'bs', fn: closeModal }, ...(adm ? [{ label: '↺ По умолчанию', cls: 'bs', fn: () => hyNormsSave({}) }, { label: '💾 Сохранить', cls: 'bp', fn: () => hyNormsSave() }] : [])]);
  hyWide(640);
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
