// ═══ Очередь несохранённых правок при обрыве связи ═══════════════════════
// Правка (PUT/PATCH/DELETE к /api/…), которая не дошла до сервера из-за обрыва связи,
// не теряется: она кладётся в очередь (localStorage — переживает и перезагрузку страницы),
// вызывающему коду отвечаем «принято» (202, тело запроса + _queued), а когда связь
// вернётся — правки досылаются по порядку через обычный fetch (со всеми его обёртками:
// имя, объединение правок слоя с серверной копией, отмена).
// Создание (POST) не копится: серверу нужно выдать номер записи, без связи его нет.
// Подряд идущие PUT одного адреса склеиваются (поля нового поверх старого).
// Файл подключается последним — его обёртка fetch внешняя.
(function () {
  const KEY = 'pgk_outbox', SKIP = /\/api\/(client-errors|usage|ping|events|dem\/|admin\/|elevation|situation|gis\/)/;
  const of = window.fetch;
  let busy = false;
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch (e) { return []; } };
  const save = q => { try { if (q.length) localStorage.setItem(KEY, JSON.stringify(q)); else localStorage.removeItem(KEY); return true; } catch (e) { return false; } };
  const isNetErr = e => e && e.name !== 'AbortError' && (e instanceof TypeError || /Failed to fetch|NetworkError|Load failed|network/i.test(e.message || ''));
  const label = (m, u) => {
    const p = String(u).replace(/^.*?\/api\//, '').split('?')[0].split('/');
    const what = { hydro: 'гидрология', layers: 'слой', sites: 'объект', bases: 'база', tasks: 'задача', cargo: 'груз', pgk: 'ПГК', volumes: 'объёмы', materials: 'материалы' }[p[0]] || p[0];
    return (m === 'DELETE' ? 'удаление: ' : 'правка: ') + what;
  };
  function headersOf(h) {
    const o = {}; if (!h) return o;
    const get = k => (h instanceof Headers ? h.get(k) : h[k] || h[k.toLowerCase()]);
    ['Content-Type', 'X-No-Undo'].forEach(k => { const v = get(k); if (v) o[k] = v; });
    return o;
  }
  function enqueue(u, m, o) {
    const q = load(), body = o && typeof o.body === 'string' ? o.body : null;
    const last = q[q.length - 1];
    let merged = false;
    if (m === 'PUT' && last && last.m === 'PUT' && last.u === u && body && last.b) {
      try { const a = JSON.parse(last.b), b = JSON.parse(body); if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) { last.b = JSON.stringify(Object.assign(a, b)); last.t = Date.now(); merged = true; } } catch (e) {}
    }
    if (!merged) q.push({ u, m, b: body, h: headersOf(o && o.headers), t: Date.now(), l: label(m, u) });
    if (!save(q)) return false;
    badge(); return true;
  }
  function fake(o) {
    let b = {}; try { b = o && typeof o.body === 'string' ? JSON.parse(o.body) : {}; } catch (e) {}
    const j = Object.assign(b && typeof b === 'object' && !Array.isArray(b) ? b : {}, { ok: true, _queued: true });
    return new Response(JSON.stringify(j), { status: 202, headers: { 'Content-Type': 'application/json' } });
  }
  window.fetch = async function (u, o) {
    const m = ((o && o.method) || 'GET').toUpperCase();
    const hdr = o && o.headers, replay = hdr && (hdr instanceof Headers ? hdr.get('X-Outbox') : hdr['X-Outbox']);
    const can = typeof u === 'string' && u.includes('/api/') && /^(PUT|PATCH|DELETE)$/.test(m) && !SKIP.test(u) && !replay
      && (!o || o.body == null || typeof o.body === 'string');
    // пока в очереди что-то есть — новые правки встают за ней (порядок важен)
    if (can && load().length && !busy) { if (enqueue(u, m, o)) { flushSoon(); return fake(o); } }
    try {
      const r = await of.apply(this, arguments);
      if (r.ok && !replay && load().length) flushSoon();
      return r;
    } catch (e) {
      if (can && isNetErr(e) && enqueue(u, m, o)) {
        toastOnce();
        return fake(o);
      }
      throw e;
    }
  };
  let tq = 0;
  function toastOnce() { if (Date.now() - tq > 20000 && typeof toast === 'function') { tq = Date.now(); toast('📥 Нет связи — правка сохранена в браузере и отправится сама, когда связь вернётся', 'warn'); } }
  let tf = null;
  function flushSoon(ms) { clearTimeout(tf); tf = setTimeout(outboxFlush, ms == null ? 300 : ms); }
  async function outboxFlush() {
    if (busy) return; const q0 = load(); if (!q0.length) return;
    busy = true; let sent = 0; const bad = [];
    try {
      while (true) {
        const q = load(); if (!q.length) break;
        const it = q[0];
        let r;
        try { r = await window.fetch(it.u, { method: it.m, headers: Object.assign({}, it.h, { 'X-Outbox': '1' }), body: it.b == null ? undefined : it.b }); }
        catch (e) { break; }                                   // связи всё ещё нет — позже
        if (r.status >= 500 || r.status === 401 || r.status === 429) break;
        if (!r.ok && r.status !== 404) { let msg = ''; try { msg = (await r.clone().json()).error || ''; } catch (e) {} bad.push(`${it.l}${msg ? ' — ' + msg : ''}`); }
        else sent++;
        const q2 = load(); q2.shift(); save(q2);
      }
    } finally { busy = false; badge(); }
    if (sent && typeof toast === 'function') toast(`📤 Связь есть — отправлено правок из очереди: ${sent}`, 'ok');
    if (bad.length && typeof toast === 'function') toast(`⚠ Не приняты сервером (${bad.length}): ${bad.slice(0, 3).join('; ')}`, 'err');
    if (load().length) flushSoon(10000);
  }
  // значок «📥 N» у точки связи: щелчок — список, отправить сейчас / выбросить
  function badge() {
    const n = load().length; let b = document.getElementById('outbox-b');
    if (!n) { if (b) b.remove(); return; }
    if (!b) {
      const dot = document.getElementById('net-dot'); if (!dot) return;
      b = document.createElement('span'); b.id = 'outbox-b'; b.onclick = outboxShow;
      b.style.cssText = 'margin-left:6px;align-self:center;font-size:11px;font-weight:700;background:#f59e0b;color:#fff;border-radius:9px;padding:1px 7px;cursor:pointer';
      dot.after(b);
    }
    b.textContent = '📥 ' + n; b.title = `Ждут отправки на сервер: ${n}. Щелчок — подробнее`;
  }
  function outboxShow() {
    const q = load(), hm = t => new Date(t).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const e = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    if (typeof showModal !== 'function') return;
    showModal('📥 Правки ждут отправки', `<div style="font-size:12.5px;margin-bottom:8px">Эти правки сделаны без связи с сервером и хранятся в этом браузере. Они отправятся сами, когда связь вернётся. Не очищайте данные браузера, пока очередь не пуста.</div>
      <div style="max-height:50vh;overflow:auto">${q.length ? q.map((it, i) => `<div style="padding:4px 0;border-bottom:1px solid var(--bd);font-size:12px">${i + 1}. ${hm(it.t)} — ${e(it.l)}</div>`).join('') : '<i>Очередь пуста</i>'}</div>`,
      [{ label: 'Закрыть', cls: 'bs', fn: closeModal }, { label: '🗑 Выбросить все', cls: 'bd', fn: async () => { if (await confirmDlg(`Выбросить ${q.length} неотправленных правок? Они пропадут.`, { danger: true, okLabel: 'Выбросить' })) { save([]); badge(); closeModal(); } } },
       { label: '📤 Отправить сейчас', cls: 'bp', fn: () => { closeModal(); outboxFlush(); } }]);
  }
  window.outboxFlush = outboxFlush; window.outboxCount = () => load().length; window.outboxShow = outboxShow;
  const go = () => { badge(); if (load().length) flushSoon(1500); setInterval(() => { if (load().length && !document.hidden) outboxFlush(); }, 15000); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(go, 500)); else setTimeout(go, 500);
  addEventListener('online', () => flushSoon(500));
  // закрыть вкладку с неотправленными — предупредить
  addEventListener('beforeunload', ev => { if (load().length) { ev.preventDefault(); ev.returnValue = ''; } });
})();
