// Система координат объекта: сохраняется на сервере (для всех), отдаётся в списке и карточке, снимается
const test = require('node:test'), assert = require('node:assert');
const { startServer } = require('./helpers');
let S;
test.before(async () => { S = await startServer(); });
test.after(async () => { if (S) await S.stop(); });
test('PUT /api/sites/:id/crs — сохранить, прочитать, убрать', async () => {
  const id = (await S.api('POST', '/api/sites', { name: 'КС2-КС3' })).body.id;
  let r = await S.api('PUT', `/api/sites/${id}/crs`, { crs: { sys: 'msk', msk: '86', mskDatum: '2008', zone: 'auto', junk: 'x' }, label: 'МСК-86' });
  assert.strictEqual(r.status, 200);
  const one = (await S.api('GET', `/api/sites/${id}`)).body, list = (await S.api('GET', '/api/sites')).body.find(s => s.id === id);
  assert.deepStrictEqual(JSON.parse(one.crs_json), { sys: 'msk', msk: '86', mskDatum: '2008', zone: 'auto' }, 'лишние поля не сохраняются');
  assert.strictEqual(list.crs_json, one.crs_json);
  // обычное сохранение карточки систему не сбрасывает
  await S.api('PUT', `/api/sites/${id}`, { name: 'КС2-КС3', status: 'active' });
  assert.ok((await S.api('GET', `/api/sites/${id}`)).body.crs_json);
  r = await S.api('PUT', `/api/sites/${id}/crs`, { crs: null });
  assert.strictEqual((await S.api('GET', `/api/sites/${id}`)).body.crs_json, null);
  assert.strictEqual((await S.api('PUT', '/api/sites/nope/crs', { crs: { sys: 'msk' } })).status, 404);
});
