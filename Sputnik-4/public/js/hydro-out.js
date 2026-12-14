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
  const R = HY_READY[key], all = hyOutRows().filter(R.all), okR = all.filter(R.ok);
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
  const routes = [...new Set(hyOutRows().map(r => r.route_name || ''))];
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_dxf') || '{}'); } catch (e) {}
  const row = (k, what, btns, rk) => `<tr><td style="white-space:normal"><div style="font-size:11px;color:var(--tx3)">${what}</div>
      <input value="${escAttr(hyTitle(k))}" onchange="hyTitleSet('${k}',this.value)" style="width:100%;font-size:12px;padding:3px 5px;border:1px solid var(--bd);border-radius:4px;background:var(--s2);color:var(--tx)" title="Заголовок в документе — можно дописать номер приложения своего отчёта">${rk ? hyReadyHtml(rk) : ''}</td><td style="vertical-align:top;padding-top:16px">${btns}</td></tr>`;
  const wr = hyOutRows().filter(r => hyChecks(r).length);
  return `${hyOutSelLine('out')}${wr.length ? `<div class="hy-wl">⚠ Замечания проверки у ${plRu(wr.length, 'водотока', 'водотоков', 'водотоков')}: ${wr.slice(0, 6).map(r => `<a href="#" onclick="closeModal();hyOpen(${jsq(r.id)});return false">${esc(r.name || 'без названия')}${r.num ? ' (' + esc(r.num) + ')' : ''}</a>`).join(', ')}${wr.length > 6 ? '…' : ''} — посмотрите перед выгрузкой.</div>` : ''}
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
  hyOutRows().forEach(r => { const k = r.route_name || ''; if (o.r !== '*' && k !== o.r) return; (byRoute[k] = byRoute[k] || []).push(r); });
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

// ── какие водотоки выгружать (глава в Word, таблицы, листы, DXF): по объекту храним ИСКЛЮЧЁННЫЕ —
// добавленный потом водоток сразу попадает в выгрузку. В браузере (localStorage), у каждого своё.
function hyOutSelLine(back) {
  const n = hyOutRows().length, t = HY.rows.length;
  return `<div class="hy-sel-line" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 10px;margin-bottom:8px;border:1px solid ${n < t ? '#f59e0b' : 'var(--bd)'};border-radius:8px;background:${n < t ? '#fffbeb' : 'var(--s2)'};font-size:12.5px;color:#111">
    🎯 Выгружать: <b>${n === t ? `все водотоки (${t})` : `${n} из ${t}`}</b>
    <button class="btn bs bxs" onclick="hyOutSelOpen('${back}')">Выбрать водотоки…</button>${n < t ? ` <a href="#" onclick="hyOutOff().clear();_hyOffSave();_hyOutBack('${back}');return false">все</a>` : ''}</div>`;
}
function _hyOutBack(back) { if (back === 'ch') hyChapterOpen(); else hyOutOpen(); }
function hyOutSelOpen(back) {
  const off = hyOutOff();
  HY._selTmp = new Set(off);
  const groups = hyOrdered();
  showModal('🎯 Какие водотоки выгружать', `<div style="min-width:min(560px,90vw)">
    <div class="vl-hint" style="margin-bottom:6px">Отмеченные попадут в главу Word, сводные таблицы, листы гидравлического расчёта и DXF. Выбор запоминается для объекта.</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;align-items:center">
      <input id="hy-sel-q" placeholder="🔍 Название, номер, ПК…" oninput="_hySelFilter(this.value)" style="flex:1;min-width:160px">
      <button class="btn bs bxs" onclick="_hySelSet(null,true)">✓ Все</button><button class="btn bs bxs" onclick="_hySelSet(null,false)">Ничего</button>
      <button class="btn bs bxs" onclick="_hySelSet(r=>_hyOutSt(r)==='ok',true,true)" title="Только водотоки, у которых всё посчитано (зелёные)">Только готовые</button>
    </div>
    <div id="hy-sel-list" style="max-height:56vh;overflow:auto;border:1px solid var(--bd);border-radius:6px">
    ${groups.map((g, gi) => `<div class="hy-sel-g">${g.route || groups.length > 1 ? `<label style="display:flex;gap:6px;align-items:center;padding:6px 8px;background:var(--s2);font-weight:700;font-size:12.5px;margin:0;text-transform:none"><input type="checkbox" data-g="${gi}" onchange="_hySelGroup(${gi},this.checked)"> ${esc(g.route || '— без трассы —')} <span class="hyn-note">(${g.items.length})</span></label>` : ''}
      ${g.items.map(r => `<label class="hy-sel-r" data-g="${gi}" data-q="${escAttr([r.name, r.num, r.pk, r.kind].join(' ').toLowerCase())}" style="display:flex;gap:8px;align-items:center;padding:4px 8px 4px ${g.route || groups.length > 1 ? 22 : 8}px;margin:0;font-weight:400;text-transform:none;font-size:12.5px;border-top:1px solid var(--bd)">
        <input type="checkbox" value="${escAttr(r.id)}" ${off.has(r.id) ? '' : 'checked'} onchange="_hySelOne(this)">
        <span style="width:9px;height:9px;border-radius:50%;flex:none;background:${(typeof HY_STATUS_COL !== 'undefined' && HY_STATUS_COL[_hyOutSt(r)]) || '#999'}"></span>
        <span style="flex:1">${esc(r.name || 'без названия')}${r.num ? ` <span class="hyn-note">створ ${esc(r.num)}</span>` : ''}</span><span class="hyn-note">${esc(r.kind || '')}${r.pk ? ' · ПК ' + esc(r.pk) : ''}</span></label>`).join('')}</div>`).join('')}
    </div><div id="hy-sel-n" class="vl-hint" style="margin-top:6px"></div></div>`,
    [{ label: 'Отмена', cls: 'bs', fn: () => _hyOutBack(back) },
     { label: '✓ Готово', cls: 'bp', fn: () => { const o = hyOutOff(); o.clear(); HY._selTmp.forEach(id => o.add(id)); _hyOffSave(); _hyOutBack(back); } }]);
  hyWide(640); _hySelSync();
}
// цвет точки водотока, как на карте (hydro-check.js): ok — готов, warn — замечания, todo — не рассчитан
function _hyOutSt(r) { try { return hyStatus(r); } catch (e) { return ''; } }
function _hySelOne(cb) { if (cb.checked) HY._selTmp.delete(cb.value); else HY._selTmp.add(cb.value); _hySelSync(); }
function _hySelSet(f, on, only) {
  document.querySelectorAll('#hy-sel-list .hy-sel-r').forEach(l => {
    if (l.style.display === 'none') return;
    const cb = l.querySelector('input'), r = HY.rows.find(x => x.id === cb.value); if (!r) return;
    const v = f ? (f(r) ? on : (only ? !on : cb.checked)) : on;
    cb.checked = v; if (v) HY._selTmp.delete(r.id); else HY._selTmp.add(r.id);
  });
  _hySelSync();
}
function _hySelGroup(gi, on) { document.querySelectorAll(`#hy-sel-list .hy-sel-r[data-g="${gi}"]`).forEach(l => { if (l.style.display === 'none') return; const cb = l.querySelector('input'); cb.checked = on; if (on) HY._selTmp.delete(cb.value); else HY._selTmp.add(cb.value); }); _hySelSync(); }
function _hySelFilter(q) { q = String(q || '').trim().toLowerCase(); document.querySelectorAll('#hy-sel-list .hy-sel-r').forEach(l => { l.style.display = !q || l.dataset.q.includes(q) ? '' : 'none'; }); }
function _hySelSync() {
  const t = HY.rows.length, n = HY.rows.filter(r => !HY._selTmp.has(r.id)).length, e = document.getElementById('hy-sel-n');
  if (e) e.innerHTML = `Выбрано <b>${n}</b> из ${t}${n ? '' : ' — <span style="color:var(--red)">ничего не выгрузится</span>'}`;
  document.querySelectorAll('#hy-sel-list input[data-g]').forEach(g => { const cbs = [...document.querySelectorAll(`#hy-sel-list .hy-sel-r[data-g="${g.dataset.g}"] input`)], k = cbs.filter(c => c.checked).length; g.checked = k === cbs.length; g.indeterminate = k > 0 && k < cbs.length; });
}
