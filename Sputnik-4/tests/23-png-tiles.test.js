// Тайлы подложки PNG с прозрачностью (Росреестр — RGBA, серый+альфа, палитра) → RGB:
// прозрачное — белым, полупрозрачное — смешано с белым, фильтры строк PNG учтены
const test = require('node:test'), assert = require('node:assert');
const zlib = require('zlib');
const { _pngToPpm } = require('../dem-processor');

function png(w, h, ct, rows) {   // rows: Buffer на строку (без байта фильтра); фильтр Sub для проверки bpp
  const crc = b => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = ct;
  const bpp = ct === 6 ? 4 : ct === 4 ? 2 : 1;
  const raw = Buffer.concat(rows.map(r => { const f = Buffer.alloc(r.length + 1); f[0] = 1; for (let i = 0; i < r.length; i++) f[i + 1] = (r[i] - (i >= bpp ? r[i - bpp] : 0)) & 255; return f; }));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const px = (ppm, w, x, y) => { const off = ppm.indexOf('255\n') + 4, o = off + (y * w + x) * 3; return [ppm[o], ppm[o + 1], ppm[o + 2]]; };

test('RGBA: прозрачное — белое, непрозрачное — свой цвет, полупрозрачное — смесь с белым', () => {
  const row = Buffer.from([200, 10, 20, 255, 0, 0, 0, 0, 100, 100, 100, 128]);   // красный, прозрачный, серый 50 %
  const p = _pngToPpm(png(3, 2, 6, [row, row]));
  assert.ok(p, 'разобран');
  assert.deepStrictEqual(px(p, 3, 0, 1), [200, 10, 20]);
  assert.deepStrictEqual(px(p, 3, 1, 1), [255, 255, 255]);
  const m = px(p, 3, 2, 0); assert.ok(m[0] > 170 && m[0] < 185, String(m));
});
test('серый + альфа: прозрачное — белое', () => {
  const p = _pngToPpm(png(2, 1, 4, [Buffer.from([50, 255, 50, 0])]));
  assert.deepStrictEqual(px(p, 2, 0, 0), [50, 50, 50]);
  assert.deepStrictEqual(px(p, 2, 1, 0), [255, 255, 255]);
});
test('обычный RGB без прозрачности — не трогаем (null)', () => {
  assert.strictEqual(_pngToPpm(png(1, 1, 2, [Buffer.from([1, 2, 3])])), null);
});
