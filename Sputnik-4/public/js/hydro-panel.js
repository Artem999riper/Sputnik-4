// ═══════════════════════════════════════════════════════════
// hydro-panel.js — «💧 Гидрология» от карты: справа панель, слева карта.
// «＋ Добавить водоток» → щелчок на карте в месте створа (название и тип — из OSM, трасса и ПК —
// по ближайшей линии на карте) → карточка водотока по шагам:
//   📍 Место → 📐 Поперечник → 🌧 Расходы → 🌊 Уровни → ⬇️ Размыв → ↔️ Берега
// Результат шага сам уходит в следующий (расходы → уровни → уровень 5 % → размыв),
// если не введено вручную. Выгрузки — по содержанию, заголовки правятся под свой отчёт.
// ═══════════════════════════════════════════════════════════
const HY_STEPS = [
  ['place', '📍', 'Место'], ['section', '📐', 'Поперечник'], ['flow', '🌧', 'Расходы'],
  ['levels', '🌊', 'Уровни'], ['scour', '⬇️', 'Размыв'], ['bank', '↔️', 'Берега'],
];
// состояние шага: done ✓ · warn ! · todo ○ · skip —
function hyStepState(r, k) {
  const d = r.data || {};
  if (k === 'place') return r.name && r.lat != null ? 'done' : r.name || r.pk ? 'warn' : 'todo';
  if (k === 'section') return hySectionOf(d).length >= 3 ? 'done' : 'todo';
  if (k === 'flow') { const q = hyQForHyd(r); return q && q['5%'] != null ? 'done' : 'todo'; }
  if (k === 'levels') { const h = hyHydOf(r); return h && h.ok && h.levels['5%'] ? 'done' : h && h.ok ? 'warn' : 'todo'; }
  if (k === 'scour') { const s = hyScourOf(r); return s.ok ? (_hyScourWarns(s).length ? 'warn' : 'done') : 'todo'; }
  if (k === 'bank') { const b = d.bank; if (!b || !b.on) return 'skip'; const s = hydroBankShift(b, hyNormsOf(r)); return s.ok ? 'done' : 'todo'; }
  return 'todo';
}
const HY_ST_ICON = { done: '✓', warn: '!', todo: '', skip: '—' };
// замечания расчёта размыва, из-за которых шаг жёлтый: справочные («принята глубина в створе» — поле можно
// оставлять пустым, «непроверенные нормативы») не в счёт
const _hyScourWarns = s => (s.warnings || []).filter(w => !/непроверенные|принята глубина в створе/.test(w));
// подсказка у кнопки шага: почему он жёлтый / чего не хватает
function hyStepWhy(r, k, st) {
  if (st === 'done') return 'Готово';
  if (st === 'skip') return 'Не требуется';
  const d = r.data || {};
  if (k === 'place') return st === 'warn' ? 'Нет точки на карте — поставьте водоток на карту' : 'Не задано название и место';
  if (k === 'levels') return st === 'warn' ? 'Уровень 5 % не найден: расход 5 % больше, чем пропускает поперечник (продлите поперечник выше или проверьте уклон и n)' : 'Нужны участки с уклоном и шероховатостью';
  if (k === 'scour') { const s = hyScourOf(r), w = st === 'warn' ? _hyScourWarns(s) : (s.warnings || []).filter(x => /⛔/.test(x)); return (st === 'warn' ? 'Замечания: ' : 'Не хватает: ') + (w.map(x => x.replace(/^⛔\s*/, '')).join('; ') || '—'); }
  return st === 'todo' ? 'Не заполнено' : '';
}

// перерисовка не должна сбивать ввод: поле, в котором стоит курсор (или куда только что щёлкнули), находится
// заново по его обработчику/подсказке и получает фокус, курсор и уже набранный, ещё не сохранённый текст
function _hyFocusKey(el) {
  const sig = e => [e.tagName, e.getAttribute('onchange') || '', e.getAttribute('oninput') || '', e.getAttribute('placeholder') || '', e.getAttribute('title') || ''].join('|');
  const k = sig(el), all = [...document.querySelectorAll('#hydro-page input, #hydro-page select, #hydro-page textarea')].filter(e => sig(e) === k);
  return { k, i: all.indexOf(el), sig };
}
function hyRender() {
  const pg = document.getElementById('hydro-page'); if (!pg) return;
  const ae = document.activeElement, keep = ae && pg.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName) ? Object.assign(_hyFocusKey(ae), {
    val: ae.value, dirty: 'defaultValue' in ae && ae.value !== ae.defaultValue, ss: ae.selectionStart, se: ae.selectionEnd }) : null;
  _hyRenderInner(pg);
  if (keep) {
    const cand = [...pg.querySelectorAll('input, select, textarea')].filter(e => keep.sig(e) === keep.k), el = cand[keep.i] || cand[0];
    if (el) { if (keep.dirty) el.value = keep.val; el.focus({ preventScroll: true }); try { if (keep.ss != null && el.setSelectionRange) el.setSelectionRange(keep.ss, keep.se); } catch (e) {} }
  }
}
function _hyRenderInner(pg) {
  const body = pg.querySelector('.hyp-body'), scroll = body ? body.scrollTop : 0, sameCard = HY._lastCard === HY.card && HY._lastStep === HY.step;
  const list = (sites || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
  const r = HY.card ? HY.rows.find(x => x.id === HY.card) : null;
  if (HY.card && !r) HY.card = null;
  pg.innerHTML = `<div class="hyp">
    <div class="hyp-head"><div class="hy-title">💧 Гидрология</div>
      <select class="hy-site" onchange="hySetSite(this.value)" title="Объект">${list.length ? list.map(s => `<option value="${escAttr(s.id)}" ${s.id === HY.siteId ? 'selected' : ''}>${esc(s.name)}</option>`).join('') : '<option value="">— нет объектов —</option>'}</select>
      <span style="flex:1"></span>
      <button class="btn bs bsm" onclick="hyOutOpen()" title="Ведомости и листы для отчёта">📦 Выгрузки</button>
      <button class="btn bs bsm" onclick="hyNormsOpen()" title="Коэффициенты методик">⚙</button>
      <button class="btn bs bsm" onclick="switchView('map')" title="Закрыть «Гидрологию» (вернуться к карте)">✕</button></div>
    <div class="hyp-body">${!HY.siteId ? '<div class="empty" style="padding:30px">Сначала создайте объект на карте — водотоки привязываются к объекту.</div>' : r ? hyCardHtml(r) : hyListPanelHtml()}</div></div>`;
  const nb = pg.querySelector('.hyp-body'); if (nb && sameCard) nb.scrollTop = scroll;
  HY._lastCard = HY.card; HY._lastStep = HY.step;
  hyMarkers();
  if (HY._sumOpen) hySummaryRender();
}
function hyListPanelHtml() {
  const prog = r => HY_STEPS.map(([k, ic, t]) => { const s = hyStepState(r, k); return `<span class="hyp-dot ${s}" title="${t}: ${s === 'done' ? 'готово' : s === 'warn' ? 'есть замечания' : s === 'skip' ? 'не нужно' : 'не заполнено'}"></span>`; }).join('');
  const res = r => { const s = hyScourOf(r); return s.ok ? `<span class="hyp-res">размыв ${hyF(s.hr)} м</span>` : ''; };
  const items = hyOrdered().map(g => (g.route ? `<div class="hy-lg">${esc(g.route)}</div>` : '') + g.items.map(r => `<div class="hyp-it" onclick="hyOpen(${jsq(r.id)})" oncontextmenu="event.preventDefault();hyCtx(event,${jsq(r.id)})" title="Щелчок — карточка · ПКМ — действия">
      <div class="hyp-n">${esc(r.name || 'без названия')}${r.num ? ` <span class="hyp-m">створ ${esc(r.num)}</span>` : ''}</div>
      <div class="hyp-sub"><span class="hyp-stat" style="background:${HY_STATUS_COL[hyStatus(r)]}" title="${{ todo: 'не рассчитан', warn: 'рассчитан, есть замечания', ok: 'рассчитан, замечаний нет' }[hyStatus(r)]}"></span>${r.pk ? 'ПК ' + esc(r.pk) : ''}${r.lat == null ? ' <span title="Нет точки на карте">📍?</span>' : ''} ${res(r)}${(n => (n ? ` <span class="hyp-warn" title="Замечания проверки — в карточке">⚠ ${n}</span>` : ''))(hyChecks(r).length)}<span style="flex:1"></span>${prog(r)}</div></div>`).join('')).join('');
  return `<div style="display:flex;gap:6px"><button class="btn bp hyp-add" onclick="hyAddMode(true)" style="flex:1">＋ Добавить водоток</button><button class="btn bs hyp-add" onclick="hyFindOpen()" title="Найти все пересечения трассы с ручьями и ложбинами по рельефу ArcticDEM" style="flex:1">🔎 Найти на трассе</button></div>
    <div class="hyp-hint">Нажмите <b>«＋ Добавить водоток»</b> и щёлкните на карте место, где трасса пересекает реку или ручей. Название подставится из карты, трасса и пикет — по линии трассы. Дальше карточка проведёт по шагам: место → поперечник → расходы → уровни → размыв.</div>
    ${HY.rows.length ? `<div class="hyp-legend"><span><i style="background:${HY_STATUS_COL.todo}"></i>не рассчитан</span><span><i style="background:${HY_STATUS_COL.warn}"></i>есть замечания</span><span><i style="background:${HY_STATUS_COL.ok}"></i>готов</span></div>` + items : '<div class="empty" style="padding:20px 10px">Водотоков пока нет.</div>'}
    <div class="hyp-foot">
      <button class="btn bs bsm" onclick="hyImportOpen()" title="Список створов и исходные данные из Excel или таблицы прошлого отчёта">📥 Загрузить список из Excel</button>
      ${HY.rows.length ? '<button class="btn bs bsm" onclick="hySummaryOpen()" title="Все водотоки в таблицах">📋 Сводные таблицы</button>' : ''}
      <button class="btn bs bsm" onclick="hyNewNoMap()" title="Без точки на карте — например, если знаете только ПК">＋ Без карты</button></div>`;
}

// ПКМ по водотоку (точка на карте или строка списка)
function hyCtx(ev, id) {
  const r = HY.rows.find(x => x.id === id); if (!r || !ev) return;
  showCtx(ev.clientX, ev.clientY, [
    { i: '📂', l: 'Открыть карточку', f: () => hyOpen(id) },
    ...(r.lat != null ? [{ i: '🗺', l: 'Приблизить на карте', f: () => { try { map.setView([r.lat, r.lng], Math.max(map.getZoom(), 15)); } catch (e) {} } }] : []),
    { i: '📍', l: r.lat != null ? 'Переставить точку' : 'Указать точку на карте', f: () => { hyOpen(id, 'place'); setTimeout(hyMovePoint, 50); } },
    { i: '🕘', l: 'История правок', f: () => hyHistOpen(id) },
    { sep: true },
    { i: '🗑', l: 'Удалить водоток', cls: 'dan', f: () => hyDelete(id) },
  ]);
}

// ── карточка водотока ──
function hyOpen(id, step) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  if (HY._basinTarget && HY._basinTarget !== id) HY._basinTarget = null;   // «Водосбор точки» был открыт для другого водотока
  HY.card = id; HY.sel = id; HY.bsel = id;
  HY.step = step || HY_STEPS.find(([k]) => !['done', 'skip'].includes(hyStepState(r, k)))?.[0] || 'scour';
  if (HY.step !== 'flow' || HY.basinShow !== id) HY.basinShow = null;   // водосбор — только на шаге «Расходы» своего водотока
  if (document.querySelector('.nt.on')?.dataset.v !== 'hydro') switchView('hydro');
  hyRender();
  if (r.lat != null) try { map.panTo([r.lat, r.lng]); } catch (e) {}
}
function hyEdit(id) { if (id) hyOpen(id); else hyAddMode(true); }
function hyClose() { HY.card = null; HY.basinShow = null; hyRender(); }
function hyGo(k) { HY.step = k; if (k !== 'flow') HY.basinShow = null; hyRender(); const b = document.querySelector('#hydro-page .hyp-body'); if (b) b.scrollTop = 0; }
function hyCardHtml(r) {
  const i = HY_STEPS.findIndex(([k]) => k === HY.step), step = HY_STEPS[i] || HY_STEPS[0];
  const nav = HY_STEPS.map(([k, ic, t]) => { const s = hyStepState(r, k); return `<button class="hyp-step ${k === step[0] ? 'on' : ''} ${s}" onclick="hyGo('${k}')" title="${escAttr(t + ': ' + hyStepWhy(r, k, s))}"><span class="hyp-si">${HY_ST_ICON[s] || ic}</span>${t}</button>`; }).join('');
  const prev = HY_STEPS[i - 1], next = HY_STEPS[i + 1];
  const B = { place: hyStepPlace, section: hyStepSection, flow: hyStepFlow, levels: hyStepLevels, scour: hyStepScour, bank: hyStepBank }[step[0]];
  return `<div class="hyp-back"><a href="#" onclick="hyClose();return false">← Все водотоки</a></div>
    <div class="hyp-title">${esc(r.name || 'Водоток')}<a href="#" class="hyp-hist" onclick="hyHistOpen(${jsq(r.id)});return false" title="Кто и когда менял данные водотока; вернуть прежнее">🕘 История</a></div>
    <div class="hyp-sub2">${[r.num && 'створ ' + esc(r.num), r.pk && 'ПК ' + esc(r.pk), r.route_name && esc(r.route_name)].filter(Boolean).join(' · ') || '&nbsp;'}</div>
    ${hyChecksHtml(r)}
    <div class="hyp-steps">${nav}</div>
    <div class="hyp-stepbody">${B(r)}</div>
    <div class="hyp-nav">${prev ? `<button class="btn bs bsm" onclick="hyGo('${prev[0]}')">← ${prev[2]}</button>` : '<span></span>'}${next ? `<button class="btn bp bsm" onclick="hyGo('${next[0]}')">${next[2]} →</button>` : `<button class="btn bp bsm" onclick="hyClose()">Готово ✓</button>`}</div>`;
}
const hyHelp = t => `<div class="hyp-help">${t}</div>`;
const hyPkFmt = s => Math.floor(s / 100) + '+' + (s % 100).toFixed(2).padStart(5, '0');

// 📍 Место
function hyStepPlace(r) {
  const routes = [...new Set(HY.rows.map(x => x.route_name).filter(Boolean).concat((layers || []).filter(l => /LineString/.test(l.geojson || '')).map(l => l.name)))];
  return hyHelp('Что это за водоток и где трасса его пересекает. Название и тип подставлены из карты OSM, трасса и пикет — по ближайшей линии; проверьте.') + `
    <div class="hy-grid">
      <div class="fg" style="grid-column:1/-1"><label>Название</label><input value="${escAttr(r.name || '')}" placeholder="р. Пойлова-Яха" onchange="hyTopSet('name',this.value)"></div>
      <div class="fg"><label>Тип</label><select onchange="hyTopSet('kind',this.value)">${HY_KINDS.map(k => `<option ${r.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="fg"><label>№ створа <span class="hyp-m">для ведомостей</span></label><input value="${escAttr(r.num || '')}" onchange="hyTopSet('num',this.value)"></div>
      <div class="fg" style="grid-column:1/-1"><label>Трасса</label><input list="hy-routes" value="${escAttr(r.route_name || '')}" placeholder="Трасса газопровода…" onchange="hyTopSet('route_name',this.value)"><datalist id="hy-routes">${routes.map(x => `<option value="${escAttr(x)}">`).join('')}</datalist></div>
      <div class="fg"><label>Пикет (ПК)</label><div style="display:flex;gap:4px"><input value="${escAttr(r.pk || '')}" placeholder="333+29.23" onchange="hyTopSet('pk',this.value)" style="flex:1"><button class="btn bs bsm" onclick="hyPkAuto()" title="Пересчитать ПК по ближайшей линии трассы на карте">📡</button></div></div>
      <div class="fg"><label>Точка на карте</label><div style="display:flex;gap:4px;align-items:center"><span style="font-size:12px;flex:1">${r.lat != null ? `${(+r.lat).toFixed(5)}, ${(+r.lng).toFixed(5)}` : '<span style="color:#b45309">не задана</span>'}</span><button class="btn bs bsm" onclick="hyMovePoint()">📍 ${r.lat != null ? 'Переставить' : 'Указать'}</button></div></div>
    </div>
    <div class="fg"><label>Примечание</label><input value="${escAttr((r.data || {}).note || '')}" onchange="hyDataSet('note',this.value,null,true)"></div>
    <div style="margin-top:10px;text-align:right"><button class="btn bd bsm" onclick="hyDelete(${jsq(r.id)})">🗑 Удалить водоток</button></div>`;
}
// 📐 Поперечник
function hyStepSection(r) {
  const d = r.data || {}, src = d.src || {}, sec = hySectionOf(d);
  return hyHelp('Профиль поперёк русла через створ — по нему считаются уровни воды. <b>📂 Из KML</b>: выберите готовую линию поперечника из загруженного слоя — отметки возьмутся из высот линии (если она 3D) или по рельефу ArcticDEM. Можно провести линию на карте, загрузить файл (<b>📂 Импорт</b>: Excel, CSV, TXT…) или нарисовать и поправить точки на графике (<b>📈 Профиль</b>). Рельеф не видит дна под водой — если есть промеры глубин, добавьте их.') + `
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">
      <button class="btn bp bsm" onclick="hySectionFromKml()" title="Готовая линия поперечника из загруженного слоя KML (с высотами Z или по рельефу)">📂 Выбрать линию из KML</button>
      <button class="btn bs bsm" onclick="hySectionFromMap()">📡 Провести на карте</button>
      <button class="btn bs bsm" onclick="hySectionTable()" title="Поправить поперечник на графике: добавить, удалить, перетащить точки; или вставить таблицу">📈 Профиль</button>
      <button class="btn bs bsm" onclick="hySectionImport()" title="Загрузить поперечник из файла: Excel, CSV, TXT, KML/GPX/GeoJSON с высотами">📂 Импорт</button>
      <button class="btn bs bsm" onclick="hySoundings()">🌊 Промеры глубин${(d.soundings || []).length ? ` (${d.soundings.length})` : ''}</button></div>
    ${sec.length >= 3 ? `<div class="hyp-ok">✓ Поперечник: ${plRu(sec.length, 'точка', 'точки', 'точек')}, ${hyF(sec[sec.length - 1].x - sec[0].x, 0)} м · ${HY_SRC[src.section] || '✏️ вручную'}${d.section_note ? ` · ${esc(d.section_note)}` : ''}</div>
      <div class="hyp-chart hyp-zoomable" onclick="hyZoom('profile')" title="Щёлкните — увеличить; под курсором — отметка">${(() => { const h = hyHydOf(r); return hydroProfileChart(r, h && h.ok ? h : { section: sec, levels: {}, segments: [] }, { w: 640, h: 300, noScour: true }); })()}</div>
      <div class="hy-h3" style="margin:10px 0 4px;font-weight:700">💧 Урез — уровень воды в день съёмки</div>${hyUrezFields(r)}
      <div class="vl-hint">Урез нужен для размыва (шаг «Размыв» берёт его отсюда) и наносится на профиль.</div>` : '<div class="hyp-todo">Поперечника пока нет.</div>'}`;
}
// 💧 урез (уровень воды в день съёмки) — задаётся на шаге «Поперечник», «Размыв» берёт его оттуда
function hyUrezFields(r) {
  const d = r.data || {}, src = d.src || {};
  const tag = k => (src[k] === 'estimate' ? ' <span class="hy-src">📐 оценка по карте</span>' : src[k] === 'profile' ? ' <span class="hy-src">📈 по урезам на профиле</span>' : src[k] === 'guess' ? ' <span class="hy-src">≈ по рельефу</span>' : '');
  return `<div class="hy-grid">
      <div class="fg"><label>Уровень воды в створе, мБС${tag('Uv')}</label><div style="display:flex;gap:4px"><input value="${escAttr(d.Uv ?? '')}" inputmode="decimal" onchange="hyDataSet('Uv',this.value,'manual')" style="flex:1"><button class="btn bs bsm" onclick="hyUvFromProfile()" title="По профилю: щёлкните на поперечнике левый и правый урез воды">📈 По урезам</button></div>${(() => { if (hyN(d.Uv) != null || typeof hydroGuessUrez !== 'function') return ''; const sc = hySectionOf(d); if (sc.length < 4) return ''; const g = hydroGuessUrez(sc); return g ? `<div class="vl-hint" style="margin-top:3px">≈ урез по рельефу: <b>${hyF(g.Uv)} мБС</b> (${g.how === 'toe' ? 'по подошве берегов' : 'ровная полоса воды'} ${hyF(g.xl, 1)}–${hyF(g.xr, 1)} м по створу; на профиле — кружки «≈ урез») <a href="#" onclick="hyDataSet('Uv','${g.Uv.toFixed(2)}','guess');return false">принять</a> · <a href="#" onclick="hyUvFromProfile();return false">поправить на профиле</a></div>` : `<div class="vl-hint" style="margin-top:3px">Урез по рельефу не определился: на профиле нет ровной полосы воды и пологого дна между берегами — укажите урезы щелчками («📈 По урезам») или по снимку.</div>`; })()}
        <label title="Уровень в день съёмки и урезы (или «≈ урез по рельефу», если уровень не задан) — на профиле в карточке, на листе и в Word" style="display:flex;gap:6px;align-items:center;font-size:12.5px;margin:6px 0 0;text-transform:none;font-weight:500"><input type="checkbox" ${hydroUrezOnProfile(d) ? 'checked' : ''} onchange="hyDataSet('urezOnProfile', this.checked ? '' : '0')"> 📈 Урез на профиль</label></div>
      <div class="fg"><label>Дата съёмки</label><input type="date" value="${escAttr(d.Uv_date || '')}" onchange="hyDataSet('Uv_date',this.value,null,true)"></div>
    </div>`;
}
// небольшой рисунок поперечника: земля, уровень на день съёмки и расчётные уровни
function hySecSvg(r, sec) {
  const W = 460, H = 150, P = 6, d = r.data || {}, h = hyHydOf(r), lv = h && h.ok ? h.levels : {};
  const x0 = sec[0].x, x1 = sec[sec.length - 1].x, zs = sec.map(p => p.Z).concat(Object.values(lv).map(l => l.H)), z0 = Math.min(...zs), z1 = Math.max(...zs) + 0.2;
  const X = x => P + (x - x0) / (x1 - x0 || 1) * (W - 2 * P), Y = z => H - P - (z - z0) / (z1 - z0 || 1) * (H - 2 * P - 12);
  const ground = sec.map(p => `${X(p.x).toFixed(1)},${Y(p.Z).toFixed(1)}`).join(' ');
  const water = (z, c, t) => { if (z == null) return ''; return `<line x1="${P}" x2="${W - P}" y1="${Y(z)}" y2="${Y(z)}" stroke="${c}" stroke-width="1" stroke-dasharray="4 3"/><text x="${W - P}" y="${Y(z) - 2}" font-size="9" fill="${c}" text-anchor="end">${t} ${hyF(z)}</text>`; };
  const l5 = lv['5%'], l1 = lv['1%'];
  return `<svg class="hyp-svg" viewBox="0 0 ${W} ${H}"><polygon points="${P},${H - P} ${ground} ${W - P},${H - P}" fill="#e7dcc6"/><polyline points="${ground}" fill="none" stroke="#7a5c2e" stroke-width="1.4"/>
    ${(d.soundings || []).length && hyN(d.Uv) != null ? d.soundings.map(p => `<circle cx="${X(+p.x).toFixed(1)}" cy="${Y(hyN(d.Uv) - p.H).toFixed(1)}" r="2.6" fill="#0891b2"/>`).join('') : ''}${water(hyN(d.Uv), '#0891b2', 'Ув')}${water(l5 && l5.H, '#1d4ed8', 'H5%')}${water(l1 && l1.H, '#e3262b', 'H1%')}
    <text x="${P}" y="10" font-size="9" fill="#666">${hyF(z1 - 0.2)} м</text><text x="${P}" y="${H - P - 2}" font-size="9" fill="#666">${hyF(z0)} м</text></svg>`;
}
// 🌧 Расходы
function hyStepFlow(r) {
  const d = r.data || {}, q = d.qmax || {}, res = hyQmaxOf(r), manual = ['manual', 'import'].includes((d.src || {}).Q);
  const inp = (k, l, ph) => `<div class="fg"><label>${l}</label><input value="${escAttr(q[k] ?? '')}" placeholder="${ph}" onchange="hyQSetF(${jsq(r.id)},'${k}',this.value)"></div>`;
  return hyHelp('Расходы воды 1–10 % обеспеченности считаются по площади водосбора (' + HYDRO_QDOC + '). Площадь — <b>📍 по точке</b> створа или <b>〰 по линии створа</b> (все протоки), по рельефу ArcticDEM; или введите. Если расходы уже посчитаны в другой программе — введите их вручную.') + `
    <div class="fg"><label>Площадь водосбора, км²${(q.src || {}).A === 'sputnik' ? ' <span class="hy-src">📡 по рельефу</span>' : (q.src || {}).A === 'flowest' ? ' <span class="hy-src" title="Найдено поиском на трассе: площадь в полосе расчёта, обычно занижена — уточните «📍 По точке»">≈ оценка по линиям стока</span>' : ''}</label><div style="display:flex;gap:4px"><input value="${escAttr(q.A ?? '')}" onchange="hyQSetF(${jsq(r.id)},'A',this.value)" style="flex:1"><button class="btn bs bsm" onclick="hyBasin(${jsq(r.id)})" title="Водосбор и длина реки до точки: щелчок по карте в месте створа">📍 По точке</button><button class="btn bs bsm" onclick="hyBasinLine(${jsq(r.id)})" title="Водосбор через всю линию створа — все русла и протоки, которые она пересекает${d.section_line ? ' (линия поперечника)' : ''}">〰 По линии створа</button></div></div>
    ${hyBasinBlock(r)}
    ${(() => { const qs = q.src || {}, tg = k => (qs[k] === 'line' || qs[k] === 'sputnik' ? ' <span class="hy-src">〰 по линии реки</span>' : '');
      return `<div class="hy-grid"><div class="fg"><label title="От истока до расчётного створа — длина линии реки на карте (главное русло по рельефу, можно поправить: ✏️ Линия реки)">Длина реки до створа, км${tg('L')}</label><input value="${escAttr(q.L ?? '')}" placeholder="считается с водосбором" onchange="hyQSetF(${jsq(r.id)},'L',this.value)"></div>
        <div class="fg"><label title="От истока до устья — длина линии реки на карте: до створа + ниже створа до впадения в более крупный водоток (ищется по рельефу после расчёта водосбора)">Общая длина реки, км${tg('Ltot')}</label><input value="${escAttr(q.Ltot != null ? (q.Ltot_ge ? '≥ ' : '') + q.Ltot : '')}" placeholder="${HY._rtBusy === r.id ? 'ищу устье…' : 'считается с водосбором'}" onchange="hyQSetF(${jsq(r.id)},'Ltot',String(this.value).replace(/^\s*≥\s*/,''))">
          <div class="vl-hint" id="hy-ltot-st" style="margin-top:2px">${HY._rtBusy === r.id && HY._rtMsg ? HY._rtMsg : q.Ltot != null && q.Ltot_note ? esc(q.Ltot_note) : ''}</div></div></div>
      ${q.basin_main ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:-2px 0 6px"><button class="btn bs bsm" onclick="hyRiverEdit(${jsq(r.id)})" title="Поправить линию реки на карте: перетащить точки, удалить, продлить до устья — длины пересчитаются">✏️ Линия реки</button>${q.Ltot_ge && HY._rtBusy !== r.id ? `<button class="btn bs bsm" onclick="hyRiverDown(${jsq(r.id)})" title="Продолжить поиск устья по рельефу вниз по течению">🔎 Искать устье дальше</button>` : ''}</div>` : ''}`; })()}
    <details class="hyp-det"><summary>Поправки (озёра, болота, леса, KCv)</summary><div class="hy-grid3">${inp('KCv', 'KCv', res.ok ? String(res.KCv) : 'авто')}${inp('fo', 'Озёрность fо, %', '0')}${inp('fb', 'Заболоченность fб, %', '0')}${inp('fl', 'Лесистость fл, %', '0')}${inp('do', 'δо', '1')}${inp('db', 'δб', '1')}${inp('dl', 'δл', '1')}</div></details>
    ${manual ? `<div class="hyp-ok">✏️ Расходы введены вручную: <a href="#" onclick="hyQToHyd(${jsq(r.id)},true);return false">считать по площади</a></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${HY_P.map(p => `<label class="hy-q">Q${p}, м³/с<input value="${escAttr((d.Q || {})[p] ?? '')}" onchange="hyQSet('${p}',this.value)"></label>`).join('')}</div>`
    : res.ok ? `<table class="hy-tbl hyp-t"><tr>${HY_P.map(p => `<th>Q${p}</th>`).join('')}</tr><tr>${HY_P.map(p => `<td class="r"><b>${res.Q[p]}</b></td>`).join('')}</tr></table><div class="vl-hint">м³/с · идут в расчёт уровней. <a href="#" onclick="hyQToHyd(${jsq(r.id)},false);return false">Ввести вручную</a></div>`
    : `<div class="hyp-todo">Укажите площадь водосбора — или <a href="#" onclick="hyQToHyd(${jsq(r.id)},false);return false">введите готовые расходы</a>.</div>`}
    ${hyCoefBlock(r, ['qmax', 'qmin'])}`;
}
// результат водосбора по рельефу: цифры и сохранение
function hyBasinBlock(r) {
  const q = (r.data || {}).qmax || {}, st = q.basin_stats; if (!q.basin || !st) return '';
  return `<div class="hyp-basin"><div><b>🏞 Водосбор по рельефу: ${String(st.area_km2).replace('.', ',')} км²</b> <span class="hyn-note">(${(st.area_km2 * 100).toFixed(1).replace('.', ',')} га)</span></div>
    <div class="hyn-note">отметка в створе ${hyF(st.outlet_h)} м · наивысшая точка ${hyF(st.max_h)} м${st.shift_m > (st.res || 0) ? ` · створ притянут к руслу на ${Math.round(st.shift_m)} м` : ''} · сетка ${st.res} м${st.how === 'auto' ? ` · область определена автоматически (${st.km} × ${st.km} км)` : st.how === 'area' ? ' · заданная область' : ''}${st.at ? ' · ' + st.at.split('-').reverse().join('.') : ''}</div>
    ${st.how === 'line' ? `<div class="hyn-note">〰 через линию створа${st.channels > 1 ? ` — её пересекают потоков: ${st.channels} (русла, протоки, ложбины)` : ''}</div>` : ''}${q.L != null && q.basin_main ? `<div class="hyn-note">линия реки (синим на карте): до створа ${String(q.L).replace('.', ',')} км${q.Ltot != null ? `, общая ${q.Ltot_ge ? '≥ ' : ''}${String(q.Ltot).replace('.', ',')} км` : ''}</div>` : ''}
    ${st.slope_alt ? `<div class="hy-wl">Точка на склоне: в ${Math.round(st.slope_alt.dist_m)} м русло с водосбором ≈ ${hyF(st.slope_alt.area_km2, 2)} км² — оставлен водосбор точки. Нужна река — <a href="#" onclick="hyBasin(${jsq(r.id)});return false">пересчитайте</a>.</div>` : ''}
    ${st.edge ? '<div class="hy-wl">Водосбор упёрся в край области поиска — площадь может быть больше. Пересчитайте с бо́льшей областью.</div>' : ''}
    <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px"><button class="btn bs bxs" onclick="hyBasinShow(${jsq(r.id)})">👁 На карте</button><button class="btn bs bxs" onclick="hyBasinSaveLayer(${jsq(r.id)})">💾 Сохранить слоем</button><button class="btn bs bxs" onclick="hyBasinExport(${jsq(r.id)})">📤 KML / DXF…</button><button class="btn bs bxs" onclick="hyBasinDel(${jsq(r.id)})" title="Удалить посчитанный водосбор">🗑 Удалить</button></div></div>`;
}
// 🌊 Уровни
function hyStepLevels(r) {
  const d = r.data || {}, sec = hySectionOf(d), q = hyQForHyd(r);
  const need = [!sec.length && ['section', 'поперечник'], !(q && q['5%'] != null) && ['flow', 'расходы']].filter(Boolean);
  const segs = (d.segments && d.segments.length) ? d.segments : [{ name: '1', x0: '', x1: '', I: '', n: '' }], pk = x => (x === '' || x == null ? '' : hyPkFmt(+x));
  const h = hyHydOf(r);
  return hyHelp('По поперечнику, уклону и шероховатости русла строится кривая расходов (Маннинг), и по ней находятся уровни воды и скорости 1–10 %. Уклон: <b>🌊 Авто</b> — сам по линии стока у створа, <b>📡</b> — линия вдоль русла на карте, или введите число вручную. Линию уклона можно поправить на карте, перетаскивая точки.') +
    (need.length ? `<div class="hyp-todo">Сначала нужно: ${need.map(([k, t]) => `<a href="#" onclick="hyGo('${k}');return false">${t}</a>`).join(', ')}.</div>` : '') + `
    ${segs.map((g, i) => `<div class="hyp-seg"><div class="hyp-seg-h"><b>Участок ${i + 1}</b><input value="${escAttr(g.name && g.name !== String(i + 1) ? g.name : '')}" placeholder="название (русло, пойма…)" onchange="hySegSet(${i},'name',this.value)">${segs.length > 1 ? `<button class="btn bs bxs" onclick="hySegDel(${i})" title="Убрать участок">✕</button>` : ''}</div>
      <div class="hy-grid">
        <div class="fg"><label>От ПК</label><div style="display:flex;gap:4px"><input value="${escAttr(pk(g.x0))}" placeholder="${sec.length ? 'начало ' + pk(sec[0].x) : 'начало'}" onchange="hySegSet(${i},'x0',this.value)" style="flex:1;min-width:0"><button class="btn bs bsm" onclick="hySegPick(${i},'x0')" title="Выбрать на профиле: у курсора виден ПК">📈</button></div></div>
        <div class="fg"><label>До ПК</label><div style="display:flex;gap:4px"><input value="${escAttr(pk(g.x1))}" placeholder="${sec.length ? 'конец ' + pk(sec[sec.length - 1].x) : 'конец'}" onchange="hySegSet(${i},'x1',this.value)" style="flex:1;min-width:0"><button class="btn bs bsm" onclick="hySegPick(${i},'x1')" title="Выбрать на профиле: у курсора виден ПК">📈</button></div></div>
        <div class="fg"><label>Уклон водной поверхности, ‰${_hySlSrc(d, i, g)}</label><div style="display:flex;gap:4px"><input value="${escAttr(g.I ?? '')}" placeholder="например 1.5" onchange="hySegSet(${i},'I',this.value)" style="flex:1" title="Можно ввести вручную"><button class="btn bs bsm" onclick="hySlopeAuto(${i})" title="Автоматически: линия стока по рельефу у створа, отметки вдоль русла ± 150–600 м">🌊 Авто</button><button class="btn bs bsm" onclick="hySlopeFromMap(${i})" title="Провести линию вдоль русла на карте самому">📡</button></div></div>
        <div class="fg"><label>Шероховатость n</label><input value="${escAttr(g.n ?? '')}" placeholder="0.04" onchange="hySegSet(${i},'n',this.value)"></div></div></div>`).join('')}
    <div class="vl-hint"><a href="#" onclick="hySegAdd();return false">＋ ещё участок</a> — если пойма и русло разные (своя шероховатость). Пусто в «от/до» — весь поперечник. n: чистое русло 0,03–0,04, извилистое/заросшее 0,05–0,08, пойма с кустарником 0,1–0,2.</div>
    ${h && h.ok ? hyLevelsResult(r, h) : h && h.warnings.length ? `<div class="hy-wl">${h.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}`;
}
// подпись источника уклона участка
function _hySlSrc(d, i, g) {
  const v = ((d && d.src) || {})['I' + i]; if (g.I === '' || g.I == null) return '';
  const t = v === 'flowauto' ? '🌊 по линии стока' : v === 'sputnik' ? '📡 по линии на карте' : v === 'manual' ? '✏️ вручную' : '';
  return t ? ` <span class="hy-src"${g.slope_len ? ` title="линия ${g.slope_len} м, перепад ${hyF(g.slope_dz)} м"` : ''}>${t}</span>` : '';
}
function hyLevelsResult(r, h) {
  const lv = HY_P.filter(p => h.levels[p]);
  let sheet = null; try { sheet = hydroSheetBuild(r, h); } catch (e) {}
  return `${h.warnings.length ? `<div class="hy-wl">${h.warnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
    ${lv.length ? `<table class="hy-tbl hyp-t" style="margin-top:8px"><thead><tr><th>Обесп.</th><th>Q, м³/с</th><th>Уровень, мБС</th><th>Площадь, м²</th><th>Ширина, м</th><th>V, м/с</th></tr></thead><tbody>
      ${lv.map(p => { const l = h.levels[p]; return `<tr><td class="c">${p}</td><td class="r">${hyF(l.Q)}</td><td class="r"><b>${hyF(l.H)}</b></td><td class="r">${hyF(l.W)}</td><td class="r">${hyF(l.B)}</td><td class="r">${hyF(l.V)}</td></tr>`; }).join('')}</tbody></table>` : ''}
    <div class="hyp-chart hyp-zoomable" onclick="hyZoom('profile')" title="Щёлкните — увеличить; под курсором — отметка">${hydroProfileChart(r, h, { w: 640, h: 340 })}</div>
    <div class="hyp-chart hyp-zoomable" onclick="hyZoom('Q')" title="Щёлкните — увеличить">${hydroCurveChart(h, 'Q', { w: 640, h: 360 })}</div>
    <details class="hyp-det"><summary>Кривые площади и скорости</summary><div class="hyp-chart hyp-zoomable" onclick="hyZoom('W')">${hydroCurveChart(h, 'W', { w: 640, h: 360 })}</div><div class="hyp-chart hyp-zoomable" onclick="hyZoom('V')">${hydroCurveChart(h, 'V', { w: 640, h: 360 })}</div></details>
    <details class="hyp-det" ${HY._sheetOpen ? 'open' : ''} ontoggle="HY._sheetOpen=this.open"><summary>Лист гидравлического расчёта (как в отчёте)</summary>
      <div class="hy-sheet-sc">
        <label>Масштаб по горизонтали <select onchange="hySheetScale('h',this.value)"><option value="">авто${sheet ? ' (1:' + sheet.fitH + ')' : ''}</option>${HS_DEN_H.map(v => `<option value="${v}" ${+((r.data.sheet || {}).h) === v ? 'selected' : ''}>1:${v}</option>`).join('')}</select></label>
        <label>по вертикали <select onchange="hySheetScale('v',this.value)"><option value="">авто${sheet ? ' (1:' + sheet.fitV + ')' : ''}</option>${HS_DEN_V.map(v => `<option value="${v}" ${+((r.data.sheet || {}).v) === v ? 'selected' : ''}>1:${v}</option>`).join('')}</select></label></div>
      ${sheet && sheet.warn.length ? `<div class="hy-wl">${sheet.warn.map(w => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
      <div style="display:flex;gap:6px;margin:6px 0"><button class="btn bs bxs" onclick="hySheetOut('pdf')">🖨 PDF</button><button class="btn bs bxs" onclick="hySheetOut('png')">🖼 PNG</button><button class="btn bs bxs" onclick="hySheetOut('dxf')">📐 DXF</button></div>
      <div class="hy-sheet">${sheet ? hydroSheetSvg(sheet) : ''}</div></details>`;
}
// 🕘 история правок водотока: кто, когда, что; «вернуть как было до этой правки» — где сохранено состояние
async function hyHistOpen(id) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  const list = await fetch(`${API}/hydro/crossings/${encodeURIComponent(id)}/history`).then(x => (x.ok ? x.json() : [])).catch(() => []);
  const dt = s => { const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  showModal(`🕘 История — ${r.name || 'водоток'}`, `<div class="hyd">
    <div class="hyd-help">Каждая правка: когда, кто и что поменял. Состояние водотока запоминается перед правкой (не чаще раза в 10 минут и при смене человека) — к нему можно вернуться кнопкой «↩». Возврат тоже попадает в историю, его можно отменить так же.</div>
    ${list.length ? `<div class="hy-tblwrap" style="max-height:60vh;overflow:auto"><table class="hy-tbl" style="width:100%"><thead><tr><th>Когда</th><th>Кто</th><th>Что изменено</th><th></th></tr></thead><tbody>
      ${list.map(h => `<tr><td style="white-space:nowrap">${esc(dt(h.at))}</td><td>${esc(h.user || '—')}</td><td>${esc(h.changed)}</td><td>${h.has_snap ? `<button class="btn bs bxs" onclick="hyHistRestore(${jsq(id)},${h.id},${jsq(dt(h.at))})" title="Вернуть данные водотока к состоянию перед этой правкой">↩ как было до</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="empty" style="padding:16px">Правок пока не было.</div>'}</div>`,
    [{ label: 'Закрыть', cls: 'bs', fn: closeModal }]);
  hyWide(760);
}
async function hyHistRestore(id, hist, when) {
  if (!await confirmDlg(`Вернуть водоток к состоянию перед правкой ${when}?\nТекущее состояние сохранится в истории — можно будет вернуть.`, { okLabel: '↩ Вернуть', danger: false })) return;
  const resp = await fetch(`${API}/hydro/crossings/${encodeURIComponent(id)}/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hist }) });
  if (!resp.ok) { toast('Не удалось вернуть', 'err'); return; }
  closeModal(); await hyLoadRows(); hyRender(); toast(`↩ Водоток возвращён к состоянию перед ${when}`, 'ok');
}
// масштаб профиля на листе (пусто — авто, наибольший, при котором помещается)
function hySheetScale(k, v) {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return; const d = r.data = r.data || {};
  d.sheet = Object.assign({}, d.sheet); if (v) d.sheet[k] = +v; else delete d.sheet[k];
  HY._sheetOpen = true; hySaveData(r, `Масштаб профиля на листе: ${v ? '1:' + v : 'авто'} по ${k === 'h' ? 'горизонтали' : 'вертикали'}`);
}
// ⬇️ Размыв
function hyStepScour(r) {
  const d = r.data || {}, src = d.src || {}, h = hyHydOf(r), h5calc = h && h.ok && h.levels['5%'] ? h.levels['5%'].H : null, h5auto = !['manual', 'import'].includes(src.H5) && h5calc != null;
  const s = hyScourOf(r), Uv = hyN(d.Uv), Zb = hyN(d.Zbed), hizm = Uv != null && Zb != null ? Uv - Zb : null, sec = hySectionOf(d);
  const tag = k => (src[k] === 'estimate' ? ' <span class="hy-src">📐 оценка по карте</span>' : src[k] === 'section' ? ' <span class="hy-src">📐 из поперечника</span>' : '');
  return hyHelp('Наибольший размыв дна = уровень воды − наибольшая глубина − сезонный размыв гряд − погрешность глубин (ВСН 163-83). Уровень и глубины лучше брать из русловой съёмки; если её нет — их можно оценить по карте и поперечнику.') + `
    <div class="hy-grid">
      <div class="fg" style="grid-column:1/-1"><label>Уровень воды в створе (урез), мБС${tag('Uv')}</label>${Uv != null ? `<div class="hyp-ok" style="margin:0">💧 <b>${hyF(Uv)} мБС</b>${d.Uv_date ? ` на ${esc(String(d.Uv_date).split('-').reverse().join('.'))}` : ''} — с шага «Поперечник» · <a href="#" onclick="hyGo('section');return false">изменить</a></div>` : `<div class="hyp-todo" style="margin:0">Урез не задан — укажите его на профиле: <a href="#" onclick="hyGo('section');return false">шаг «Поперечник»</a></div>`}</div>
      <div class="fg"><label>Отметка дна в створе (самая низкая), мБС${tag('Zbed')}</label><div style="display:flex;gap:4px"><input value="${escAttr(d.Zbed ?? '')}" inputmode="decimal" onchange="hyDataSet('Zbed',this.value,'manual')" style="flex:1">${sec.length >= 3 ? `<button class="btn bs bsm" onclick="hyDataSet('Zbed','${Math.min(...sec.map(p => p.Z)).toFixed(2)}','section')" title="Самая низкая точка поперечника (с промерами)">📐</button>` : ''}</div></div>
      <div class="fg"><label>Глубина в створе, м</label><div class="hyp-calc">${hizm != null ? `<b>${hyF(hizm)}</b> = уровень − дно` : 'считается сама: уровень − дно'}</div></div>
      <div class="fg" style="grid-column:1/-1"><label>Наибольшая глубина на участке перехода, м</label><input value="${escAttr(d.h_max_uch ?? '')}" inputmode="decimal" placeholder="${hizm != null ? `пусто — берётся глубина в створе (${hyF(hizm)})` : 'пусто — берётся глубина в створе'}" onchange="hyDataSet('h_max_uch',this.value,'manual')">
        <div class="vl-hint">Это не то же, что глубина в створе: самое глубокое место реки на всём участке перехода (плёс чуть выше или ниже створа) по промерам. Река может быть глубже рядом — тогда размыв в створе прогнозируется до этой глубины. Не мерили — оставьте пустым.</div></div>
      <div class="fg" style="grid-column:1/-1"><label>Уровень воды 5 % обеспеченности, мБС</label>
        ${h5auto ? `<div class="hyp-ok" style="margin:0">🧮 ${hyF(h5calc)} — из шага «Уровни» · <a href="#" onclick="hyDataSet('H5','${h5calc}','manual');return false">ввести вручную</a></div>`
        : `<div style="display:flex;gap:6px;align-items:center"><input value="${escAttr(d.H5 ?? '')}" onchange="hyDataSet('H5',this.value,'manual')" style="flex:1">${h5calc != null ? `<a href="#" onclick="hyDataSet('H5','', 'calc');return false" title="Взять из шага «Уровни»">🧮 из уровней (${hyF(h5calc)})</a>` : `<a href="#" onclick="hyGo('levels');return false">посчитать на шаге «Уровни»</a>`}</div>`}</div></div>
    ${s.ok ? `<div class="hyp-big">Отметка наибольшего размыва: <b>${hyF(s.Hr)} мБС</b><br>Размыв дна в створе: <b>${hyF(s.hr)} м</b></div>
      <label style="display:flex;gap:6px;align-items:center;font-size:12.5px;margin:6px 0 2px;text-transform:none;font-weight:500"><input type="checkbox" ${hydroScourOnProfile(d) ? 'checked' : ''} onchange="hyDataSet('scourOnProfile', this.checked ? '' : '0')"> 📈 Наносить размыв на профиль (линия Нр и глубина размыва) — в карточке, на листе и в Word</label>
      ${sec.length >= 3 ? `<div class="hyp-chart hyp-zoomable" onclick="hyZoom('profile')" title="Щёлкните — увеличить">${hydroProfileChart(r, h && h.ok ? h : { section: sec, levels: {}, segments: [] }, { w: 640, h: 340 })}</div>` : ''}
      <div class="vl-hint">Н₁ = ${hyF(s.Uv)} − ${hyF(s.h_max_uch)} = ${hyF(s.H1)}; сезонный размыв гряд Dг = ${s.coef}·(${hyF(s.H5)} − ${hyF(s.Uv)}) = ${hyF(s.Dg)} м; погрешность ${s.delta} м${s.limited === 'min' ? `; принят минимальный размыв ${hyF(s.hr)} м` : ''}.${src.Uv === 'estimate' ? ' <b>Уровень воды оценён по карте — уточните по съёмке.</b>' : ''}</div>` : ''}
    ${s.warnings.filter(w => !/принята глубина в створе/.test(w)).length ? `<div class="hy-wl">${s.warnings.filter(w => !/принята глубина в створе/.test(w)).map(w => `<div>${esc(w.replace(/^⛔ /, '• '))}</div>`).join('')}</div>` : ''}
    ${hyCoefBlock(r, ['scour'])}`;
}
// 📡 оценка уровня воды по карте: урезы на обоих берегах → отметки поперечника в этих местах
// (или, если поперечник не с карты, — уровень, при котором ширина воды по поперечнику равна ширине на карте)
// 💧 уровень воды по урезам на профиле: щелчок у левой кромки воды, затем у правой — уровень = средняя отметка земли там
function hyUvFromProfile() {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  const sec = hySectionOf(r.data || {});
  if (sec.length < 3) { toast('Сначала задайте поперечник (шаг «Поперечник»)', 'err'); hyGo('section'); return; }
  // урезы сразу отмечены ориентировочно — по ровной полосе воды в рельефе (если она есть); щелчками — поправить
  const gu = typeof hydroGuessUrez === 'function' ? hydroGuessUrez(sec) : null;
  HY._uvSt = {}; HY._uvPick = gu && hyN((r.data || {}).Uv) == null ? [gu.xl, gu.xr] : [];
  showModal('💧 Уровень воды по урезам на профиле', `<div class="hyd">
    <div class="hy-snd-tip">🖱 Щёлкните на профиле <b>левый урез</b> (кромку воды у левого берега), затем <b>правый</b>. Уровень = средняя отметка земли в этих местах. Третий щелчок — начать заново.${gu ? `<br>📍 Урезы отмечены <b>ориентировочно по рельефу</b> (ровная полоса воды ${hyF(gu.Uv)} мБС, ширина ${hyF(gu.width, 1)} м) — проверьте по снимку и при необходимости поставьте заново.` : ''}</div>
    <div id="hy-uv-chart" class="hy-snd-chart"></div>
    <div id="hy-uv-res" class="hyp-ok" style="min-height:18px"></div>
    <div class="vl-hint">Урезы не видны на профиле? <a href="#" onclick="closeModal();hyEstimateUv();return false">Указать урезы по снимку на карте</a></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '💾 Применить', cls: 'bp', fn: () => {
      const u = _hyUvCalc(sec); if (!u) { toast('Щёлкните оба уреза', 'err'); return; }
      closeModal(); hyDataSet('Uv', u.Uv.toFixed(2), 'profile');
      toast(`💧 Уровень воды ${u.Uv.toFixed(2)} мБС (урезы ${hyF(u.z1)} и ${hyF(u.z2)}, ширина ${hyF(u.B, 1)} м)`, 'ok');
    } }]);
  hyWide(900); _hyUvChart(r, sec);
}
function _hyUvZ(sec, q) { if (q <= sec[0].x) return sec[0].Z; for (let i = 1; i < sec.length; i++) if (q <= sec[i].x) { const u = sec[i - 1], w = sec[i]; return u.Z + (w.Z - u.Z) * (q - u.x) / (w.x - u.x || 1); } return sec[sec.length - 1].Z; }
function _hyUvCalc(sec) {
  const p = (HY._uvPick || []).slice().sort((a, b) => a - b); if (p.length < 2) return null;
  const z1 = _hyUvZ(sec, p[0]), z2 = _hyUvZ(sec, p[1]);
  return { x1: p[0], x2: p[1], z1, z2, Uv: (z1 + z2) / 2, B: p[1] - p[0] };
}
function _hyUvChart(r, sec) {
  const Uv0 = hyN((r.data || {}).Uv), res = document.getElementById('hy-uv-res');
  const u = _hyUvCalc(sec);
  if (res) res.innerHTML = u ? `Уровень воды ≈ <b>${u.Uv.toFixed(2)} мБС</b> · урезы на отметках ${hyF(u.z1)} и ${hyF(u.z2)}${Math.abs(u.z1 - u.z2) > 0.3 ? ' <span style="color:#b45309">(разница больше 0,3 м — проверьте урезы)</span>' : ''} · ширина ${hyF(u.B, 1)} м`
    : (HY._uvPick.length ? 'Теперь щёлкните правый урез' : (Uv0 != null ? `Сейчас: ${hyF(Uv0)} мБС` : ''));
  hyIChart({ box: 'hy-uv-chart', st: HY._uvSt, start: Uv0 != null ? 'chan' : 'full', w: 900, h: 380,
    data: () => ({ key: 1, sec, Uv: u ? u.Uv : Uv0 }),
    chan: Uv0 != null ? full => { const wet = sec.filter(p => p.Z < Uv0).map(p => p.x); if (!wet.length) return full; const lo = Math.min(...wet), hi = Math.max(...wet), pad = Math.max(10, (hi - lo) * 0.8);
      const a = Math.max(full.a, lo - pad), b = Math.min(full.b, hi + pad), zs = sec.filter(p => p.x >= a && p.x <= b).map(p => p.Z).concat([Uv0]), zl = Math.min(...zs), zh = Math.max(...zs), pz = Math.max(0.3, (zh - zl) * 0.1); return { a, b, zlo: zl - pz, zhi: zh + pz }; } : null,
    draw: h => HY._uvPick.forEach((x, i) => { const z = _hyUvZ(sec, x);
      h.mk('line', { x1: h.X(x), x2: h.X(x), y1: h.pt, y2: h.H - h.pb, stroke: '#0891b2', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, h.g);
      h.mk('circle', { cx: h.X(x), cy: h.Y(z), r: 6, fill: '#0891b2', stroke: '#fff', 'stroke-width': 2 }, h.g);
      h.mk('text', { x: h.X(x), y: h.Y(z) - 12, 'font-size': 12, 'font-weight': 'bold', 'text-anchor': 'middle', fill: '#0e7490', stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' }, h.g).textContent = `${i ? 'урез 2' : 'урез 1'}: ${hyF(z)}`; }),
    hover: q => ({ x: q.x, z: _hyUvZ(sec, q.x), text: `${hyF(q.x, 1)} м · земля ${hyF(_hyUvZ(sec, q.x))} мБС` }),
    click: q => { if (HY._uvPick.length >= 2) HY._uvPick = []; HY._uvPick.push(+q.x.toFixed(2)); _hyUvChart(r, sec); } });
}
function hyEstimateUv() {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  const d = r.data || {}, sec = hySectionOf(d);
  if (sec.length < 3) { toast('Сначала задайте поперечник (шаг «Поперечник»)', 'err'); hyGo('section'); return; }
  hyDrawLine('💧 <b>Уровень воды:</b> щёлкните <b>кромку воды у левого берега</b>, затем <b>у правого</b> — в створе, по снимку. Уровень возьмётся из рельефа поперечника в этих местах.', ll => {
    if (!ll || ll.length < 2) return;
    let Uv = null, how = '';
    const line = d.section_line;
    if (line && line.length >= 2) {
      // проекция точек на линию поперечника → расстояние вдоль неё → отметка земли там
      const lat0 = line[0][0] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540, P = line.map(p => [p[1] * kx, p[0] * ky]);
      const along = q => { const px = q[1] * kx, py = q[0] * ky; let best = Infinity, ch = 0, acc = 0; for (let k = 1; k < P.length; k++) { const [ax, ay] = P[k - 1], [bx, by] = P[k], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, sg = Math.sqrt(L2), t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0, e = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2; if (e < best) { best = e; ch = acc + t * sg; } acc += sg; } return ch + sec[0].x; };
      const zAt = x => { for (let i = 1; i < sec.length; i++) if (x <= sec[i].x) { const a = sec[i - 1], b = sec[i]; return a.Z + (b.Z - a.Z) * (x - a.x) / (b.x - a.x || 1); } return sec[sec.length - 1].Z; };
      const z1 = zAt(along(ll[0])), z2 = zAt(along(ll[ll.length - 1]));
      Uv = (z1 + z2) / 2; how = `урезы на отметках ${hyF(z1)} и ${hyF(z2)}`;
    } else {
      const W = _hyDist(ll[0], ll[ll.length - 1]), seg = [{ x0: sec[0].x, x1: sec[sec.length - 1].x, n: 1, I: 1 }], zmin = Math.min(...sec.map(p => p.Z));
      let lo = zmin, hi = Math.min(sec[0].Z, sec[sec.length - 1].Z);
      for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (hydroManningAt(sec, seg, m).B < W) lo = m; else hi = m; }
      Uv = (lo + hi) / 2; how = `ширина воды на карте ${hyF(W, 1)} м`;
    }
    hyDataSet('Uv', Uv.toFixed(2), 'estimate');
    toast(`📡 Уровень воды ≈ ${Uv.toFixed(2)} мБС (${how}). Это оценка по рельефу (точность ±0,5–1 м) — уточните по съёмке`, 'ok');
  }, { min: 2, max: 2 });
}
// ↔️ Берега
function hyStepBank(r) {
  return hyHelp('Нужно, только если трасса пересекает излучину и при обследовании видны признаки плановых деформаций (подмыв берегов). Тогда считается, на сколько сместится берег за срок прогноза.') + hyBankMain(r, true) + ((r.data || {}).bank && r.data.bank.on ? hyCoefBlock(r, ['bank']) : '');
}

// ── сохранение ──
async function hyTopSet(k, v) {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  r[k] = String(v).trim();
  await fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [k]: r[k] }) });
  if (['name', 'num', 'pk', 'route_name'].includes(k)) { const t = document.querySelector('#hydro-page .hyp-title'), s = document.querySelector('#hydro-page .hyp-sub2'); if (t) t.textContent = r.name || 'Водоток'; if (s) s.innerHTML = [r.num && 'створ ' + esc(r.num), r.pk && 'ПК ' + esc(r.pk), r.route_name && esc(r.route_name)].filter(Boolean).join(' · ') || '&nbsp;'; hyMarkers(); }
}
// значение исходных данных: число или текст; src — источник (manual/calc/…); quiet — без перерисовки
function hyDataSet(k, v, src, quiet) {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  const d = r.data = r.data || {}, x = String(v ?? '').trim().replace(',', '.');
  if (x === '') delete d[k]; else d[k] = Number.isFinite(+x) && k !== 'note' && k !== 'Uv_date' ? +x : String(v).trim();
  if (src) (d.src = d.src || {})[k] = src;
  if (quiet) fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: d }) });
  else hySaveData(r);
}
async function hyDelete(id) {
  if (!await confirmDlg('Удалить водоток со всеми данными? (можно будет отменить)')) return;
  HY.card = null;
  await apiDelUndo(`/hydro/crossings/${encodeURIComponent(id)}`, 'Водоток удалён', async () => { await hyLoadRows(); hyRender(); });
  await hyLoadRows(); hyRender();
}
function hyPkAuto() {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  if (r.lat == null) { toast('Сначала поставьте точку на карте', 'err'); return; }
  const b = hyPkAt(r.lat, r.lng);
  if (!b || b.dist > 500) { toast(b ? `Ближайшая линия «${b.layer}» дальше 500 м` : 'На карте нет линий трасс', 'err'); return; }
  r.pk = hyPkFmt(b.s); if (!r.route_name) r.route_name = b.layer;
  fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pk: r.pk, route_name: r.route_name }) }).then(() => { hyRender(); toast(`📡 ПК ${r.pk} по линии «${b.layer}»`, 'ok'); });
}
async function hyNewNoMap() {
  if (!HY.siteId) return;
  const j = await fetch(`${API}/hydro/crossings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site_id: HY.siteId, name: '', kind: 'водоток', data: {} }) }).then(x => x.json()).catch(() => null);
  if (!j || !j.id) return;
  await hyLoadRows(); hyOpen(j.id, 'place');
}

// ── карта: точки водотоков, щелчок — новый водоток ──
function hyModeSet(on) {
  const was = document.body.classList.contains('hy-mode');
  document.body.classList.toggle('hy-mode', !!on);
  if (was !== !!on) setTimeout(() => { try { map.invalidateSize(); } catch (e) {} }, 280);
  if (typeof map === 'undefined' || !map) return;
  if (on) hyMarkers();
  else { HY._basinTarget = null; hyAddMode(false); try { if (HY.mapLayer) map.removeLayer(HY.mapLayer); } catch (e) {} HY.mapLayer = null; try { map.closePopup(); } catch (e) {} }
}
// кнопка нижней панели: войти в гидрологию / вернуться к карте
function hyToggle() { switchView(document.body.classList.contains('hy-mode') ? 'map' : 'hydro'); }
// «＋ Добавить водоток» → щелчок по карте в месте створа (только после кнопки, не любой щелчок)
let _hyAddFn = null;
function hyAddMode(on) {
  if (typeof map === 'undefined' || !map) return;
  if (_hyAddFn) { map.off('click', _hyAddFn); _hyAddFn = null; map.getContainer().style.cursor = ''; document.body.classList.remove('hy-adding'); }
  if (!on) return;
  if (!HY.siteId) { toast('Сначала выберите объект', 'err'); return; }
  if (!document.body.classList.contains('hy-mode')) switchView('hydro');
  map.getContainer().style.cursor = 'crosshair'; document.body.classList.add('hy-adding');
  _hyAddFn = e => { const ll = e.latlng; hyAddMode(false); hyCreateAt(+ll.lat.toFixed(7), +ll.lng.toFixed(7)); };
  setTimeout(() => { if (document.body.classList.contains('hy-adding')) map.on('click', _hyAddFn); }, 50);
  toast('📍 Щёлкните на карте место, где трасса пересекает водоток · Esc — отмена', 'ok');
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _hyAddFn) { hyAddMode(false); toast('Добавление отменено', 'ok'); } });
function hyMarkers() {
  if (typeof map === 'undefined' || !map || !document.body.classList.contains('hy-mode')) return;
  try { if (HY.mapLayer) map.removeLayer(HY.mapLayer); } catch (e) {}
  HY.mapLayer = L.layerGroup(HY.rows.filter(r => r.lat != null).map(r => {
    const on = r.id === HY.card, col = HY_STATUS_COL[hyStatus(r)];   // красный — не рассчитан, жёлтый — есть замечания, зелёный — готов
    return L.circleMarker([r.lat, r.lng], { radius: on ? 10 : 7, color: on ? '#111827' : '#fff', weight: on ? 3 : 2, fillColor: col, fillOpacity: 1, bubblingMouseEvents: false })
      .bindTooltip(`💧 ${esc(r.name || 'водоток')}`, { permanent: true, direction: 'right', className: 'mlbl', offset: [8, 0] })
      .on('mouseover', function () { if (HY._hoverPop) map.closePopup(HY._hoverPop); HY._hoverPop = L.popup({ closeButton: false, autoPan: false, className: 'hyp-pop', offset: [0, -8], maxWidth: 320 }).setLatLng(this.getLatLng()).setContent(hyHoverHtml(r)).openOn(map); })
      .on('mouseout', () => { if (HY._hoverPop) { map.closePopup(HY._hoverPop); HY._hoverPop = null; } })
      .on('click', e => { L.DomEvent.stop(e); if (HY._hoverPop) { map.closePopup(HY._hoverPop); HY._hoverPop = null; } hyOpen(r.id); })
      .on('contextmenu', e => { L.DomEvent.stop(e); if (e.originalEvent) e.originalEvent.preventDefault(); if (HY._hoverPop) { map.closePopup(HY._hoverPop); HY._hoverPop = null; } hyCtx(e.originalEvent, r.id); });
  })).addTo(map);
  // линии уклона — на шаге «Уровни» (точки можно двигать)
  const sr = HY.card && HY.step === 'levels' ? HY.rows.find(x => x.id === HY.card) : null, sl = sr && typeof hySlopeLayer === 'function' ? hySlopeLayer(sr) : null;
  if (sl) HY.mapLayer.addLayer(sl);
  // водосбор — на шаге «Расходы» (или после «👁 На карте»)
  const br = HY.card && (HY.step === 'flow' || HY.basinShow === HY.card) ? HY.rows.find(x => x.id === HY.card) : null, bl = br && typeof hyBasinLayer === 'function' ? hyBasinLayer(br) : null;
  if (bl) HY.mapLayer.addLayer(bl);
  // измеренная излучина — на шаге «Берега» открытой карточки
  const cr = HY.card && HY.step === 'bank' ? HY.rows.find(x => x.id === HY.card) : null, ov = cr && typeof hyBankOverlay === 'function' ? hyBankOverlay(cr) : null;
  if (ov) HY.mapLayer.addLayer(ov);
}
// карточка водотока при наведении: что сделано и что нет, главные результаты
function hyHoverHtml(r) {
  const d = r.data || {}, sec = hySectionOf(d), q = hyQForHyd(r), h = hyHydOf(r), s = hyScourOf(r), b = d.bank && d.bank.on ? hydroBankShift(d.bank, hyNormsOf(r)) : null;
  const row = (k, ic, t, val) => { const st = hyStepState(r, k); return `<div class="hpp-r ${st}"><span class="hpp-i">${st === 'done' ? '✓' : st === 'warn' ? '!' : st === 'skip' ? '—' : '○'}</span><span class="hpp-t">${ic} ${t}</span><span class="hpp-v">${val}</span></div>`; };
  const nd = '<span class="hpp-no">не заполнено</span>';
  return `<div class="hpp"><div class="hpp-h">💧 ${esc(r.name || 'Водоток без названия')}</div>
    <div class="hpp-s">${[r.num && 'створ ' + esc(r.num), r.pk && 'ПК ' + esc(r.pk), r.route_name && esc(r.route_name)].filter(Boolean).join(' · ') || '&nbsp;'}</div>
    ${row('place', '📍', 'Место', r.pk ? 'ПК ' + esc(r.pk) : nd)}
    ${row('section', '📐', 'Поперечник', sec.length >= 3 ? `${sec.length} точек, ${hyF(sec[sec.length - 1].x - sec[0].x, 0)} м` : nd)}
    ${row('flow', '🌧', 'Расходы', q && q['1%'] != null ? `Q1% = ${q['1%']} м³/с` : nd)}
    ${row('levels', '🌊', 'Уровни', h && h.ok && h.levels['5%'] ? `H5% = ${hyF(h.levels['5%'].H)} мБС` : nd)}
    ${row('scour', '⬇️', 'Размыв', s.ok ? `<b>${hyF(s.hr)} м</b> (до ${hyF(s.Hr)})` : nd)}
    ${row('bank', '↔️', 'Берега', b ? (b.ok ? `Lб = ${b.L.map(x => hyF(x.L, 1)).join(' / ')} м` : nd) : '<span class="hpp-no">не нужно</span>')}
    ${(c => (c.length ? `<div class="hpp-chk">⚠ ${c.slice(0, 3).map(x => esc(x.text)).join('<br>⚠ ')}${c.length > 3 ? `<br>…и ещё ${c.length - 3}` : ''}</div>` : ''))(hyChecks(r))}
    <div class="hpp-f">Щёлкните — открыть карточку</div></div>`;
}
// название и тип водотока — из OSM рядом с точкой (до 300 м); без сети — пусто
async function hyOsmWater(lat, lng) {
  const d = 0.003, bbox = { minLat: lat - d, maxLat: lat + d, minLng: lng - d / Math.cos(lat * Math.PI / 180), maxLng: lng + d / Math.cos(lat * Math.PI / 180) };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const gj = await fetch(`${API}/situation/osm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox }), signal: ctl.signal }).then(r => (r.ok ? r.json() : null));
    if (!gj || !gj.features) return null;
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    let best = null;
    gj.features.forEach(f => {
      const p = f.properties || {}, ww = p.waterway, water = p.natural === 'water' || p.water;
      if (!ww && !water) return;
      const walk = c => (typeof c[0] === 'number' ? [c] : c.flatMap(walk)), pts = walk(f.geometry.coordinates);
      let dist = Infinity; for (let i = 1; i < pts.length; i++) { const ax = pts[i - 1][0] * kx, ay = pts[i - 1][1] * ky, bx = pts[i][0] * kx, by = pts[i][1] * ky, px = lng * kx, py = lat * ky, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t2 = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0; dist = Math.min(dist, Math.hypot(px - ax - t2 * dx, py - ay - t2 * dy)); }
      const score = dist - (p.name ? 40 : 0) - (ww === 'river' ? 20 : 0);
      if (!best || score < best.score) best = { score, dist, name: p.name || '', kind: ww === 'river' ? 'река' : ww === 'stream' ? 'ручей' : ww === 'canal' || ww === 'ditch' || ww === 'drain' ? 'водоток' : water ? (p.water === 'river' ? 'река' : 'озеро') : 'водоток' };
    });
    return best && best.dist < 300 ? best : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
async function hyCreateAt(lat, lng) {
  try { map.closePopup(); } catch (e) {}
  toast('⏳ Водоток: название по карте, трасса и пикет…', 'ok');
  const w = await hyOsmWater(lat, lng), pk = hyPkAt(lat, lng);
  const nm = w ? (w.name ? (w.kind === 'река' && !/^р\.?\s/i.test(w.name) ? 'р. ' + w.name : w.kind === 'ручей' && !/руч/i.test(w.name) ? 'руч. ' + w.name : w.name) : w.kind) : '';
  const body = { site_id: HY.siteId, name: nm, kind: w ? w.kind : 'водоток', lat, lng, data: {} };
  if (pk && pk.dist < 500) { body.pk = hyPkFmt(pk.s); body.route_name = pk.layer; }
  const j = await fetch(`${API}/hydro/crossings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json()).catch(() => null);
  if (!j || !j.id) return;
  await hyLoadRows(); hyOpen(j.id, 'place');
  toast(nm ? `💧 ${nm}${body.pk ? ' · ПК ' + body.pk : ''} — проверьте и переходите к поперечнику` : '💧 Водоток добавлен — впишите название', 'ok');
}
let _hyMoveFn = null;
function hyMovePoint() {
  const r = HY.rows.find(x => x.id === HY.card); if (!r) return;
  map.getContainer().style.cursor = 'crosshair'; toast('📍 Щёлкните новое место створа · Esc — отмена', 'ok');
  _hyPickFn = _hyMoveFn = async ev => {
    map.off('click', _hyMoveFn); _hyPickFn = _hyMoveFn = null; map.getContainer().style.cursor = '';
    r.lat = +ev.latlng.lat.toFixed(7); r.lng = +ev.latlng.lng.toFixed(7);
    await fetch(`${API}/hydro/crossings/${encodeURIComponent(r.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: r.lat, lng: r.lng }) });
    hyRender(); toast('📍 Точка створа перенесена — ПК можно пересчитать (📡)', 'ok');
  };
  setTimeout(() => map.on('click', _hyMoveFn), 50);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _hyMoveFn) { map.off('click', _hyMoveFn); _hyPickFn = _hyMoveFn = null; map.getContainer().style.cursor = ''; toast('Отменено', 'ok'); } });

// ── сводные таблицы (все водотоки) ──
function hySummaryOpen(tab) { HY._sumOpen = true; HY._sumTab = tab || HY._sumTab || 'scour'; showModal('📋 Сводные таблицы', '<div id="hy-sum"></div>', [{ label: 'Закрыть', cls: 'bs', fn: () => { HY._sumOpen = false; closeModal(); } }]); hyWide(1300); hySummaryRender(); }
function hySummaryRender() {
  const el = document.getElementById('hy-sum'); if (!el) { HY._sumOpen = false; return; }
  const T = [['scour', 'Размыв дна'], ['qmax', 'Максимальные расходы'], ['qmin', 'Минимальный сток']];
  el.innerHTML = `<div class="hy-tabs" style="padding:0 0 0;background:none">${T.map(([k, l]) => `<button class="hy-tab${HY._sumTab === k ? ' on' : ''}" onclick="HY._sumTab='${k}';hySummaryRender()">${l}</button>`).join('')}</div>
    <div style="padding-top:10px">${HY._sumTab === 'qmax' ? hyQmaxHtml() : HY._sumTab === 'qmin' ? hyQminHtml() : hyScourHtml()}</div>`;
}

// ── выгрузки: по содержанию, заголовки правятся под свой отчёт ──
const HY_TITLE_DEF = {
  qmaxG: 'Расчётные максимальные расходы воды по пересекаемым водотокам', qmaxD: 'Расчётные максимальные расходы воды по пересекаемым ложбинам',
  sheets: 'Морфометрические профили и гидравлический расчёт', scour: 'Расчёт наибольшего размыва дна', qmin: 'Расчётные значения минимальных расходов воды',
  bank: 'Результаты расчёта максимального смещения берега', note: 'Примечание: Нумерация створов соответствует Приложению П',
};
function hyTitles() { let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_titles') || '{}'); } catch (e) {} return o; }
function hyTitle(k) { const v = hyTitles()[k]; return v != null && v !== '' ? v : HY_TITLE_DEF[k]; }
function hyTitleSet(k, v) { const o = hyTitles(); o[k] = String(v); try { localStorage.setItem('hydro_titles', JSON.stringify(o)); } catch (e) {} }
function hyOutOpen() { showModal('📦 Выгрузки для отчёта', `<div id="hy-out">${hyOutHtml()}</div>`, [{ label: 'Закрыть', cls: 'bs', fn: closeModal }]); hyWide(900); }
