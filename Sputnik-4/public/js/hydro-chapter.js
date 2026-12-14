// ═══ Гидрология: глава отчёта целиком (Word) ═══
// Текст раздела по шаблону с подставленными цифрами объекта (сколько и каких водотоков, диапазоны площадей,
// расходов, уровней, размыва), сводные таблицы (перечень, максимальные расходы, уровни, размыв, смещение берега,
// минимальный сток) и — по желанию — гидравлический расчёт по каждому створу (графики и таблицы).
// Это черновик главы: текст правится в Word; цифры — из «Спутника» на момент выгрузки.
const HY_CH_PARTS = [
  ['list', 'Перечень пересекаемых водотоков'], ['qmax', 'Максимальные расходы воды'], ['levels', 'Расчётные уровни и скорости'],
  ['scour', 'Наибольший размыв дна'], ['bank', 'Смещение берегов (если считалось)'], ['qmin', 'Минимальный сток (если считался)'],
  ['hyd', 'Гидравлический расчёт по каждому створу — графики и таблицы (документ станет большим)'],
];
function hyChapterOpen() {
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_chapter') || '{}'); } catch (e) {}
  const on = k => (o.parts ? o.parts.includes(k) : k !== 'hyd');
  showModal('📘 Глава отчёта в Word', `<div class="hyd">
    <div class="hyd-help">Раздел «Гидрологические условия» целиком: текст по шаблону с цифрами объекта и сводные таблицы. Текст — черновик: проверьте и поправьте в Word. Цифры берутся из карточек водотоков на момент выгрузки.</div>
    <div class="hy-grid"><div class="fg"><label>Номер раздела</label><input id="hy-ch-n" value="${escAttr(o.n ?? '5')}" placeholder="5"></div>
      <div class="fg"><label>Заголовок</label><input id="hy-ch-t" value="${escAttr(o.t || 'Гидрологические условия')}"></div></div>
    ${hyOutSelLine('ch')}
    <div class="fg"><label>Что включить</label>${HY_CH_PARTS.map(([k, t]) => `<label style="display:flex;gap:6px;align-items:center;font-weight:400;margin:3px 0"><input type="checkbox" class="hy-ch-p" value="${k}" ${on(k) ? 'checked' : ''}> ${t}</label>`).join('')}</div>
    ${(n => (n ? `<div class="hy-wl">⚠ У ${plRu(n, 'водотока', 'водотоков', 'водотоков')} есть замечания проверки — посмотрите их до выгрузки.</div>` : ''))(hyOutRows().filter(r => hyChecks(r).length).length)}</div>`,
    [{ label: 'Отмена', cls: 'bs', fn: closeModal }, { label: '📘 Сформировать', cls: 'bp', fn: hyChapterWord }]);
  hyWide(620);
}
// таблица Word с строками-группами (трасса) на всю ширину
function _hyChTable(head, rows, fs = 9.5) {
  const td = `border:1px solid #000;padding:2px 4px;font-size:${fs}pt`, th = td + ';background:#e7eef8;font-weight:bold;text-align:center';
  return `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:4pt 0 10pt;width:100%"><tr>${head.map(h => `<td style="${th}">${esc(h)}</td>`).join('')}</tr>${rows.map(r => Array.isArray(r) ? `<tr>${r.map((v, i) => `<td style="${td};text-align:${i < 2 || /[а-яё]{3}/i.test(String(v)) ? 'left' : 'center'}">${esc(v)}</td>`).join('')}</tr>` : `<tr><td colspan="${head.length}" style="${td};font-weight:bold;font-style:italic">${esc(r.group)}</td></tr>`).join('')}</table>`;
}
const _hyP = t => `<p style="font-size:12pt;text-indent:1.25cm;text-align:justify;margin:0 0 6pt;line-height:1.3">${t}</p>`;
const _hyH = t => `<p style="font-size:13pt;font-weight:bold;margin:12pt 0 6pt">${t}</p>`;
const _hyTT = t => `<p style="font-size:11pt;margin:8pt 0 2pt">${t}</p>`;
const _hyRu = (v, d = 2) => (v == null || !Number.isFinite(+v) ? '—' : (+v).toFixed(d).replace('.', ','));
const _hyRange = (arr, d, u) => { const v = arr.filter(Number.isFinite); if (!v.length) return ''; const a = Math.min(...v), b = Math.max(...v); return a === b ? `${_hyRu(a, d)} ${u}` : `от ${_hyRu(a, d)} до ${_hyRu(b, d)} ${u}`; };
const _hyNm = r => `${r.name || 'водоток'}${r.num ? ` (створ ${r.num})` : ''}`;

// текст и таблицы главы (без Word — тестируется отдельно)
function hyChapterBody(o) {
  const N = o.n ? String(o.n).trim() + '.' : '', has = k => o.parts.includes(k), rows = []; hyOrdered(hyOutRows()).forEach(g => g.items.forEach(r => rows.push(r)));
  const routes = [...new Set(rows.map(r => r.route_name).filter(Boolean))], site = (sites || []).find(x => x.id === HY.siteId);
  const cnt = k => rows.filter(r => r.kind === k).length, kinds = [['река', 'река', 'реки', 'рек'], ['ручей', 'ручей', 'ручья', 'ручьёв'], ['ложбина', 'ложбина', 'ложбины', 'ложбин'], ['протока', 'протока', 'протоки', 'проток'], ['водоток', 'водоток', 'водотока', 'водотоков']]
    .map(([k, a, b, c]) => (cnt(k) ? plRu(cnt(k), a, b, c) : '')).filter(Boolean);
  let sec = 0, tab = 0;
  const S = t => _hyH(`${N}${++sec} ${t}`), T = t => _hyTT(`Таблица ${N}${++tab} — ${t}`);
  let h = `<p style="font-size:14pt;font-weight:bold;margin:0 0 10pt">${esc(o.n ? String(o.n).trim() + ' ' : '')}${esc(o.t || 'Гидрологические условия')}</p>`;
  // общие сведения
  const A = rows.map(r => hyN(((r.data || {}).qmax || {}).A));
  h += S('Общие сведения');
  h += _hyP(`${routes.length ? `Трасс${routes.length > 1 ? 'ы' : 'а'} ${routes.map(x => `«${esc(x)}»`).join(', ')}` : 'Трасса'}${site ? ` (объект «${esc(site.name)}»)` : ''} пересекает ${plRu(rows.length, 'водный объект', 'водных объекта', 'водных объектов')}${kinds.length ? `: ${kinds.join(', ')}` : ''}. ${has('list') ? `Перечень пересечений с пикетами и основными характеристиками приведён в таблице ${N}1.` : ''}`);
  if (A.some(Number.isFinite)) h += _hyP(`Площади водосборов в створах пересечений составляют ${_hyRange(A, 2, 'км²')}. Площади определены по цифровой модели рельефа ArcticDEM${rows.some(r => (((r.data || {}).qmax || {}).src || {}).A === 'flowest') ? ' (для части водотоков — оценочно, по линиям стока)' : ''}.`);
  if (has('list')) {
    h += T('Перечень пересекаемых водных объектов');
    const withL = rows.some(r => { const q = (r.data || {}).qmax || {}; return q.L != null || q.Ltot != null; });   // длины рек — столбцами, если посчитаны
    const L = []; hyOrdered(hyOutRows()).forEach(g => { if (g.route && routes.length > 1) L.push({ group: g.route }); g.items.forEach((r, i) => { const s = hyScourOf(r), hy = hyHydOf(r), q = hyQmaxOf(r), qq = (r.data || {}).qmax || {}; L.push([String(L.filter(Array.isArray).length + 1), r.num || '', r.name || '', r.kind || '', r.pk || '', _hyRu(hyN(qq.A), 2), ...(withL ? [_hyRu(hyN(qq.L), 1).replace('—', ''), qq.Ltot != null ? (qq.Ltot_ge ? '≥ ' : '') + _hyRu(hyN(qq.Ltot), 1) : ''] : []), q.ok ? _hyRu(q.Q['1%'], 2) : '', hy && hy.ok && hy.levels['1%'] ? _hyRu(hy.levels['1%'].H, 2) : '', s.ok ? _hyRu(s.hr, 2) : '']); }); });
    h += _hyChTable(['№', 'Створ', 'Водный объект', 'Тип', 'ПК', 'Площадь водосбора, км²', ...(withL ? ['Длина до створа, км', 'Длина реки, км'] : []), 'Q 1 %, м³/с', 'Н 1 %, мБС', 'Глубина размыва, м'], L);
  }
  // максимальные расходы
  if (has('qmax')) {
    const qr = rows.map(r => [r, hyQmaxOf(r)]).filter(([, q]) => q.ok), q1 = qr.map(([, q]) => +q.Q['1%']);
    h += S('Максимальные расходы воды');
    h += _hyP(`Максимальные расходы воды весеннего половодья для неизученных водотоков определены по ${HYDRO_QDOC} «Определение основных расчётных гидрологических характеристик» (для малых водотоков — по формуле предельной интенсивности стока, для ложбин — по упрощённой схеме) с учётом озёрности, заболоченности и лесистости водосборов. ${qr.length ? `Расходы 1 % обеспеченности составляют ${_hyRange(q1, 2, 'м³/с')}.` : 'Расходы не рассчитаны — не заданы площади водосборов.'}`);
    const manual = rows.filter(r => ['manual', 'import'].includes(((r.data || {}).src || {}).Q));
    if (manual.length) h += _hyP(`Для ${plRu(manual.length, 'водотока', 'водотоков', 'водотоков')} (${manual.map(r => esc(_hyNm(r))).join(', ')}) расходы приняты по исходным данным.`);
    // водотоки и ложбины — отдельными таблицами (разные схемы расчёта)
    [[qr.filter(([r]) => !hyIsLog(r)), 'qmaxG', 'Водный объект'], [qr.filter(([r]) => hyIsLog(r)), 'qmaxD', 'Ложбина']].forEach(([list, k, col]) => {
      if (!list.length) return;
      h += T(esc(hyTitle(k))); h += _hyChTable(['Створ', col, 'ПК', 'А, км²', ...HYDRO_QMAX_P.map(p => `Q ${p}, м³/с`)], list.map(([r, q]) => [r.num || '', r.name || '', r.pk || '', _hyRu(q.A ?? hyN(((r.data || {}).qmax || {}).A), 2), ...HYDRO_QMAX_P.map(p => _hyRu(q.Q[p], 2))]));
    });
  }
  // уровни
  if (has('levels')) {
    const lr = rows.map(r => [r, hyHydOf(r)]).filter(([, x]) => x && x.ok && x.levels['1%']);
    h += S('Расчётные уровни воды и скорости течения');
    h += _hyP(`Уровни воды расчётной обеспеченности определены по кривым расходов Q = f(H), построенным по морфометрическим профилям створов. Средние скорости течения вычислены по формуле Шези с коэффициентом по Маннингу (V = R^2/3·I^1/2 / n); уклоны водной поверхности приняты по цифровой модели рельефа и данным изысканий, коэффициенты шероховатости — по характеристике русел и пойм. ${lr.length ? `Уровни 1 % обеспеченности — ${_hyRange(lr.map(([, x]) => x.levels['1%'].H), 2, 'мБС')}; средние скорости при расходе 1 % — ${_hyRange(lr.map(([, x]) => x.levels['1%'].V), 2, 'м/с')}.` : ''}`);
    if (lr.length) { h += T('Расчётные уровни воды и средние скорости течения'); h += _hyChTable(['Створ', 'Водный объект', ...HY_P.map(p => `Н ${p}, мБС`), 'V 1 %, м/с'], lr.map(([r, x]) => [r.num || '', r.name || '', ...HY_P.map(p => (x.levels[p] ? _hyRu(x.levels[p].H, 2) : '')), _hyRu(x.levels['1%'].V, 2)])); }
  }
  // размыв
  if (has('scour')) {
    const sr = rows.map(r => [r, hyScourOf(r)]).filter(([, s]) => s.ok), mx = sr.slice().sort((a, b) => b[1].hr - a[1].hr)[0];
    h += S('Русловые деформации');
    h += _hyP(`Наибольший возможный размыв дна в створах пересечений определён по ВСН 163-83: от отметки уровня воды в створе на день съёмки вычитаются наибольшая глубина на участке перехода, сезонный размыв гряд Dг (пропорционально приращению глубины до уровня 5 % обеспеченности) и погрешность измерения глубин. ${sr.length ? `Глубина наибольшего размыва составляет ${_hyRange(sr.map(([, s]) => s.hr), 2, 'м')}${mx ? `, наибольшая — ${_hyRu(mx[1].hr, 2)} м (${esc(_hyNm(mx[0]))}, отметка ${_hyRu(mx[1].Hr, 2)} мБС)` : ''}.` : 'Расчёт размыва не выполнен — не хватает исходных данных.'}`);
    if (sr.length) { const H = _hyIHead(HY.norms); h += '<!--SR-LAND-->' + T(esc(hyTitle('scour'))) + _hyChTable(H.top.map((t, i) => (H.sub[i] ? `${t} ${H.sub[i]}` : t)), _hyIRows(), 8) + '<!--/SR-LAND-->'; }
  }
  // смещение берега
  const br = rows.filter(r => (r.data || {}).bank && r.data.bank.on);
  if (has('bank') && br.length) {
    const sh = br.map(r => hydroBankShift(r.data.bank, hyNormsOf(r))).filter(s => s.ok), L = sh.flatMap(s => s.L.map(x => x.L));
    h += S('Плановые деформации русел');
    h += _hyP(`На ${plRu(br.length, 'пересечении', 'пересечениях', 'пересечениях')} трасса проходит через излучины с признаками плановых деформаций. Максимальное смещение берега за период прогноза определено по скорости плановых деформаций, принятой по аналогу, с учётом формы излучины и глубин; оно составляет ${_hyRange(L, 1, 'м')}.`);
    h += T(esc(hyTitle('bank'))) + _hyChTable(HY_BANK_HEAD, _hyBankRows(), 8.5) + _hyBankNotes().map(t => `<p style="font-size:10pt;margin:0">${esc(t)}</p>`).join('');
  }
  // минимальный сток
  if (has('qmin')) {
    const mr = rows.filter(r => !hyIsLog(r) && !((r.data || {}).qmax || {}).qminOff).map(r => [r, hyQminOf(r)]).filter(([, s]) => s.ok);
    if (mr.length) {
      h += S('Минимальный сток');
      h += _hyP(`Минимальные 30-суточные расходы воды летне-осенней межени определены по модулю минимального стока с учётом площади водосбора. Для водотоков с малой площадью водосбора в отдельные годы возможно пересыхание.`);
      h += T(esc(hyTitle('qmin'))) + _hyChTable(['Створ', 'Водоток', 'А, км²', ...HYDRO_QMIN_P.map(p => `Q ${p}, м³/с`)], mr.map(([r, s]) => [r.num || '', r.name || '', _hyRu(s.A, 2), ...HYDRO_QMIN_P.map(p => String(s.Q[p]).replace('.', ','))]));   // как в таблице К: значащие цифры, не «0,000»
    }
  }
  if (hyTitle('note')) h += `<p style="font-size:10pt;margin:6pt 0 0">${esc(hyTitle('note'))}</p>`;
  return h;
}
async function hyChapterWord() {
  const o = { n: document.getElementById('hy-ch-n').value, t: document.getElementById('hy-ch-t').value, parts: [...document.querySelectorAll('.hy-ch-p:checked')].map(x => x.value) };
  try { localStorage.setItem('hydro_chapter', JSON.stringify(o)); } catch (e) {}
  if (!hyOutRows().length) { toast(HY.rows.length ? 'Не выбрано ни одного водотока' : 'Водотоков нет', 'err'); return; }
  closeModal(); toast('⏳ Глава отчёта: текст и таблицы…', 'ok');
  let body = hyChapterBody(o);
  if (o.parts.includes('hyd')) {
    const list = []; hyOrdered(hyOutRows()).forEach(g => g.items.forEach(r => { const h = hyHydOf(r); if (h && h.ok) list.push([r, h]); }));
    if (list.length) { body += '<br clear="all" style="page-break-before:always">' + _hyH(esc(hyTitle('sheets'))); for (let i = 0; i < list.length; i++) body += (i ? '<br clear="all" style="page-break-before:always">' : '') + await hyHydWordBody(list[i][0], list[i][1]); }
  }
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  const s0 = (sites || []).find(x => x.id === HY.siteId);
  _srWord(body, `${o.n ? o.n + ' ' : ''}${o.t || 'Гидрологические условия'} — ${String(s0 ? s0.name : '')}`.replace(/[\\/:*?"<>|]+/g, '_'));
}
