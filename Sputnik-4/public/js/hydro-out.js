// ═══════════════════════════════════════════════════════════
// hydro-out.js — подвкладка «📦 Выгрузка»: все приложения гидрологической главы в одном месте
// и DXF для наложения на продольные профили трасс: у каждого створа по его ПК — линия Нразм
// (отметка предельного размыва) в пределах русла и линии смещения берега Lб по срокам прогноза.
// Координаты DXF: X — пикетаж, Y — отметка (в метрах) либо в мм листа по масштабам профиля.
// ═══════════════════════════════════════════════════════════
function hyOutHtml() {
  const has = f => HY.rows.some(f), withScour = HY.rows.filter(r => hyScourOf(r).ok).length;
  const btn = (fn, t, ok = true) => `<button class="btn bs bsm" onclick="${fn}" ${ok ? '' : 'disabled'}>${t}</button>`;
  const routes = [...new Set(HY.rows.map(r => r.route_name || ''))];
  let o = {}; try { o = JSON.parse(localStorage.getItem('hydro_dxf') || '{}'); } catch (e) {}
  return `<div class="hy-out">
    <div class="hy-box"><div class="hy-bt">Приложения</div><table class="hy-tbl" style="width:auto">
      <tr><td>Приложение Г — максимальные расходы, водотоки</td><td>${btn("hyExportQ('G','xlsx')", '📤 Excel', has(r => !hyIsLog(r)))} ${btn("hyExportQ('G','docx')", '📄 Word', has(r => !hyIsLog(r)))}</td></tr>
      <tr><td>Приложение Д — максимальные расходы, ложбины</td><td>${btn("hyExportQ('D','xlsx')", '📤 Excel', has(hyIsLog))} ${btn("hyExportQ('D','docx')", '📄 Word', has(hyIsLog))}</td></tr>
      <tr><td>Приложение Ж — морфометрические профили и гидравлический расчёт</td><td>${btn('hySheetsWord()', '📄 Word (все листы)', has(r => (hyHydOf(r) || {}).ok))}</td></tr>
      <tr><td>Приложение И — расчёт наибольшего размыва дна</td><td>${btn("hyExportScour('xlsx')", '📤 Excel', withScour)} ${btn("hyExportScour('docx')", '📄 Word', withScour)}</td></tr>
      <tr><td>Приложение К — минимальные расходы</td><td>${btn("hyExportQ('K','xlsx')", '📤 Excel', has(r => !hyIsLog(r)))} ${btn("hyExportQ('K','docx')", '📄 Word', has(r => !hyIsLog(r)))}</td></tr>
      <tr><td>Таблица 5.23 — смещение берега</td><td>${btn("hyExportBank('xlsx')", '📤 Excel', has(r => (r.data || {}).bank && r.data.bank.on))} ${btn("hyExportBank('docx')", '📄 Word', has(r => (r.data || {}).bank && r.data.bank.on))} ${btn('hyExportBankText()', '📝 Текст', has(r => (r.data || {}).bank && r.data.bank.on))}</td></tr>
    </table></div>
    <div class="hy-box"><div class="hy-bt">📐 DXF на продольные профили трасс</div>
      <div class="vl-hint">У каждого створа по его ПК: линия <b>Нразм</b> в пределах русла (ширина — по урезу из гидравлики, иначе 20 м) и вертикали смещения берега <b>Lб</b> от урезов по всем срокам прогноза. Слои: ГИДРО_РАЗМЫВ, ГИДРО_БЕРЕГ, ГИДРО_ПОДПИСИ. Отдельный файл на каждую трассу.</div>
      <div class="hy-grid3" style="margin-top:6px">
        <div class="fg"><label>Единицы</label><select id="hy-dx-u"><option value="m" ${o.u !== 'mm' ? 'selected' : ''}>метры: X — пикетаж, Y — отметка</option><option value="mm" ${o.u === 'mm' ? 'selected' : ''}>мм листа по масштабам профиля</option></select></div>
        <div class="fg"><label>Масштаб по горизонтали 1:</label><input id="hy-dx-h" value="${escAttr(o.h || 2000)}"></div>
        <div class="fg"><label>Масштаб по вертикали 1:</label><input id="hy-dx-v" value="${escAttr(o.v || 200)}"></div>
        <div class="fg"><label>ПК начала чертежа, м (X = 0)</label><input id="hy-dx-x0" value="${escAttr(o.x0 || 0)}"></div>
        <div class="fg"><label>Условный горизонт, м (Y = 0)</label><input id="hy-dx-y0" value="${escAttr(o.y0 || 0)}"></div>
        <div class="fg"><label>Трасса</label><select id="hy-dx-r"><option value="*">все (файл на каждую)</option>${routes.map(r => `<option value="${escAttr(r)}">${esc(r || '— без трассы —')}</option>`).join('')}</select></div>
      </div>
      <button class="btn bp bsm" onclick="hyProfilesDxf()" ${withScour ? '' : 'disabled'}>📐 Скачать DXF</button></div></div>`;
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
