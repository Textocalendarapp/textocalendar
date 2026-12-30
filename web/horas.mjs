// Inicio y fin de una tarea de proyecto. Van en la primera línea de las notas, así las reglas de Firestore no cambian; `d` sigue siendo el día de fin.
const HEAD = /^Inicio: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))? \| Fin: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))?(?:\n|$)/, two = n => String(n).padStart(2, '0');
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// El ícono elegido a mano también va en las notas, en su propio renglón
const ICON = /^Ícono: (\S{1,12})(?:\n|$)/;
// Quien ya hizo su parte: un renglón por persona, con su id, desde cuándo, cuándo preguntar («-» si nunca) y a quién espera
const WAIT = /^Espera: (\S{1,128}) (\d{4}-\d\d-\d\d) (\d{4}-\d\d-\d\d|-)(?: ([^\n]{0,40}))?(?:\n|$)/;
export function unpack(it) {
  const r = hours(it), m = ICON.exec(r.n); let n = m ? r.n.slice(m[0].length) : r.n, es, w;
  while ((w = WAIT.exec(n))) { es = {...es, [w[1]]: {q: w[4] || '', d: w[2], r: w[3] === '-' ? '' : w[3]}}; n = n.slice(w[0].length); }
  return {x: r.x, n, ic: m ? m[1] : '', es};
}
function hours(it) {
  const n = it.n || '', d = it.d || '', m = HEAD.exec(n); if (m) { const same = (m[3] || '') === d; return {x: same ? {sd: m[1] || '', st: m[2] || '', ed: d, et: m[4] || '', alarm: ''} : {sd: d, st: '', ed: d, et: '', alarm: ''}, n: n.slice(m[0].length)}; }
  const x = {sd: d, st: '', ed: d, et: '', alarm: ''}; if (!d) return {x, n}; // notas anteriores: «Inicio: …», «Hora: …», «Duración: …»
  let rest = n, q = /^Inicio: \S+ (\d{1,2}) (\p{L}{3})\p{L}*\.?(?: (?:de )?(\d{4}))?\n(?=Hora: )/u.exec(rest); if (q && MON.includes(q[2])) { const y = q[3] || d.slice(0, 4), k = s => `${s}-${two(MON.indexOf(q[2]) + 1)}-${two(q[1])}`; x.sd = k(y) <= d ? k(y) : k(y - 1); rest = rest.slice(q[0].length); }
  q = /^Hora: (\d\d):(\d\d)(?: – (\d\d:\d\d))?(?:\nDuración: (?:(\d+) h)?(?: ?(\d+) min)?)?(?:\n|$)/.exec(rest); if (!q) return {x: {...x, sd: d}, n};
  x.st = q[1] + ':' + q[2]; const len = +(q[4] || 0) * 60 + +(q[5] || 0), end = +q[1] * 60 + +q[2] + len; if (q[3]) x.et = q[3]; else if (len && end < 1440) x.et = two(end / 60 | 0) + ':' + two(end % 60); return {x, n: rest.slice(q[0].length)};
}
export function pack(x, n, ic, es) { const top = [...(ic ? ['Ícono: ' + ic] : []), ...Object.entries(es || {}).slice(0, 20).map(([u, e]) => 'Espera: ' + u + ' ' + e.d + ' ' + (e.r || '-') + (e.q ? ' ' + e.q.replace(/\s+/g, ' ').trim().slice(0, 40) : ''))].join('\n'); if (top) n = top + (n ? '\n' + n.slice(0, Math.max(0, 2935 - top.length)) : ''); const d = x.ed || x.sd || '', s = x.sd || d; if (!d || !x.st && !x.et && s === d) return {d, n: n.slice(0, 3000)}; const h = `Inicio: ${s}${x.st ? ' ' + x.st : ''} | Fin: ${d}${x.et ? ' ' + x.et : ''}`; return {d, n: h + (n ? '\n' + n.slice(0, 2940) : '')}; }
export const covers = (x, k) => !!x.ed && (x.sd || x.ed) <= k && x.ed >= k;
export const label = (x, short) => x.sd && x.sd !== x.ed ? short(x.sd) + (x.st ? ' ' + x.st : '') + ' → ' + short(x.ed) + (x.et ? ' ' + x.et : '') : x.st ? x.st + (x.et ? ' – ' + x.et : '') : x.et ? 'hasta las ' + x.et : '';
