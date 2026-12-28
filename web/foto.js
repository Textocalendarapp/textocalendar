// Lee fotos y letra a mano dentro del propio aparato. Nada sale de aquí ni gasta tokens.
import {tidyLines} from './letra.mjs';
let worker = null, n = 0, step = null; const wait = new Map();
function ask(img, side) {
  if (!worker) { worker = new Worker(new URL('ocr/ojo.js', location.href.split(/[?#]/)[0])); worker.onmessage = ({data: m}) => { if (m.step) return step && step(m.step); const w = wait.get(m.id); wait.delete(m.id); if (w) m.bad ? w[1](new Error(m.bad)) : w[0](m.lines); };
    worker.onerror = e => { e.preventDefault(); for (const w of wait.values()) w[1](new Error('lector')); wait.clear(); worker.terminate(); worker = null; }; }
  const id = ++n; return new Promise((ok, no) => { wait.set(id, [ok, no]); worker.postMessage({id, img, side}, img ? [img.data.buffer] : []); }).catch(e => { throw new Error('No se pudo cargar el lector. Revisa tu conexión e intenta de nuevo.'); });
}
const pixels = c => { const d = c.getContext('2d', {willReadFrequently: true}).getImageData(0, 0, c.width, c.height); return {data: d.data, w: d.width, h: d.height}; };
async function open(file) {
  try { return await createImageBitmap(file); } catch (e) {
    const u = URL.createObjectURL(file); try { const i = new Image(); i.src = u; await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  }
}
export const warmUp = () => ask(null).catch(() => {});
export async function readInk(canvas, extra) { return tidyLines(await ask(pixels(canvas), 1088), {hand: true, extra}); }
export async function readPhoto(file, onStep, extra) {
  let img; try { img = await open(file); } catch (e) { throw new Error('No pude abrir esa imagen. Prueba con otra.'); }
  const w = img.width, h = img.height, k = Math.min(1, 2000 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  step = onStep; try { const l = await ask(pixels(c), 1280); return {text: tidyLines(l, {extra}).join('\n'), sure: Math.min(1, ...l.filter(x => x.text.length > 5).map(x => x.sure))}; } finally { step = null; }
}
