// Arregla lo que la lectura de letra a mano suele confundir: barras que parecen unos, acentos y alguna letra suelta.
const WORDS = 'psicóloga psicólogo psiquiatra dentista odontóloga odontólogo médico médica doctora doctor pediatra ginecóloga oftalmólogo dermatóloga dermatólogo fisioterapia terapia terapeuta nutricionista veterinaria veterinario laboratorio examen exámenes sangre vacuna medicina medicamentos hospital clínica farmacia urgencias control cita citas consulta reunión reuniones comité asamblea junta entrevista llamada llamar llamadas escribir enviar entregar entrega revisar preparar presentar presentación informe reporte propuesta proyecto proyectos documento documentos contrato factura facturas cotización presupuesto correo mensaje confirmar cancelar reservar reserva agendar organizar comprar pagar cobrar arriendo renta alquiler recibo recibos servicios internet teléfono celular tarjeta banco crédito impuestos matrícula colegio escuela universidad clase clases taller curso estudiar tarea tareas profesor profesora padres familia mamá papá hermana hermano abuela abuelo cumpleaños regalo fiesta almuerzo desayuno comida mercado supermercado leche huevos verduras frutas limpiar lavar cocina jardín plantas perro perrita peluquería gimnasio ejercicio yoga caminar correr viaje vuelo hotel maleta pasaporte visa aeropuerto oficina trabajo equipo cliente clientes proveedor auditorio lugar dirección notas importante urgente mañana tarde noche mediodía medianoche lunes martes miércoles jueves viernes sábado domingo enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre semana semanas horas minutos todos cada antes después desde hasta sobre para sección fecha duración inicio responsable recoger llevar traer buscar renovar arreglar reparar carro seguro gasolina'.split(' ');
const flat = s => s.normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC').toLowerCase();
function far(a, b, max) { if (Math.abs(a.length - b.length) > max) return max + 1; let p = Array.from({length: b.length + 1}, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; }
const like = (w, m) => /^\p{Lu}/u.test(m) ? w[0].toUpperCase() + w.slice(1) : w;
const day = (d, m) => +d > 0 && +d < 32 && +m > 0 && +m < 13;

export function dates(s, hand) {
  s = s.replace(/(^|\s)(\d\d)[1/](\d\d)[1/](20\d\d)(?=[01]\d:?[0-5]\d(?!\d))/g, (z, a, d, m, y) => day(d, m) ? `${a}${d}/${m}/${y} ` : z).replace(/(^|\s)(0?[1-9]|1[0-2])([0-5]\d)(?=\s?[ap]\.?\s?m)/gi, '$1$2:$3').replace(/(^|\s)(\d{1,2})\s?[1lI|/\\]\s?(\d{1,2})\s?[1lI|/\\]\s?(20\d\d)(?!\d)/g, (z, a, d, m, y) => day(d, m) ? `${a}${d}/${m}/${y}` : z);
  if (hand) s = s.replace(/(^|\s)([0-2]?\d)\s?['’´`"*]\s?([0-5]\d)(?=\s|$|[ap])/gi, '$1$2:$3');
  if (hand) s = s.replace(/(^|\s)(\d\d)[1lI|\\](\d\d)(?![\d/:.,])/g, (z, a, d, m) => day(d, m) ? `${a}${d}/${m}` : z);
  // Con una hora ya escrita, dos números sueltos que forman día y mes son la fecha (la barra se leyó como guion, punto, espacio o nada)
  if (hand && !/\d\/\d{1,2}(?!\w)/.test(s) && /\d\s?[:.]\s?[0-5oO][\doO]|\d\s?[ap]\.?\s?m/i.test(s)) { let done = false; const num = x => x.replace(/o/gi, '0').replace(/z/gi, '2').replace(/[li]/gi, '1');
    s = s.replace(/(^|[\s,])([0-3oO][\doO])(\s?[-./]\s?|\s?)([01oOlI][\doOzZlI])(?=[\s,]|$)(?!\s?[ap]\.?\s?m)/g, (z, a, d, b, m) => { const D = num(d), M = num(m); if (done || !day(D, M) || (b.includes('.') && +D < 13)) return z; done = true; return `${a}${D}/${M}`; }); }
  if (hand && !/\d\/\d/.test(s)) s = s.replace(/(^|\s)([1-9])[1lI|\\](0[1-9]|1[0-2])(?![\d/:.,])/g, (z, a, d, m) => `${a}${d}/${m}`);
  return s.replace(/(^|\s)([0-2]?[\doO])\s?[:;.]\s?([0-5oO][\doO])(?=\s|$|[ap])/gi, (z, a, h, m) => a + (h + ':' + m).replace(/o/gi, '0'))
    .replace(/(\d)\s*([ap])\s?[.,]?\s?(?:m|n|h|rn|nn|in|im|hn)\b/gi, (z, d, x) => d + ' ' + x + (x < 'a' ? 'M' : 'm'));
}
export function word(w, p, known, sure = 1) {
  const k = flat(w); if (k.length < 5 || /\d/.test(w)) return w; const hit = known.get(k); if (hit) return /^\p{Lu}+$/u.test(w) ? w : like(hit, w);
  if (Math.min(...p) > .93 && sure > .95) return w; let best = 9, one = ''; const max = k.length > 6 ? 2 : 1; for (const [f, x] of known) { const n = far(k, f, max); if (n < best) { best = n; one = x; } else if (n === best && x !== one && n <= max) one = one && f.slice(0, -1) === flat(one).slice(0, -1) ? one : ''; }
  return best <= max && one ? like(one, w) : w;
}
export function tidyLines(lines, {hand = false, extra = []} = {}) {
  const known = new Map(); for (const w of [...extra.filter(w => w.length > 4), ...WORDS]) { const k = flat(w); if (!known.has(k)) known.set(k, w.toLowerCase()); }
  let l = lines.filter(x => x.sure > .5 && /[\p{L}\d]/u.test(x.text)); if (!hand && l.some(x => x.text.replace(/[^\p{L}\d]/gu, '').length > 3)) l = l.filter(x => x.text.replace(/[^\p{L}\d]/gu, '').length > 3);
  return l.map(x => { let i = 0; const t = x.text.split(/([^\p{L}\d]+)/u).map(w => { const p = x.p.slice(i, i += w.length); return /\p{L}/u.test(w) ? word(w, p, known, x.sure) : w; }).join(''); return dates(t.replace(/^[«»•*·°]\s*(?=\p{L})/u, '- ').replace(/\s+/g, ' ').trim(), hand || x.sure < .97); });
}
