// Inicio y fin de una tarea de proyecto. Van en la primera línea de las notas, así las reglas de Firestore no cambian; `d` sigue siendo el día de fin.
const HEAD = /^Inicio: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))? \| Fin: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))?(?:\n|$)/, two = n => String(n).padStart(2, '0');
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// El ícono elegido a mano también va en las notas, en su propio renglón
const ICON = /^Ícono: (\S{1,12})(?:\n|$)/;
export function unpack(it) { const r = hours(it), m = ICON.exec(r.n); return m ? {x: r.x, n: r.n.slice(m[0].length), ic: m[1]} : {...r, ic: ''}; }
function hours(it) {
  const n = it.n || '', d = it.d || '', m = HEAD.exec(n); if (m) { const same = (m[3] || '') === d; return {x: same ? {sd: m[1] || '', st: m[2] || '', ed: d, et: m[4] || '', alarm: ''} : {sd: d, st: '', ed: d, et: '', alarm: ''}, n: n.slice(m[0].length)}; }
  const x = {sd: d, st: '', ed: d, et: '', alarm: ''}; if (!d) return {x, n}; // notas anteriores: «Inicio: …», «Hora: …», «Duración: …»
  let rest = n, q = /^Inicio: \S+ (\d{1,2}) (\p{L}{3})\p{L}*\.?(?: (?:de )?(\d{4}))?\n(?=Hora: )/u.exec(rest); if (q && MON.includes(q[2])) { const y = q[3] || d.slice(0, 4), k = s => `${s}-${two(MON.indexOf(q[2]) + 1)}-${two(q[1])}`; x.sd = k(y) <= d ? k(y) : k(y - 1); rest = rest.slice(q[0].length); }
  q = /^Hora: (\d\d):(\d\d)(?: – (\d\d:\d\d))?(?:\nDuración: (?:(\d+) h)?(?: ?(\d+) min)?)?(?:\n|$)/.exec(rest); if (!q) return {x: {...x, sd: d}, n};
  x.st = q[1] + ':' + q[2]; const len = +(q[4] || 0) * 60 + +(q[5] || 0), end = +q[1] * 60 + +q[2] + len; if (q[3]) x.et = q[3]; else if (len && end < 1440) x.et = two(end / 60 | 0) + ':' + two(end % 60); return {x, n: rest.slice(q[0].length)};
}
export function pack(x, n, ic) { if (ic) n = 'Ícono: ' + ic + (n ? '\n' + n.slice(0, 2900) : ''); const d = x.ed || x.sd || '', s = x.sd || d; if (!d || !x.st && !x.et && s === d) return {d, n: n.slice(0, 3000)}; const h = `Inicio: ${s}${x.st ? ' ' + x.st : ''} | Fin: ${d}${x.et ? ' ' + x.et : ''}`; return {d, n: h + (n ? '\n' + n.slice(0, 2940) : '')}; }
export const covers = (x, k) => !!x.ed && (x.sd || x.ed) <= k && x.ed >= k;
export const label = (x, short) => x.sd && x.sd !== x.ed ? short(x.sd) + (x.st ? ' ' + x.st : '') + ' → ' + short(x.ed) + (x.et ? ' ' + x.et : '') : x.st ? x.st + (x.et ? ' – ' + x.et : '') : x.et ? 'hasta las ' + x.et : '';
