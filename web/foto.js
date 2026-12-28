// Lee fotos y letra a mano dentro del propio aparato. Nada sale de aquí ni gasta tokens.
import {tidyLines} from './letra.mjs';
import {split, level, thin} from './renglones.mjs';
export {thin};
let worker = null, n = 0, step = null, warm = false; const wait = new Map();
const stop = () => { for (const w of wait.values()) w[1](new Error('lector')); wait.clear(); if (worker) worker.terminate(); worker = null; warm = false; };
function ask(msg) {
  if (!worker) { worker = new Worker(new URL('ocr/ojo.js?v=2', location.href.split(/[?#]/)[0])); worker.onmessage = ({data: m}) => { if (m.step) return step && step(m.step); const w = wait.get(m.id); wait.delete(m.id); if (w) m.bad ? w[1](new Error(m.bad)) : (warm = true, w[0](m.lines)); };
    worker.onerror = e => { e.preventDefault(); stop(); }; }
  const id = ++n; let t; return new Promise((ok, no) => { wait.set(id, [ok, no]); t = setTimeout(stop, warm ? 20000 : 120000); worker.postMessage({id, ...msg}, (msg.rows || (msg.img ? [msg.img] : [])).map(i => i.data.buffer)); }).finally(() => clearTimeout(t)).catch(e => { throw new Error('No se pudo cargar el lector. Revisa tu conexión e intenta de nuevo.'); });
}
const pixels = c => { const d = c.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, c.width, c.height); return {data: d.data, w: d.width, h: d.height}; };
async function open(file) {
  try { return await createImageBitmap(file); } catch (e) {
    const u = URL.createObjectURL(file); try { const i = new Image(); i.src = u; await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  }
}
export const warmUp = () => ask({}).catch(() => {});
// Lienzo completo: más lento, para «Leer de nuevo»
export async function readPage(canvas, extra) { return tidyLines(await ask({img: pixels(canvas), side: 1088}), {hand: true, extra}); }
// Renglón por renglón. Lo ya leído se recuerda: solo se lee el renglón que cambió
const names = new WeakMap(), seen = new Map(); let last = 0; const name = s => { if (!names.has(s)) names.set(s, ++last); return names.get(s); };
function picture(r) {
  const a = -level(r), k = Math.cos(a), z = Math.sin(a), at = ([x, y]) => [x * k - y * z, x * z + y * k], L = r.l.map(o => o.s.p.map(at)), xs = L.flat().map(p => p[0]), ys = L.flat().map(p => p[1]), lim = (v, f) => v.reduce((m, x) => f(m, x));
  const x0 = lim(xs, Math.min), y0 = lim(ys, Math.min), h = Math.max(lim(ys, Math.max) - y0, r.mid * .9), m = h * .1, H = 96, q = H / (h + 2 * m), c = document.createElement('canvas'); c.height = H; c.width = Math.max(16, Math.min(4800, Math.ceil((lim(xs, Math.max) - x0 + 2 * m) * q)));
  const g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, H); g.setTransform(q, 0, 0, q, (m - x0) * q, (m - y0) * q); g.lineCap = g.lineJoin = 'round';
  const line = (p, w, color) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(...p[0]); if (p.length === 1) g.lineTo(p[0][0] + .1, p[0][1]); for (const v of p.slice(1)) g.lineTo(...v); g.stroke(); };
  L.forEach((p, i) => line(p, Math.max(1, Math.min(r.l[i].s.w || 3, r.mid * .085)), '#14233b')); for (const s of r.wipe) line(s.p.map(at), s.w, '#fff'); return pixels(c);
}
export async function readInk(strokes, extra) {
  const rows = split(strokes), key = r => r.l.map(o => name(o.s) + ':' + o.s.p.length).sort().join() + '|' + r.wipe.map(name).join(), keys = rows.map(key), todo = rows.map((r, i) => i).filter(i => !seen.has(keys[i]));
  if (todo.length) { const got = await ask({rows: todo.map(i => picture(rows[i]))}); if (seen.size > 400) seen.clear(); todo.forEach((i, j) => seen.set(keys[i], got[j])); }
  return tidyLines(keys.map(k => seen.get(k)).filter(Boolean), {hand: true, extra});
}
export async function readPhoto(file, onStep, extra) {
  let img; try { img = await open(file); } catch (e) { throw new Error('No pude abrir esa imagen. Prueba con otra.'); }
  const w = img.width, h = img.height, k = Math.min(1, 2000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  step = onStep; try { const l = await ask({img: pixels(c), side: 1280}); return {text: tidyLines(l, {extra}).join('\n'), sure: Math.min(1, ...l.filter(x => x.text.length > 5).map(x => x.sure))}; } finally { step = null; }
}
