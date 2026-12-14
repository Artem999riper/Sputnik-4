// ═══════════════════════════════════════════════════════════
// hydro-out.js — окно «📦 Выгрузки»: все ведомости и листы гидрологической главы в одном месте
// и DXF для наложения на продольные профили трасс: у каждого створа по его ПК — линия Нразм
// (отметка предельного размыва) в пределах русла и линии смещения берега Lб по срокам прогноза.
// Координаты DXF: X — пикетаж, Y — отметка (в метрах) либо в мм листа по масштабам профиля.
// ═══════════════════════════════════════════════════════════
// ── готовность выгрузок: сколько водотоков готово и чего не хватает остальным (со ссылкой на шаг) ──
const _hyNeedScour = r => { const w = (hyScourOf(r).warnings.find(x => x.startsWith('⛔')) || '').replace(/^⛔\s*/, ''); return /5 %/.test(w) ? ['levels', 'нет уровня 5 % — посчитайте уровни или введите вручную'] : ['scour', (w || 'нет данных').replace(/^Нет /, 'нет ')]; };
const HY_READY = {
  qmaxG: { name: 'Максимальные расходы — водотоки', all: r => !hyIsLog(r), ok: r => hyQmaxOf(r).ok, need: () => ['flow', 'нет площади водосбора'], none: 'Нет водотоков (кроме ложбин).' },
  qmaxD: { name: 'Максимальные расходы — ложбины', all: hyIsLog, ok: r => hyQmaxOf(r).ok, need: () => ['flow', 'нет площади водосбора'], none: 'Нет ложбин — у водотока тип «ложбина» задаётся на шаге «Место».' },
  sheets: { name: 'Гидравлический расчёт створов', all: () => true, ok: r => !!(hyHydOf(r) || {}).ok,
    need: r => { if (hySectionOf(r.data || {}).length < 3) return ['section', 'нет поперечника']; const q = hyQForHyd(r); if (!(q && q['5%'] != null)) return ['flow', 'нет расходов']; const h = hyHydOf(r); return ['levels', ((h && h.warnings.find(w => w.startsWith('⛔'))) || 'не задан уклон или шероховатость').replace(/^⛔\s*/, '').replace(/^Участок \S+: не задан/, 'не задан')]; } },
  scour: { name: 'Расчёт наибольшего размыва дна', all: () => true, ok: r => hyScourOf(r).ok, need: _hyNeedScour },
  qmin: { name: 'Минимальный сток', all: r => !hyIsLog(r), ok: r => hyQminOf(r).ok, need: () => ['flow', 'нет площади водосбора'], none: 'Нет водотоков (кроме ложбин).' },
  bank: { name: 'Смещение берега', all: r => !!((r.data || {}).bank && r.data.bank.on), ok: r => hydroBankShift(r.data.bank, hyNormsOf(r)).ok,
    need: r => ['bank', (hydroBankShift(r.data.bank, hyNormsOf(r)).warnings.find(w => w.startsWith('⛔')) || 'не хватает данных').replace(/^⛔\s*/, '')],
    none: 'Ни у одного водотока не включено смещение берега — включите на шаге «↔️ Берега» карточки водотока (только где есть излучина и подмыв берегов).' },
  dxf: { name: 'DXF на профили трасс', all: () => true, ok: r => hyScourOf(r).ok && hyParseX(r.pk) !== '', need: r => (hyScourOf(r).ok ? ['place', 'нет пикета (ПК)'] : _hyNeedScour(r)) },
};
const HY_STEP_RU = { place: 'Место', section: 'Поперечник', flow: 'Расходы', levels: 'Уровни', scour: 'Размыв', bank: 'Берега' };
function hyReady(key) {
  const R = HY_READY[key], all = HY.rows.filter(R.all), okR = all.filter(R.ok);
  return { R, total: all.length, n: okR.length, missing: all.filter(r => !R.ok(r)).map(r => { const [step, text] = R.need(r); return { r, step, text }; }) };
}
function _hyMissLink(m) { return `<a href="#" onclick="closeModal();hyOpen(${jsq(m.r.id)},'${m.step}');return false">${esc(m.r.name || 'без названия')}${m.r.num ? ' (створ ' + esc(m.r.num) + ')' : ''}</a> — ${esc(m.text)} <span class="hyn-note">→ шаг «${HY_STEP_RU[m.step]}»</span>`; }
function hyReadyHtml(key) {
  const x = hyReady(key);
  if (!x.total) return `<div class="hyo-st no">${esc(x.R.none || 'Нет водотоков.')}</div>`;
  if (x.n === x.total) return `<div class="hyo-st ok">✓ готово: ${plRu(x.n, 'водоток', 'водотока', 'водотоков')}</div>`;
  return `<div class="hyo-st ${x.n ? 'part' : 'no'}">${x.n ? `⚠ готово ${x.n} из ${x.total}` : '⚠ пока не готово'}:</div>` +
    x.missing.slice(0, 3).map(m => `<div class="hyo-miss">${_hyMissLink(m)}</div>`).join('') + (x.missing.length > 3 ? `<div class="hyo-miss hyn-note">…и ещё ${x.missing.length - 3}</div>` : '');
}
// перед выгрузкой: 0 готовых — объяснить, что сделать; часть — спросить
async function hyReadyGate(key, partialMsg) {
  const x = hyReady(key);
  if (!x.n) {
    showModal(`⚠ ${x.R.name} — пока нечего выгружать`, `<div style="font-size:13px;line-height:1.55">${!x.total ? esc(x.R.none || 'Нет водотоков.') : `Ни один водоток ещё не готов. Что сделать:<div style="margin-top:6px">${x.missing.slice(0, 12).map(m => `<div>• ${_hyMissLink(m)}</div>`).join('')}${x.missing.length > 12 ? `<div class="hyn-note">…и ещё ${x.missing.length - 12}</div>` : ''}</div>`}</div>`, [{ label: 'Понятно', cls: 'bp', fn: closeModal }]);
    hyWide(620); return false;
  }
  if (x.n < x.total) return await confirmDlg(`${x.R.name}: готово ${x.n} из ${x.total}. ${partialMsg || 'Остальные будут в таблице пустыми строками.'} Чего не хватает — видно в окне «📦 Выгрузки». Выгрузить сейчас?`);
  return true;
}
function hyOutHtml() {
  const has = f => HY.rows.some(f), withScour = HY.rows.filter(r => hyScourOf(r).ok).length, bankOn = r => (r.data || {}).bank && r.data.bank.on;
  const btn = fn => t => `<button class="btn bs bxs" onclick="${fn}">${t}</button>`, B = (fn, t) => btn(fn)(t);
  const routes = [...new Set(HY.rows.map(r => r.route_name || ''))];
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_dxf') || '{}'); } catch (e) {}
  const row = (k, what, btns, rk) => `<tr><td style="white-space:normal"><div style="font-size:11px;color:var(--tx3)">${what}</div>
      <input value="${escAttr(hyTitle(k))}" onchange="hyTitleSet('${k}',this.value)" style="width:100%;font-size:12px;padding:3px 5px;border:1px solid var(--bd);border-radius:4px;background:var(--s2);color:var(--tx)" title="Заголовок в документе — можно дописать номер приложения своего отчёта">${rk ? hyReadyHtml(rk) : ''}</td><td style="vertical-align:top;padding-top:16px">${btns}</td></tr>`;
  const wr = HY.rows.filter(r => hyChecks(r).length);
  return `${wr.length ? `<div class="hy-wl">⚠ Замечания проверки у ${plRu(wr.length, 'водотока', 'водотоков', 'водотоков')}: ${wr.slice(0, 6).map(r => `<a href="#" onclick="closeModal();hyOpen(${jsq(r.id)});return false">${esc(r.name || 'без названия')}${r.num ? ' (' + esc(r.num) + ')' : ''}</a>`).join(', ')}${wr.length > 6 ? '…' : ''} — посмотрите перед выгрузкой.</div>` : ''}
    <div class="hy-ch-box"><div><b>📘 Глава отчёта целиком</b><div class="vl-hint" style="margin:2px 0 0">Текст раздела «Гидрологические условия» с цифрами объекта и все сводные таблицы — одним документом Word.</div></div><button class="btn bp bsm" onclick="hyChapterOpen()">📘 Глава в Word…</button></div>
    <div class="vl-hint">Заголовок каждого документа можно поправить под свой отчёт (например, дописать «Приложение Г»). Программа его запомнит.</div>
    <table class="hy-tbl" style="width:100%">
      ${row('qmaxG', 'Максимальные расходы — водотоки', B("hyExportQ('G','xlsx')", '📤 Excel') + ' ' + B("hyExportQ('G','docx')", '📄 Word'), 'qmaxG')}
      ${row('qmaxD', 'Максимальные расходы — ложбины', B("hyExportQ('D','xlsx')", '📤 Excel') + ' ' + B("hyExportQ('D','docx')", '📄 Word'), 'qmaxD')}
      ${row('sheets', 'Гидравлический расчёт створов: графики профиля и кривых, таблицы уровней', B('hySheetsWord()', '📄 Word') + ' ' + B('hySheetsPdf()', '🖨 Листы как в отчёте'), 'sheets')}
      ${row('scour', 'Расчёт наибольшего размыва дна', B("hyExportScour('xlsx')", '📤 Excel') + ' ' + B("hyExportScour('docx')", '📄 Word'), 'scour')}
      ${row('qmin', 'Минимальный сток', B("hyExportQ('K','xlsx')", '📤 Excel') + ' ' + B("hyExportQ('K','docx')", '📄 Word'), 'qmin')}
      ${row('bank', 'Смещение берега', B("hyExportBank('xlsx')", '📤 Excel') + ' ' + B("hyExportBank('docx')", '📄 Word') + ' ' + B('hyExportBankText()', '📝 Текст'), 'bank')}
      ${row('note', 'Примечание под таблицами (пусто — без примечания)', '')}
    </table>
    <div class="hy-box" style="margin-top:10px"><div class="hy-bt">📐 DXF на продольные профили трасс</div>
      <div class="vl-hint">У каждого водотока по его ПК: линия наибольшего размыва в пределах русла и линии смещения берега. Слои ГИДРО_РАЗМЫВ, ГИДРО_БЕРЕГ, ГИДРО_ПОДПИСИ; файл на каждую трассу.</div>
      <div class="hy-grid3" style="margin-top:6px">
        <div class="fg"><label>Единицы</label><select id="hy-dx-u"><option value="m" ${o.u !== 'mm' ? 'selected' : ''}>метры (X — пикетаж, Y — отметка)</option><option value="mm" ${o.u === 'mm' ? 'selected' : ''}>мм листа по масштабам</option></select></div>
        <div class="fg"><label>Масштаб по горизонтали 1:</label><input id="hy-dx-h" value="${escAttr(o.h || 2000)}"></div>
        <div class="fg"><label>Масштаб по вертикали 1:</label><input id="hy-dx-v" value="${escAttr(o.v || 200)}"></div>
        <div class="fg"><label>ПК начала чертежа, м</label><input id="hy-dx-x0" value="${escAttr(o.x0 || 0)}"></div>
        <div class="fg"><label>Условный горизонт, м</label><input id="hy-dx-y0" value="${escAttr(o.y0 || 0)}"></div>
        <div class="fg"><label>Трасса</label><select id="hy-dx-r"><option value="*">все (файл на каждую)</option>${routes.map(r => `<option value="${escAttr(r)}">${esc(r || '— без трассы —')}</option>`).join('')}</select></div>
      </div>
      ${hyReadyHtml('dxf')}<button class="btn bp bsm" style="margin-top:6px" onclick="hyProfilesDxf()">📐 Скачать DXF</button></div>`;
}
// ширина русла по урезу (Ув) из поперечника; null — нет данных
function hyWetWidth(r) {
  const d = r.data || {}, sec = hySectionOf(d), Uv = hyN(d.Uv);
  if (sec.length < 3 || Uv == null) return null;
  const w = hydroManningAt(sec, [{ x0: sec[0].x, x1: sec[sec.length - 1].x, n: 1, I: 1 }], Uv);
  return w.B > 0 ? w.B : null;
}
async function hyProfilesDxf() {
  if (!(await hyReadyGate('dxf', 'Неготовые в DXF не попадут.'))) return;
  const g = id => (document.getElementById(id) || {}).value, n = v => +String(v || '').replace(',', '.') || 0;
  const o = { u: g('hy-dx-u'), h: n(g('hy-dx-h')) || 2000, v: n(g('hy-dx-v')) || 200, x0: n(g('hy-dx-x0')), y0: n(g('hy-dx-y0')), r: g('hy-dx-r') };
  try { localStorage.setItem('hydro_dxf', JSON.stringify(o)); } catch (e) {}
  const X = m => (o.u === 'mm' ? (m - o.x0) * 1000 / o.h : m - o.x0), Y = z => (o.u === 'mm' ? (z - o.y0) * 1000 / o.v : z - o.y0), TH = o.u === 'mm' ? 2.5 : Math.max(0.5, 2.5 * o.h / 1000);
  const G = (c, v) => String(c).padStart(3, ' ') + '\n' + v + '\n';
  const line = (lay, col, x1, y1, x2, y2) => G(0, 'LINE') + G(8, lay) + G(62, col) + G(10, x1.toFixed(3)) + G(20, y1.toFixed(3)) + G(30, 0) + G(11, x2.toFixed(3)) + G(21, y2.toFixed(3)) + G(31, 0);
  const text = (x, y, s, rot = 0) => G(0, 'TEXT') + G(8, 'ГИДРО_ПОДПИСИ') + G(62, 7) + G(10, x.toFixed(3)) + G(20, y.toFixed(3)) + G(30, 0) + G(40, TH.toFixed(3)) + G(1, s) + G(50, rot);
  const byRoute = {};
  HY.rows.forEach(r => { const k = r.route_name || ''; if (o.r !== '*' && k !== o.r) return; (byRoute[k] = byRoute[k] || []).push(r); });
  let files = 0, skipped = 0;
  Object.entries(byRoute).forEach(([route, rows]) => {
    let ent = '';
    rows.forEach(r => {
      const s = hyScourOf(r), pk = hyParseX(r.pk);
      if (!s.ok || pk === '') { skipped++; return; }
      const W = hyWetWidth(r) || 20, xl = pk - W / 2, xr = pk + W / 2, z = s.Hr;
      ent += line('ГИДРО_РАЗМЫВ', 1, X(xl), Y(z), X(xr), Y(z));
      ent += text(X(xr) + TH * 0.5, Y(z) - TH * 0.4, `Нразм=${hyF(z)} (hразм=${hyF(s.hr)} м)`);
      ent += text(X(pk) - TH * 0.4, Y(z) - TH * 1.2, `${r.num ? 'створ ' + r.num : ''}`.trim() || ' ', 0);
      const b = (r.data || {}).bank, bs = b && b.on ? hydroBankShift(b, hyNormsOf(r)) : null;
      if (bs && bs.ok) {
        const top = Y((hyN((r.data || {}).Uv) ?? z) + 1.5), bot = Y(z);
        bs.L.forEach(x => {
          const side = b.side || 'Оба';
          if (side !== 'Правый') { ent += line('ГИДРО_БЕРЕГ', 3, X(xl - x.L), bot, X(xl - x.L), top); ent += text(X(xl - x.L) - TH * 0.3, top + TH * 0.3, `Lб=${hyF(x.L, 1)} м (${x.T} лет)`, 90); }
          if (side !== 'Левый') { ent += line('ГИДРО_БЕРЕГ', 3, X(xr + x.L), bot, X(xr + x.L), top); ent += text(X(xr + x.L) - TH * 0.3, top + TH * 0.3, `Lб=${hyF(x.L, 1)} м (${x.T} лет)`, 90); }
        });
      }
    });
    if (!ent) return;
    const dxf = G(0, 'SECTION') + G(2, 'HEADER') + G(9, '$ACADVER') + G(1, 'AC1009') + G(9, '$DWGCODEPAGE') + G(3, 'ANSI_1251') + G(0, 'ENDSEC') + G(0, 'SECTION') + G(2, 'ENTITIES') + ent + G(0, 'ENDSEC') + G(0, 'EOF');
    setTimeout(() => _dxfDownload(dxf, `Размыв и смещение берега — ${(route || 'без трассы').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)}.dxf`), files * 400);
    files++;
  });
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  toast(files ? `📐 DXF: ${plRu(files, 'файл', 'файла', 'файлов')}${skipped ? ` · без ПК или расчёта размыва пропущено: ${skipped}` : ''}` : 'Нет створов с ПК и расчётом размыва', files ? 'ok' : 'err');
}
