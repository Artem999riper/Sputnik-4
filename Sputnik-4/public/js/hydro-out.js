// ═══════════════════════════════════════════════════════════
// hydro-out.js — окно «📦 Выгрузки»: все ведомости и листы гидрологической главы в одном месте
// и DXF для наложения на продольные профили трасс: у каждого створа по его ПК — линия Нразм
// (отметка предельного размыва) в пределах русла и линии смещения берега Lб по срокам прогноза.
// Координаты DXF: X — пикетаж, Y — отметка (в метрах) либо в мм листа по масштабам профиля.
// ═══════════════════════════════════════════════════════════
function hyOutHtml() {
  const has = f => HY.rows.some(f), withScour = HY.rows.filter(r => hyScourOf(r).ok).length, bankOn = r => (r.data || {}).bank && r.data.bank.on;
  const btn = (fn, t, ok = true) => `<button class="btn bs bxs" onclick="${fn}" ${ok ? '' : 'disabled'}>${t}</button>`;
  const routes = [...new Set(HY.rows.map(r => r.route_name || ''))];
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_dxf') || '{}'); } catch (e) {}
  const row = (k, what, btns) => `<tr><td style="white-space:normal"><div style="font-size:11px;color:var(--tx3)">${what}</div>
      <input value="${escAttr(hyTitle(k))}" onchange="hyTitleSet('${k}',this.value)" style="width:100%;font-size:12px;padding:3px 5px;border:1px solid var(--bd);border-radius:4px;background:var(--s2);color:var(--tx)" title="Заголовок в документе — можно дописать номер приложения своего отчёта"></td><td>${btns}</td></tr>`;
  return `<div class="vl-hint">Заголовок каждого документа можно поправить под свой отчёт (например, дописать «Приложение Г»). Программа его запомнит.</div>
    <table class="hy-tbl" style="width:100%">
      ${row('qmaxG', 'Максимальные расходы — водотоки', btn("hyExportQ('G','xlsx')", '📤 Excel', has(r => !hyIsLog(r))) + ' ' + btn("hyExportQ('G','docx')", '📄 Word', has(r => !hyIsLog(r))))}
      ${row('qmaxD', 'Максимальные расходы — ложбины', btn("hyExportQ('D','xlsx')", '📤 Excel', has(hyIsLog)) + ' ' + btn("hyExportQ('D','docx')", '📄 Word', has(hyIsLog)))}
      ${row('sheets', 'Листы гидравлического расчёта створов (поперечник, кривые, уровни)', btn('hySheetsWord()', '📄 Word', has(r => (hyHydOf(r) || {}).ok)))}
      ${row('scour', 'Расчёт наибольшего размыва дна', btn("hyExportScour('xlsx')", '📤 Excel', withScour) + ' ' + btn("hyExportScour('docx')", '📄 Word', withScour))}
      ${row('qmin', 'Минимальный сток', btn("hyExportQ('K','xlsx')", '📤 Excel', has(r => !hyIsLog(r))) + ' ' + btn("hyExportQ('K','docx')", '📄 Word', has(r => !hyIsLog(r))))}
      ${row('bank', 'Смещение берега', btn("hyExportBank('xlsx')", '📤 Excel', has(bankOn)) + ' ' + btn("hyExportBank('docx')", '📄 Word', has(bankOn)) + ' ' + btn('hyExportBankText()', '📝 Текст', has(bankOn)))}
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
      <button class="btn bp bsm" onclick="hyProfilesDxf()" ${withScour ? '' : 'disabled'}>📐 Скачать DXF</button></div>`;
}
// ширина русла по урезу (Ув) из поперечника; null — нет данных
function hyWetWidth(r) {
  const d = r.data || {}, sec = hySectionOf(d), Uv = hyN(d.Uv);
  if (sec.length < 3 || Uv == null) return null;
  const w = hydroManningAt(sec, [{ x0: sec[0].x, x1: sec[sec.length - 1].x, n: 1, I: 1 }], Uv);
  return w.B > 0 ? w.B : null;
}
function hyProfilesDxf() {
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
      const b = (r.data || {}).bank, bs = b && b.on ? hydroBankShift(b, HY.norms) : null;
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
