// ═══════════════════════════════════════════════════════════
// ground-ui.js — «🌲 Лес и постройки»: ArcticDEM — модель ПОВЕРХНОСТИ (в лесу — кроны, в застройке —
// крыши). Сервер (ground_filter.py) чистит поверхность до земли там, где лес и постройки (OSM + сам
// рельеф). Здесь: включатель для всех (администратор), области «чистить / не чистить» вручную,
// показ на карте, где убрано. Отметки, горизонтали, поперечники, водосборы и затопление берут уже
// очищенную поверхность; в «Анализе рельефа» и выгрузке можно выбрать «как снято».
// ═══════════════════════════════════════════════════════════
const GR = { on: true, areas: { type: 'FeatureCollection', features: [] }, lay: null, mask: null, busy: false, loaded: false };
async function groundLoad() {
  try { const j = await fetch(`${API}/dem/ground`).then(r => r.json()); if (j && !j.unavailable) { GR.on = j.on !== false; GR.areas = j.areas || GR.areas; } GR.loaded = true; } catch (e) {}
  return GR;
}
function groundStatHtml(st, short) {
  if (!st) return '';
  const n = (v, d = 1) => (v == null ? '—' : (+v).toLocaleString('ru-RU', { maximumFractionDigits: d }));
  if (!(st.pct > 0)) return `🌲 Лес и постройки: ${short ? 'не найдены' : 'в области не найдены — поверхность не менялась'}${st.osm_note ? ` <span style="color:var(--tx3)">(${esc(st.osm_note)})</span>` : ''}`;
  return `🌲 Лес и постройки убраны: <b>${n(st.pct)}%</b> площади (${n(st.area_ha, 1)} га), высота убранного в среднем <b>${n(st.dh_mean)} м</b>, до ${n(st.dh_max)} м${st.osm_note ? ` <span style="color:var(--tx3)">(${esc(st.osm_note)})</span>` : ''}`;
}
async function groundOpen() {
  await groundLoad();
  const F = GR.areas.features || [];
  const adm = typeof isAdminClient === 'function' && isAdminClient();
  const hm = s => { try { return new Date(s).toLocaleDateString('ru-RU'); } catch (e) { return ''; } };
  const ms = GR.mask && GR.mask.stats;
  showModal('🌲 Лес и постройки на рельефе', `<div style="min-width:min(520px,88vw);font-size:12.5px">
    <div class="dw-info" style="margin-bottom:8px">ArcticDEM снят со спутника по стереопарам — это высоты <b>поверхности</b>: в тундре это земля, а в лесу и кустарнике — <b>кроны</b>, в посёлках — <b>крыши</b>.
      Программа сама находит лес и постройки (по OpenStreetMap и по «щётке» на самом рельефе), срезает их и достраивает землю по просветам, опушкам и улицам. Тундра и склоны не меняются.</div>
    <label style="display:flex;gap:8px;align-items:flex-start;text-transform:none;font-weight:600;margin:0 0 8px">
      <input type="checkbox" id="gr-on" ${GR.on ? 'checked' : ''} ${adm ? '' : 'disabled'} onchange="groundSetOn(this.checked)">
      <span>Убирать лес и постройки во всех расчётах: отметки, профили, поперечники, уклоны, водосборы, затопление, выгрузка рельефа
        <span style="display:block;font-weight:400;color:var(--tx3);font-size:11px">${adm ? 'Настройка для всех пользователей.' : 'Включает и выключает администратор. В «Анализе рельефа» и в выгрузке можно выбрать для себя.'}</span></span></label>
    <div class="dw-h">Где убрано</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <button class="btn bs bsm" onclick="groundShowMask()" ${GR.busy ? 'disabled' : ''}>🗺 Показать на карте (видимая область)</button>
      ${GR.lay ? '<button class="btn bs bsm" onclick="groundHide();groundOpen()">✕ Скрыть</button>' : ''}
      <span id="gr-st" style="font-size:11px;color:var(--acc);font-weight:700">${GR.busy ? '⏳ Считаю…' : ''}</span></div>
    ${ms ? `<div class="dw-info" style="margin-top:6px">${groundStatHtml(ms)}</div>` : ''}
    <div class="dw-h" style="margin-top:12px">Поправить вручную</div>
    <div style="color:var(--tx3);font-size:11px;margin-bottom:6px">Если лес не найден (нет в OSM, редкий) — обведите «＋ Чистить здесь». Если срезано лишнее (бровка, насыпь, отвал) — «－ Не чистить здесь». Области общие для всех.</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn bs bsm" onclick="groundDraw('add')">＋ Чистить здесь</button><button class="btn bs bsm" onclick="groundDraw('skip')">－ Не чистить здесь</button></div>
    <div style="margin-top:6px;max-height:30vh;overflow:auto">${F.length ? F.map((f, i) => `<div style="display:flex;gap:6px;align-items:center;padding:3px 0;border-bottom:1px solid var(--bd)">
      <span style="color:${(f.properties || {}).mode === 'skip' ? 'var(--red)' : '#16a34a'};font-weight:700">${(f.properties || {}).mode === 'skip' ? '－ не чистить' : '＋ чистить'}</span>
      <span style="flex:1;color:var(--tx2)">${esc((f.properties || {}).name || '')} ${esc((f.properties || {}).who || '')} ${hm((f.properties || {}).at)}</span>
      <button class="btn bs bxs" onclick="groundFit(${i})" title="Показать">🔍</button><button class="btn bs bxs" onclick="groundDel(${i})" title="Удалить">✕</button></div>`).join('') : '<div style="color:var(--tx3)">Областей нет</div>'}</div>
    <div style="margin-top:10px;font-size:10.5px;color:var(--tx3)">Точнее всего — сверить со своей съёмкой: «🧭 Анализ рельефа» → «Сравнить со съёмкой» покажет разницу до и после очистки. Сплошную тайгу без просветов фильтр восстанавливает по краям массива — там точность ниже.</div>
  </div>`, [{ label: 'Закрыть', cls: 'bs', fn: closeModal }]);
  document.getElementById('mov').classList.add('side');
  groundDrawAreas();
}
async function groundSave(patch) {
  const r = await fetch(`${API}/dem/ground`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || 'Не сохранено', 'err'); return false; }
  GR.on = j.on !== false; GR.areas = j.areas || GR.areas; GR.mask = null; return true;
}
async function groundSetOn(v) { if (await groundSave({ on: !!v })) toast(v ? '🌲 Лес и постройки убираются во всех расчётах' : 'Рельеф — как снят (с кронами и крышами)', 'ok'); }
function groundDraw(mode) {
  closeModal();
  hyDrawLine(`🌲 <b>${mode === 'skip' ? 'Не чистить здесь' : 'Чистить здесь'}:</b> обведите область по вершинам (не меньше трёх), завершить — двойной щелчок, Enter или ПКМ → «Завершить».`, async ll => {
    if (!ll || ll.length < 3) { groundOpen(); return; }
    const ring = ll.map(p => [+p[1].toFixed(7), +p[0].toFixed(7)]); ring.push(ring[0].slice());
    const feats = (GR.areas.features || []).concat([{ type: 'Feature', properties: { mode, at: new Date().toISOString() }, geometry: { type: 'Polygon', coordinates: [ring] } }]);
    if (await groundSave({ areas: { type: 'FeatureCollection', features: feats } })) toast(mode === 'skip' ? '－ Область «не чистить» добавлена' : '＋ Область «чистить» добавлена', 'ok');
    groundOpen();
  }, { min: 3 });
}
async function groundDel(i) {
  const feats = (GR.areas.features || []).slice(); const f = feats.splice(i, 1)[0]; if (!f) return;
  if (await groundSave({ areas: { type: 'FeatureCollection', features: feats } })) showUndoBar('Область удалена', async () => { await groundSave({ areas: { type: 'FeatureCollection', features: feats.slice(0, i).concat([f], feats.slice(i)) } }); groundOpen(); });
  groundOpen();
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
async function groundShowMask() {
  const b = map.getBounds(), bbox = { minLat: b.getSouth(), maxLat: b.getNorth(), minLng: b.getWest(), maxLng: b.getEast() };
  const km2 = (bbox.maxLat - bbox.minLat) * 111.32 * (bbox.maxLng - bbox.minLng) * 111.32 * Math.cos((bbox.minLat + bbox.maxLat) / 2 * Math.PI / 180);
  if (km2 > 400) { toast(`Видимая область ${Math.round(km2)} км² — приблизьте карту (не больше 400 км²)`, 'warn'); return; }
  GR.busy = true; const st = document.getElementById('gr-st'); if (st) st.textContent = '⏳ Загружаю рельеф и ищу лес и постройки…';
  document.querySelectorAll('#mbd button').forEach(x => { if (/Показать на карте/.test(x.textContent)) x.disabled = true; });
  try {
    const r = await fetch(`${API}/dem/ground-mask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'ошибка');
    if (GR.lay) try { map.removeLayer(GR.lay); } catch (e) {}
    GR.mask = j;
    GR.lay = L.geoJSON(j, { style: { color: '#15803d', weight: 1, fillColor: '#22c55e', fillOpacity: 0.35 }, interactive: false }).addTo(map);
    toast(j.features && j.features.length ? `🌲 Где убраны лес и постройки — зелёным (${j.features.length} контуров)` : '🌲 В видимой области лес и постройки не найдены', 'ok');
  } catch (e) { toast('Не получилось: ' + e.message, 'err'); }
  finally { GR.busy = false; if (document.getElementById('gr-st')) groundOpen(); }
}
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
