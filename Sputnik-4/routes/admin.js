// ═══════════════════════════════════════════════════════════
// routes/admin.js — админ-панель: идентификация, права (ACL),
// присутствие, enforcement middleware.
//
// Модель доверия: заголовки X-Client-Id / X-User-Name ставит клиент,
// поэтому права по людям — «кооперативный» контроль (защита от
// случайного вмешательства коллег), а не от злоумышленника.
// Админ-пароль защищён по-настоящему (соль+scrypt хэш, токен от сервера).
// ═══════════════════════════════════════════════════════════
const crypto = require('crypto');
const { all, get, run } = require('../database');
const { wrap } = require('./validate');

// Возможности, которыми управляет админ (ключ → человекочитаемое имя)
const CAPS = {
  delete:            'удаление',
  kmlEdit:           'правка слоёв KML',
  volumes:           'объёмы и факты',
  refs:              'справочники (МТО/ПГК)',
  layerToggleGlobal: 'переключение слоёв для всех',
};

// (method, regexp) → нужная возможность. Первое совпадение выигрывает.
// Узкий PATCH видимости стоит ДО общего правила слоёв.
const RULES = [
  { m: 'PATCH',  re: /^\/api\/layers\/[^/]+\/visible/, cap: 'layerToggleGlobal' },
  { m: 'ANY',    re: /^\/api\/layers(\/|\?|$)/,          cap: 'kmlEdit' },
  { m: 'ANY',    re: /^\/api\/layers-trash(\/|\?|$)/,    cap: 'kmlEdit' },
  { m: 'ANY',    re: /^\/api\/(volumes|vol_progress)(\/|\?|$)/, cap: 'volumes' },
  { m: 'ANY',    re: /^\/api\/sites\/[^/]+\/(volumes|progress)(\/|\?|$)/, cap: 'volumes' },
  { m: 'ANY',    re: /^\/api\/(mto|materials|equip_groups|mat_groups|spare_groups|spare_parts|fuel_reserves|fuel_transactions)(\/|\?|$)/, cap: 'refs' },
  { m: 'ANY',    re: /^\/api\/pgk\//,                    cap: 'refs' },
  { m: 'ANY',    re: /^\/api\/bases\/[^/]+\/materials/,  cap: 'refs' },
  { m: 'DELETE', re: /^\/api\//,                          cap: 'delete' },
];

// ── Права по разделам: раздел × действие (создание / правка / удаление) ──────
// Ключ права: "<раздел>.<действие>", например "equipment.delete". false = запрет.
const SECTIONS = {
  workers: 'Сотрудники', machinery: 'Техника', equipment: 'Оборудование', materials: 'Материалы',
  mto: 'МТО', hydro: 'Гидрология', cargo: 'Груз', gtasks: 'Задачи', brigades: 'Бригады',
  sites: 'Объекты и базы', volumes: 'Объёмы и факты', layers: 'Слои карты',
};
const ACTS = { create: 'создание', edit: 'правка', delete: 'удаление' };
const SEC_RULES = [
  { re: /^\/api\/pgk\/brigades/, sec: 'brigades' },
  { re: /^\/api\/pgk\/workers/, sec: 'workers' },
  { re: /^\/api\/(pgk\/machinery|fuel_reserves|fuel_transactions|spare_groups|spare_parts)/, sec: 'machinery' },
  { re: /^\/api\/(pgk\/equipment|equip_groups|equip_responsible_history|inventory)/, sec: 'equipment' },
  { re: /^\/api\/(materials|mat_groups)|^\/api\/bases\/[^/]+\/materials/, sec: 'materials' },
  { re: /^\/api\/mto/, sec: 'mto' },
  { re: /^\/api\/hydro\/crossings|^\/api\/hydro\/import/, sec: 'hydro' },
  { re: /^\/api\/cargo/, sec: 'cargo' },
  { re: /^\/api\/gtasks/, sec: 'gtasks' },
  { re: /^\/api\/(volumes|vol_progress)|^\/api\/sites\/[^/]+\/(volumes|progress)/, sec: 'volumes' },
  { re: /^\/api\/layers\/[^/]+\/visible/, sec: null },          // видимость слоя — отдельное право
  { re: /^\/api\/layers/, sec: 'layers' },
  { re: /^\/api\/(sites|bases)/, sec: 'sites' },
];
// POST — «создание», кроме действий над существующей записью (подтвердить, перевести…)
const EDIT_POST = /\/(confirm|close|deliver|actualize|move|status|group|bulk|merge|history|restore|reorder|import[\w-]*)\/?(\?|$)/i;
function secAct(method, url) {
  const path = url.split('?')[0];
  const r = SEC_RULES.find(x => x.re.test(path));
  if (!r || !r.sec) return null;
  const act = method === 'DELETE' ? 'delete' : method === 'POST' ? (EDIT_POST.test(path) ? 'edit' : 'create') : 'edit';
  return { sec: r.sec, act };
}

module.exports = (app, getDb, L, { broadcast, getPresence, kickClient, setSseGuard }) => {
  const db = () => getDb();

  // ── helpers ──────────────────────────────────────────────
  const setting = (key) => { const r = get(db(), 'SELECT value FROM app_settings WHERE key=?', [key]); return r ? r.value : null; };
  const setSetting = (key, val) => run(db(), 'INSERT OR REPLACE INTO app_settings(key,value)VALUES(?,?)', [key, val]);

  const isLoopback = (req) => {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  };
  const isAdmin = (req) => {
    if (isLoopback(req)) return true;
    const tok = req.get('X-Admin-Token');
    const stored = setting('admin_token');
    return !!tok && !!stored && tok === stored;
  };
  const adminPwSet = () => !!setting('admin_pw');

  // Соль+scrypt хэш пароля → строка "salt:hash"
  const hashPw = (pw) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const h = crypto.scryptSync(String(pw), salt, 32).toString('hex');
    return salt + ':' + h;
  };
  const verifyPw = (pw, stored) => {
    if (!stored || stored.indexOf(':') < 0) return false;
    const [salt, h] = stored.split(':');
    const cand = crypto.scryptSync(String(pw), salt, 32).toString('hex');
    const a = Buffer.from(h, 'hex'), b = Buffer.from(cand, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  // Права привязаны к ИМЕНИ человека (нормализованному) — так они переживают
  // не только перезапуск сервера (лежат в БД), но и смену браузера/устройства.
  // Ключ ACL = normName(имя). Сохраняется совместимость со старыми записями по clientId.
  const normName = (name) => String(name || '').trim().toLowerCase();
  const reqName = (req) => { let n = req.get('X-User-Name') || ''; try { n = decodeURIComponent(n); } catch (e) {} return n; };

  // ACL: { users: { "<normName|clientId>": { name, caps:{cap:bool} } } }
  const readAcl = () => { try { return JSON.parse(setting('acl') || '{}') || {}; } catch (e) { return {}; } };
  // Права по запросу: сначала по имени, затем (legacy) по clientId. По умолчанию всё разрешено.
  const capsForReq = (req) => {
    const acl = readAcl();
    const users = acl.users || {};
    const u = users[normName(reqName(req))] || users[req.get('X-Client-Id') || ''];
    const caps = {};
    for (const k of Object.keys(CAPS)) caps[k] = !(u && u.caps && u.caps[k] === false);
    for (const sec of Object.keys(SECTIONS)) for (const a of Object.keys(ACTS)) caps[sec + '.' + a] = !(u && u.caps && u.caps[sec + '.' + a] === false);
    return caps;
  };

  // Одноразовая миграция старых правил (ключ = clientId) на ключ = имя,
  // разрешая clientId через known_clients. Чтобы уже выставленные права
  // отображались и редактировались в новом реестре «по людям».
  (function migrateAclToNames() {
    const acl = readAcl();
    if (!acl.users) return;
    let changed = false;
    for (const key of Object.keys(acl.users)) {
      const row = get(db(), 'SELECT name FROM known_clients WHERE client_id=?', [key]);
      if (row && row.name) {
        const nk = normName(row.name);
        if (nk && nk !== key) {
          acl.users[nk] = { name: row.name, caps: (acl.users[key] && acl.users[key].caps) || {} };
          delete acl.users[key];
          changed = true;
        }
      }
    }
    if (changed) setSetting('acl', JSON.stringify(acl));
  })();

  // ── Отключённые и заблокированные админом ────────────────
  // blocked_clients: [{cid, name (норм.), label, ip, until (мс, 0 = до разблокировки), at, msg}]
  // Блок по устройству (clientId) и по имени — чтобы не обойти, сменив вкладку или браузер.
  const readBlocks = () => {
    let b = []; try { b = JSON.parse(setting('blocked_clients') || '[]') || []; } catch (e) {}
    const now = Date.now(), live = b.filter(x => !x.until || x.until > now);
    if (live.length !== b.length) setSetting('blocked_clients', JSON.stringify(live));
    return live;
  };
  const blockFor = (cid, name) => {
    const nn = normName(name);
    return readBlocks().find(x => (cid && x.cid && x.cid === cid) || (nn && x.name && x.name === nn)) || null;
  };
  const blockInfo = b => ({ msg: b.msg || '', until: b.until || 0 });
  if (setSseGuard) setSseGuard((meta, req) => {
    if (isLoopback(req)) return null;
    const b = blockFor(meta.clientId, meta.name); return b ? blockInfo(b) : null;
  });
  const BLOCK_FREE = /^\/api\/(version|ping|client-errors|admin\/login)(\/|$)/;
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') || BLOCK_FREE.test(req.path) || req.path === '/api/events') return next();
    if (isAdmin(req)) return next();
    const b = blockFor(req.get('X-Client-Id') || '', reqName(req));
    if (!b) return next();
    res.status(403).json(Object.assign({ error: 'Доступ закрыт администратором', blocked: true }, blockInfo(b)));
  });

  // ── enforcement middleware ───────────────────────────────
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'OPTIONS' || req.method === 'HEAD') return next();
    if (!req.url.startsWith('/api/')) return next();
    if (req.url.startsWith('/api/admin/') || req.url.startsWith('/api/me/') || req.url === '/api/events') return next();
    if (isAdmin(req)) return next();
    const method = req.method;
    for (const rule of RULES) {
      if ((rule.m === 'ANY' || rule.m === method) && rule.re.test(req.url)) {
        const caps = capsForReq(req);
        if (caps[rule.cap] === false) {
          return res.status(403).json({ error: 'Недостаточно прав: ' + (CAPS[rule.cap] || rule.cap) });
        }
        break; // правило найдено и пройдено — дальше не матчим
      }
    }
    // Права по разделам
    if (!req.url.startsWith('/api/restore')) {
      const sa = secAct(method, req.url);
      if (sa) {
        const caps = capsForReq(req);
        if (caps[sa.sec + '.' + sa.act] === false)
          return res.status(403).json({ error: `Недостаточно прав: ${ACTS[sa.act]} — ${SECTIONS[sa.sec]}` });
      }
    }
    next();
  });

  // ── Без имени — нельзя: любой запрос к API (кроме служебных) требует X-User-Name.
  // С самого ПК-сервера (localhost) — можно (там же админ; и автотесты).
  // + скачивание готового рельефа по ссылке <a href> (браузер не шлёт заголовков; id не угадать)
  const NO_NAME_OK = /^\/api\/(version|ping|server-info|me\/caps|events|admin\/login|client-errors|ui-settings|dem\/jobs\/[^/]+\/file)(\/|$)/;
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') || NO_NAME_OK.test(req.path) || isLoopback(req)) return next();
    let nm = req.get('X-User-Name') || ''; try { nm = decodeURIComponent(nm); } catch (e) {}
    nm = nm.trim();
    if (!nm || /^пользователь$/i.test(nm)) return res.status(401).json({ error: 'Представьтесь: введите фамилию и имя (если окна нет — обновите страницу F5)', needName: true });
    next();
  });

  // ── идентификация клиента: обновляем реестр known_clients ──
  app.use((req, res, next) => {
    const cid = req.get('X-Client-Id');
    if (cid) {
      let nm = req.get('X-User-Name') || '';
      try { nm = decodeURIComponent(nm); } catch (e) {}
      nm = nm.slice(0, 120);
      try {
        run(db(), `INSERT INTO known_clients(client_id,name,first_seen,last_seen)
          VALUES(?,?,datetime('now'),datetime('now'))
          ON CONFLICT(client_id) DO UPDATE SET last_seen=datetime('now'), name=CASE WHEN excluded.name!='' THEN excluded.name ELSE known_clients.name END`,
          [cid, nm]);
      } catch (e) {}
    }
    next();
  });

  // ── свои права (любой клиент) ────────────────────────────
  app.get('/api/me/caps', wrap((req, res) => {
    res.json({ isAdmin: isAdmin(req), loopback: isLoopback(req), pwSet: adminPwSet(), caps: capsForReq(req) });
  }));

  // ── логин админа паролем ─────────────────────────────────
  const _loginFails = new Map();
  // пароль в открытом виде больше не храним (раньше — копия для start.bat); старую копию удаляем
  try { getDb().prepare("DELETE FROM app_settings WHERE key='admin_pw_plain'").run(); } catch (e) {}
  app.post('/api/admin/login', wrap((req, res) => {
    const { password } = req.body || {};
    if (isLoopback(req)) {
      // с ПК-сервера — авто-админ; выдаём/создаём токен без пароля
      let tok = setting('admin_token');
      if (!tok) { tok = crypto.randomBytes(24).toString('hex'); setSetting('admin_token', tok); }
      return res.json({ ok: true, token: tok });
    }
    if (!adminPwSet()) return res.status(400).json({ error: 'Пароль админа ещё не задан (задайте его с ПК-сервера)' });
    // перебор пароля: не больше 8 неудачных попыток за 10 минут с одного адреса
    const ip = String(req.ip || ''), now = Date.now(), f = (_loginFails.get(ip) || []).filter(t => now - t < 600000);
    if (f.length >= 8) return res.status(429).json({ error: 'Слишком много неверных попыток — подождите 10 минут' });
    if (!verifyPw(password, setting('admin_pw'))) { f.push(now); _loginFails.set(ip, f); return res.status(403).json({ error: 'Неверный пароль' }); }
    _loginFails.delete(ip);
    const tok = setting('admin_token');
    res.json({ ok: true, token: tok });
  }));

  // ── задать / сменить пароль (только админ) ───────────────
  app.post('/api/admin/password', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const { password } = req.body || {};
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'Минимум 6 символов' });
    setSetting('admin_pw', hashPw(password));
    // новый пароль — новый токен: прежние входы админа (на других ПК) больше не действуют
    const tok = crypto.randomBytes(24).toString('hex'); setSetting('admin_token', tok);
    res.json({ ok: true, token: tok });
  }));

  // ── реестр пользователей + их права (админ) ──────────────
  // Группируем по ИМЕНИ: один человек = одна строка, даже если заходил
  // с нескольких браузеров/устройств. Права хранятся по имени.
  app.get('/api/admin/clients', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const rows = all(db(), 'SELECT * FROM known_clients ORDER BY last_seen DESC');
    const acl = readAcl();
    const online = {};
    (getPresence ? getPresence() : []).forEach(p => { if (p.name) online[normName(p.name)] = true; });
    const byName = {};
    rows.forEach(r => {
      const key = normName(r.name);
      if (!key) return; // безымянных не показываем в списке прав
      if (!byName[key]) byName[key] = { name: r.name, key, last_seen: r.last_seen, devices: 0 };
      byName[key].devices++;
      if (r.last_seen > byName[key].last_seen) { byName[key].last_seen = r.last_seen; byName[key].name = r.name; }
    });
    // Люди с выставленными правами, которые ещё не заходили (права заданы заранее)
    Object.entries((acl.users) || {}).forEach(([key, u]) => { if (!byName[key] && u && u.name) byName[key] = { name: u.name, key, last_seen: '', devices: 0 }; });
    const clients = Object.values(byName).map(u => ({
      key: u.key, name: u.name, last_seen: u.last_seen, devices: u.devices,
      caps: (acl.users && acl.users[u.key] && acl.users[u.key].caps) || {},
      online: !!online[u.key],
    })).sort((a, b) => (b.last_seen || '').localeCompare(a.last_seen || ''));
    res.json({ caps: CAPS, sections: SECTIONS, acts: ACTS, clients });
  }));

  // ── сохранить права (админ) ──────────────────────────────
  // Ключ = имя человека (нормализованное). Права следуют за человеком по имени.
  app.put('/api/admin/acl', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const { name, caps } = req.body || {};
    const key = normName(name);
    if (!key) return res.status(400).json({ error: 'Имя обязательно' });
    const acl = readAcl();
    if (!acl.users) acl.users = {};
    const clean = {};
    for (const k of Object.keys(CAPS)) if (caps && caps[k] === false) clean[k] = false;
    for (const sec of Object.keys(SECTIONS)) for (const a of Object.keys(ACTS)) if (caps && caps[sec + '.' + a] === false) clean[sec + '.' + a] = false;
    if (Object.keys(clean).length) acl.users[key] = { name: name || '', caps: clean };
    else delete acl.users[key]; // пусто → полный доступ (не храним запись)
    setSetting('acl', JSON.stringify(acl));
    if (broadcast) broadcast({ type: 'acl', name: key, t: Date.now() });
    res.json({ ok: true });
  }));

  // ── UI-конфиг: какие вкладки скрыты (глобально, для всех) ──
  app.get('/api/ui-config', wrap((req, res) => {
    let hidden = []; try { hidden = JSON.parse(setting('hidden_tabs') || '[]') || []; } catch (e) {}
    res.json({ hiddenTabs: Array.isArray(hidden) ? hidden : [] });
  }));
  app.put('/api/admin/ui-config', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    let hidden = Array.isArray(req.body && req.body.hiddenTabs) ? req.body.hiddenTabs : [];
    hidden = hidden.filter(t => typeof t === 'string' && t && t !== 'map').slice(0, 50);
    setSetting('hidden_tabs', JSON.stringify(hidden));
    if (broadcast) broadcast({ type: 'uiconfig', t: Date.now() });
    res.json({ ok: true, hiddenTabs: hidden });
  }));

  // ── кто сейчас онлайн (админ) ────────────────────────────
  app.get('/api/presence', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const list = getPresence ? getPresence() : [];
    // Обогащаем имена из known_clients: если по SSE имя пустое, но клиент
    // уже «засветился» запросом с X-Client-Id — берём имя оттуда.
    const need = list.filter(p => !p.name && p.clientId && !p.clientId.startsWith('anon-')).map(p => p.clientId);
    if (need.length) {
      const ph = need.map(() => '?').join(',');
      const rows = all(db(), `SELECT client_id,name FROM known_clients WHERE client_id IN (${ph})`, need);
      const nameById = {};
      rows.forEach(r => { if (r.name) nameById[r.client_id] = r.name; });
      list.forEach(p => { if (!p.name && nameById[p.clientId]) p.name = nameById[p.clientId]; });
    }
    res.json(list);
  }));

  // ── попросить всех обновить страницу (админ) ─────────────
  app.post('/api/admin/reload', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    if (broadcast) broadcast({ type: 'reload', t: Date.now() });
    res.json({ ok: true });
  }));

  // ── отключить человека (и, по желанию, закрыть доступ) ───
  // body: {clientId, name, ip, minutes: 0 — только отключить, >0 — на N минут, -1 — до разблокировки, msg}
  app.post('/api/admin/kick', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const b = req.body || {}, cid = String(b.clientId || '').slice(0, 80);
    if (!cid) return res.status(400).json({ error: 'Не указан клиент' });
    if (cid === req.get('X-Client-Id')) return res.status(400).json({ error: 'Себя отключить нельзя' });
    const minutes = Number(b.minutes) || 0, msg = String(b.msg || '').slice(0, 300);
    let blocked = null;
    if (minutes) {
      const list = readBlocks().filter(x => x.cid !== cid);
      blocked = { cid: cid.startsWith('anon-') ? '' : cid, name: normName(b.name), label: String(b.name || '').slice(0, 120) || String(b.ip || ''),
        ip: String(b.ip || '').slice(0, 60), until: minutes > 0 ? Date.now() + minutes * 60000 : 0, at: Date.now(), msg };
      if (!blocked.cid && !blocked.name) blocked = null;   // старая вкладка без имени и id — только отключить
      else { list.push(blocked); setSetting('blocked_clients', JSON.stringify(list)); }
    }
    const n = kickClient ? kickClient(cid, { msg, until: blocked ? blocked.until : null, blocked: !!blocked }) : 0;
    try { run(db(), 'INSERT INTO activity_log(id,action,details,user_name) VALUES(?,?,?,?)', [crypto.randomUUID(), 'Отключение', `Отключён: ${b.name || b.ip || cid}${blocked ? (blocked.until ? ' — доступ закрыт на ' + minutes + ' мин' : ' — доступ закрыт') : ''}`, reqName(req) || 'админ']); } catch (e) {}
    res.json({ ok: true, tabs: n, blocked: !!blocked });
  }));
  app.get('/api/admin/blocks', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    res.json(readBlocks());
  }));
  app.post('/api/admin/unblock', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    const at = Number((req.body || {}).at);
    setSetting('blocked_clients', JSON.stringify(readBlocks().filter(x => x.at !== at)));
    res.json({ ok: true });
  }));

  // ── последние действия из журнала (админ) ────────────────
  app.get('/api/admin/activity', wrap((req, res) => {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только для админа' });
    res.json(all(db(), 'SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 60'));
  }));

  return { isAdmin, isLoopback, capsForReq };
};
