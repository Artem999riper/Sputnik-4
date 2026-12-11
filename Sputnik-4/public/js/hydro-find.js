// ═══ Гидрология: поиск водотоков на трассе по рельефу ═══
// В OSM нарисована малая часть ручьёв и ложбин, поэтому пересечения ищутся по рельефу ArcticDEM:
// линии стока (как «Анализ рельефа → Линии стока») в полосе вдоль трассы → места пересечения с трассой →
// кандидаты с ПК и примерной площадью водосбора → список с галочками → водотоки (и поперечник вдоль трассы).
// Площадь — оценка: водосбор обрезан полосой расчёта; точная — «📡 По рельефу» на шаге «Расходы».

// линии слоя трассы с ПК начала (как hyPkAt: pkStart слоя + _pk0 объекта)
function hyRouteLines(l) {
  let st = {}; try { st = (typeof kmlStyleOf === 'function' ? kmlStyleOf(l) : null) || {}; } catch (e) {}
  const out = [];
  (typeof _kaFeatures === 'function' ? _kaFeatures(l) : []).forEach((f, fi) => {
    const g = f && f.geometry; if (!g) return;
    const ls = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    ls.forEach((c, pi) => { if (c && c.length >= 2) out.push({ c: c.map(q => [+q[0], +q[1]]), pk0: (+st.pkStart || 0) + (+(f.properties || {})._pk0 || 0), fi, pi }); });
  });
  return out;
}
function hyRouteLayers() { return (layers || []).filter(l => { try { return hyRouteLines(l).length; } catch (e) { return false; } }); }
const _hyM = lat => ({ kx: 111320 * Math.cos(lat * Math.PI / 180), ky: 110540 });
// куски трассы по ~len м: [{ pts:[[lng,lat]…], s0 — ПК начала куска }]
function hyRouteChunks(lines, len) {
  const out = [];
  lines.forEach(({ c, pk0 }) => {
    const { kx, ky } = _hyM(c[0][1]);
    let cur = [c[0]], acc = 0, s0 = pk0;
    for (let i = 1; i < c.length; i++) {
      const d = Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky);
      cur.push(c[i]); acc += d;
      if (acc >= len && i < c.length - 1) { out.push({ pts: cur, s0 }); s0 += acc; cur = [c[i]]; acc = 0; }
    }
    if (cur.length >= 2) out.push({ pts: cur, s0 });
  });
  return out;
}
// пересечения линии стока (с площадью в вершинах) с куском трассы: [{lng, lat, A, s}]
function hyCrossings(flow, acc, route, s0) {
  const { kx, ky } = _hyM(route[0][1]), P = q => [q[0] * kx, q[1] * ky], res = [];
  let sAcc = s0;
  for (let j = 1; j < route.length; j++) {
    const [ax, ay] = P(route[j - 1]), [bx, by] = P(route[j]), rL = Math.hypot(bx - ax, by - ay);
    for (let i = 1; i < flow.length; i++) {
      const [cx, cy] = P(flow[i - 1]), [dx, dy] = P(flow[i]);
      const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const A = acc ? acc[i - 1] + (acc[i] - acc[i - 1]) * u : null;
      res.push({ lng: route[j - 1][0] + (route[j][0] - route[j - 1][0]) * t, lat: route[j - 1][1] + (route[j][1] - route[j - 1][1]) * t, A, s: sAcc + rL * t, flow });
    }
    sAcc += rL;
  }
  return res;
}
// тип по площади водосбора: ложбина < 0,5 км² ≤ ручей < 50 км² ≤ река
const hyKindByA = A => (A == null ? 'водоток' : A < 0.5 ? 'ложбина' : A < 50 ? 'ручей' : 'река');
// одно место — одно пересечение: ближе dmin м по трассе — оставить с большей площадью
function hyDedupe(list, dmin) {
  const keep = [];
  list.slice().sort((a, b) => (b.A || 0) - (a.A || 0)).forEach(c => { if (!keep.some(k => k.layer === c.layer && Math.abs(k.s - c.s) < dmin)) keep.push(c); });
  return keep.sort((a, b) => a.s - b.s);
}

// линии трассы для поиска: весь слой или только линия, выбранная на карте (HY._fdSel)
function hyFindLines(l) {
  const all = hyRouteLines(l), S = HY._fdSel;
  return S && S.lid === l.id && S.only ? all.filter(x => x.fi === S.fi && x.pi === S.pi) : all;
}
// 🖱 выбор линии трассы щелчком по карте
function hyFindPick() {
  const lines = (typeof hyKmlLines === 'function' ? hyKmlLines() : []);
  if (!lines.length) { toast('На карте нет линий KML', 'err'); return; }
  closeModal();
  hyDrawLine('🛤 <b>Щёлкните по линии трассы на карте</b> (KML-слой с осью трассы).', pts => {
    if (!pts || !pts.length) { hyFindOpen(); return; }
    const i = hyNearestLine(L.latLng(pts[0][0], pts[0][1]), lines, 40);
    if (i < 0) { toast('Рядом с этим местом нет линии — щёлкните ближе к линии трассы', 'err'); setTimeout(hyFindPick, 50); return; }
    const ln = lines[i]; HY._fdSel = { lid: ln.lid, fi: ln.fi, pi: ln.pi, name: ln.name, layer: ln.layer, len: ln.len, only: true };
    hyFindOpen();
  }, { min: 1, max: 1, ban2: '<b>ЛКМ</b> — по линии трассы · <b>Esc</b> — отмена' });
}
// подсветка выбранной трассы на карте
function hyFindHi() {
  if (HY._fdHi) { try { map.removeLayer(HY._fdHi); } catch (e) {} HY._fdHi = null; }
  const sel = document.getElementById('hy-fd-l'), l = sel && (layers || []).find(x => x.id === sel.value); if (!l || typeof L === 'undefined') return;
  HY._fdHi = L.layerGroup(hyFindLines(l).map(x => L.polyline(x.c.map(q => [q[1], q[0]]), { color: '#f97316', weight: 7, opacity: 0.55, interactive: false }))).addTo(map);
  const inf = document.getElementById('hy-fd-len'); if (inf) inf.textContent = `${hyF(hyFindLines(l).reduce((s, x) => s + _hyLen(x.c), 0) / 1000, 2)} км — подсвечено на карте`;
}
function hyFindOpen() {
  const ls = hyRouteLayers();
  if (!ls.length) { toast('Нет слоя с линией трассы — загрузите трассу (KML) в слои', 'err'); return; }
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_find') || '{}'); } catch (e) {}
  const S = HY._fdSel, guess = (S && ls.find(l => l.id === S.lid)) || ls.find(l => l.id === o.layer) || ls.find(l => /трасс|ось|route/i.test(l.name)) || ls[0];
  showModal('🔎 Найти водотоки на трассе по рельефу', `<div class="hyd">
    <div class="hyd-help">В OSM нарисована малая часть ручьёв и ложбин. Здесь пересечения ищутся <b>по рельефу ArcticDEM</b>: вдоль трассы считаются линии стока (куда течёт вода), и каждое место, где такая линия пересекает трассу, — кандидат в водоток. Вы проверяете список и отмечаете нужные.</div>
    <div class="hy-grid">
      <div class="fg" style="grid-column:1/-1"><label>Трасса</label><div style="display:flex;gap:6px"><select id="hy-fd-l" style="flex:1" onchange="if(HY._fdSel&&HY._fdSel.lid!==this.value)HY._fdSel=null;hyFindOpen()">${ls.map(l => `<option value="${escAttr(l.id)}" ${l === guess ? 'selected' : ''}>${esc(l.name)} · ${hyF(hyRouteLines(l).reduce((s, x) => s + _hyLen(x.c), 0) / 1000, 1)} км</option>`).join('')}</select><button class="btn bs bsm" onclick="hyFindPick()" title="Щёлкнуть по линии трассы на карте">🖱 Выбрать на карте</button></div>
        ${S && S.lid === guess.id && hyRouteLines(guess).length > 1 ? `<div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:5px;font-size:12.5px">
          <label style="display:flex;gap:5px;align-items:center;font-weight:400"><input type="radio" name="hy-fd-only" ${S.only ? 'checked' : ''} onchange="HY._fdSel.only=true;hyFindHi()"> только линия «${esc(S.name)}»</label>
          <label style="display:flex;gap:5px;align-items:center;font-weight:400"><input type="radio" name="hy-fd-only" ${S.only ? '' : 'checked'} onchange="HY._fdSel.only=false;hyFindHi()"> все линии слоя</label></div>` : ''}
        <div class="vl-hint" id="hy-fd-len"></div></div>
      <div class="fg"><label>Полоса расчёта, в каждую сторону</label><select id="hy-fd-w">${[[1, '1 км — быстрее'], [2, '2 км'], [3, '3 км — точнее площади']].map(([v, t]) => `<option value="${v}" ${(o.w || 2) == v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="vl-hint">Площадь водосбора считается только внутри полосы — для больших водотоков она занижена (точно — потом «📡 По рельефу»).</div></div>
      <div class="fg"><label>Искать водотоки с водосбором от</label><select id="hy-fd-t">${[[0.02, '0,02 км² — и мелкие ложбины'], [0.05, '0,05 км²'], [0.1, '0,1 км²'], [0.5, '0,5 км² — только ручьи и реки']].map(([v, t]) => `<option value="${v}" ${(o.t || 0.05) == v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="vl-hint">Меньше порог — больше находок, но и ложных (плоская тундра, болота).</div></div></div>
    <div id="hy-fd-st" style="min-height:18px"></div></div>`,
    [{ label: 'Закрыть', cls: 'bs', fn: () => { if (HY._fdAc) HY._fdAc.abort(); hyFindHiOff(); closeModal(); } }, { label: '🔎 Искать', cls: 'bp', fn: hyFindRun }]);
  hyWide(640); document.getElementById('mov').classList.add('side');   // сбоку — подсвеченная трасса видна
  hyFindHi();
  try { const l = (layers || []).find(x => x.id === guess.id), b = L.latLngBounds(hyFindLines(l).flatMap(x => x.c.map(q => [q[1], q[0]]))); if (b.isValid()) map.fitBounds(b.pad(0.1)); } catch (e) {}
}
function hyFindHiOff() { if (HY._fdHi) { try { map.removeLayer(HY._fdHi); } catch (e) {} HY._fdHi = null; } }
const _hyLen = c => { const { kx, ky } = _hyM(c[0][1]); let s = 0; for (let i = 1; i < c.length; i++) s += Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky); return s; };

// ── уклон по линии стока ──
// длина линии уклона в каждую сторону от створа по площади водосбора (км²): у малых — короче
const hySlopeHalf = A => (A > 0 && A < 0.5 ? 150 : A > 0 && A < 10 ? 250 : A >= 100 ? 600 : 400);
const _hyFK = q => q[0].toFixed(6) + ',' + q[1].toFixed(6);
// линии стока режутся на слияниях — склеиваем: вниз — линия, что начинается в нашем конце;
// вверх — та из впадающих в наше начало, у которой площадь больше (главное русло)
function hyFlowPath(feats, f) {
  const acc = f => (f.properties || {}).acc_km2 || null, cs = f => f.geometry.coordinates;
  let c = cs(f).slice(), a = acc(f) ? acc(f).slice() : null; const used = new Set([f]);
  for (let k = 0; k < 50; k++) {   // вниз
    const end = _hyFK(c[c.length - 1]), n = feats.find(g => !used.has(g) && _hyFK(cs(g)[0]) === end); if (!n) break;
    used.add(n); c = c.concat(cs(n).slice(1)); a = a && acc(n) ? a.concat(acc(n).slice(1)) : null;
  }
  for (let k = 0; k < 50; k++) {   // вверх
    const st = _hyFK(c[0]), up = feats.filter(g => !used.has(g) && _hyFK(cs(g)[cs(g).length - 1]) === st);
    if (!up.length) break;
    const n = up.sort((x, y) => ((y.properties || {}).catchment_km2 || 0) - ((x.properties || {}).catchment_km2 || 0))[0];
    used.add(n); c = cs(n).slice(0, -1).concat(c); a = a && acc(n) ? acc(n).slice(0, -1).concat(a) : null;
  }
  return { c, a };
}
// ближайшая к точке линия стока (не дальше dmax м); при равных — с большей площадью
function hyFlowNearest(feats, lat, lng, dmax) {
  const { kx, ky } = _hyM(lat); let best = null, bd = Infinity;
  feats.forEach(f => {
    const c = f.geometry.coordinates; let d = Infinity;
    for (let i = 1; i < c.length; i++) {
      const ax = (c[i - 1][0] - lng) * kx, ay = (c[i - 1][1] - lat) * ky, bx = (c[i][0] - lng) * kx, by = (c[i][1] - lat) * ky;
      const L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = L2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / L2)) : 0;
      d = Math.min(d, Math.hypot(ax + (bx - ax) * t, ay + (by - ay) * t));
    }
    const sc = d - Math.log10(1 + ((f.properties || {}).catchment_km2 || 0)) * 10;   // крупное русло рядом важнее мелкой ложбины
    if (d <= dmax && sc < bd) { bd = sc; best = f; }
  });
  return best;
}
// кусок пути ± half м вдоль русла от ближайшего к точке места: [[lat,lng],…] сверху вниз по течению
function hyFlowSlice(path, lat, lng, half) {
  const c = path.c; if (!c || c.length < 2) return null;
  const { kx, ky } = _hyM(lat), P = q => [(q[0] - lng) * kx, (q[1] - lat) * ky];
  const s = [0]; for (let i = 1; i < c.length; i++) { const [ax, ay] = P(c[i - 1]), [bx, by] = P(c[i]); s.push(s[i - 1] + Math.hypot(bx - ax, by - ay)); }
  let s0 = 0, bd = Infinity;
  for (let i = 1; i < c.length; i++) {
    const [ax, ay] = P(c[i - 1]), [bx, by] = P(c[i]), L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = L2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / L2)) : 0;
    const d = Math.hypot(ax + (bx - ax) * t, ay + (by - ay) * t); if (d < bd) { bd = d; s0 = s[i - 1] + (s[i] - s[i - 1]) * t; }
  }
  const tot = s[s.length - 1]; let a = s0 - half, b = s0 + half;
  if (a < 0) { b = Math.min(tot, b - a); a = 0; } if (b > tot) { a = Math.max(0, a - (b - tot)); b = tot; }   // у края — сдвигаем окно
  if (b - a < 60) return null;
  const at = x => { let i = 1; while (i < c.length - 1 && s[i] < x) i++; const u = (x - s[i - 1]) / ((s[i] - s[i - 1]) || 1); return [c[i - 1][1] + (c[i][1] - c[i - 1][1]) * u, c[i - 1][0] + (c[i][0] - c[i - 1][0]) * u]; };
  const out = [at(a)]; for (let i = 0; i < c.length; i++) if (s[i] > a && s[i] < b) out.push([c[i][1], c[i][0]]); out.push(at(b));
  // слишком много вершин (шаг сетки) — для правки на карте хватит ~8
  const k = Math.ceil(out.length / 8); return k > 1 ? out.filter((q, i) => i % k === 0 || i === out.length - 1) : out;
}
async function hyFindRun() {
  const lid = document.getElementById('hy-fd-l').value, w = +document.getElementById('hy-fd-w').value, thr = +document.getElementById('hy-fd-t').value;
  try { localStorage.setItem('hydro_find', JSON.stringify({ layer: lid, w, t: thr })); } catch (e) {}
  const l = (layers || []).find(x => x.id === lid); if (!l) return;
  const lines = hyFindLines(l), chunks = hyRouteChunks(lines, 4000); hyFindHiOff();
  const st = document.getElementById('hy-fd-st'), say = t => { if (st) st.innerHTML = t; };
  document.querySelectorAll('#mft .btn').forEach((b, i) => { if (i) b.disabled = true; });
  const P = { t0: Date.now(), tm: Date.now(), pct: 0, text: '', where: '' };
  const sse = new EventSource(`${location.origin}/api/events?aux=1`);
  sse.onmessage = e => { try { const d = JSON.parse(e.data); if (d.type === 'flood_progress') { P.pct = +d.pct || 0; P.text = d.text; P.tm = Date.now(); } } catch (x) {} };
  const draw = () => say(hyProgHtml(P).replace('Идёт расчёт водосбора', 'Ищу водотоки по рельефу'));
  const tick = setInterval(draw, 1000);
  HY._fdAc = new AbortController();
  const found = [], osm = [], errs = [];
  try {
    for (const [k, ch] of chunks.entries()) {
      const xs = ch.pts.map(q => q[0]), ys = ch.pts.map(q => q[1]), lat = (Math.min(...ys) + Math.max(...ys)) / 2, dLat = w / 111.32, dLng = w / (111.32 * Math.cos(lat * Math.PI / 180));
      const bbox = { minLng: Math.min(...xs) - dLng, maxLng: Math.max(...xs) + dLng, minLat: Math.min(...ys) - dLat, maxLat: Math.max(...ys) + dLat };
      Object.assign(P, { pct: 0, text: 'Отправка запроса…', tm: Date.now(), where: `участок ${k + 1} из ${chunks.length} (ПК ${hyPkFmt(Math.round(ch.s0))} …)` }); draw();
      const resp = await fetch(`${API}/dem/analysis`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'flow', bbox, threshold_km2: thr, vertex_acc: true }), signal: HY._fdAc.signal });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j.lines) { errs.push(`участок ${k + 1}: ${j.error || 'нет ответа'}`); if (/ArcticDEM|GDAL/.test(j.error || '')) break; continue; }
      (j.lines.features || []).forEach(f => hyCrossings(f.geometry.coordinates, (f.properties || {}).acc_km2, ch.pts, ch.s0).forEach(c => found.push(Object.assign(c, { layer: l.name, res: j.stats.res, feat: f, feats: j.lines.features }))));
      // названия из OSM — одним запросом на участок
      try { const gj = await fetch(`${API}/situation/osm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bbox }), signal: HY._fdAc.signal }).then(r => (r.ok ? r.json() : null));
        ((gj && gj.features) || []).forEach(f => { const p = f.properties || {}; if (p.waterway || p.natural === 'water') osm.push(f); }); } catch (e) { if (e.name === 'AbortError') throw e; }
    }
  } catch (e) { errs.push(e.name === 'AbortError' ? 'отменено' : e.message); }
  finally { clearInterval(tick); sse.close(); HY._fdAc = null; document.querySelectorAll('#mft .btn').forEach(b => { b.disabled = false; }); }
  if (!found.length) { say(`<div class="hy-wl">${errs.length ? 'Не удалось: ' + esc(errs.join('; ')) : 'Пересечений с линиями стока не найдено — уменьшите порог.'}</div>`); return; }
  const cand = hyDedupe(found, 60).filter(c => (c.A || 0) >= thr * 0.999);
  cand.forEach(c => {
    const w0 = _hyOsmNear(osm, c.lat, c.lng); c.osm = w0;
    c.kind = w0 && w0.kind !== 'водоток' ? w0.kind : hyKindByA(c.A);
    c.name = w0 && w0.name ? (c.kind === 'река' && !/^р\.?\s/i.test(w0.name) ? 'р. ' + w0.name : c.kind === 'ручей' && !/руч/i.test(w0.name) ? 'руч. ' + w0.name : w0.name) : (c.kind === 'ложбина' ? 'ложбина' : c.kind === 'ручей' ? 'руч. б/н' : 'водоток б/н');
    c.exist = (HY.rows || []).find(r => r.lat != null && Math.hypot((r.lat - c.lat) * 110540, (r.lng - c.lng) * 111320 * Math.cos(c.lat * Math.PI / 180)) < 80);
  });
  // врез: насколько место пересечения ниже рельефа по сторонам (поперёк трассы ± 60 м) — у настоящего русла
  // заметный, у ложных «линий стока» на плоской тундре и болотах — сантиметры
  for (let k = 0; k < cand.length; k += 4) {
    say(`<div class="hyp-ok">⏳ Проверяю врез русла: ${Math.min(cand.length, k + 4)} из ${cand.length}…</div>`);
    await Promise.all(cand.slice(k, k + 4).map(async c => { c.cut = await hyCutDepth(lines, c.s).catch(() => null); }));
  }
  cand.forEach(c => { c.on = !c.exist && ((c.cut != null && c.cut >= HY_CUT_MIN) || (c.A || 0) >= 1 || c.osm); });
  HY._fd = { cand, layer: l.name, lid: l.id, lines, thr, errs };
  hyFindList();
}
const HY_CUT_MIN = 0.5;   // м — врез, с которого место отмечается по умолчанию
// врез русла в месте пересечения: min(наибольшая отметка слева, справа) − наименьшая у пересечения (± 15 м)
async function hyCutDepth(lines, s) {
  const ll = hyRouteSlice(lines, s - 60, s + 60); if (!ll) return null;
  const pts = []; const L = ll.reduce((a, q, i) => a + (i ? _hyDist(ll[i - 1], q) : 0), 0), n = 60;
  for (let i = 0; i <= n; i++) { let t = i / n * L, k = 1; while (k < ll.length - 1 && t > _hyDist(ll[k - 1], ll[k])) { t -= _hyDist(ll[k - 1], ll[k]); k++; } const d = _hyDist(ll[k - 1], ll[k]) || 1, u = Math.min(1, t / d); pts.push({ lat: ll[k - 1][0] + (ll[k][0] - ll[k - 1][0]) * u, lng: ll[k - 1][1] + (ll[k][1] - ll[k - 1][1]) * u, x: i / n * L - L / 2 }); }
  const r = await fetch(`${API}/elevation/profile`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pts.map(p => ({ lat: p.lat, lng: p.lng }))) }).then(x => x.json());
  const v = (r && r.values) || [], z = pts.map((p, i) => ({ x: p.x, Z: v[i] })).filter(p => p.Z != null && Number.isFinite(+p.Z));
  const mid = z.filter(p => Math.abs(p.x) <= 15).map(p => +p.Z), lft = z.filter(p => p.x < -15).map(p => +p.Z), rgt = z.filter(p => p.x > 15).map(p => +p.Z);
  if (!mid.length || !lft.length || !rgt.length) return null;
  return Math.max(0, Math.min(Math.max(...lft), Math.max(...rgt)) - Math.min(...mid));
}
function _hyOsmNear(osm, lat, lng) {
  const { kx, ky } = _hyM(lat); let best = null;
  osm.forEach(f => { const p = f.properties || {}, walk = c => (typeof c[0] === 'number' ? [c] : c.flatMap(walk)), pts = walk(f.geometry.coordinates);
    let dist = Infinity; for (let i = 1; i < pts.length; i++) { const ax = pts[i - 1][0] * kx, ay = pts[i - 1][1] * ky, bx = pts[i][0] * kx, by = pts[i][1] * ky, px = lng * kx, py = lat * ky, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0; dist = Math.min(dist, Math.hypot(px - ax - t * dx, py - ay - t * dy)); }
    if (dist < 150 && (!best || dist < best.dist)) best = { dist, name: p.name || '', kind: p.waterway === 'river' ? 'река' : p.waterway === 'stream' ? 'ручей' : 'водоток' }; });
  return best;
}
// список кандидатов: галочки, название и тип правятся; на карте — точки и линии стока
function hyFindList() {
  const F = HY._fd; if (!F) return;
  const n = F.cand.filter(c => c.on).length, nEx = F.cand.filter(c => c.exist).length;
  showModal(`🔎 Найдено пересечений: ${F.cand.length}`, `<div class="hyd">
    <div class="hyd-help">Трасса «${esc(F.layer)}». Отметьте нужные — щелчок по строке показывает место на карте. Отмечены похожие на русло: <b>врез от 0,5 м</b>, водосбор от 1 км² или водоток есть в OSM; остальные часто ложные (плоская тундра, болото) — проверьте на снимке. Площадь — <b>оценка</b> в полосе расчёта; точную посчитайте в карточке («Расходы → 📡 По рельефу»).${nEx ? ` Уже есть в списке: ${nEx} (сняты).` : ''}${F.errs.length ? `<br><span style="color:#b45309">Не все участки посчитаны: ${esc(F.errs.join('; '))}</span>` : ''}</div>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:4px 0"><a href="#" onclick="HY._fd.cand.forEach(c=>c.on=!c.exist);hyFindList();return false">отметить все новые</a><a href="#" onclick="HY._fd.cand.forEach(c=>c.on=false);hyFindList();return false">снять все</a>
      <a href="#" onclick="HY._fd.cand.forEach(c=>c.on=!c.exist&&((c.cut!=null&&c.cut>=HY_CUT_MIN)||(c.A||0)>=1||!!c.osm));hyFindList();return false" title="Врез от 0,5 м, или водосбор от 1 км², или есть в OSM">отметить похожие на русло</a>
      <label style="display:flex;gap:5px;align-items:center">отметить с водосбором от <select onchange="const v=+this.value;HY._fd.cand.forEach(c=>c.on=!c.exist&&(c.A||0)>=v);hyFindList()"><option value="">—</option>${[0.05, 0.1, 0.2, 0.5, 1, 5].map(v => `<option value="${v}">${String(v).replace('.', ',')} км²</option>`).join('')}</select></label></div>
    <div class="hy-tblwrap" style="max-height:52vh;overflow:auto"><table class="hy-tbl hy-fd-t"><thead><tr><th></th><th>№</th><th>ПК</th><th>Название</th><th>Тип</th><th>Водосбор ≈, км²</th><th title="Насколько место пересечения ниже рельефа по сторонам (± 60 м вдоль трассы): у настоящего русла — заметный, у ложных линий стока на плоской тундре — сантиметры">Врез, м</th><th></th></tr></thead><tbody>
      ${F.cand.map((c, i) => `<tr class="${c.exist ? 'ex' : ''}" onclick="hyFindShow(${i})"><td onclick="event.stopPropagation()"><input type="checkbox" ${c.on ? 'checked' : ''} onchange="HY._fd.cand[${i}].on=this.checked;hyFindCount()"></td><td>${i + 1}</td><td>${hyPkFmt(Math.round(c.s * 100) / 100)}</td>
        <td onclick="event.stopPropagation()"><input value="${escAttr(c.name)}" onchange="HY._fd.cand[${i}].name=this.value"></td>
        <td onclick="event.stopPropagation()"><select onchange="HY._fd.cand[${i}].kind=this.value">${['ложбина', 'ручей', 'река', 'протока', 'водоток'].map(k => `<option ${c.kind === k ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
        <td class="r">${c.A != null ? hyF(c.A, c.A < 1 ? 3 : 2) : '—'}</td><td class="r ${c.cut != null && c.cut < HY_CUT_MIN ? 'hy-fd-lo' : ''}">${c.cut != null ? hyF(c.cut, 1) : '—'}</td><td>${c.exist ? `<span class="hyn-note">уже есть: ${esc(c.exist.name || '')}</span>` : c.osm && c.osm.name ? '<span class="hyn-note">имя из OSM</span>' : ''}</td></tr>`).join('')}</tbody></table></div>
    <label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" id="hy-fd-sec" ${localStorage.getItem('hydro_find_sec') === '0' ? '' : 'checked'}> сразу построить поперечник по рельефу вдоль трассы (± <select id="hy-fd-sl">${[50, 100, 200, 300].map(v => `<option ${v === 100 ? 'selected' : ''}>${v}</option>`).join('')}</select> м от пересечения)</label>
    <label style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="checkbox" id="hy-fd-sl2" ${localStorage.getItem('hydro_find_slope') === '0' ? '' : 'checked'}> сразу посчитать уклон по линии стока (± 150–600 м вдоль русла по площади; потом можно поправить на карте или ввести вручную)</label>
    <div id="hy-fd-st2"></div></div>`,
    [{ label: 'Закрыть', cls: 'bs', fn: hyFindClose }, { label: '↺ Искать заново', cls: 'bs', fn: hyFindOpen }, { label: `＋ Создать отмеченные (${n})`, cls: 'bp', fn: hyFindCreate }]);
  hyWide(760); document.getElementById('mov').classList.add('side');   // окно сбоку — карта с найденными местами видна
  hyFindMap();
}
function hyFindCount() { const n = HY._fd.cand.filter(c => c.on).length, b = [...document.querySelectorAll('#mft .btn')].find(x => /Создать/.test(x.textContent)); if (b) b.textContent = `＋ Создать отмеченные (${n})`; hyFindMap(); }
function hyFindMap() {
  if (HY._fdLay) { try { map.removeLayer(HY._fdLay); } catch (e) {} }
  if (typeof L === 'undefined' || !HY._fd) return;
  const g = L.layerGroup();
  HY._fd.cand.forEach((c, i) => {
    const col = c.exist ? '#9ca3af' : c.on ? '#0891b2' : '#f59e0b';
    if (c.flow) g.addLayer(L.polyline(c.flow.map(q => [q[1], q[0]]), { color: col, weight: 2, opacity: 0.7 }));
    g.addLayer(L.circleMarker([c.lat, c.lng], { radius: HY._fd.cur === i ? 11 : 7, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).bindTooltip(`${i + 1}. ${c.name} · ПК ${hyPkFmt(Math.round(c.s * 100) / 100)} · ≈${hyF(c.A, 3)} км²${c.cut != null ? ' · врез ' + hyF(c.cut, 1) + ' м' : ''}<br><i>щелчок — отметить / снять</i>`, { direction: 'top' })
      .on('click', () => { if (c.exist) return; c.on = !c.on; const cb = document.querySelectorAll('.hy-fd-t tbody tr')[i]; if (cb) { cb.querySelector('input[type=checkbox]').checked = c.on; cb.scrollIntoView({ block: 'nearest' }); } HY._fd.cur = i; hyFindCount(); }));
  });
  HY._fdLay = g.addTo(map);
}
function hyFindShow(i) {
  const c = HY._fd.cand[i]; HY._fd.cur = i;
  document.querySelectorAll('.hy-fd-t tbody tr').forEach((tr, k) => tr.classList.toggle('cur', k === i));
  try { map.setView([c.lat, c.lng], Math.max(map.getZoom(), 16)); } catch (e) {} hyFindMap();
}
function hyFindClose() { if (HY._fdLay) { try { map.removeLayer(HY._fdLay); } catch (e) {} HY._fdLay = null; } closeModal(); }
// часть линии трассы от s1 до s2 (м по трассе) → [[lat,lng]…]
function hyRouteSlice(lines, s1, s2) {
  for (const { c, pk0 } of lines) {
    const { kx, ky } = _hyM(c[0][1]); let acc = pk0; const out = [];
    const at = (i, t) => [c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t, c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t];
    for (let i = 1; i < c.length; i++) {
      const d = Math.hypot((c[i][0] - c[i - 1][0]) * kx, (c[i][1] - c[i - 1][1]) * ky), a = acc, b = acc + d;
      if (b >= s1 && a <= s2 && d > 0) { if (!out.length) out.push(at(i, Math.max(0, (s1 - a) / d))); if (b <= s2) out.push([c[i][1], c[i][0]]); else { out.push(at(i, (s2 - a) / d)); return out; } }
      acc = b;
    }
    if (out.length >= 2) return out;
  }
  return null;
}
async function hyFindCreate() {
  const F = HY._fd, sel = F.cand.filter(c => c.on); if (!sel.length) { toast('Ничего не отмечено', 'err'); return; }
  const withSec = document.getElementById('hy-fd-sec').checked, half = +document.getElementById('hy-fd-sl').value;
  const withSl = !!(document.getElementById('hy-fd-sl2') || {}).checked;
  try { localStorage.setItem('hydro_find_sec', withSec ? '1' : '0'); localStorage.setItem('hydro_find_slope', withSl ? '1' : '0'); } catch (e) {}
  const lines = F.lines || [];
  const st = document.getElementById('hy-fd-st2'), say = t => { if (st) st.innerHTML = t; };
  document.querySelectorAll('#mft .btn').forEach(b => { b.disabled = true; });
  let num = Math.max(0, ...(HY.rows || []).map(r => parseInt(r.num, 10)).filter(Number.isFinite)), made = 0, secOk = 0, slOk = 0;
  const ids = [];
  for (const [k, c] of sel.entries()) {
    say(`<div class="hyp-ok">⏳ ${k + 1} из ${sel.length}: ${esc(c.name)}${withSec ? ' — поперечник по рельефу…' : ''}${withSl ? ' — уклон…' : ''}</div>`);
    const data = { qmax: { A: c.A != null ? +(+c.A).toFixed(c.A < 1 ? 3 : 2) : undefined, src: { A: 'flowest' } }, src: {} };
    if (withSec && lines.length) {
      const ll = hyRouteSlice(lines, c.s - half, c.s + half);
      if (ll) try { const s = await hySampleLine(ll, 1);
        const raw = s.pts.map(p => ({ x: +p.x.toFixed(2), Z: +(+p.Z).toFixed(2) })); let sp = hySimplify(raw, 0.05); if (sp.length < 3) sp = hySimplify(raw, 0.005); if (sp.length < 3) sp = raw;
        if (sp.length >= 3) { data.section = sp; data.section_line = ll; data.src.section = 'sputnik'; data.section_note = `по рельефу ArcticDEM вдоль трассы${s.geoid ? ', БСВ-77' : ''}${s.ground && s.ground.pct > 0 ? ', лес/постройки убраны' : ''}, ${hyF(s.len, 0)} м`; secOk++; } } catch (e) {}
    }
    if (withSl && c.feat && c.feats) try {
      const ll = hyFlowSlice(hyFlowPath(c.feats, c.feat), c.lat, c.lng, hySlopeHalf(c.A || 0));
      const sl = ll && await hySlopeCalc(ll);
      if (sl && !sl.err && sl.I > 0) { data.segments = [{ name: '1', I: sl.I, slope_line: ll, slope_len: sl.len, slope_dz: sl.dz, slope_how: 'flowauto' }]; data.src.I0 = 'flowauto'; slOk++; }
    } catch (e) {}
    const body = { site_id: HY.siteId, name: c.name, kind: c.kind, num: String(++num), lat: +c.lat.toFixed(7), lng: +c.lng.toFixed(7), pk: hyPkFmt(Math.round(c.s * 100) / 100), route_name: F.layer, data };
    const j = await fetch(`${API}/hydro/crossings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json()).catch(() => null);
    if (j && j.id) { made++; ids.push(j.id); }
  }
  hyFindClose(); await hyLoadRows(); hyRender();
  // «↩ Отменить» — удалить все созданные этим нажатием (10 с)
  if (ids.length) showUndoBar(`💧 Создано водотоков: ${made}${withSec ? ` · с поперечником: ${secOk}` : ''}${withSl ? ` · с уклоном: ${slOk}` : ''} — площадь оценочная, уточните в «Расходах»`, async () => {
    for (const id of ids) await fetch(`${API}/hydro/crossings/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (ids.includes(HY.card)) HY.card = null;
    await hyLoadRows(); hyRender();
  });
}
