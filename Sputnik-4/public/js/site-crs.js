// ═══════════════════════════════════════════════════════════
// site-crs.js — система координат объекта («КС2-КС3 — МСК-86»).
// Задаётся один раз в карточке объекта (хранится на сервере: sites.crs_json — для всех),
// дальше подставляется по умолчанию: ведомость выработок, каталог координат, экспорт
// слоёв, выгрузка рельефа и подложки, импорт DXF/TAB/CSV. В окнах её можно сменить.
// Объект для места на карте — по рамке его слоёв (объёмы и слои объекта / групп объекта).
// ═══════════════════════════════════════════════════════════
function siteCrs(s) { if (!s || !s.crs_json) return null; try { const c = JSON.parse(s.crs_json); return c && c.sys ? c : null; } catch (e) { return null; } }
const siteCrsLabel = st => st ? (typeof crsLabel === 'function' ? crsLabel(st) : st.sys) : '';
// рамки слоёв объектов: siteId → [minLng, minLat, maxLng, maxLat]
function _scBoxes() {
  const box = {}, add = (sid, l) => {
    if (!sid || !l) return;
    let b = null; try { const walk = c => { if (typeof c[0] === 'number') { if (!b) b = [c[0], c[1], c[0], c[1]]; else { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; } } else c.forEach(walk); };
      (_kaFeatures(l) || []).forEach(f => f && f.geometry && walk(f.geometry.coordinates || [])); } catch (e) {}
    if (!b) return; const o = box[sid]; box[sid] = o ? [Math.min(o[0], b[0]), Math.min(o[1], b[1]), Math.max(o[2], b[2]), Math.max(o[3], b[3])] : b;
  };
  (typeof VL !== 'undefined' ? VL.all || [] : []).forEach(v => v.layer_id && add(v.site_id, (layers || []).find(l => l.id === v.layer_id)));
  (layers || []).forEach(l => {
    if (l.site_id) add(l.site_id, l);
    const g = l.group_id && typeof kmGroups === 'object' ? kmGroups[l.group_id] : null;
    (g ? (g.site_ids || (g.site_id ? [g.site_id] : [])) : []).forEach(sid => add(sid, l));
  });
  return box;
}
// объект с заданной системой для точки (lng, lat): внутри рамки его слоёв (+ ~3 км),
// при нескольких — самый «тесный» (меньшая рамка)
function siteCrsAt(lng, lat) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const withCrs = (sites || []).filter(s => siteCrs(s)); if (!withCrs.length) return null;
  const B = _scBoxes(), padLat = 0.027, padLng = 0.027 / Math.max(0.2, Math.cos(lat * Math.PI / 180));
  let best = null, bestA = Infinity;
  withCrs.forEach(s => { const b = B[s.id]; if (!b) return;
    if (lng >= b[0] - padLng && lng <= b[2] + padLng && lat >= b[1] - padLat && lat <= b[3] + padLat) { const a = (b[2] - b[0] + padLng) * (b[3] - b[1] + padLat); if (a < bestA) { bestA = a; best = s; } } });
  return best ? { site: best, crs: siteCrs(best) } : null;
}
// центр объектов GeoJSON → система объекта
function siteCrsForFeatures(feats) {
  if (typeof crsGeoCenter !== 'function' || !feats || !feats.length) return null;
  const c = crsGeoCenter(feats); return siteCrsAt(c[0], c[1]);
}
// для открытого объекта (карточка) — его система; иначе по месту
function siteCrsHere(lng, lat) {
  if (typeof currentType !== 'undefined' && currentType === 'site' && currentObj && siteCrs(currentObj)) return { site: currentObj, crs: siteCrs(currentObj) };
  return siteCrsAt(lng, lat);
}
// подпись под выбором системы в окнах: «по объекту «КС2-КС3»»
const siteCrsHint = r => r ? `<div class="crsp-hint" style="margin-top:3px;color:var(--acc)">🧭 Система объекта «${esc(r.site.name)}» — подставлена по умолчанию</div>` : '';

// ── окно «Система координат объекта» ──
async function siteCrsEdit(siteId) {
  const s = (sites || []).find(x => x.id === siteId) || (currentObj && currentObj.id === siteId ? currentObj : null); if (!s) return;
  try { if (typeof loadMskFull === 'function') await loadMskFull(); await crsLibLoad(); } catch (e) {}
  const st = siteCrs(s) || (typeof crspRecall === 'function' && crspRecall('export')) || { sys: 'msk', zone: 'auto' };
  showModal(`🧭 Система координат — ${esc(s.name)}`, `<div style="min-width:min(500px,88vw)">
    <div class="vl-hint">Одна на объект и для всех: по ней по умолчанию — ведомость выработок, каталог координат, экспорт слоёв, выгрузка рельефа и подложки, импорт. В каждом окне её можно сменить для одной выгрузки.</div>
    <div class="fg"><label>Система координат объекта</label>${crspHtml('scrs', st)}</div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal },
     ...(siteCrs(s) ? [{ label: 'Убрать', cls: 'bs', fn: () => _siteCrsSave(siteId, null) }] : []),
     { label: '💾 Сохранить', cls: 'bp', fn: () => _siteCrsSave(siteId, crspRead('scrs')) }]);
}
async function _siteCrsSave(siteId, st) {
  const r = await fetch(`${API}/sites/${siteId}/crs`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ crs: st, label: st ? siteCrsLabel(st) : '' }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || 'Не удалось сохранить', 'err'); return; }
  [(sites || []).find(x => x.id === siteId), currentObj && currentObj.id === siteId ? currentObj : null].forEach(o => { if (o) o.crs_json = j.crs_json; });
  closeModal(); toast(st ? `🧭 Система объекта: ${siteCrsLabel(st)}` : 'Система объекта убрана', 'ok');
  try { if (typeof renderTab === 'function' && currentObj && currentObj.id === siteId) renderTab(); } catch (e) {}
}
// строка в карточке объекта («Обзор»)
function siteCrsRowHtml(s) {
  const st = siteCrs(s);
  return `<div class="ic full" style="margin-bottom:8px;cursor:pointer" onclick="siteCrsEdit('${escAttr(s.id)}')" title="Система координат объекта — по умолчанию во всех выгрузках и импорте по этому объекту">
    <div class="icl">🧭 Система координат</div><div style="font-size:12px;margin-top:2px">${st ? `<b>${esc(siteCrsLabel(st))}</b> <span style="color:var(--acc)">✏️</span>` : '<span style="color:var(--tx3)">не задана — </span><span style="color:var(--acc);font-weight:700">задать</span>'}</div></div>`;
}
// для выгрузки рельефа: система объекта → id проекции окна рельефа (DEM_PROJECTIONS / mskfull / utmauto)
function siteCrsDemProj(st) {
  if (!st) return null;
  if (st.sys === 'msk' && st.msk) return { id: 'mskfull:' + st.msk, zone: st.zone && st.zone !== 'auto' ? String(st.zone) : '' };
  if (String(st.sys).startsWith('lsk:')) return { id: st.sys, zone: '' };
  if (st.sys === 'utm') return { id: 'utmauto', zone: st.zone && st.zone !== 'auto' ? String(st.zone) : '' };
  if (st.sys === 'gk:gsk' && st.zone && st.zone !== 'auto' && typeof DEM_PROJECTIONS !== 'undefined' && DEM_PROJECTIONS.some(p => p.id === 'gsk2011_z' + st.zone)) return { id: 'gsk2011_z' + st.zone, zone: '' };
  return null;
}
