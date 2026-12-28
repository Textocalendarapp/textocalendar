// Lee letra impresa y a mano en el propio aparato: primero busca los renglones y luego lee cada uno (PaddleOCR PP-OCRv6 + ONNX Runtime).
const lerp = (img, x, y, k) => {
  const {data: d, w, h} = img; x = Math.max(0, Math.min(w - 1.001, x)); y = Math.max(0, Math.min(h - 1.001, y));
  const a = x | 0, b = y | 0, u = x - a, v = y - b, i = (b * w + a) * 4 + k, j = i + w * 4;
  return (d[i] * (1 - u) + d[i + 4] * u) * (1 - v) + (d[j] * (1 - u) + d[j + 4] * u) * v;
};
export function shrink(img, w, h) { // promedio por zonas: no pierde trazos finos
  if (w >= img.w && h >= img.h) { const o = new Uint8ClampedArray(w * h * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { for (let k = 0; k < 3; k++) o[i + k] = lerp(img, (x + .5) * img.w / w - .5, (y + .5) * img.h / h - .5, k); o[i + 3] = 255; } return {data: o, w, h}; }
  const sx = img.w / w, sy = img.h / h, o = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(img.h, Math.ceil((y + 1) * sy)));
    for (let x = 0; x < w; x++) { const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(img.w, Math.ceil((x + 1) * sx))); let r = 0, g = 0, b = 0, n = 0;
      for (let q = y0; q < y1; q++) for (let p = x0, i = (q * img.w + x0) * 4; p < x1; p++, i += 4) { r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++; }
      const i = (y * w + x) * 4; o[i] = r / n; o[i + 1] = g / n; o[i + 2] = b / n; o[i + 3] = 255; } }
  return {data: o, w, h};
}
const tensor = (ort, img, W = img.w) => { const {data: d, w, h} = img, o = new Float32Array(3 * W * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; for (let k = 0; k < 3; k++) o[k * W * h + y * W + x] = d[i + 2 - k] / 127.5 - 1; } return new ort.Tensor('float32', o, [1, 3, h, W]); };

function boxes(p, w, h) { // manchas de texto → rectángulos inclinados
  const seen = new Uint8Array(w * h), out = [], st = [];
  for (let s = 0; s < w * h; s++) { if (seen[s] || p[s] < .3) continue; st.push(s); seen[s] = 1; const xs = [], ys = []; let sum = 0;
    while (st.length) { const i = st.pop(), x = i % w, y = i / w | 0; xs.push(x); ys.push(y); sum += p[i];
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) { const j = b * w + a; if (!seen[j] && p[j] >= .3) { seen[j] = 1; st.push(j); } } }
    const n = xs.length; if (n < 24 || sum / n < .5) continue;
    let best = null; for (let g = -30; g <= 30; g += 1) { const c = Math.cos(g * Math.PI / 180), z = Math.sin(g * Math.PI / 180); let a = 1e9, b = -1e9, e = 1e9, f = -1e9; const step = n > 4000 ? 3 : 1;
      for (let i = 0; i < n; i += step) { const u = xs[i] * c + ys[i] * z, v = ys[i] * c - xs[i] * z; if (u < a) a = u; if (u > b) b = u; if (v < e) e = v; if (v > f) f = v; }
      const area = (b - a + 1) * (f - e + 1) * (1 + Math.abs(g) * .002); if (!best || area < best.area) best = {area, c, z, a, b: b + 1, e, f: f + 1}; }
    const W = best.b - best.a, H = best.f - best.e, d = W * H * 1.7 / (2 * (W + H)); if (H < 4) continue;
    const m = (best.a + best.b) / 2, q = (best.e + best.f) / 2; out.push({cx: m * best.c - q * best.z, cy: m * best.z + q * best.c, W: W + 2 * d, H: H + 2 * d, c: best.c, z: best.z}); }
  return out;
}
function cut(img, b, H = 48) { // recorta un renglón y lo endereza
  const W = Math.max(8, Math.min(2400, Math.round(H * b.W / b.H))), o = new Uint8ClampedArray(W * H * 4), n = Math.max(1, Math.min(4, Math.ceil(b.H / H)));
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { let r = 0, g = 0, l = 0;
    for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) { const u = ((x + (p + .5) / n) / W - .5) * b.W, v = ((y + (q + .5) / n) / H - .5) * b.H, X = b.cx + u * b.c - v * b.z, Y = b.cy + u * b.z + v * b.c; r += lerp(img, X, Y, 0); g += lerp(img, X, Y, 1); l += lerp(img, X, Y, 2); }
    o[i] = r / n / n; o[i + 1] = g / n / n; o[i + 2] = l / n / n; o[i + 3] = 255; }
  return {data: o, w: W, h: H};
}
function decode(t, letters) { // lo más probable en cada paso
  const [, T, C] = t.dims, d = t.data; let s = '', last = 0; const p = [];
  for (let i = 0; i < T; i++) { let k = 0, m = -1; for (let j = 0; j < C; j++) { const v = d[i * C + j]; if (v > m) { m = v; k = j; } } if (k && k !== last) { s += letters[k - 1] ?? ' '; p.push(m); } else if (k) p[p.length - 1] = Math.max(p[p.length - 1], m); last = k; }
  return {text: s, p, sure: p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0};
}
function join(l) { // junta los pedazos de un mismo renglón
  l = l.map(b => ({...b, all: [b]})).sort((a, b) => a.cx - b.cx); for (let again = true; again;) { again = false;
    for (let i = 0; i < l.length && !again; i++) for (let j = 0; j < l.length && !again; j++) { const a = l[i], b = l[j]; if (i === j || a.cx > b.cx) continue; const dx = b.cx - a.cx, dy = b.cy - a.cy, along = dx * a.c + dy * a.z, off = Math.abs(dy * a.c - dx * a.z), H = Math.max(a.H, b.H), low = Math.min(a.H, b.H);
      if (along - (a.W + b.W) / 2 > H * 1.5 || off > H * .5 || low < H * .35 || along < Math.max(a.W, b.W) * .3) continue;
      const w = a.W >= b.W ? a : b, all = [...a.all, ...b.all]; let e = 1e9, f = -1e9, g = 1e9, h = -1e9; for (const q of all) for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const X = q.cx + x * q.W / 2 * q.c - y * q.H / 2 * q.z, Y = q.cy + x * q.W / 2 * q.z + y * q.H / 2 * q.c, u = X * w.c + Y * w.z, v = Y * w.c - X * w.z; e = Math.min(e, u); f = Math.max(f, u); g = Math.min(g, v); h = Math.max(h, v); }
      const m = (e + f) / 2, q = (g + h) / 2; l = l.filter(x => x !== a && x !== b); l.push({cx: m * w.c - q * w.z, cy: m * w.z + q * w.c, W: f - e, H: h - g, c: w.c, z: w.z, all}); again = true; } }
  return l;
}
export async function readRows({ort, rec, letters}, imgs) { // cada imagen ya es un renglón de 96 px de alto
  const out = []; for (const m of imgs) { const c = shrink(m, Math.max(8, Math.min(2400, Math.round(m.w * 48 / m.h))), 48), o = await rec.run({[rec.inputNames[0]]: tensor(ort, c, Math.max(320, Math.ceil(c.w / 80) * 80))}); out.push(decode(o[rec.outputNames[0]], letters)); } return out;
}
export async function readImage({ort, det, rec, letters}, img, side = 1280) {
  const k = Math.min(side / Math.max(img.w, img.h), Math.max(1, 736 / Math.min(img.w, img.h))), w = Math.max(32, Math.round(img.w * k / 32) * 32), h = Math.max(32, Math.round(img.h * k / 32) * 32);
  const out = await det.run({[det.inputNames[0]]: tensor(ort, shrink(img, w, h))}), map = out[det.outputNames[0]].data, sx = img.w / w, sy = img.h / h, r = [];
  let l = join(boxes(map, w, h).map(b => ({...b, cx: b.cx * sx, cy: b.cy * sy, W: b.W * sx, H: b.H * sy}))); if (l.some(b => b.W > b.H * 3)) l = l.filter(b => b.W > b.H * 1.4); l = l.slice(0, 150);
  for (const q of l) {    const c = cut(img, q), o = await rec.run({[rec.inputNames[0]]: tensor(ort, c, Math.max(320, c.w))}), t = decode(o[rec.outputNames[0]], letters); if (t.text.trim()) r.push({...t, x: q.cx - q.W / 2, r: q.cx + q.W / 2, y: q.cy, h: q.H}); }
  return r.sort((a, b) => a.y - b.y);
}
