// ═══════════════════════════════════════════════════════════
// hydro-export.js — выгрузки вкладки «💧 Гидрология» в разметке отчёта ИГМИ:
//   Приложение И «Расчет наибольшего размыва дна» — Excel (оформленный) и Word (.docx, альбомный).
// Группы по трассам — строкой на всю ширину; внизу «Примечание: Нумерация створов соответствует Приложению П».
// ═══════════════════════════════════════════════════════════
const HY_I_TITLE = 'Приложение И Расчет наибольшего размыва дна';
const HY_NOTE_P = 'Примечание: Нумерация створов соответствует Приложению П';
function _hyIHead(N) {
  const c = (N.scour.A.value * N.scour.kg.value).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return {
    top: ['№ пп', 'Наименование водотока', '№ створ', 'ПК', 'Отметка уровня воды в створе, мБС', 'Отметка дна мин. в створе, мБС', 'Макс. глубина в створе, м', 'Макс. глубина на участке, м',
      'Н₁ = Низм − Dh, мБС', 'Отметка уровня, мБС', `Dг = ${c.replace('.', ',')} (h5% − hизм)`, 'Точность измерений, м', 'Нразм, мБС', 'hразм, м'],
    sub: ['', '', '', '', 'Нств', 'Низм', 'hизм', 'hмакс.уч', '', 'Н5%', '', '', '', ''],
  };
}
// строки таблицы: {group} или массив значений (строки с 2 знаками, как в отчёте)
function _hyIRows() {
  const out = []; let n = 0;
  hyOrdered().forEach(g => {
    if (g.route) out.push({ group: g.route });
    g.items.forEach(r => {
      const d = r.data || {}, s = hyScourOf(r), v = k => (s.ok ? hyF(s[k]) : '');
      out.push([String(++n), r.name || '', r.num || '', r.pk || '', hyF(d.Uv), hyF(d.Zbed), v('h_izm'), v('h_max_uch'), v('H1'), hyF(d.H5), v('Dg'), s.ok ? hyF(s.delta) : '', v('Hr'), v('hr')]);
    });
  });
  return out;
}
function _hyFileName(what) {
  const s = (sites || []).find(x => x.id === HY.siteId);
  return `${what} — ${String(s ? s.name : '').replace(/[\\/:*?"<>|]+/g, '_')} ${localDay()}`.trim();
}
async function hyExportScour(fmt) {
  if (!HY.rows.length) { toast('Нет створов', 'err'); return; }
  const H = _hyIHead(HY.norms), rows = _hyIRows(), bad = HY.rows.filter(r => hyScourOf(r).blocking).length;
  if (bad && !await confirmDlg(`У ${bad} створ(ов) не хватает данных — в таблице они будут с пустыми расчётными столбцами. Выгрузить?`)) return;
  try { if (typeof usageMark === 'function') usageMark('Гидрология: выгрузка'); } catch (e) {}
  if (fmt === 'docx') {
    const head = H.top.map((t, i) => H.sub[i] ? `${t} ${H.sub[i]}` : t);
    const r = await fetch(`${API}/export/docx-table`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: _hyFileName('Приложение И'), title: HY_I_TITLE, head, rows, after: [HY_NOTE_P], landscape: true, widths: [4, 14, 5, 8, 8, 8, 7, 7, 7, 7, 8, 6, 7, 6] }) });
    if (!r.ok) { toast('Не удалось сформировать Word', 'err'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = _hyFileName('Приложение И') + '.docx'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('📄 Приложение И — Word', 'ok'); return;
  }
  // Excel: заголовок, двухстрочная шапка, группы, примечание; рамки, перенос, ширины
  const nC = H.top.length, aoa = [[HY_I_TITLE], H.top, H.sub];
  const merges = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nC - 1 } }];
  H.sub.forEach((s, c) => { if (!s) merges.push({ s: { r: 1, c }, e: { r: 2, c } }); });
  rows.forEach(r => { if (Array.isArray(r)) aoa.push(r.map((v, i) => (i >= 4 && v !== '' && Number.isFinite(+v) ? +v : v))); else { merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([r.group]); } });
  merges.push({ s: { r: aoa.length, c: 0 }, e: { r: aoa.length, c: nC - 1 } }); aoa.push([HY_NOTE_P]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = merges;
  ws['!cols'] = [5, 24, 7, 11, 12, 12, 10, 10, 11, 10, 12, 10, 10, 9].map(w => ({ wch: w }));
  ws['!rows'] = [{ hpt: 22 }, { hpt: 58 }];
  const thin = { style: 'thin', color: { rgb: '000000' } }, border = { top: thin, bottom: thin, left: thin, right: thin };
  for (let R = 1; R < aoa.length - 1; R++) for (let C = 0; C < nC; C++) {
    const ref = XLSX.utils.encode_cell({ r: R, c: C }); if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    const grp = R > 2 && !Array.isArray(rows[R - 3]);
    ws[ref].s = { border, font: { sz: 9, bold: R <= 2 || grp || C === 12 || C === 13, italic: R === 2 }, alignment: { horizontal: grp || C === 1 ? 'left' : 'center', vertical: 'center', wrapText: true } };
    if (R > 2 && C >= 4 && typeof ws[ref].v === 'number') ws[ref].z = '0.00';
  }
  ws.A1.s = { font: { bold: true, sz: 12 }, alignment: { horizontal: 'left' } };
  const last = XLSX.utils.encode_cell({ r: aoa.length - 1, c: 0 }); ws[last].s = { font: { sz: 9, italic: true } };
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Прил. И');
  XLSX.writeFile(wb, _hyFileName('Приложение И') + '.xlsx');
  toast('📤 Приложение И — Excel', 'ok');
}
