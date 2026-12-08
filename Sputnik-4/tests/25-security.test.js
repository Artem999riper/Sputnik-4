// Закрытые дыры безопасности (аудит перед показом): служебные настройки, восстановление
// с чужим путём, сторонние сайты, загрузка не-картинок, огромная рамка тайлов, SSRF подложки
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { startServer } = require('./helpers');
let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });

test('служебные ключи настроек не читаются и не пишутся', async () => {
  for (const k of ['admin_token', 'admin_pw', 'admin_pw_plain', 'acl', 'blocked_clients', 'dem_tiles_dir']) {
    assert.strictEqual((await S.api('GET', '/api/app-settings/' + k)).status, 403, 'GET ' + k);
    assert.strictEqual((await S.api('PUT', '/api/app-settings/' + k, { value: 'x' })).status, 403, 'PUT ' + k);
  }
  assert.strictEqual((await S.api('PUT', '/api/app-settings/kml_groups', { value: [] })).status, 200);
  assert.strictEqual((await S.api('GET', '/api/app-settings/crs_library')).status, 200);
});
test('пароль админа не хранится в открытом виде, новый пароль — новый токен', async () => {
  const t0 = (await S.api('POST', '/api/admin/login', {})).body.token;
  const r = await S.api('POST', '/api/admin/password', { password: 'secret123' }, { 'X-Admin-Token': t0 });
  assert.strictEqual(r.status, 200); assert.notStrictEqual(r.body.token, t0);
  const Database = require('better-sqlite3'), db = new Database(path.join(S.dir, 'test.db'), { readonly: true });
  assert.strictEqual(db.prepare("SELECT value FROM app_settings WHERE key='admin_pw_plain'").get(), undefined);
  db.close();
  assert.strictEqual((await S.api('POST', '/api/admin/password', { password: '123' }, { 'X-Admin-Token': r.body.token })).status, 400, 'короткий пароль');
});
test('восстановление: путь в имени фото отбрасывается, чужие столбцы и id — отклоняются', async () => {
  const victim = path.join(S.dir, 'victim.txt'); fs.writeFileSync(victim, 'x');
  const rel = path.relative(path.join(__dirname, '..', 'public', 'uploads'), victim);
  let r = await S.api('POST', '/api/restore', { table: 'photos', row: { id: 'ph1', entity_type: 'site', entity_id: 's', filename: rel } });
  assert.strictEqual(r.status, 200);
  await S.api('DELETE', '/api/photos/ph1');
  assert.ok(fs.existsSync(victim), 'файл вне папки загрузок не удалён');
  r = await S.api('POST', '/api/restore', { table: 'photos', row: { id: 'ph2', 'filename) VALUES(1);--': 'x', filename: 'a.jpg', entity_type: 'site', entity_id: 's' } });
  assert.strictEqual(r.status, 200, 'неизвестный столбец просто пропущен');
  r = await S.api('POST', '/api/restore', { table: 'kml_layers', row: { id: "x');alert(1);//", name: 'x', geojson: '{}' } });
  assert.strictEqual(r.status, 422);
});
test('запрос к API со стороннего сайта отклоняется', async () => {
  let r = await fetch(S.base + '/api/sites', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ name: 'x' }) });
  assert.strictEqual(r.status, 403);
  r = await fetch(S.base + '/api/sites', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: S.base }, body: JSON.stringify({ name: 'свой' }) });
  assert.strictEqual(r.status, 200);
});
test('загрузка фото: только картинки; не-картинки из загрузок отдаются файлом', async () => {
  const fd = new FormData(); fd.append('entity_type', 'site'); fd.append('entity_id', 's'); fd.append('photo', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
  const r = await fetch(S.base + '/api/photos/upload', { method: 'POST', body: fd });
  assert.strictEqual(r.status, 400);
  const up = path.join(__dirname, '..', 'public', 'uploads'); fs.mkdirSync(up, { recursive: true });
  const f = path.join(up, `_sectest_${Date.now()}.html`); fs.writeFileSync(f, '<script>1</script>'.repeat(200));
  try {
    const g = await fetch(S.base + '/uploads/' + path.basename(f), { headers: { 'Accept-Encoding': 'gzip' } });
    assert.match(g.headers.get('content-disposition') || '', /attachment/);
    assert.ok(!/text\/html/.test(g.headers.get('content-type') || ''));
  } finally { fs.rmSync(f, { force: true }); }
});
test('тайлы на весь мир не роняют сервер; подложка — только с известных сервисов', async () => {
  let r = await S.api('POST', '/api/export-tiles', { bbox: { minLng: -180, maxLng: 180, minLat: -85, maxLat: 85 }, minZoom: 0, maxZoom: 20 });
  assert.strictEqual(r.body.error, 'too_many_tiles');
  const prev = process.env.PGK_TILE_ANY;
  const { checkTileUrl } = require('../routes/tile-hosts');
  delete process.env.PGK_TILE_ANY;
  try {
    assert.ok(checkTileUrl('http://192.168.0.1/{z}/{x}/{y}'));
    assert.ok(checkTileUrl('http://127.0.0.1:3000/api/admin/x'));
    assert.strictEqual(checkTileUrl('https://{s}.tiles.nakarte.me/ggc500/{z}/{x}/{-y}'), null);
  } finally { if (prev != null) process.env.PGK_TILE_ANY = prev; }
});
