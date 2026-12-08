// ═══════════════════════════════════════════════════════════
// tb-fit.js — шапка помещается в любую ширину окна.
// Если всё не влезает: сначала прячутся счётчики (объектов/баз/людей/техники) и
// номер версии, затем вкладки с конца переезжают в меню «Ещё ▾» (активная вкладка
// остаётся на месте). Поиск, ⚙ 🛡 ❓ и 🔔 всегда видны.
// ═══════════════════════════════════════════════════════════
(function () {
  const tb = document.getElementById('tb'), nav = tb && tb.querySelector('.navtabs');
  if (!tb || !nav) return;
  const more = document.createElement('div');
  more.className = 'nt nt-more'; more.textContent = 'Ещё ▾'; more.title = 'Остальные вкладки';
  more.style.display = 'none';
  nav.appendChild(more);
  let menu = null;
  const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
  more.addEventListener('click', e => {
    e.stopPropagation();
    if (menu) return closeMenu();
    menu = document.createElement('div'); menu.className = 'nt-more-menu';
    nav.querySelectorAll('.nt.nt-ov').forEach(t => {
      const it = document.createElement('div'); it.className = 'nt-more-it';
      it.innerHTML = t.innerHTML;
      it.onclick = () => { closeMenu(); t.click(); };
      menu.appendChild(it);
    });
    const r = more.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(r.left, innerWidth - 230)) + 'px'; menu.style.top = (r.bottom + 4) + 'px';
    document.body.appendChild(menu);
  });
  document.addEventListener('click', closeMenu);
  addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

  const shown = el => el && getComputedStyle(el).display !== 'none';
  // правый край последнего видимого элемента шапки выходит за окно?
  const over = () => {
    let right = 0;
    [...tb.children].forEach(c => { if (shown(c)) right = Math.max(right, c.getBoundingClientRect().right); });
    return right > tb.clientWidth - 4;
  };
  let busy = false, mo = null;
  function fit() {
    if (busy) return; busy = true;
    try {
      closeMenu();
      tb.classList.remove('tb-compact');
      nav.querySelectorAll('.nt.nt-ov').forEach(t => t.classList.remove('nt-ov'));
      more.style.display = 'none';
      if (!over()) return;
      tb.classList.add('tb-compact');                 // без счётчиков и версии
      if (!over()) return;
      more.style.display = '';
      const tabs = [...nav.querySelectorAll('.nt[data-v]')].filter(t => shown(t) && !t.classList.contains('on'));
      for (let i = tabs.length - 1; i >= 0 && over(); i--) tabs[i].classList.add('nt-ov');
    } finally { busy = false; if (mo) mo.takeRecords(); }   // свои изменения классов — не повод пересчитывать
  }
  window.tbFit = fit;
  let tm = null; const later = () => { clearTimeout(tm); tm = setTimeout(fit, 60); };
  addEventListener('resize', later);
  // вкладки скрываются/показываются настройками админа, счётчики меняют ширину
  try { mo = new MutationObserver(() => { if (!busy) later(); }); mo.observe(nav, { attributes: true, attributeFilter: ['style', 'class'], subtree: true, childList: true }); } catch (e) {}
  // активная вкладка не должна оказаться в «Ещё»
  const sv = window.switchView;
  if (typeof sv === 'function') window.switchView = function () { const r = sv.apply(this, arguments); later(); return r; };
  if (document.readyState === 'complete') fit(); else addEventListener('load', fit);
  setTimeout(fit, 1500);
})();

// Панель координат (слева внизу) и панель режимов карты (по центру) не должны
// наезжать друг на друга: если пересекаются — координаты поднимаются над панелью режимов.
(function () {
  const hit = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  function check() {
    const cw = document.getElementById('coord-widget'), mtb = document.getElementById('mtb');
    if (!cw || !mtb || !cw.getClientRects().length || !mtb.getClientRects().length) return;   // offsetParent у fixed всегда null
    document.body.classList.remove('coords-up');   // мерить в обычном положении (до отрисовки — без мигания)
    if (hit(cw.getBoundingClientRect(), mtb.getBoundingClientRect())) document.body.classList.add('coords-up');
  }
  addEventListener('resize', () => setTimeout(check, 80));
  addEventListener('transitionend', e => { if (e.target && (e.target.id === 'sidebar' || e.target.id === 'mtb')) check(); });
  setInterval(check, 1500);
  setTimeout(check, 1200);
})();
