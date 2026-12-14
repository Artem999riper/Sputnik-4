// ═══════════════════════════════════════════════════════════
// layers-igmi.js — вкладка «💧 ИГМИ» в панели слоёв (рядом с «✏️ Заметки»).
// Слои инженерно-гидрометеорологических изысканий (водосборы, поперечники, линии уклона, урезы,
// границы затопления…) — обычные слои KML с пометкой style_json.igmi = true: показываются здесь,
// а не среди обычных слоёв. Новую линию / полигон / метку можно сразу положить в слой ИГМИ
// (в окне сохранения «Слой» → «— Новый слой 💧 ИГМИ —» или слой из группы «💧 ИГМИ»);
// любой слой переносится сюда через ПКМ → «💧 Перенести в ИГМИ».
// ═══════════════════════════════════════════════════════════
const igmiLayers = () => (layers || []).filter(x => !x.site_id && typeof _kmlIsIgmi === 'function' && _kmlIsIgmi(x) && !_kmlIsVol(x));
function igmiKmlRenderCats() {
  const el = document.getElementById('kml-cats'); if (!el) return;
  const ls = igmiLayers();
  el.innerHTML = `<div class="kml-cat-row active">
      <input type="checkbox" ${ls.some(l => lvis(l)) ? 'checked' : ''} onchange="igmiKmlBulkVis(this.checked)" style="cursor:pointer;flex-shrink:0">
      <span class="kml-cat-label">💧 Все слои ИГМИ</span><span class="kml-cat-count">${ls.length}</span></div>
    <div class="kml-cat-actions">
      <button class="btn bp bxs" onclick="startKmlDraw('line')" title="Линия (поперечник, линия уклона, ось русла…) — в слой ИГМИ">〰 Линия</button>
      <button class="btn bp bxs" onclick="startKmlDraw('polygon')" title="Полигон (водосбор, зона затопления…) — в слой ИГМИ">⬛ Полигон</button>
      <button class="btn bs bxs" onclick="igmiNewLayer()">＋ Новый слой ИГМИ</button>
    </div>
    <div class="vl-hint" style="padding:6px 8px">Пока открыта эта вкладка, нарисованное сохраняется в слой ИГМИ (выбор — в окне сохранения). Любой слой можно перенести сюда: ПКМ → «💧 Перенести в ИГМИ».</div>`;
}
function igmiKmlRenderPane() {
  const el = document.getElementById('kml-layers-pane'); if (!el) return;
  const ls = igmiLayers().filter(l => typeof kmlMatch !== 'function' || kmlMatch(l.name));
  if (typeof _kmlSearchCount === 'function') _kmlSearchCount(ls.length);
  if (!ls.length && typeof _kmlQ !== 'undefined' && _kmlQ) { el.innerHTML = `<div class="kml-empty"><div style="font-size:24px;margin-bottom:6px">🔍</div><div>Слоёв ИГМИ с «${esc(_kmlQ)}» нет</div></div>`; return; }
  if (!ls.length) {
    el.innerHTML = `<div class="kml-empty"><div style="font-size:28px;margin-bottom:6px">💧</div><div>Слоёв ИГМИ пока нет</div>
      <div style="font-size:10px;color:var(--tx3);margin-top:4px">«〰 Линия» / «⬛ Полигон» слева, ПКМ по карте → «Нарисовать…» (слой — «Новый слой 💧 ИГМИ») или ПКМ по слою → «💧 Перенести в ИГМИ»</div></div>`;
    return;
  }
  const rows = ls.map(l => _kmlLayerRowHtml(l, { noDrag: true, noPin: true, name: esc(l.name) })).join('');
  el.innerHTML = `<div style="flex:1">${rows}</div><div class="kml-pane-footer" style="display:flex;align-items:center;gap:8px">
    <span>Показано ${ls.filter(l => lvis(l)).length} / ${ls.length}</span>
    <span style="margin-left:auto;font-size:10px;color:var(--tx3)">2× клик — переименовать · ПКМ — действия</span></div>`;
}
async function igmiKmlBulkVis(on) {
  for (const l of igmiLayers().filter(x => !!lvis(x) !== on)) { try { await kmlToggleVis(l.id, on ? 1 : 0); } catch (e) {} }
  renderKmlPanel();
}
// обычный слой ↔ слой ИГМИ
async function igmiSetLayerKind(id, on) {
  const l = (layers || []).find(x => x.id === id); if (!l) return;
  const st = Object.assign({}, kmlStyleOf(l) || {});
  if (on) { st.igmi = true; delete st.notes; } else delete st.igmi;
  if (!await kmlSaveStyle(l, st)) { toast('Не удалось изменить слой', 'err'); return; }
  toast(on ? `«${l.name}» — теперь во вкладке «💧 ИГМИ»` : `«${l.name}» — теперь среди обычных слоёв`, 'ok');
  try { renderKmlPanel(); } catch (e) {}
}
function igmiNewLayer() {
  const n = igmiLayers().length;
  showModal('💧 Новый слой ИГМИ', `<div class="fg"><label>Название слоя</label><input id="ig-ln" value="${n ? 'ИГМИ ' + (n + 1) : 'ИГМИ'}" style="width:100%"></div>
    <div class="vl-hint">Например: «Водосборы», «Поперечники», «Линии уклона», «Урезы».</div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: 'Создать', cls: 'bp', fn: async () => {
      const nm = String((document.getElementById('ig-ln') || {}).value || '').trim(); if (!nm) return;
      closeModal(); const l = await igmiCreateLayer(nm); if (l) toast(`💧 Слой «${nm}» создан`, 'ok');
    } }]);
  setTimeout(() => { const e = document.getElementById('ig-ln'); if (e) { e.focus(); e.select(); } }, 60);
}
// создать пустой слой ИГМИ (и для «Сохранить слоем» в гидрологии)
async function igmiCreateLayer(name, color) {
  const gj = JSON.stringify({ type: 'FeatureCollection', features: [] });
  const r = await fetch(`${API}/layers`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, geojson: gj, color: color || '#0369a1', symbol: 'point', visible: 1, group_id: '', line_dash: 'solid' }) });
  if (!r.ok) { toast('Слой не создан', 'err'); return null; }
  const j = await r.json();
  const l = { id: j.id, name, geojson: gj, color: color || '#0369a1', symbol: 'point', visible: 1, group_id: '', line_dash: 'solid', size: 1, show_labels: 0 };
  layers.unshift(l);
  await kmlSaveStyle(l, { igmi: true });
  try { renderKmlPanel(); } catch (e) {}
  return l;
}
// пометить уже созданный слой как ИГМИ (гидрология: «Сохранить слоем», зоны затопления)
async function igmiMark(id) {
  const l = id && (layers || []).find(x => x.id === id); if (!l || typeof kmlSaveStyle !== 'function') return;
  await kmlSaveStyle(l, Object.assign({}, kmlStyleOf(l) || {}, { igmi: true }));
  try { if (kmlPanelOpen) renderKmlPanel(); } catch (e) {}
}
