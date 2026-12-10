// ═══ Гидрология: проверка правдоподобия и состояние водотока ═══
// hyChecks(r) — замечания «так бывает редко, проверьте» (не ошибки расчёта, их показывают сами шаги):
// уровень выше краёв поперечника, расходы не по убыванию, нетипичные n и уклон, площадь не по типу водотока,
// оценочная площадь, размыв выше дна, скорость. Каждое — с шагом карточки, где поправить.
// hyStatus(r): 'todo' — расчёт размыва не готов (красный), 'warn' — готов, но есть замечания (жёлтый), 'ok' — зелёный.
const HY_STATUS_COL = { todo: '#dc2626', warn: '#eab308', ok: '#16a34a' };
const _hyChkCache = new Map();
function hyChecks(r) {
  if (!r) return [];
  const key = (r.kind || '') + '|' + JSON.stringify(r.data || {}) + '|' + JSON.stringify(HY.norms || {}).length, c = _hyChkCache.get(r.id);
  if (c && c.key === key) return c.out;
  const out = _hyChecks(r); _hyChkCache.set(r.id, { key, out }); return out;
}
function _hyChecks(r) {
  const out = [], d = (r && r.data) || {}, add = (step, text, lvl = 'warn') => out.push({ step, text, lvl });
  const sec = typeof hySectionOf === 'function' ? hySectionOf(d) : [], Uv = hyN(d.Uv);
  // поперечник и уровень на день съёмки
  if (sec.length >= 3) {
    const zl = sec[0].Z, zr = sec[sec.length - 1].Z, zmin = Math.min(...sec.map(p => p.Z));
    if (Uv != null && Uv <= zmin) add('scour', `Уровень воды ${hyF(Uv)} не выше самой низкой точки поперечника ${hyF(zmin)} — воды в створе нет; проверьте уровень или поперечник`, 'err');
    if (Uv != null && Uv >= Math.min(zl, zr)) add('section', `Уровень воды ${hyF(Uv)} выше края поперечника (${hyF(Math.min(zl, zr))}) — продлите поперечник на пойму`);
    const h = typeof hyHydOf === 'function' ? hyHydOf(r) : null, l1 = h && h.ok && h.levels && h.levels['1%'];
    if (l1 && l1.H > Math.min(zl, zr) - 0.05) add('section', `Уровень 1 % (${hyF(l1.H)}) доходит до края поперечника (${hyF(Math.min(zl, zr))}) — вода выходит за профиль, продлите поперечник`);
    if (l1 && l1.V > 4) add('levels', `Скорость при 1 % ${hyF(l1.V)} м/с — очень большая для равнинного водотока; проверьте уклон и шероховатость`);
  }
  // расходы: Q1% ≥ Q2% ≥ Q5% ≥ Q10%
  const q = typeof hyQForHyd === 'function' ? hyQForHyd(r) : (d.Q || {}), P = ['1%', '2%', '3%', '5%', '10%'].filter(p => q && Number.isFinite(+q[p]));
  for (let i = 1; i < P.length; i++) if (+q[P[i]] > +q[P[i - 1]] + 1e-9) { add('flow', `Q${P[i]} (${q[P[i]]}) больше Q${P[i - 1]} (${q[P[i - 1]]}) — расходы редкой обеспеченности должны быть больше`, 'err'); break; }
  // площадь водосбора и тип
  const qm = d.qmax || {}, A = hyN(qm.A), kind = r.kind || '';
  if (A != null) {
    if (kind === 'река' && A < 10) add('flow', `Площадь водосбора ${hyF(A, 2)} км² мала для реки — проверьте тип или площадь`);
    if (kind === 'ложбина' && A > 5) add('flow', `Площадь ${hyF(A, 1)} км² велика для ложбины — это, скорее, ручей`);
    if (kind === 'ручей' && A > 300) add('flow', `Площадь ${hyF(A, 0)} км² велика для ручья — это, скорее, река`);
    if ((qm.src || {}).A === 'flowest') add('flow', 'Площадь водосбора — оценка по линиям стока (поиск на трассе), обычно занижена — уточните «📡 По рельефу»');
    const st = qm.basin_stats; if (st && st.edge) add('flow', 'Водосбор упирается в край области расчёта — площадь может быть больше');
  }
  // участки: шероховатость и уклон
  (d.segments || []).forEach((g, i) => {
    const n = hyN(g.n), I = hyN(g.I), nm = `Участок ${g.name && g.name !== String(i + 1) ? g.name : i + 1}`;
    if (n != null && (n < 0.02 || n > 0.25)) add('levels', `${nm}: шероховатость n = ${n} — нетипично (русла 0,025–0,08, поймы до 0,2)`);
    if (I != null && I > 30) add('levels', `${nm}: уклон ${I} ‰ — очень крутой для равнинного водотока; проверьте линию уклона`);
    if (I != null && I > 0 && I < 0.01) add('levels', `${nm}: уклон ${I} ‰ — почти ноль, уровни выйдут завышенными`);
  });
  // размыв
  const s = typeof hyScourOf === 'function' ? hyScourOf(r) : null, Zb = hyN(d.Zbed);
  if (s && s.ok && Zb != null && s.Hr > Zb + 0.005) add('scour', `Отметка наибольшего размыва ${hyF(s.Hr)} выше дна ${hyF(Zb)} — проверьте глубины и уровни`, 'err');
  if (s && s.ok && s.hr > 10) add('scour', `Глубина размыва ${hyF(s.hr)} м — очень большая; проверьте наибольшую глубину на участке`);
  // Н5 вручную сильно расходится с расчётом
  const h = typeof hyHydOf === 'function' ? hyHydOf(r) : null, H5c = h && h.ok && h.levels && h.levels['5%'] ? h.levels['5%'].H : null, H5 = hyN(d.H5);
  if (H5c != null && H5 != null && ['manual', 'import'].includes((d.src || {}).H5) && Math.abs(H5 - H5c) > 0.5) add('scour', `Н5% введён ${hyF(H5)}, а по расчёту уровней ${hyF(H5c)} — расхождение больше 0,5 м`);
  return out;
}
function hyStatus(r) {
  const s = typeof hyScourOf === 'function' ? hyScourOf(r) : null;
  if (!s || !s.ok) return 'todo';
  return hyChecks(r).length ? 'warn' : 'ok';
}
// блок замечаний для карточки (свёрнут; ошибки — красным)
function hyChecksHtml(r) {
  const c = hyChecks(r); if (!c.length) return '';
  const err = c.filter(x => x.lvl === 'err').length;
  const STEP = { place: 'Место', section: 'Поперечник', flow: 'Расходы', levels: 'Уровни', scour: 'Размыв', bank: 'Берега' };
  return `<details class="hyp-chk ${err ? 'err' : ''}" ${HY._chkOpen ? 'open' : ''} ontoggle="HY._chkOpen=this.open"><summary>⚠ Проверка: ${plRu(c.length, 'замечание', 'замечания', 'замечаний')}${err ? ` (серьёзных: ${err})` : ''}</summary>
    ${c.map(x => `<div class="hyp-chk-i ${x.lvl}"><span>${esc(x.text)}</span><a href="#" onclick="hyGo('${x.step}');return false">${STEP[x.step] || ''} →</a></div>`).join('')}</details>`;
}
