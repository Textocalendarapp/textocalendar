// Separa los trazos del lienzo en renglones, para leer solo el que cambió.
const box = s => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of s.p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return {s, a, b, c, d, w: c - a, h: d - b, x: (a + c) / 2, y: (b + d) / 2}; };
const gapX = (p, q) => Math.max(0, Math.max(p.a, q.a) - Math.min(p.c, q.c)), gapY = (p, q) => Math.max(0, Math.max(p.b, q.b) - Math.min(p.d, q.d));
export function split(strokes) {
  const all = strokes.filter(s => !s.h && !s.x && s.p.length).map(box); if (!all.length) return [];
  const tall = all.map(o => o.h).filter(v => v > 5).sort((a, b) => a - b), mid = tall[tall.length * .55 | 0] || 30, main = all.filter(o => o.h >= mid * .45), small = all.filter(o => o.h < mid * .45);
  const up = main.map((_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  // Vecinos que comparten altura van en el mismo renglón: así aguanta renglones inclinados
  for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) { const p = main[i], q = main[j]; if (gapX(p, q) > mid * 2.2) continue; const over = Math.min(p.d, q.d) - Math.max(p.b, q.b), low = Math.min(p.h, q.h); if (over > low * .5 && Math.abs(p.y - q.y) < mid * .75) up[root(i)] = root(j); }
  const map = new Map(); main.forEach((o, i) => { const r = root(i); if (!map.has(r)) map.set(r, []); map.get(r).push(o); }); let rows = [...map.values()];
  const mean = l => l.reduce((n, o) => n + o.y, 0) / l.length, ends = l => [Math.min(...l.map(o => o.a)), Math.max(...l.map(o => o.c))];
  const near = (l, x) => { const n = [...l].sort((p, q) => Math.abs(p.x - x) - Math.abs(q.x - x)).slice(0, 4); return mean(n); };
  for (let again = true; again;) { again = false; for (let i = 0; i < rows.length && !again; i++) for (let j = 0; j < rows.length && !again; j++) { if (i === j) continue; const [a0, a1] = ends(rows[i]), [b0] = ends(rows[j]); if (b0 < a1 - mid * .5 || a0 > b0) continue; if (Math.abs(near(rows[i], a1) - near(rows[j], b0)) < mid * .55) { rows[i] = rows[i].concat(rows[j]); rows.splice(j, 1); again = true; } } }
  // Un pedazo suelto (la cola de una g, el palo de una P) va con el renglón que tiene pegado, no solo
  const wide = l => { const [a, b] = ends(l); return b - a; };
  for (let again = true; again && rows.length > 1;) { again = false; const order = rows.map((l, i) => i).sort((i, j) => wide(rows[i]) - wide(rows[j]));
    for (const i of order) { const l = rows[i]; const w = l.reduce((n, o) => n + o.w, 0); if (w > mid * 2.5 || l.length > 4) continue; let best = -1, m = mid * (w < mid * 2 ? .9 : .45); rows.forEach((r, j) => { if (j === i || wide(r) < wide(l) * 1.5 && r.length <= l.length) return; for (const q of r) for (const o of l) { const v = Math.hypot(gapX(o, q), gapY(o, q)) + Math.abs(o.y - q.y) * .1; if (v < m) { m = v; best = j; } } }); if (best < 0) continue; rows[best] = rows[best].concat(l); rows.splice(i, 1); again = true; break; } }
  for (const o of small) { let best = null, m = 1e9; for (const l of rows) for (const q of l) { if (q.h < mid * .45) continue; const v = gapX(o, q) * .6 + gapY(o, q) + Math.abs(o.y - q.y) * .15; if (v < m) { m = v; best = l; } } if (best && m < mid * 2) best.push(o); else rows.push([o]); }
  return rows.sort((a, b) => mean(a) - mean(b)).map(l => ({l: l.sort((p, q) => p.a - q.a), mid, wipe: strokes.filter(s => s.x)}));
}
export function level({l, mid}) { // inclinación del renglón
  const m = l.filter(o => o.h >= mid * .45), w = Math.max(...l.map(o => o.c)) - Math.min(...l.map(o => o.a)); if (m.length < 5 || w < mid * 5) return 0;
  const n = m.length, x = m.reduce((a, o) => a + o.x, 0) / n, y = m.reduce((a, o) => a + o.y, 0) / n; let p = 0, q = 0; for (const o of m) { p += (o.x - x) * (o.y - y); q += (o.x - x) ** 2; } return Math.max(-.35, Math.min(.35, Math.atan(p / (q || 1))));
}
export function thin(p, tol = .45) { // quita puntos que no cambian el trazo
  if (p.length < 3) return p; const keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
  while (st.length) { const [i, j] = st.pop(), [a, b] = p[i], dx = p[j][0] - a, dy = p[j][1] - b, L = Math.hypot(dx, dy); let m = tol, k = 0; for (let n = i + 1; n < j; n++) { const v = L ? Math.abs((p[n][0] - a) * dy - (p[n][1] - b) * dx) / L : Math.hypot(p[n][0] - a, p[n][1] - b); if (v > m) { m = v; k = n; } } if (k) { keep[k] = 1; st.push([i, k], [k, j]); } }
  return p.filter((_, i) => keep[i]);
}
