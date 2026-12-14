const express = require('express');
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');
const os      = require('os');

// ── УСТОЙЧИВОСТЬ: сервер НЕ должен падать из-за единичной ошибки ────────────────
// Частая причина обрыва — сбой сети при обращении к внешним сервисам (ArcticDEM,
// спутниковые тайлы): исключение/отклонённый промис раньше «убивали» процесс.
// Теперь такие ошибки логируются, а сервер продолжает работать.
process.on('uncaughtException', (err) => {
  console.error('⚠️  Непойманная ошибка (сервер продолжает работать):', (err && err.stack) || err);
  try { require('./routes/health').logError('server', 'Непойманная ошибка: ' + ((err && err.message) || err), { stack: err && err.stack }); } catch (e) {}
});
process.on('unhandledRejection', (reason) => {
  console.error('⚠️  Необработанный промис (сервер продолжает работать):', (reason && reason.stack) || reason);
  try { require('./routes/health').logError('server', 'Необработанный промис: ' + ((reason && reason.message) || reason), { stack: reason && reason.stack }); } catch (e) {}
});

// LAN IPv4 адрес сервера (для построения ссылок, доступных другим машинам).
// Предпочитаем приватные диапазоны 192.168/10/172.16-31.
function lanIp() {
  const ifaces = os.networkInterfaces();
  const all = [];
  for (const name of Object.keys(ifaces)) {
    for (const ni of (ifaces[name] || [])) {
      if (ni && ni.family === 'IPv4' && !ni.internal) all.push(ni.address);
    }
  }
  const isPrivate = ip => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return all.find(isPrivate) || all[0] || null;
}
const { v4: uuid } = require('uuid');
const { getDb, run, get } = require('./database');
const realtime = require('./routes/realtime');

// ── OPTIONAL MODULES ──────────────────────────────────────────────────────────
let demProcessor = null;
try { demProcessor = require('./dem-processor'); }
catch(e) { console.warn('dem-processor не загружен:', e.message); }

let upload = null;
try {
  const multer = require('multer');
  const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  upload = multer({
    storage: multer.diskStorage({
      destination: UPLOADS_DIR,
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, 'photo_' + Date.now() + '_' + Math.random().toString(36).slice(2) + ext);
      },
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    // только картинки: .html/.svg из загрузок открылись бы от имени программы (чужой скрипт)
    fileFilter: (req, file, cb) => {
      const ok = /^\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i.test(path.extname(file.originalname || '')) && /^image\/(jpeg|png|gif|webp|bmp|heic|heif)$/i.test(file.mimetype || '');
      cb(ok ? null : Object.assign(new Error('Можно загружать только фото (JPG, PNG, GIF, WEBP, HEIC)'), { status: 400 }), ok);
    },
  });
} catch(e) { console.warn('multer не установлен — загрузка фото отключена.'); }

// ── EXPRESS SETUP ──────────────────────────────────────────────────────────────
const app  = express();
const PORT = process.env.PORT || 3000;
// Только свои страницы: запрос к API со страницы ДРУГОГО сайта (Origin ≠ адрес сервера)
// отклоняется. Иначе любой сайт, открытый в браузере на ПК-сервере, получил бы права
// администратора (запросы с localhost — админские).
app.use('/api', (req, res, next) => {
  const o = req.headers.origin;
  if (!o || o === 'null' && !/^(POST|PUT|PATCH|DELETE)$/.test(req.method)) return next();
  let host = ''; try { host = new URL(o).host; } catch (e) {}
  if (host && host === req.headers.host) return next();
  res.status(403).json({ error: 'Запрос со стороннего сайта отклонён' });
});
app.use(cors({ origin: (o, cb) => cb(null, false) }));   // CORS-разрешения чужим сайтам не выдаём
// Сжатие JSON-ответов (gzip): геометрия слоёв жмётся в 5–10 раз — по медленной сети
// (Wi-Fi, 10 Мбит) сервер не забивает канал. Маленькие ответы — как есть.
{
  const zlib = require('zlib');
  app.use((req, res, next) => {
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
    const json = res.json.bind(res);
    res.json = (obj) => {
      const body = JSON.stringify(obj);
      if (body === undefined || body.length < 8192 || res.headersSent) return json(obj);
      zlib.gzip(Buffer.from(body), { level: 5 }, (err, buf) => {
        if (err || res.headersSent) return err ? json(obj) : undefined;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', buf.length);
        res.end(buf);
      });
      return res;
    };
    next();
  });
}
// Глобальный лимит — 8 MB для обычных JSON запросов.
// Для KML/GeoJSON слоёв отдельный лимит 50 MB (применяется до глобального).
// Пока подложено восстановление базы из копии («<база>.restore»), всё записанное будет потеряно
// при перезапуске — поэтому записи не принимаем (кроме отмены восстановления и входа админа)
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (/^\/(backups\/restore|admin\/login|usage)/.test(req.path)) return next();
  if (!fs.existsSync((process.env.PGK_DB || path.join(__dirname, 'survey.db')) + '.restore')) return next();
  res.status(503).json({ error: 'Запланировано восстановление базы из резервной копии — изменения сейчас не сохраняются. Перезапустите сервер (или отмените восстановление в «Обновление»).', restore_pending: true });
});
app.use('/api/restore', express.json({ limit: '200mb' }));   // отмена удаления большого слоя/объекта
app.use('/api/layers', express.json({ limit: '200mb' }));   // слои ситуации по снимку бывают десятки МБ
app.use('/api/sites', express.json({ limit: '50mb' }));
app.use('/api/dem/surface', express.json({ limit: '300mb' }));   // своя поверхность (DXF треугольники / горизонтали) для затопления
app.use('/api/dem', express.json({ limit: '50mb' }));   // выгрузка с ситуацией: объекты слоя «Ситуация»
app.use(express.json({ limit: '8mb' }));
// Загруженные файлы — только как картинки: браузер не угадывает тип (nosniff), а всё,
// что не картинка (html, svg, js…), отдаётся файлом для скачивания и в «песочнице» —
// иначе загруженная страница выполнилась бы от имени программы.
app.use('/uploads', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!/\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i.test(req.path)) {
    res.setHeader('Content-Disposition', 'attachment');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Content-Type', 'application/octet-stream');
    return express.static(path.join(__dirname, 'public', 'uploads'), { setHeaders: r => { r.setHeader('Content-Type', 'application/octet-stream'); r.setHeader('Content-Disposition', 'attachment'); } })(req, res, next);
  }
  next();
});
// Главная страница с версиями файлов: к каждому js/css дописывается «?v=<версия>»
// (по размеру и времени файла). Такие адреса браузер кэширует надолго и не
// перепроверяет при каждом заходе (раньше — ~80 запросов «не изменился?» на загрузку);
// после обновления программы версия меняется — и браузер берёт новый файл сам.
{
  const zlib = require('zlib'), PUB = path.join(__dirname, 'public'), IDX = path.join(PUB, 'index.html');
  const LAZY = ['vendor/xlsx.bundle.js', 'vendor/chart.umd.js', 'vendor/html2canvas.min.js'];   // грузит js/lazy-libs.js
  const ver = f => { try { const st = fs.statSync(path.join(PUB, f)); return st.size.toString(36) + Math.floor(st.mtimeMs).toString(36); } catch (e) { return ''; } };
  let C = null;
  const build = () => {
    if (C && Date.now() - C.at < 3000) return C;
    let html = fs.readFileSync(IDX, 'utf8');
    const used = {};
    html = html.replace(/(<(?:script[^>]+src|link[^>]+href)=")((?:js|css|vendor)\/[^"?#]+)(")/g, (m, a, f, b) => { const v = ver(f); used[f] = v; return v ? a + f + '?v=' + v + b : m; });
    const lazy = {}; LAZY.forEach(f => { lazy[f] = ver(f); });
    html = html.replace('<script src="js/lazy-libs.js', '<script>window.__ASSET_V=' + JSON.stringify(lazy) + '</script>\n<script src="js/lazy-libs.js');
    const tag = 'W/"idx-' + require('crypto').createHash('md5').update(html).digest('hex').slice(0, 16) + '"';
    if (C && C.tag === tag) { C.at = Date.now(); return C; }
    C = { at: Date.now(), tag, html: Buffer.from(html), gz: zlib.gzipSync(html, { level: 6 }) };
    return C;
  };
  app.get(['/', '/index.html'], (req, res, next) => {
    let c; try { c = build(); } catch (e) { return next(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', c.tag);
    res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === c.tag) return res.status(304).end();
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (gz) res.setHeader('Content-Encoding', 'gzip');
    res.end(gz ? c.gz : c.html);
  });
}
// файл с версией в адресе (?v=…) — неизменен: кэш на год без перепроверки
const cacheHdr = req => (req.query && req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
// Сжатые копии файлов страницы (js, css, html, json, svg): первая загрузка по медленной
// сети в 3–4 раза меньше. Копия в памяти пересоздаётся, только когда файл изменился;
// ETag — по размеру и времени файла (повторные заходы получают «304, не изменился»).
{
  const zlib = require('zlib'), PUB = path.join(__dirname, 'public'), GZ = new Map();
  app.use(async (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) return next();
    if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
    const rel = req.path === '/' ? '/index.html' : decodeURIComponent(req.path);
    if (!/\.(js|css|html|json|svg)$/i.test(rel)) return next();
    const file = path.normalize(path.join(PUB, rel));
    if (!file.startsWith(PUB + path.sep)) return next();
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile() || st.size < 1024) return next();
      const tag = `W/"gz-${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      let c = GZ.get(file);
      if (!c || c.tag !== tag) {
        const buf = await fs.promises.readFile(file);
        c = { tag, gz: await new Promise((ok, no) => zlib.gzip(buf, { level: 6 }, (e, b) => e ? no(e) : ok(b))) };
        GZ.set(file, c);
      }
      const type = { js: 'application/javascript', css: 'text/css', html: 'text/html', json: 'application/json', svg: 'image/svg+xml' }[rel.split('.').pop().toLowerCase()];
      res.setHeader('Content-Type', type + '; charset=utf-8');
      res.setHeader('Cache-Control', cacheHdr(req));
      res.setHeader('ETag', tag);
      res.setHeader('Vary', 'Accept-Encoding');
      if (req.headers['if-none-match'] === tag) return res.status(304).end();
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', c.gz.length);
      return req.method === 'HEAD' ? res.end() : res.end(c.gz);
    } catch (e) { return next(); }
  });
}
// no-cache: браузер каждый раз сверяет файлы с сервером (ETag) — после обновления
// программы новая страница подхватывается обычной перезагрузкой, без Ctrl+F5.
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res) => res.setHeader('Cache-Control', cacheHdr(res.req)),
}));
// Браузер автоматически запрашивает иконку — отвечаем «нет содержимого»,
// чтобы в консоли не было безобидной ошибки 404 favicon.ico.
app.get('/favicon.ico', (req, res) => res.status(204).end());

// ── SHARED STATE ───────────────────────────────────────────────────────────────
let db;
const getDbInstance = () => db;

const L = (sid, bid, act, det, usr) => {
  try {
    run(db, 'INSERT INTO activity_log(id,site_id,base_id,action,details,user_name)VALUES(?,?,?,?,?,?)',
      [uuid(), sid || null, bid || null, act, det || '', usr || 'Система']);
  } catch(e) {}
};

// ── BACKUP ─────────────────────────────────────────────────────────────────────
const BACKUP_DIR = process.env.PGK_BACKUP_DIR || path.join(__dirname, 'backups');
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR);

const BACKUP_DEFAULTS = { interval_hours: 2, max_count: 10 };
let autoBackupTimer = null;

// Штатный онлайн-бэкап better-sqlite3: атомарный, включает данные из WAL,
// не блокирует запись и не зависит от wal_checkpoint. Ошибки НЕ глотаются —
// пробрасываются вызывающему, чтобы сломанный бэкап не выглядел здоровым.
async function doBackup(destPath) {
  await db.backup(destPath);
  return fs.statSync(destPath).size;
}

function getBackupSettings() {
  let h = BACKUP_DEFAULTS.interval_hours;
  let m = BACKUP_DEFAULTS.max_count;
  try {
    const r1 = get(db, "SELECT value FROM app_settings WHERE key='backup_interval_hours'");
    if (r1 && r1.value) { const v = parseFloat(r1.value); if (v > 0) h = v; }
    const r2 = get(db, "SELECT value FROM app_settings WHERE key='backup_max_count'");
    if (r2 && r2.value) { const v = parseInt(r2.value); if (v > 0) m = v; }
  } catch (e) {}
  return { interval_hours: h, max_count: m };
}

function setBackupSettings({ interval_hours, max_count }) {
  if (interval_hours != null) {
    run(db, "INSERT INTO app_settings(key,value) VALUES('backup_interval_hours',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [String(interval_hours)]);
  }
  if (max_count != null) {
    run(db, "INSERT INTO app_settings(key,value) VALUES('backup_max_count',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [String(max_count)]);
  }
  scheduleAutoBackup();
}

function rotateAutoBackups(maxCount) {
  const autoFiles = fs.readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('backup_auto_') && f.endsWith('.db'))
    .map(f => ({ f, mtime: fs.statSync(path.join(BACKUP_DIR, f)).mtime.getTime() }))
    .sort((a, b) => a.mtime - b.mtime);
  while (autoFiles.length > maxCount) {
    const old = autoFiles.shift().f;
    try { fs.unlinkSync(path.join(BACKUP_DIR, old)); }
    catch(e) { console.warn(`  ⚠️  Не удалось удалить старый бэкап ${old}:`, e.message); }
    // -wal/-shm — от бэкапов старого формата (копирование файла)
    try { if (fs.existsSync(path.join(BACKUP_DIR, old + '-wal'))) fs.unlinkSync(path.join(BACKUP_DIR, old + '-wal')); } catch(e) {}
    try { if (fs.existsSync(path.join(BACKUP_DIR, old + '-shm'))) fs.unlinkSync(path.join(BACKUP_DIR, old + '-shm')); } catch(e) {}
  }
}

// Возвращает { ok, name, size } либо { ok:false, error } — ошибка видна вызывающему
async function performAutoBackup() {
  const DB_PATH = process.env.PGK_DB || path.join(__dirname, 'survey.db');
  if (!fs.existsSync(DB_PATH)) return { ok: false, error: 'survey.db не найден' };
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const fname = `backup_auto_${ts}.db`;
  const dest  = path.join(BACKUP_DIR, fname);
  try {
    const size = await doBackup(dest);
    const { max_count } = getBackupSettings();
    rotateAutoBackups(max_count);
    console.log(`  📦  Автобэкап: ${fname} (${(size / 1024).toFixed(0)} КБ, max=${max_count})`);
    return { ok: true, name: fname, size };
  } catch (e) {
    console.error('  ❌  Автобэкап НЕ создан:', e.message);
    try { if (fs.existsSync(dest)) fs.unlinkSync(dest); } catch(_) {} // не оставлять битый файл
    return { ok: false, error: e.message };
  }
}

function scheduleAutoBackup() {
  if (autoBackupTimer) { clearInterval(autoBackupTimer); autoBackupTimer = null; }
  const { interval_hours } = getBackupSettings();
  if (interval_hours <= 0) { console.log('  ⏸  Автобэкап отключён (interval=0)'); return; }
  const ms = interval_hours * 3600 * 1000;
  autoBackupTimer = setInterval(performAutoBackup, ms);
  console.log(`  ⏱  Автобэкап каждые ${interval_hours} ч`);
}

// ── ROUTES ─────────────────────────────────────────────────────────────────────
const routeBases = require('./routes/bases');
const routeSites = require('./routes/sites');
const routePgk   = require('./routes/pgk');
const routeCargo = require('./routes/cargo');
const routeTasks = require('./routes/tasks');
const routeMisc  = require('./routes/misc');
const routeField = require('./routes/field');
const routeMto   = require('./routes/mto');
const routeAdmin = require('./routes/admin');

// ── START ──────────────────────────────────────────────────────────────────────
getDb().then(database => {
  db = database;

  // SSE + Undo инфраструктура (middleware транслирует все мутации)
  // учёт использования (Администрирование → «📈 Активность») — раньше всех маршрутов, чтобы видеть все запросы
  {
    const _lo = req => { const ip = req.ip || (req.socket && req.socket.remoteAddress) || ''; return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'; };
    require('./routes/usage')(app, getDbInstance, { isLoopback: _lo, isAdmin: req => adminApi.isAdmin(req) });
  }
  realtime.attachSse(app);
  realtime.attachUndo(app, getDbInstance);

  // Админ/права/присутствие — enforcement middleware ДО бизнес-маршрутов
  const adminApi = routeAdmin(app, getDbInstance, L, { broadcast: realtime.broadcast, getPresence: realtime.getPresence, kickClient: realtime.kickClient, setSseGuard: realtime.setSseGuard });
  // Версия / перезапуск / обновление программы
  require('./routes/system')(app, { isAdmin: adminApi.isAdmin, BACKUP_DIR, performAutoBackup });
  require('./routes/docx-table')(app);   // таблица → Word (.docx) без интернета
  // Журнал изменений с откатом (до бизнес-маршрутов — чтобы видеть запись «до»)
  require('./routes/audit')(app, getDbInstance, { isAdmin: adminApi.isAdmin, broadcast: realtime.broadcast,
    restoreFromData: realtime.restoreFromData, trashAndDelete: realtime.trashAndDelete,
    presenceEvents: realtime.presenceEvents, getPresence: realtime.getPresence });

  // Объёмы → слои KML: один раз перенести старые объёмы (перед этим — резервная копия)
  try {
    const VS = require('./routes/volume-sync');
    if (VS.needsMigration(db)) {
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      db.backup(path.join(BACKUP_DIR, `backup_before_volumes_kml_${ts}.db`))
        .then(() => { const st = VS.migrate(db); console.log('  📦  Объёмы перенесены в слои KML:', JSON.stringify(st)); realtime.broadcast({ type: 'change', path: '/api/volumes' }); })
        .catch(e => console.error('  ❌  Перенос объёмов не выполнен (нет резервной копии):', e.message));
    } else VS.migrate(db);   // пустая база — просто поставить отметку
  } catch (e) { console.error('  ❌  Перенос объёмов:', e.message); }

  routeBases(app, getDbInstance, L);
  routeSites(app, getDbInstance, L);
  routePgk  (app, getDbInstance, L);
  routeCargo(app, getDbInstance, L);
  routeTasks(app, getDbInstance, L);
  routeField(app, getDbInstance, L, { isAdmin: adminApi.isAdmin });
  routeMto  (app, getDbInstance, L);
  require('./routes/hydro')(app, getDbInstance, L, { isAdmin: adminApi.isAdmin });   // 💧 Гидрология
  require('./routes/inventory')(app, getDbInstance);
  require('./routes/dem-jobs')(app, getDbInstance, { demProcessor, broadcast: realtime.broadcast });
  // слои KML для выгрузки рельефа / подложки (галочка «добавить слои KML в архив»)
  if (demProcessor && demProcessor.setLayerLoader) demProcessor.setLayerLoader(ids => {
    const d = getDbInstance(); if (!d || !ids.length) return [];
    return d.prepare(`SELECT id, name, color, geojson FROM kml_layers WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  });
  require('./routes/editing')(app, { broadcast: realtime.broadcast, presenceEvents: realtime.presenceEvents });
  require('./routes/ui-settings')(app, getDbInstance, { isAdmin: adminApi.isAdmin, broadcast: realtime.broadcast });
  require('./routes/health')(app, getDbInstance, { isAdmin: adminApi.isAdmin, BACKUP_DIR, broadcast: realtime.broadcast });
  require('./routes/dashboard')(app, getDbInstance);
  require('./routes/layer-history').routes(app, getDbInstance, { VS: require('./routes/volume-sync'), broadcast: realtime.broadcast });
  require('./routes/backups-admin')(app, getDbInstance, { isAdmin: adminApi.isAdmin, BACKUP_DIR });
  require('./routes/dbinfo')(app, getDbInstance, { isAdmin: adminApi.isAdmin, BACKUP_DIR, DB_PATH: process.env.PGK_DB || path.join(__dirname, 'survey.db'), ROOT: __dirname });
  routeMisc (app, getDbInstance, L, {
    upload, demProcessor, BACKUP_DIR, doBackup,
    getBackupSettings, setBackupSettings, performAutoBackup, isAdmin: adminApi.isAdmin,
  });

  // Сетевой адрес сервера — чтобы клиент строил общие ссылки, доступные другим ПК
  app.get('/api/server-info', (req, res) => {
    const ip = lanIp();
    // features — по ним страница проверяет, что сервер не устарел
    res.json({ lanUrl: ip ? `http://${ip}:${PORT}` : null, ip, port: PORT,
               features: ['sat-geotiff-1m'] });
  });

  // Последний обработчик ошибок Express (маршруты без wrap, разбор JSON и т.п.) — в журнал ошибок
  app.use((err, req, res, next) => {
    try { let u = ''; try { u = decodeURIComponent(req.get('X-User-Name') || ''); } catch (_) {}
      require('./routes/health').logError('server', (err && err.message) || String(err), { stack: err && err.stack, url: `${req.method} ${req.originalUrl}`, user: u }); } catch (e) {}
    if (res.headersSent) return next(err);
    res.status(err && err.status || 500).json({ error: (err && err.status && err.status < 500) ? err.message : 'Внутренняя ошибка сервера' });
  });

  const server = app.listen(PORT, () => {
    const ip = lanIp();
    console.log(`\n  ✅  ПурГеоКом запущен: http://localhost:${PORT}`);
    if (ip) console.log(`  🌐  Для других в сети: http://${ip}:${PORT}\n`);
    else console.log('');
    // После перезапуска из админки браузер уже открыт — новую вкладку не открываем
    const flag = path.join(BACKUP_DIR, '.restart');
    if (process.env.PGK_NO_BROWSER) {}
    else if (fs.existsSync(flag)) { try { fs.unlinkSync(flag); } catch(e) {} }
    else { try { require('child_process').exec(`start http://localhost:${PORT}`); } catch(e) {} }
  });
  // Ошибка самого HTTP-сервера (например, порт занят) — не валим процесс молча
  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`\n  ⚠️  Порт ${PORT} уже занят — возможно, сервер уже запущен в другом окне.\n`);
    } else {
      console.error('  ⚠️  Ошибка HTTP-сервера:', (err && err.message) || err);
    }
  });
  // Не рвать соединения по таймауту клиента (долгие выгрузки рельефа)
  server.keepAliveTimeout = 0;
  server.headersTimeout = 0;
  server.requestTimeout = 0;

  // Запустить периодический автобэкап и сделать первый через 3 секунды (если бэкапов ещё нет)
  scheduleAutoBackup();
  setTimeout(() => {
    try {
      const hasAuto = fs.readdirSync(BACKUP_DIR).some(f => f.startsWith('backup_auto_') && f.endsWith('.db'));
      if (!hasAuto) performAutoBackup();
    } catch(e) {}
  }, 3000);

}).catch(err => console.error('Ошибка запуска:', err));
