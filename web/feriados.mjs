// Genera web/feriados.json. Uso: npm i --no-save date-holidays && node web/feriados.mjs
// Datos: https://github.com/commenthol/date-holidays (CC BY-SA 3.0). Solo feriados nacionales, 2026 a 2035.
import {createRequire} from 'node:module'; import {writeFileSync} from 'node:fs';
const H = createRequire(process.env.DESDE || import.meta.url)('date-holidays');
const P = {CO: 'Colombia', MX: 'México', AR: 'Argentina', CL: 'Chile', PE: 'Perú', EC: 'Ecuador', VE: 'Venezuela', BO: 'Bolivia', PY: 'Paraguay', UY: 'Uruguay', PA: 'Panamá', CR: 'Costa Rica', GT: 'Guatemala', HN: 'Honduras', SV: 'El Salvador', NI: 'Nicaragua', DO: 'República Dominicana', CU: 'Cuba', PR: 'Puerto Rico', ES: 'España', US: 'Estados Unidos', BR: 'Brasil', PT: 'Portugal', FR: 'Francia', DE: 'Alemania', IT: 'Italia', GB: 'Inglaterra'};
const N = {'Sabado Santo': 'Sábado Santo', 'La virgen de Chiquinquirá': 'Virgen de Chiquinquirá', 'La inmaculada concepción': 'Inmaculada Concepción', 'Natalicio de Martin Luther King, Jr.': 'Día de Martin Luther King', 'Recordación de los Muertos de la Guerra': 'Día de los Caídos', 'Dia de los héroes': 'Día de los Héroes', 'Early May bank holiday': 'Festivo de mayo', 'Spring bank holiday': 'Festivo de primavera', 'Summer bank holiday': 'Festivo de verano', 'Dia de Tiradentes': 'Tiradentes', 'Nossa Senhora Aparecida': 'Nuestra Señora Aparecida', 'Proclamação da República': 'Proclamación de la República', 'Dia da Consciência Negra': 'Día de la Conciencia Negra', 'Dia da Liberdade': 'Día de la Libertad', 'Dia de Portugal': 'Día de Portugal', 'Implantação da República': 'Implantación de la República', 'Restauração da Independência': 'Restauración de la Independencia', 'Fête de la Victoire 1945': 'Victoria de 1945', 'Fête Nationale de la France': 'Fiesta Nacional de Francia', 'Armistice 1918': 'Armisticio de 1918', 'Liberazione dal nazifascismo (1945)': 'Día de la Liberación', 'Festa della Repubblica': 'Fiesta de la República', "Festa nazionale di San Francesco d'Assisi": 'San Francisco de Asís'};
const o = {}, z = d => d.slice(2).replace(/-/g, '');
for (const c in P) {
  const m = new Map(), h = c === 'GB' ? new H('GB', 'ENG') : new H(c), put = (n, d) => { n = n.replace(/\(día sustituto\)/, '(se traslada)').trim(); const s = n.replace(' (se traslada)', ''); n = (N[s] || s) + (n === s ? '' : ' (se traslada)'); if (!m.has(n)) m.set(n, new Set()); m.get(n).add(z(d)); };
  for (let y = 2026; y <= 2035; y++) for (const x of h.getHolidays(y, 'es')) {
    if (x.type !== 'public' || x.name === 'Pascua' && ['CO', 'CL', 'VE'].includes(c)) continue; const d = x.date.slice(0, 10), a = Date.parse(d + 'T12:00Z'), n = Math.min(8, Math.max(1, Math.round((x.end - x.start) / 864e5)));
    for (let i = 0; i < n; i++) put(x.name, new Date(a + i * 864e5).toISOString().slice(0, 10)); if (c === 'CL' && x.name === 'Viernes Santo') put('Sábado Santo', new Date(a + 864e5).toISOString().slice(0, 10));
  }
  o[c] = [P[c], [...m].map(([n, d]) => [n, [...d].sort().join(' ')])];
}
writeFileSync(new URL('feriados.json', import.meta.url), JSON.stringify(o));
