// ═══════════════════════════════════════════════════════════
// surface.js — своя поверхность для расчёта зон затопления (вместо ArcticDEM).
// DXF: треугольники 3DFACE, полилинии с отметками (горизонтали: LWPOLYLINE с высотой 38, 2D POLYLINE
// с отметкой 30, 3D POLYLINE, сеть граней — вершины), LINE с Z, POINT с Z; текст «X Y Z» (CSV/TXT/XYZ).
// Объекты без отметок (всё по нулям — рамки, подписи) не берутся. Точки → WGS-84 (обратное
// преобразование из СК файла) → surface_build.py → растр (поверхность по треугольникам).
// Поверхности хранятся рядом с базой (папка surfaces/<id>: surface.tif + meta.json) 30 дней или до удаления;
// список — в окне «Зона затопления» (GET /api/dem/surfaces).
// ═══════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DB_PATH = process.env.PGK_DB || path.join(__dirname, 'survey.db');
const DIR = process.env.PGK_SURFACE_DIR || path.join(path.dirname(DB_PATH), 'surfaces');
const TTL = 30 * 24 * 3600 * 1000;   // не открывали 30 дней — удаляется
const STORE = new Map();
let _loaded = false;
// при первом обращении — поднять сохранённые поверхности с диска
function load() {
  if (_loaded) return; _loaded = true;
  try { for (const id of fs.readdirSync(DIR)) {
    const dir = path.join(DIR, id), mf = path.join(dir, 'meta.json'), tif = path.join(dir, 'surface.tif');
    try { const meta = JSON.parse(fs.readFileSync(mf, 'utf8')); if (fs.existsSync(tif)) STORE.set(id, { id, dir, tif, meta, t: fs.statSync(mf).mtimeMs }); } catch (e) {}
  } } catch (e) {}
}
function _touch(s) { s.t = Date.now(); try { const mf = path.join(s.dir, 'meta.json'), d = new Date(); fs.utimesSync(mf, d, d); } catch (e) {} }
function sweep() {
  load(); const now = Date.now();
  for (const [id, s] of STORE) if (now - s.t > TTL) { try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch (e) {} STORE.delete(id); }
}
function getSurface(id) { sweep(); const s = STORE.get(String(id || '')); if (s && fs.existsSync(s.tif)) { _touch(s); return s; } return null; }
function listSurfaces() { sweep(); return [...STORE.values()].sort((a, b) => String(b.meta.at || '').localeCompare(String(a.meta.at || ''))).map(s => s.meta); }
function deleteSurface(id) { sweep(); const s = STORE.get(String(id || '')); if (!s) return false; try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch (e) {} STORE.delete(s.id); return true; }

// ── DXF → точки и треугольники (в координатах файла) ──
function parseSurfaceDXF(text, onlyLayers) {
  const L = String(text).replace(/\r\n?/g, '\n').split('\n');
  const only = Array.isArray(onlyLayers) && onlyLayers.length ? new Set(onlyLayers.map(String)) : null;
  const pts = [], tris = [], st = { faces: 0, lines: 0, points: 0, flat: 0, layers: {} };
  let i = 0, inEnt = false;
  const next = () => { const c = parseInt(L[i], 10), v = (L[i + 1] || '').trim(); i += 2; return [c, v]; };
  const readEnt = () => { const codes = []; while (i + 1 < L.length && parseInt(L[i], 10) !== 0) codes.push(next()); return codes; };
  const num = (codes, c, d = 0) => { const p = codes.find(q => q[0] === c); const v = p ? parseFloat(p[1]) : NaN; return Number.isFinite(v) ? v : d; };
  const lay = codes => (codes.find(q => q[0] === 8) || [0, '0'])[1];
  const take = (codes, list) => { if (only && !only.has(lay(codes))) return false; const zs = list.map(p => p[2]); if (zs.every(z => !z)) { st.flat++; return false; } st.layers[lay(codes)] = (st.layers[lay(codes)] || 0) + 1; return true; };
  const STEP = 10;   // м: горизонтали сгущаются — треугольники не тянутся вдоль длинных отрезков
  const addLine = list => { for (let k = 0; k < list.length; k++) { const a = list[k]; pts.push(a); const b = list[k + 1]; if (!b) break; const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(d / STEP); for (let s = 1; s < n; s++) { const t = s / n; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); } } };
  while (i + 1 < L.length) {
    const [c, v] = next();
    if (c !== 0) continue;
    if (v === 'SECTION') { const [c2, v2] = next(); inEnt = c2 === 2 && v2 === 'ENTITIES'; continue; }
    if (v === 'ENDSEC') { inEnt = false; continue; }
    if (!inEnt) continue;
    if (v === '3DFACE') {
      const codes = readEnt();
      const q = [0, 1, 2, 3].map(k => [num(codes, 10 + k), num(codes, 20 + k), num(codes, 30 + k)]);
      if (!take(codes, q)) continue;
      const uq = q.filter((p, k) => !q.slice(0, k).some(o => o[0] === p[0] && o[1] === p[1]));
      if (uq.length < 3) continue;
      pts.push(...uq); tris.push(uq.slice(0, 3)); if (uq.length === 4) tris.push([uq[0], uq[2], uq[3]]);
      st.faces++;
    } else if (v === 'POINT') {
      const codes = readEnt(), p = [num(codes, 10), num(codes, 20), num(codes, 30)];
      if (take(codes, [p])) { pts.push(p); st.points++; }
    } else if (v === 'LINE') {
      const codes = readEnt(), a = [num(codes, 10), num(codes, 20), num(codes, 30)], b = [num(codes, 11), num(codes, 21), num(codes, 31)];
      if (take(codes, [a, b])) { addLine([a, b]); st.lines++; }
    } else if (v === 'LWPOLYLINE') {
      const codes = readEnt(), z = num(codes, 38), xs = codes.filter(q => q[0] === 10).map(q => +q[1]), ys = codes.filter(q => q[0] === 20).map(q => +q[1]);
      const list = xs.map((x, k) => [x, ys[k], z]).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
      if (num(codes, 70) & 1 && list.length > 2) list.push(list[0]);
      if (list.length >= 2 && take(codes, list)) { addLine(list); st.lines++; }
    } else if (v === 'POLYLINE') {
      const codes = readEnt(), fl = num(codes, 70), is3d = (fl & 8) || (fl & 16) || (fl & 64), z0 = num(codes, 30);
      const list = [];
      while (i + 1 < L.length) {
        const [c2, v2] = [parseInt(L[i], 10), (L[i + 1] || '').trim()];
        if (c2 !== 0) { i += 2; continue; }
        if (v2 === 'VERTEX') { i += 2; const vc = readEnt(), vf = num(vc, 70);
          if ((vf & 128) && !(vf & 64)) continue;   // запись грани сети (номера вершин), не точка
          list.push([num(vc, 10), num(vc, 20), is3d ? num(vc, 30) : z0]); continue; }
        if (v2 === 'SEQEND') { i += 2; readEnt(); }
        break;
      }
      if (fl & 1 && list.length > 2) list.push(list[0]);
      if (!list.length || !take(codes, list)) continue;
      if (fl & 64) pts.push(...list); else addLine(list);   // сеть граней — только вершины
      st.lines++;
    }
  }
  return { pts, tris, st };
}
// ── текст: «X Y Z» (или «имя X Y Z …»): разделитель — пробел, таб, ; или , (дробная — точка или запятая) ──
function parseXYZ(text, swap) {
  const pts = [];
  String(text).split(/\r?\n/).forEach(line => {
    const t = line.trim(); if (!t || /^[#/]/.test(t)) return;
    // разделитель: ; или таб или пробелы — тогда запятая десятичная; иначе — запятая
    const parts = (/[;\t]/.test(t) ? t.split(/[;\t]+/) : t.trim().split(/\s+/).length >= 3 ? t.trim().split(/\s+/) : t.split(',')).map(s => s.trim()).filter(Boolean);
    const nums = parts.map(s => parseFloat(s.replace(',', '.'))).map((x, k) => (/^-?\d+([.,]\d+)?(e[-+]?\d+)?$/i.test(parts[k]) ? x : NaN));
    let f = nums.map((x, k) => [x, k]).filter(q => Number.isFinite(q[0]));
    if (f.length >= 4 && f[0][1] === 0 && Number.isInteger(f[0][0]) && Math.abs(f[0][0]) < 1e5 && (Math.abs(f[1][0]) > 1000 || Math.abs(f[2][0]) > 1000)) f = f.slice(1);   // номер точки впереди
    if (f.length < 3) return;
    let [x, y, z] = f.slice(0, 3).map(q => q[0]);
    if (swap) [x, y] = [y, x];
    pts.push([x, y, z]);
  });
  return { pts, tris: [], st: { points: pts.length } };
}

// ── точки (СК файла) → WGS-84 → surface_build.py → сохранить ──
async function buildSurface({ pts, tris, st }, inv, name, runPyJson, who) {
  if (pts.length < 3) throw Object.assign(new Error(st && st.flat ? `В файле нет объектов с отметками (все ${st.flat} — на нуле: рамки, подписи)` : 'В файле нет точек с отметками'), { status: 422 });
  if (pts.length > 4e6) throw Object.assign(new Error('Слишком много точек (больше 4 млн) — выгрузите часть поверхности'), { status: 413 });
  sweep();
  const id = crypto.randomBytes(8).toString('hex'), dir = path.join(DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const conv = p => { const q = inv(p[0], p[1]); return [q[0], q[1], p[2]]; };
    const ok = q => Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90 && Number.isFinite(q[2]);
    const rows = []; for (const p of pts) { const q = conv(p); if (ok(q)) rows.push(`${q[0].toFixed(8)},${q[1].toFixed(8)},${q[2]}`); }
    if (rows.length < 3) throw Object.assign(new Error('Координаты не пересчитались — проверьте систему координат файла'), { status: 422 });
    const csv = path.join(dir, 'pts.csv'); fs.writeFileSync(csv, rows.join('\n'));
    let trisFile = null;
    if (tris.length) { trisFile = path.join(dir, 'tris.json'); fs.writeFileSync(trisFile, JSON.stringify(tris.map(t => t.map(conv).map(q => [q[0], q[1]])).filter(t => t.every(ok)))); }
    const tif = path.join(dir, 'surface.tif');
    const meta = await runPyJson('surface_build.py', { points_csv: csv, tris_json: trisFile, out_tif: tif }, 900000);
    try { fs.unlinkSync(csv); } catch (e) {}
    Object.assign(meta, { id, name: String(name || 'поверхность').slice(0, 200), kind: tris.length ? 'tin' : st && st.lines ? 'contours' : 'points', src: st,
      who: String(who || '').slice(0, 120), at: new Date().toISOString(), size: fs.statSync(tif).size });
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
    STORE.set(id, { id, dir, tif, meta, t: Date.now() });
    return meta;
  } catch (e) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (x) {} throw e; }
}
module.exports = { parseSurfaceDXF, parseXYZ, buildSurface, getSurface, listSurfaces, deleteSurface, DIR };
