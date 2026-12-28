// Lee el texto de una foto dentro del propio aparato (Tesseract). La foto no sale de aquí ni gasta tokens.
let worker = null, step = null;
const base = () => new URL('ocr/', location.href.split(/[?#]/)[0]).href;
const script = src => new Promise((ok, no) => { if (window.Tesseract) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('red')); }; document.head.append(s); });

function start() {
  return worker ||= (async () => {
    const b = base(); await script(b + 'tesseract.min.js');
    return window.Tesseract.createWorker('spa', 1, {workerPath: b + 'worker.min.js', corePath: b.slice(0, -1), langPath: b.slice(0, -1), workerBlobURL: false, logger: m => { if (step) step(m.status === 'recognizing text' ? 40 + Math.round(m.progress * 60) : Math.round((m.progress || 0) * 35)); }, errorHandler: () => {}});
  })().catch(e => { worker = null; throw e; });
}
async function open(file) {
  try { return await createImageBitmap(file); } catch (e) {
    const u = URL.createObjectURL(file); try { const i = new Image(); i.src = u; await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  }
}
function canvas(img) {
  const w = img.width, h = img.height, k = Math.min(2200 / Math.max(w, h), Math.max(1, Math.min(2.5, 1400 / w))), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); return c;
}
// Empareja la luz: quita sombras y papel gris
function flat(c) {
  const o = document.createElement('canvas'), s = document.createElement('canvas'), w = o.width = c.width, h = o.height = c.height; s.width = Math.max(1, w >> 5); s.height = Math.max(1, h >> 5);
  const sg = s.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(c, 0, 0, s.width, s.height); const g = o.getContext('2d', {willReadFrequently: true}); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, w, h);
  const back = g.getImageData(0, 0, w, h), a = c.getContext('2d').getImageData(0, 0, w, h), d = a.data, e = back.data;
  for (let i = 0; i < d.length; i += 4) { const x = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, y = Math.max(40, e[i] * .3 + e[i + 1] * .59 + e[i + 2] * .11), v = Math.max(0, Math.min(255, (x / y - .45) * 480)); d[i] = d[i + 1] = d[i + 2] = v; }
  g.putImageData(a, 0, 0); return o;
}
const rows = data => (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)).filter(l => l.confidence >= 50 && /[\p{L}\d]{2}/u.test(l.text)).map(l => l.text.replace(/\s+$/, '').replace(/^[«»•*·°e¢+]\s+(?=\p{Lu})/u, '- '));

export async function readPhoto(file, onStep) {
  let img; try { img = await open(file); } catch (e) { throw new Error('No pude abrir esa imagen. Prueba con otra.'); }
  step = onStep; try {
    let w; try { w = await start(); } catch (e) { throw new Error('No se pudo cargar el lector. Revisa tu conexión e intenta de nuevo.'); }
    const c = canvas(img), read = async x => { const {data} = await w.recognize(x, {rotateAuto: true}, {text: true, blocks: true}); return {sure: data.confidence, rows: rows(data)}; };
    let r = await read(c); if (r.sure < 80) { const z = await read(flat(c)); if (z.sure > r.sure) r = z; }
    return {sure: r.sure, text: r.rows.join('\n')};
  } finally { step = null; }
}
