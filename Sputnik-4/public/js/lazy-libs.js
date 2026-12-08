// ═══════════════════════════════════════════════════════════
// lazy-libs.js — тяжёлые библиотеки не мешают запуску программы.
// Excel (XLSX, ~420 КБ), графики (Chart, ~200 КБ) и снимки экрана (html2canvas,
// ~200 КБ) больше не грузятся вместе со страницей: карта появляется раньше.
// Они подгружаются в фоне, когда программа уже открылась и простаивает.
// Если библиотека нужна раньше (сразу нажали «Excel»), она загружается в тот же
// момент: при первом обращении к XLSX / Chart / html2canvas. Код выгрузок не меняется.
// ═══════════════════════════════════════════════════════════
(function () {
  const LIBS = { XLSX: 'vendor/xlsx.bundle.js', Chart: 'vendor/chart.umd.js', html2canvas: 'vendor/html2canvas.min.js' };
  const V = window.__ASSET_V || {};                     // версии файлов (подставляет сервер) — для долгого кэша
  const url = f => f + (V[f] ? '?v=' + V[f] : '');
  const state = {};                                      // имя → 'loading' | 'done'
  const run = (name, code) => {
    if (state[name] === 'done') return;
    const s = document.createElement('script');
    s.text = code + '\n//# sourceURL=' + LIBS[name];
    document.head.appendChild(s);                        // выполняется сразу, синхронно
    state[name] = 'done';
  };
  // сразу, синхронно — когда библиотека нужна прямо сейчас
  function loadNow(name) {
    if (state[name] === 'done') return;
    try {
      const x = new XMLHttpRequest();
      x.open('GET', url(LIBS[name]), false);
      x.send();
      if (x.status >= 200 && x.status < 300) run(name, x.responseText);
      else console.warn('[lazy-libs] не загрузилась', LIBS[name], x.status);
    } catch (e) { console.warn('[lazy-libs] не загрузилась', LIBS[name], e); }
  }
  // в фоне — без задержки интерфейса
  function loadLater(name) {
    if (state[name]) return Promise.resolve();
    state[name] = 'loading';
    return fetch(url(LIBS[name])).then(r => r.ok ? r.text() : Promise.reject(r.status))
      .then(code => run(name, code))
      .catch(() => { if (state[name] === 'loading') delete state[name]; });
  }
  Object.keys(LIBS).forEach(name => {
    if (name in window) return;
    Object.defineProperty(window, name, {
      configurable: true, enumerable: false,
      // первое обращение до загрузки — грузим сразу
      get() { loadNow(name); const d = Object.getOwnPropertyDescriptor(window, name); return d && 'value' in d ? d.value : undefined; },
      // библиотека записала себя (var XLSX = … / globalThis.Chart = …) — обычное свойство
      set(v) { Object.defineProperty(window, name, { value: v, writable: true, configurable: true, enumerable: true }); },
    });
  });
  window.needLib = name => loadLater(name);
  // фоновая подгрузка: через пару секунд после открытия, по одной, когда браузер свободен
  const idle = window.requestIdleCallback || (f => setTimeout(f, 200));
  addEventListener('load', () => setTimeout(() => {
    const q = Object.keys(LIBS);
    const next = () => { const n = q.shift(); if (n) idle(() => loadLater(n).then(next)); };
    next();
  }, 2500));
})();
