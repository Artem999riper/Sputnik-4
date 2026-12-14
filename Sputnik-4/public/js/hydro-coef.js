// ═══════════════════════════════════════════════════════════
// hydro-coef.js — коэффициенты методик прямо в шагах карточки водотока («Расходы», «Размыв», «Берега»).
// Общие нормативы (app_settings.hydro_norms, «⚙» у администратора) — умолчание; гидролог меняет значения
// для конкретного водотока: data.norms поверх общих (в том же виде: {группа: {ключ: {value…}}}).
// Заданное для водотока считается проверенным (гидролог взял его из методики) — ⚠ по нему не ставится.
// ═══════════════════════════════════════════════════════════
const _hycMerge = (a, b) => { if (!b || typeof b !== 'object') return a; Object.keys(b).forEach(k => { if (b[k] == null) return; if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) _hycMerge(a[k], b[k]); else a[k] = b[k]; }); return a; };
// нормативы для водотока: общие + заданные для него
function hyNormsOf(r) {
  const o = r && r.data && r.data.norms;
  if (!o || !Object.keys(o).length) return HY.norms;
  const key = JSON.stringify(o);
  if (r._nk !== key || r._nb !== HY.norms) { r._nk = key; r._nb = HY.norms; r._nn = hydroNorms(_hycMerge(JSON.parse(JSON.stringify(HY.normsOver || {})), o)); }
  return r._nn;
}
const _hycNum = s => { const v = +String(s).replace(',', '.').trim(); return String(s).trim() !== '' && Number.isFinite(v) ? v : null; };
const _hycPairs = s => String(s).trim().split(/\s+/).filter(Boolean).map(t => t.split(':'));
// поля по группам: [ключ, подпись, показать(N-группа) → строка, разобрать(строка) → объект для data.norms или null]
const HY_COEF = {
  qmax: { title: 'Максимальные расходы (' + (typeof HYDRO_QDOC !== 'undefined' ? HYDRO_QDOC : 'СП 529') + ')', f: [
    ['h0', 'h₀ — слой половодья, мм'], ['K0', 'K₀ — дружность половодья'], ['Cv', 'Cv'], ['CsCv', 'Cs/Cv'], ['n', 'n — показатель редукции'], ['A1', 'A₁ — доп. площадь, км²'],
    ['mu', 'μ по обеспеченности — «1:0.98 2:0.98 …»', N => Object.entries(N.mu.value).map(([p, v]) => p.replace('%', '') + ':' + v).join(' '),
      s => { const m = {}; _hycPairs(s).forEach(([p, v]) => { if (p && _hycNum(v) != null) m[p.replace('%', '') + '%'] = _hycNum(v); }); return Object.keys(m).length ? { value: m } : null; }, 1],
    ['kcv', 'KCv по площади — «до площади:значение», ∞ — дальше', N => N.kcv.value.map(([a, v]) => (a >= 1e11 ? '∞' : a) + ':' + v).join(' '),
      s => { const k = []; _hycPairs(s).forEach(([a, v]) => { const A = a === '∞' ? 1e12 : _hycNum(a); if (A != null && _hycNum(v) != null) k.push([A, _hycNum(v)]); }); return k.length ? { value: k.sort((x, y) => x[0] - y[0]) } : null; }, 1]] },
  qmin: { title: 'Минимальный сток (Q = a·A^b)', f: [
    ['ab', 'a:b для ' + (typeof HYDRO_QMIN_P !== 'undefined' ? HYDRO_QMIN_P.join(', ') : '75%, 80%, 95%, 97%') + ' через пробел', N => HYDRO_QMIN_P.map(p => (N.ab.value[p] || []).join(':')).join(' '),
      s => { const v = _hycPairs(s).map(t => t.map(_hycNum)), ab = {}; HYDRO_QMIN_P.forEach((p, i) => { if (v[i] && v[i].length === 2 && v[i].every(x => x != null)) ab[p] = v[i]; }); return Object.keys(ab).length === HYDRO_QMIN_P.length ? { value: ab } : null; }, 1]] },
  scour: { title: 'Размыв дна (ВСН 163-83)', f: [
    ['kg', 'kг — высота гряд'], ['A', 'Множитель в Δг'], ['delta', 'δг — точность глубин, м'],
    ['minDh', 'Мин. размыв, м (пусто — не применять)', N => (N.minDh.enabled ? String(N.minDh.value) : ''),
      s => (String(s).trim() === '' ? { enabled: false } : _hycNum(s) != null ? { value: _hycNum(s), enabled: true } : null)]] },
  bank: { title: 'Смещение берега', f: [
    ['periods', 'Сроки прогноза, лет — через запятую', N => N.periods.value.join(', '), s => { const v = String(s).split(/[,;\s]+/).map(_hycNum).filter(x => x > 0); return v.length ? { value: v } : null; }],
    ['kTable', 'k по углу α₀ — «угол:k» через пробел', N => N.kTable.points.map(p => p.join(':')).join(' '),
      s => { const p = _hycPairs(s).map(t => t.map(_hycNum)).filter(t => t.length === 2 && t.every(x => x != null)).sort((a, b) => a[0] - b[0]); return p.length >= 2 ? { points: p } : null; }, 1]] },
};
const _hyCoefShow = (f, N) => (f[2] ? f[2](N) : String(N[f[0]].value));
const _hyCoefParse = (f, s) => (f[3] ? f[3](s) : _hycNum(s) != null ? { value: _hycNum(s) } : null);
// блок «⚙ Коэффициенты методики» для шага: groups — ['qmax', 'qmin'] и т.п.
function hyCoefBlock(r, groups) {
  const own = ((r.data || {}).norms) || {}, N = hyNormsOf(r), G = HY.norms;
  const nOwn = groups.reduce((s, g) => s + Object.keys(own[g] || {}).length, 0);
  const body = groups.map(g => { const C = HY_COEF[g]; return `<div class="hyc-g"><div class="hyc-t">${esc(C.title)}</div><div class="hy-grid3">${C.f.map(f => {
    const mine = own[g] && own[g][f[0]] != null, gv = _hyCoefShow(f, G[g]);
    return `<div class="fg"${f[4] ? ' style="grid-column:1/-1"' : ''}><label title="${escAttr(((G[g][f[0]] || {}).source) || '')}">${esc(f[1])}${mine ? ` <a href="#" class="hyc-own" onclick="hyCoefSet(${jsq(r.id)},'${g}','${f[0]}',null);return false" title="Вернуть общее значение: ${escAttr(gv || '—')}">✎ для водотока ↺</a>` : ''}</label>
      <input value="${escAttr(_hyCoefShow(f, N[g]))}" ${mine ? 'style="border-color:#d97706;background:#fffbeb"' : ''} placeholder="${escAttr(gv)}" onchange="hyCoefSet(${jsq(r.id)},'${g}','${f[0]}',this.value)"></div>`; }).join('')}</div></div>`; }).join('');
  return `<details class="hyp-det"${nOwn ? ' open' : ''}><summary>⚙ Коэффициенты методики${nOwn ? ` — <b style="color:#b45309">изменено для этого водотока: ${nOwn}</b>` : ' — как в общих нормативах'}</summary>
    <div class="vl-hint" style="margin:4px 0 6px">Значения из общих нормативов; поменяйте здесь — изменится только для этого водотока (жёлтым; ↺ — вернуть общее). Наведите на название — источник.${nOwn ? ` <a href="#" onclick="hyCoefReset(${jsq(r.id)},${escAttr(JSON.stringify(groups))});return false">↺ Все — как в общих</a>` : ''} · <a href="#" onclick="hyNormsOpen();return false">⚙ Общие нормативы</a></div>${body}</details>`;
}
function hyCoefSet(id, g, k, s) {
  const r = HY.rows.find(x => x.id === id); if (!r) return;
  const d = r.data = r.data || {}, own = d.norms = d.norms || {}, f = HY_COEF[g].f.find(x => x[0] === k);
  if (s == null || _hyCoefShow(f, HY.norms[g]) === String(s).trim()) { if (own[g]) delete own[g][k]; }
  else {
    const v = _hyCoefParse(f, s);
    if (!v) { toast('Не понял значение — пример в подписи поля', 'err'); hyRender(); return; }
    (own[g] = own[g] || {})[k] = Object.assign(v, { verified: true, source: 'задано для водотока' });
  }
  if (own[g] && !Object.keys(own[g]).length) delete own[g];
  if (!Object.keys(own).length) delete d.norms;
  hySaveData(r);
}
function hyCoefReset(id, groups) {
  const r = HY.rows.find(x => x.id === id); if (!r || !r.data || !r.data.norms) return;
  groups.forEach(g => delete r.data.norms[g]); if (!Object.keys(r.data.norms).length) delete r.data.norms;
  hySaveData(r, '↺ Коэффициенты — как в общих нормативах');
}
