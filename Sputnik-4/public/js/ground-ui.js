// ═══════════════════════════════════════════════════════════
// ground-ui.js — «🌲 Лес и постройки» в мастере выгрузки рельефа (шаг «Параметры»).
// ArcticDEM — модель ПОВЕРХНОСТИ (в лесу — кроны, в застройке — крыши). Сервер (ground_filter.py)
// чистит поверхность до земли там, где лес и постройки:
//   • OSM (лес, кустарник, здания) и «щётка» на самом рельефе;
//   • лес, найденный по снимку С РЕЛЬЕФОМ (sat-classify.js + /api/dem/grid) — там, где OSM пуст:
//     такие контуры «уверенные» — внутри срезается весь полог, земля достраивается по краям и просветам;
//   • лес / кустарник / здания из слоя «Ситуация» (с вашими правками);
//   • области «чистить / не чистить», обведённые вручную (общие для всех).
// Отметки, горизонтали, поперечники, водосборы и затопление тоже берут очищенную поверхность
// (включатель для всех — у администратора).
// ═══════════════════════════════════════════════════════════
const GR = { on: true, areas: { type: 'FeatureCollection', features: [] }, lay: null, mask: null, busy: false, loaded: false, sat: {} };
if (typeof DW !== 'undefined' && DW.groundSat == null) DW.groundSat = true;
async function groundLoad() {
  try { const j = await fetch(`${API}/dem/ground`).then(r => r.json()); if (j && !j.unavailable) { GR.on = j.on !== false; GR.areas = j.areas || GR.areas; } GR.loaded = true; } catch (e) {}
  return GR;
}
function groundStatHtml(st, short) {
  if (!st) return '';
  const n = (v, d = 1) => (v == null ? '—' : (+v).toLocaleString('ru-RU', { maximumFractionDigits: d }));
  // лес по снимку найден, но в рельефе крон нет — не «не найдено», а «не срезано»
  if (!(st.pct > 0) && st.conf) return `🌲 Лес по подложке найден: <b>${st.conf}</b> контуров${st.conf_ha ? ` (${n(st.conf_ha, 1)} га)` : ''}, но в рельефе ArcticDEM крон нет (лес выше земли рядом ${st.conf_step != null ? `на ${n(st.conf_step, 2)} м` : 'меньше'}, порог ${n(st.canopy_min != null ? st.canopy_min : 2.5)} м) — высоты оставлены как есть; чтобы срезать, уменьшите порог${st.sat_src ? ` <span style="color:var(--tx3)">(${esc(st.sat_src)})</span>` : ''}`;
  const src = [st.osm ? `OSM ${st.osm}` : '', st.conf ? `по снимку ${st.conf}` : '', st.sit ? `из ситуации ${st.sit}` : ''].filter(Boolean).join(', ');
  if (!(st.pct > 0)) return `🌲 Лес и постройки: ${short ? 'не найдены' : 'в области не найдены — поверхность не менялась'}${st.osm_note ? ` <span style="color:var(--tx3)">(${esc(st.osm_note)})</span>` : ''}`;
  return `🌲 Лес и постройки убраны: <b>${n(st.pct)}%</b> площади (${n(st.area_ha, 1)} га), высота убранного в среднем <b>${n(st.dh_mean)} м</b>, до ${n(st.dh_max)} м${src ? ` · контуры: ${src}` : ''}${st.gap_pts ? ` · в лесу по подложке найдено отметок земли (просветы): ${st.gap_pct}% — земля там по ним, остальное — вычтена высота леса` : ''}${st.osm_note ? ` <span style="color:var(--tx3)">(${esc(st.osm_note)})</span>` : ''}`;
}
// по какой подложке искать лес: та же, что выбрана для выгрузки (шаг «Подложка»), иначе — подложка ситуации
const _grStrength = () => (DW.groundStrength != null && isFinite(+DW.groundStrength) ? Math.max(0, Math.min(100, Math.round(+DW.groundStrength))) : 50);
const _grStrName = v => (v <= 15 ? 'только явные цеха и склады' : v <= 40 ? 'мягче обычного' : v <= 60 ? 'обычно' : v <= 80 ? 'сильнее — ниже и с более пологими стенами' : 'очень сильно — и одиночные дома (могут срезаться и бугры)');
const _grStep = () => (DW.groundStep != null && isFinite(+DW.groundStep) ? Math.max(0, +DW.groundStep) : 2.5);
function groundSatSource() {
  if (DW.groundSrc) return DW.groundSrc;   // выбрано в блоке «Убрать лес и постройки»
  const hasSat = typeof _dwHasSat === 'function' && _dwHasSat();
  if (hasSat && /^google/.test(DW.satSource || '')) return 'gsat';
  if (hasSat) return 'sat';
  return /^g?sat$/.test(DW.sitSrc || '') ? DW.sitSrc : 'sat';
}
const _grSrcName = v => { const o = (typeof SAT_SRC_OPTIONS !== 'undefined' ? SAT_SRC_OPTIONS : []).find(x => x[0] === v); return o ? o[1].replace(/^\S+\s/, '') : v; };
// ── блок в мастере выгрузки ──
const _grOn = () => (DW.ground != null ? !!DW.ground : GR.on);
function groundWizardHtml() {
  if (!GR.loaded) groundLoad().then(() => _grRe());
  const on = _grOn(), F = GR.areas.features || [], adm = typeof isAdminClient === 'function' && isAdminClient();
  const nA = F.filter(f => (f.properties || {}).mode !== 'skip').length, nS = F.length - nA;
  return `<div class="fg s2" id="gr-box"><div class="sit-box${on ? ' on' : ''}">
    <label class="sit-h"><input type="checkbox" id="dw-ground" ${on ? 'checked' : ''} onchange="DW.ground=this.checked;_dwSave();_grRe()"> 🌲 Убрать лес и постройки
      <small>ArcticDEM — высоты поверхности: в лесу это кроны, в посёлках — крыши. Горизонтали и отметки будут по земле; тундра и склоны не меняются</small></label>
    ${on ? `<label class="sit-chk"><input type="checkbox" ${DW.groundSat !== false ? 'checked' : ''} onchange="DW.groundSat=this.checked;_dwSave();_grRe()"> 🛰 искать лес и по снимку с рельефом — где в OpenStreetMap пусто (перед выгрузкой, ~10–30 с)</label>
      ${DW.groundSat !== false ? `<div class="sit-row"><label>Искать лес по <select onchange="DW.groundSrc=this.value;_dwSave();_grRe()">
          <option value="" ${!DW.groundSrc ? 'selected' : ''}>как у выгрузки (сейчас: ${esc(_grSrcName((() => { const s = DW.groundSrc; DW.groundSrc = ''; const v = groundSatSource(); DW.groundSrc = s; return v; })()))})</option>
          ${(typeof SAT_SRC_OPTIONS !== 'undefined' ? SAT_SRC_OPTIONS : []).map(([v, t]) => `<option value="${v}" ${DW.groundSrc === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div class="sit-hint">Подложка для леса: <b>${esc(_grSrcName(groundSatSource()))}</b>${/^g?sat$/.test(groundSatSource()) ? ' — по снимку: лес тёмный и зернистый (кроны)' : ' — по топокарте: лес — зелёная заливка (надёжно, где снимок тёмный; состояние на год съёмки карты)'}; плюс рельеф ArcticDEM. Лес — тёмное и зернистое на снимке (кроны), выше и шероховатее по рельефу.${GR.lastSrc ? `<br>Последний раз: ${esc(GR.lastSrc)}` : ''}</div>
        <div class="sit-row"><label>Срезать лес, если он выше земли рядом на <input type="number" min="0" max="30" step="0.5" value="${_grStep()}" style="width:70px" onchange="DW.groundStep=Math.max(0,+String(this.value).replace(',','.')||0);_dwSave();GR.mask=null;_grRe()"> м</label></div>
        <div class="sit-hint">Высота леса меряется по рельефу ArcticDEM у опушки, <b>на каждом участке отдельно</b> (внутри контура против открытого места рядом), плавно разносится вглубь и <b>вычитается</b> из поверхности там, где она не меньше порога. Деревья 10–20 м дают ступеньку в метры — срежется столько же, рельеф под лесом сохранит форму. Если рельеф снят без крон, ступенька мала — там ничего не меняется. Где в лесу есть отметки, пробившие до земли (просветы, тропы, поляны — самые низкие вокруг и заметно ниже крон рядом), земля достраивается по ним, кроны вычищаются; где их нет — вычитается высота леса. Порог меняет результат плавно; <b>0</b> — вычитать любую высоту у опушки.${GR.mask && GR.mask.stats && GR.mask.stats.conf_step != null ? ` По последней проверке лес выше земли рядом на <b>${String(GR.mask.stats.conf_step).replace('.', ',')} м</b>.` : ''}</div>` : ''}
      <div class="sit-hint">Ещё берутся: лес и здания из OSM, «щётка» крон на самом рельефе${DW.sit ? ', лес / кустарник / здания из слоя ситуации (с вашими правками)' : ''}.</div>
      <div class="sit-row">
        <button class="btn bp bsm" type="button" onclick="groundContours()" title="Горизонтали по очищенному рельефу — сразу на карте, с ползунком силы очистки">〰 Показать горизонтали</button>
        <button class="btn bs bsm" type="button" onclick="groundShowMask()" ${GR.busy ? 'disabled' : ''}>${GR.busy ? '⏳ Считаю…' : '🗺 Показать, где будет убрано'}</button>
        ${GR.lay ? '<button class="btn bs bsm" type="button" onclick="groundHide();_grRe()">✕ Скрыть</button>' : ''}
        <button class="btn bs bsm" type="button" onclick="groundDraw('add')" title="Лес, который не нашёлся — обвести на карте">＋ Чистить здесь</button>
        <button class="btn bs bsm" type="button" onclick="groundDraw('skip')" title="Срезано лишнее (насыпь, отвал, бровка) — обвести на карте">－ Не чистить здесь</button>
        ${F.length ? `<span class="sit-hint">областей: ＋${nA} / －${nS} <a href="#" onclick="groundList();return false">список</a></span>` : ''}
      </div>
      <div class="sit-row"><label title="Насколько смело искать строения (ArcticDEM размывает стены — дом выглядит холмом). Обычно — 50. Дома остались холмами — сильнее; срезаются бугры — мягче. Лес ползунок не меняет">🏭 Строения: <input type="range" min="0" max="100" step="5" value="${_grStrength()}" style="width:140px" oninput="this.nextElementSibling.textContent=this.value+' — '+_grStrName(+this.value)" onchange="DW.groundStrength=+this.value;_dwSave();GR.mask=null"> <b>${_grStrength()} — ${_grStrName(_grStrength())}</b></label></div>
      <div class="sit-hint" id="gr-st">${GR.mask && GR.mask.stats ? groundStatHtml(GR.mask.stats) : 'Зелёным на карте — где поверхность будет срезана до земли. Области «чистить / не чистить» общие для всех.'}</div>` : ''}
    ${adm ? `<label class="sit-chk" style="opacity:.8"><input type="checkbox" ${GR.on ? 'checked' : ''} onchange="groundSetOn(this.checked)"> по умолчанию для всех и во всех расчётах (профили, поперечники, водосборы, затопление) — администратор</label>` : ''}
  </div></div>`;
}
function _grRe() { const b = document.getElementById('gr-box'); if (b) b.outerHTML = groundWizardHtml(); }
// контуры для сервера: лес по снимку (уверенный) + лес/кустарник/здания из слоя ситуации
async function groundAreasFor(bbox, say) {
  const feats = [];
  const l = typeof _sitLayer === 'function' && DW.sit ? _sitLayer() : null;
  let haveSat = false;
  if (l) { try { (JSON.parse(l.geojson).features || []).forEach(f => {
    const p = f.properties || {}; if (p._hidden || !f.geometry || !/Polygon/.test(f.geometry.type)) return;
    const k = p._sit; if (!['forest', 'scrub', 'building'].includes(k)) return;
    const sat = k === 'forest' && p._src === 'снимок'; if (sat) haveSat = true;
    feats.push({ type: 'Feature', properties: { kind: sat ? 'forest_sat' : k }, geometry: f.geometry });
  }); } catch (e) {} }
  let srcNote = '';
  if (DW.groundSat !== false && !haveSat && typeof satRecognize === 'function') {
    const src = groundSatSource(), key = src + ':' + ['minLng', 'minLat', 'maxLng', 'maxLat'].map(k => (+bbox[k]).toFixed(5)).join('_');
    if (!GR.sat[key]) try {
      const r = await satRecognize(bbox, { classes: [2], source: src, onProgress: t => say && say('🛰 Лес по снимку: ' + t) });
      GR.sat[key] = { f: (r.features || []).filter(f => f.properties._sit === 'forest').map(f => ({ type: 'Feature', properties: { kind: 'forest_sat' }, geometry: f.geometry })),
        note: `${r.source} (z${r.zoom}, ~${(+r.mpp).toFixed(1)} м/пикс)${r.dem ? ' + рельеф ArcticDEM' : ''}` };
    } catch (e) { GR.sat[key] = { f: [], note: '' }; if (say) say('🛰 Лес по снимку не получился: ' + e.message); }
    feats.push(...GR.sat[key].f); srcNote = GR.sat[key].note; GR.lastSrc = srcNote;
  } else if (haveSat) srcNote = 'контуры леса «по снимку» из слоя ситуации';
  const st = _grStrength();
  return feats.length || st !== 50 ? { type: 'FeatureCollection', features: feats, source: srcNote, canopy_step: _grStep(), strength: st } : null;
}
async function groundSave(patch) {
  const r = await fetch(`${API}/dem/ground`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || 'Не сохранено', 'err'); return false; }
  GR.on = j.on !== false; GR.areas = j.areas || GR.areas; GR.mask = null; return true;
}
async function groundSetOn(v) { if (await groundSave({ on: !!v })) toast(v ? '🌲 Лес и постройки убираются во всех расчётах' : 'Рельеф во всех расчётах — как снят (с кронами и крышами)', 'ok'); _grRe(); }
function _grBack() { if (typeof openDEMPanel === 'function') openDEMPanel(3); }
function groundDraw(mode) {
  GR._keepMask = true; closeModal(); GR._keepMask = false;   // окно закрываем, чтобы обвести, — маску не прятать
  hyDrawLine(`🌲 <b>${mode === 'skip' ? 'Не чистить здесь' : 'Чистить здесь'}:</b> обведите область по вершинам (не меньше трёх); завершить — двойной щелчок, Enter или ПКМ → «Завершить».`, async ll => {
    if (ll && ll.length >= 3) {
      const ring = ll.map(p => [+p[1].toFixed(7), +p[0].toFixed(7)]); ring.push(ring[0].slice());
      const feats = (GR.areas.features || []).concat([{ type: 'Feature', properties: { mode, at: new Date().toISOString() }, geometry: { type: 'Polygon', coordinates: [ring] } }]);
      if (await groundSave({ areas: { type: 'FeatureCollection', features: feats } })) toast(mode === 'skip' ? '－ Область «не чистить» добавлена' : '＋ Область «чистить» добавлена', 'ok');
      groundDrawAreas();
    }
    _grBack();
  }, { min: 3 });
}
function groundList() {
  const F = GR.areas.features || [], hm = s => { try { return new Date(s).toLocaleDateString('ru-RU'); } catch (e) { return ''; } };
  showModal('🌲 Области «чистить / не чистить»', `<div style="min-width:min(460px,86vw);max-height:60vh;overflow:auto;font-size:12.5px">${F.length ? F.map((f, i) => `<div style="display:flex;gap:6px;align-items:center;padding:4px 0;border-bottom:1px solid var(--bd)">
      <span style="color:${(f.properties || {}).mode === 'skip' ? 'var(--red)' : '#16a34a'};font-weight:700">${(f.properties || {}).mode === 'skip' ? '－ не чистить' : '＋ чистить'}</span>
      <span style="flex:1;color:var(--tx2)">${esc((f.properties || {}).who || '')} ${hm((f.properties || {}).at)}</span>
      <button class="btn bs bxs" onclick="groundFit(${i})" title="Показать">🔍</button><button class="btn bs bxs" onclick="groundDel(${i})" title="Удалить">✕</button></div>`).join('') : '<i>Областей нет</i>'}</div>`,
    [{ label: '← Назад к выгрузке', cls: 'bp', fn: _grBack }]);
  groundDrawAreas();
}
async function groundDel(i) {
  const feats = (GR.areas.features || []).slice(); const f = feats.splice(i, 1)[0]; if (!f) return;
  if (await groundSave({ areas: { type: 'FeatureCollection', features: feats } })) showUndoBar('Область удалена', async () => { await groundSave({ areas: { type: 'FeatureCollection', features: feats.slice(0, i).concat([f], feats.slice(i)) } }); groundDrawAreas(); });
  groundDrawAreas(); groundList();
}
function groundFit(i) { const f = (GR.areas.features || [])[i]; if (f && typeof L !== 'undefined') try { map.fitBounds(L.geoJSON(f).getBounds(), { maxZoom: 16, padding: [40, 40] }); } catch (e) {} }
function groundDrawAreas() {
  if (typeof L === 'undefined' || typeof map === 'undefined') return;
  if (GR.areasLay) { try { map.removeLayer(GR.areasLay); } catch (e) {} }
  GR.areasLay = L.geoJSON(GR.areas, { style: f => ({ color: (f.properties || {}).mode === 'skip' ? '#dc2626' : '#16a34a', weight: 2, dashArray: '6 4', fillOpacity: 0.05 }), interactive: false }).addTo(map);
}
function groundHide() {
  [GR.lay, GR.areasLay].forEach(l => { if (l) try { map.removeLayer(l); } catch (e) {} });
  GR.lay = GR.areasLay = null;
}
// где будет убрано — по области выгрузки, с лесом по снимку и из ситуации
async function groundShowMask() {
  const bbox = typeof _dwBbox === 'function' ? _dwBbox() : null;
  if (!bbox) { toast('Сначала выберите область выгрузки', 'err'); return; }
  const km2 = (bbox.maxLat - bbox.minLat) * 111.32 * (bbox.maxLng - bbox.minLng) * 111.32 * Math.cos((bbox.minLat + bbox.maxLat) / 2 * Math.PI / 180);
  if (km2 > 400) { toast(`Область ${Math.round(km2)} км² — для показа не больше 400 км²`, 'warn'); return; }
  GR.busy = true; _grRe(); let sse = null;
  const say = t => { const e = document.getElementById('gr-st'); if (e) e.textContent = '⏳ ' + t; };
  try {
    const areas = await groundAreasFor(bbox, say);
    say('Загружаю рельеф и ищу лес и постройки…');
    // ход расчёта с сервера (SSE flood_progress): полоса и проценты
    sse = new EventSource(`${location.origin}/api/events?aux=1`);
    sse.onmessage = e => { try { const d = JSON.parse(e.data); if (d.type !== 'flood_progress' && !(d.type === 'dem_progress' && !d.job)) return;
      const el = document.getElementById('gr-st'); if (!el) return; const p = Math.max(0, Math.min(100, +d.pct || 0));
      el.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden"><div style="width:${p}%;height:100%;background:#16a34a;transition:width .3s"></div></div><b>${p}%</b></div><div>⏳ ${esc(d.text || '')}</div>`; } catch (x) {} };
    const r = await fetch(`${API}/dem/ground-mask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox, areas }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'ошибка');
    if (GR.lay) try { map.removeLayer(GR.lay); } catch (e) {}
    GR.mask = j;
    GR.lay = L.featureGroup([
      // найденный по подложке лес — пунктиром (срезается, только где в рельефе есть кроны)
      L.geoJSON({ type: 'FeatureCollection', features: ((areas && areas.features) || []).filter(f => (f.properties || {}).kind === 'forest_sat') },
        { style: { color: '#16a34a', weight: 2, dashArray: '5 4', fill: false }, interactive: false }),
      L.geoJSON(j, { style: { color: '#15803d', weight: 1, fillColor: '#22c55e', fillOpacity: 0.35 }, interactive: false })]).addTo(map);
    groundDrawAreas();
    const nf = ((areas && areas.features) || []).filter(f => (f.properties || {}).kind === 'forest_sat').length;
    toast(j.features && j.features.length ? `🌲 Убрано будет — зелёной заливкой (${j.features.length} контуров)${nf ? `; лес по подложке — пунктиром (${nf})` : ''}`
      : nf ? `🌲 Лес по подложке найден (пунктир, ${nf} контуров), но в рельефе крон нет — срезать нечего` : '🌲 В области лес и постройки не найдены', 'ok');
  } catch (e) { toast('Не получилось: ' + e.message, 'err'); }
  finally { if (sse) sse.close(); GR.busy = false; _grRe(); }
}
// ── горизонтали по очищенному рельефу прямо на карте + ползунок силы очистки ──
// Окно мастера закрывается (карта видна), внизу карты — маленькая панель: ползунок, шаг, «как снято» серым,
// «← К выгрузке». Рельеф области держится на сервере 30 мин — при движении ползунка пересчитывается только очистка.
const GC = { lay: null, raw: null, mlay: null, box: null, busy: false, again: false, showRaw: false, showMask: true, st: null, err: '' };
function _gcKm2(b) { return (b.maxLat - b.minLat) * 111.32 * (b.maxLng - b.minLng) * 111.32 * Math.cos((b.minLat + b.maxLat) / 2 * Math.PI / 180); }
function _gcStep() { const v = parseFloat(String(DW.groundCStep != null ? DW.groundCStep : (DW.interval || 1)).replace(',', '.')); return v > 0 ? v : 1; }
async function groundContours() {
  const bbox = typeof _dwBbox === 'function' ? _dwBbox() : null;
  if (!bbox) { toast('Сначала выберите область выгрузки', 'err'); return; }
  let box = bbox;
  // большая область — смотрим кусок, который сейчас на карте (горизонтали по 2 м считаются на ≤ 25 км²)
  if (_gcKm2(bbox) > 25 && typeof map !== 'undefined') {
    const v = map.getBounds();
    box = { minLat: Math.max(bbox.minLat, v.getSouth()), maxLat: Math.min(bbox.maxLat, v.getNorth()), minLng: Math.max(bbox.minLng, v.getWest()), maxLng: Math.min(bbox.maxLng, v.getEast()) };
    if (!(box.minLat < box.maxLat && box.minLng < box.maxLng) || _gcKm2(box) > 25) {
      toast(`Область ${Math.round(_gcKm2(bbox))} км² — для просмотра горизонталей приблизьте карту к нужному месту (в окне карты не больше 25 км²) и нажмите ещё раз`, 'warn', 8000);
      return;
    }
  }
  GC.box = box;
  GR._keepMask = true; closeModal(); GR._keepMask = false;
  if (typeof map !== 'undefined') try { map.fitBounds([[box.minLat, box.minLng], [box.maxLat, box.maxLng]], { paddingTopLeft: [30, 230], paddingBottomRight: [30, 90] }); } catch (e) {}
  _gcPanel();
  await _gcRun();
}
function _gcPanel() {
  let el = document.getElementById('gc-panel');
  if (!el) { el = document.createElement('div'); el.id = 'gc-panel'; document.body.appendChild(el); }
  el.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:1200;background:var(--s);border:1px solid var(--bd);border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:10px 12px;width:min(560px,calc(100vw - 32px));font-size:12px;color:var(--tx)';
  const v = _grStrength(), st = GC.st;
  el.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><b style="flex:1">〰 Горизонтали без леса и построек</b>
      <button class="btn bs bsm" onclick="groundContoursBack()" title="Вернуться в мастер выгрузки (положение ползунка сохранится и пойдёт в выгрузку)">← К выгрузке</button>
      <button class="btn bs bsm" onclick="groundContoursOff()" title="Убрать горизонтали с карты">✕</button></div>
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <span>🏭 Строения</span><span style="color:var(--tx3)">мягче</span>
      <input type="range" id="gc-str" min="0" max="100" step="5" value="${v}" style="flex:1;min-width:140px" oninput="document.getElementById('gc-sv').textContent=this.value+' — '+_grStrName(+this.value)" onchange="DW.groundStrength=+this.value;_dwSave();GR.mask=null;_gcRun()">
      <span style="color:var(--tx3)">сильнее</span></div>
    <div style="margin:2px 0 6px"><b id="gc-sv">${v} — ${_grStrName(v)}</b></div>
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <label style="display:flex;gap:4px;align-items:center;margin:0">шаг <input type="text" inputmode="decimal" value="${_gcStep()}" style="width:52px" onchange="DW.groundCStep=Math.max(0.1,parseFloat(String(this.value).replace(',','.'))||1);_dwSave();_gcRun()"> м</label>
      <label style="display:flex;gap:4px;align-items:center;margin:0"><input type="checkbox" ${GC.showRaw ? 'checked' : ''} onchange="GC.showRaw=this.checked;_gcRun()"> как снято (серым)</label>
      <label style="display:flex;gap:4px;align-items:center;margin:0"><input type="checkbox" ${GC.showMask ? 'checked' : ''} onchange="GC.showMask=this.checked;_gcDraw()"> где убрано (зелёным)</label>
      ${_grStrength() !== 50 ? `<a href="#" onclick="DW.groundStrength=50;_dwSave();GR.mask=null;_gcPanel();_gcRun();return false">обычная (50)</a>` : ''}</div>
    <div id="gc-st" style="margin-top:6px;color:var(--tx2)">${GC.busy ? '⏳ Считаю…' : GC.err ? `<span style="color:var(--red)">${esc(GC.err)}</span>` : st ? _gcStatHtml(st) : ''}</div>`;
}
function _gcStatHtml(st) {
  const g = st.ground;
  return `${st.count != null ? `Горизонталей ${st.count} через ${String(st.interval).replace('.', ',')} м. ` : ''}${g ? groundStatHtml(g, true) : '🌲 Очистка не сработала — горизонтали как снято.'}<br><span style="color:var(--tx3)">Дом остался холмом — двиньте ползунок вправо; срезало бугор — влево или «－ Не чистить здесь» в мастере. Зелёным — где срезано.</span>`;
}
async function _gcRun() {
  if (!GC.box) return;
  if (GC.busy) { GC.again = true; return; }   // ползунок двигают, пока считается — пересчитаем последнее положение
  GC.busy = true; GC.err = ''; _gcPanel(); let sse = null;
  try {
    const say = (p, t) => { const e = document.getElementById('gc-st'); if (e) e.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:6px;background:var(--bd);border-radius:3px;overflow:hidden"><div style="width:${p}%;height:100%;background:#16a34a;transition:width .3s"></div></div><b>${p}%</b></div><div>⏳ ${esc(t || '')}</div>`; };
    const areas = await groundAreasFor(GC.box, t => say(0, t)) || { type: 'FeatureCollection', features: [], strength: _grStrength() };
    sse = new EventSource(`${location.origin}/api/events?aux=1`);
    sse.onmessage = e => { try { const d = JSON.parse(e.data); if (d.type === 'flood_progress') say(Math.max(0, Math.min(100, +d.pct || 0)), d.text); } catch (x) {} };
    const q = (ground, withMask) => fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'contours', bbox: GC.box, interval: _gcStep(), ground, groundAreas: ground ? areas : undefined, withMask }) })
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'ошибка'); return j; });
    const r = await q(true, true);
    GC.res = r; GC.st = r.stats || {};
    GC.rawRes = GC.showRaw ? await q(false, false) : null;
    _gcDraw();
  } catch (e) { GC.err = 'Не получилось: ' + e.message; }
  finally {
    if (sse) sse.close(); GC.busy = false;
    if (GC.again) { GC.again = false; return _gcRun(); }
    _gcPanel();
  }
}
function _gcDraw() {
  if (typeof map === 'undefined' || typeof L === 'undefined') return;
  [GC.lay, GC.raw, GC.mlay].forEach(l => { if (l) try { map.removeLayer(l); } catch (e) {} });
  GC.lay = GC.raw = GC.mlay = null;
  const r = GC.res; if (!r) return;
  if (GC.showMask && r.ground_mask && (r.ground_mask.features || []).length)
    GC.mlay = L.geoJSON(r.ground_mask, { style: { color: '#15803d', weight: 1, fillColor: '#22c55e', fillOpacity: 0.22 }, interactive: false }).addTo(map);
  if (GC.showRaw && GC.rawRes && GC.rawRes.contours)
    GC.raw = L.geoJSON(GC.rawRes.contours, { style: f => ({ color: '#6b7280', weight: f.properties.major ? 1.6 : 0.8, opacity: 0.8, dashArray: '3 3' }), interactive: false }).addTo(map);
  if (r.contours)
    GC.lay = L.geoJSON(r.contours, { style: f => f.properties.major ? { color: '#b45309', weight: 2.2, opacity: 0.95 } : { color: '#f59e0b', weight: 1.1, opacity: 0.9 },
      onEachFeature: (f, ly) => ly.bindTooltip(`Горизонталь <b>${String(f.properties.h).replace('.', ',')} м</b> (без леса и построек)`, { sticky: true }) }).addTo(map);
}
function groundContoursOff() {
  [GC.lay, GC.raw, GC.mlay].forEach(l => { if (l) try { map.removeLayer(l); } catch (e) {} });
  GC.lay = GC.raw = GC.mlay = null; GC.res = GC.rawRes = null; GC.box = null; GC.st = null;
  const el = document.getElementById('gc-panel'); if (el) el.remove();
}
function groundContoursBack() { groundContoursOff(); _grBack(); }

// сравнение со съёмкой: «как снято» против очищенного
function groundCompareHtml(g) {
  if (!g) return '';
  const n = v => (v == null ? '—' : (+v).toLocaleString('ru-RU', { maximumFractionDigits: 2 }));
  const row = (t, s) => (s ? `<tr><td>${t}</td><td>${s.n}</td><td>${n(s.mean)}</td><td>${n(s.rms)}</td></tr>` : '');
  return `<div style="margin-top:6px"><b>🌲 Точки в лесу и у построек</b> (там, где поверхность чищена):
    <table style="font-size:11px;margin-top:4px;border-collapse:collapse;width:100%" cellpadding="3" border="1" bordercolor="#d1d5db"><tr><th></th><th>точек</th><th>средняя, м</th><th>RMS, м</th></tr>
    ${row('как снято (кроны, крыши)', g.cleaned_before)}${row('после очистки', g.cleaned_after)}${row('открытая местность', g.open)}${row('все точки — как снято', g.raw_all)}</table>
    ${g.cleaned_before ? '' : '<div style="color:var(--tx3)">Ни одна точка съёмки не попала в лес или застройку.</div>'}</div>`;
}
document.addEventListener('DOMContentLoaded', () => setTimeout(groundLoad, 1500));
// закрыли окно выгрузки рельефа — «где будет убрано» с карты убрать (иначе заливка остаётся висеть)
(function () {
  const oc = window.closeModal; if (typeof oc !== 'function') return;
  window.closeModal = function () {
    const mv = document.getElementById('mov'), wiz = !!(mv && mv.classList.contains('open') && document.querySelector('#mbd #gr-box'));
    const r = oc.apply(this, arguments);
    if (wiz && !GR._keepMask && (GR.lay || GR.areasLay)) groundHide();
    return r;
  };
})();
