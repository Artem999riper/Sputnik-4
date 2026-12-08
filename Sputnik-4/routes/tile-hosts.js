// ═══════════════════════════════════════════════════════════
// routes/tile-hosts.js — откуда сервер может качать тайлы подложки (satSourceUrl).
// Только известные картографические сервисы: иначе пользователь мог бы заставить
// сервер обращаться к внутренним адресам сети (роутер, другие серверы) — SSRF.
// Автотесты поднимают свой тайл-сервер на 127.0.0.1 — для них PGK_TILE_ANY=1.
// ═══════════════════════════════════════════════════════════
const HOSTS = [
  /^services\.arcgisonline\.com$/, /^server\.arcgisonline\.com$/,
  /^mt\{s\}\.google\.com$/, /^mt[0-3]\.google\.com$/,
  /^(\{s\}|[abc])\.tile\.openstreetmap\.org$/, /^tile\.openstreetmap\.org$/,
  /^(\{s\}|[abc])\.tile\.opentopomap\.org$/,
  /^(\{s\}|[abc])\.tiles\.nakarte\.me$/,
  /^fsgs\.cgkipd\.ru$/,
  /^(\{s\}|[abcd])\.basemaps\.cartocdn\.com$/,
  /^tile[0-3]?\.maps\.2gis\.com$/, /^tile\{s\}\.maps\.2gis\.com$/,
];
// null — можно; иначе текст ошибки
function checkTileUrl(u) {
  if (u == null || u === '') return null;
  if (process.env.PGK_TILE_ANY === '1') return null;
  let host = '';
  try { const x = new URL(String(u).replace(/\{[a-z-]+\}/gi, m => m === '{s}' ? '{s}' : '0')); if (!/^https?:$/.test(x.protocol)) return 'Источник подложки: только http(s)'; host = decodeURIComponent(x.hostname); } catch (e) { return 'Источник подложки: неверный адрес'; }
  return HOSTS.some(r => r.test(host)) ? null : `Источник подложки «${host}» не из списка разрешённых картографических сервисов`;
}
module.exports = { checkTileUrl };
