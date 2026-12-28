// Los correos de Textocalendar: invitaciones y agenda diaria. Se pega en script.google.com con la cuenta de la app.
// Invitaciones: solo las que ya existen y que creó quien lo pide. Agenda: solo a quien la encendió en su perfil.
const CLAVE = 'AIzaSyCbvzdpfGcFrPa-_0vw3hxxAgGRE95lXRU', PROYECTO = 'textocalendar-9787e', SITIO = 'https://textocalendarapp.github.io/textocalendar/';
const POR_PERSONA = 20; // correos por persona al día

function doPost(e) {
  try { const d = JSON.parse(e.postData.contents); return salida({ok: true, ...(d && d.q ? diario(d) : enviar(d))}); }
  catch (x) { return salida({ok: false, error: String(x.message || x).slice(0, 120)}); }
}
const salida = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
// Los nombres los escriben personas: se quitan enlaces, etiquetas y saltos de línea, y "algo.com" deja de ser enlace
const limpio = s => String(s || '').replace(/https?:\/\/\S+|www\.\S+/gi, '').replace(/[\r\n<>]+/g, ' ').replace(/\.(?=[a-z]{2})/gi, '. ').replace(/\s+/g, ' ').trim().slice(0, 80);
const escapa = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), html = s => escapa(limpio(s));

// Google confirma quién es
function identidad(t) {
  if (typeof t !== 'string' || !t) throw new Error('Pedido incompleto');
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + CLAVE, {method: 'post', contentType: 'application/json', payload: JSON.stringify({idToken: t}), muteHttpExceptions: true});
  const quien = r.getResponseCode() === 200 && (JSON.parse(r.getContentText()).users || [])[0];
  if (!quien || !quien.emailVerified) throw new Error('Cuenta sin confirmar');
  return quien;
}

function enviar(d) {
  if (!d || !/^[\w-]{20,80}$/.test(d.c || '') || typeof d.t !== 'string') throw new Error('Pedido incompleto');
  const quien = identidad(d.t);
  // La invitación se lee con el permiso de esa persona
  const f = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + PROYECTO + '/databases/(default)/documents/invites/' + d.c, {headers: {Authorization: 'Bearer ' + d.t}, muteHttpExceptions: true});
  if (f.getResponseCode() !== 200) throw new Error('No existe esa invitación');
  const c = JSON.parse(f.getContentText()).fields, v = k => (c[k] || {}).stringValue || '';
  if (v('by') !== quien.localId) throw new Error('La invitación es de otra persona');
  const candado = LockService.getScriptLock(); candado.waitLock(10000);
  try {
    const caja = CacheService.getScriptCache(), ya = 'i' + d.c, dia = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyyMMdd'), P = PropertiesService.getScriptProperties();
    if (caja.get(ya)) throw new Error('Ya se envió');
    let cuenta = JSON.parse(P.getProperty('cuenta') || '{}'); if (cuenta.dia !== dia) cuenta = {dia: dia};
    if ((cuenta[quien.localId] || 0) >= POR_PERSONA) throw new Error('Llegaste al límite de hoy');
    if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Se acabaron los correos de hoy');
    const hace = v('kind') === 'lead' ? 'lideres' : v('role') === 'admin' ? 'administres' : 'colabores en', enlace = SITIO + '?i=' + d.c;
    MailApp.sendEmail({to: v('email'), name: 'Textocalendar', subject: limpio(v('byn')) + ' te invitó a «' + limpio(v('on')) + '»',
      body: limpio(v('byn')) + ' quiere que ' + hace + ' «' + limpio(v('on')) + '», de ' + limpio(v('orgn')) + '.\n\nAceptar invitación: ' + enlace + '\n\nEs solo para ' + v('email') + ' y vence en 7 días. Si no conoces a esta persona, ignora este correo.',
      htmlBody: '<div style="background:#eef3f8;padding:24px 12px;font-family:Arial,sans-serif;color:#1c2b4a"><div style="max-width:460px;margin:auto;background:#fff;border:2px solid #1c2b4a;border-radius:12px;padding:26px 22px;text-align:center"><img src="' + SITIO + 'westie.png" width="110" height="156" alt=""><h2 style="margin:12px 0">¡Guau! Tienes una invitación</h2><p style="font-size:17px;line-height:1.45"><b>' + html(v('byn')) + '</b> quiere que ' + hace + ' <b>' + html(v('on')) + '</b>, de ' + html(v('orgn')) + '.</p><p style="margin:22px 0"><a href="' + enlace + '" style="background:#1c4fa0;color:#fff;text-decoration:none;font-weight:bold;font-size:17px;padding:14px 26px;border-radius:9px;display:inline-block">Aceptar invitación</a></p><p style="font-size:14px;color:#50628a;line-height:1.4">Es solo para ' + escapa(v('email')) + ' y vence en 7 días. Si no conoces a esta persona, ignora este correo.</p></div></div>'});
    cuenta[quien.localId] = (cuenta[quien.localId] || 0) + 1; P.setProperty('cuenta', JSON.stringify(cuenta)); caja.put(ya, '1', 21600);
  } finally { candado.releaseLock(); }
}

// ---------- Agenda diaria ----------
// El lector es una cuenta sin permisos propios: solo puede leer las tareas de quien le dio permiso al encender el correo diario.
const RESERVA = 10, BASE = 'https://firestore.googleapis.com/v1/projects/' + PROYECTO + '/databases/(default)/documents';
function lector() {
  const caja = CacheService.getScriptCache(), ya = caja.get('lector'); if (ya) return JSON.parse(ya);
  const P = PropertiesService.getScriptProperties(); let c = JSON.parse(P.getProperty('lector') || 'null');
  const nuevo = !c; if (nuevo) c = {email: 'lector-' + Utilities.getUuid().slice(0, 8) + '@textocalendar.invalid', password: 'aA1-' + Utilities.getUuid() + Utilities.getUuid()};
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + (nuevo ? 'signUp' : 'signInWithPassword') + '?key=' + CLAVE, {method: 'post', contentType: 'application/json', payload: JSON.stringify({email: c.email, password: c.password, returnSecureToken: true}), muteHttpExceptions: true});
  if (r.getResponseCode() !== 200) throw new Error('No pude entrar a leer las tareas');
  if (nuevo) P.setProperty('lector', JSON.stringify(c));
  const j = JSON.parse(r.getContentText()), o = {id: j.localId, t: j.idToken}; caja.put('lector', JSON.stringify(o), 2700); return o;
}
function leer(ruta, cuerpo) {
  const r = UrlFetchApp.fetch(BASE + ruta, {method: cuerpo ? 'post' : 'get', headers: {Authorization: 'Bearer ' + lector().t}, muteHttpExceptions: true, ...(cuerpo ? {contentType: 'application/json', payload: JSON.stringify(cuerpo)} : {})});
  if (r.getResponseCode() !== 200) throw new Error('No pude leer las tareas (' + r.getResponseCode() + ')'); return JSON.parse(r.getContentText());
}
const persona = d => { const f = d.fields; return {id: d.name.split('/').pop(), h: +f.h.integerValue, z: f.z.stringValue, e: f.e.stringValue, p: Object.entries(((f.p || {}).mapValue || {}).fields || {}).map(([k, v]) => { const g = (v.mapValue || {}).fields || {}, s = q => (g[q] || {}).stringValue || ''; return {k: k, de: [s('o'), s('c'), s('n')].filter(Boolean).join(' › ')}; })}; };
const CABEZA = /^Inicio: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))? \| Fin: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))?(?:\n|$)/;
// Las tareas de proyecto que tiene asignadas, cada una con su organización, comité o área y proyecto
function deProyectos(p) {
  const l = [];
  for (const q of p.p.slice(0, 80)) {
    if (!/^[\w-]+\/[\w-]+$/.test(q.k)) continue; const [o, id] = q.k.split('/'); let r;
    try { r = leer('/orgs/' + o + '/projects/' + id + ':runQuery', {structuredQuery: {from: [{collectionId: 'items'}], where: {fieldFilter: {field: {fieldPath: 'w'}, op: 'EQUAL', value: {stringValue: p.id}}}}}); }
    catch (e) { if (/\(40[34]\)/.test(e.message)) continue; throw e; } // ya no está en ese proyecto
    for (const x of r) {
      if (!x.document) continue; const f = x.document.fields, d = f.d.stringValue || '', s = +f.s.integerValue, m = CABEZA.exec(f.n.stringValue || ''), si = m && (m[3] || '') === d; if (s === 3) continue;
      const ini = si && m[1] || d, h = si && m[2], fin = si && m[4]; l.push({title: f.t.stringValue, start: ini, end: d, rem: h ? ini + 'T' + h : fin ? d + 'T' + fin : '', status: s === 1 ? 'En proceso' : 'Inicio', de: q.de});
    }
  }
  return l;
}
function tareas(id) {
  const l = []; let sig = '';
  do { const j = leer('/users/' + id + '/tasks?pageSize=300' + (sig ? '&pageToken=' + encodeURIComponent(sig) : '')); for (const d of j.documents || []) try { l.push(JSON.parse(d.fields.j.stringValue)); } catch (x) {} sig = j.nextPageToken || ''; } while (sig);
  return l.filter(t => t && t.title);
}
// Lo mismo que muestra «Hoy» en la app: lo de hoy, lo que está en proceso y lo atrasado
function separa(l, hoy) {
  const s = v => String(v || ''), vence = t => s(t.end) || s(t.start) || s(t.rem).slice(0, 10), toca = t => s(t.rem).startsWith(hoy) || (t.start ? t.start <= hoy && (t.end || t.start) >= hoy : t.end === hoy);
  const abiertas = l.filter(t => t.status !== 'Finalizado'), de = abiertas.filter(t => toca(t) || t.status === 'En proceso'), pri = t => ['Alta', 'Media', 'Baja'].indexOf(t.pri || 'Media');
  const hora = t => s(t.rem).startsWith(hoy) ? s(t.rem).slice(11, 16) : '';
  return {hoy: de.map(t => ({n: s(t.title), de: s(t.de), h: hora(t), alta: t.pri === 'Alta', p: pri(t)})).sort((a, b) => (a.h || '99').localeCompare(b.h || '99') || a.p - b.p),
    tarde: abiertas.filter(t => vence(t) && vence(t) < hoy && !de.includes(t)).map(t => ({n: s(t.title), de: s(t.de), d: vence(t), alta: t.pri === 'Alta'})).sort((a, b) => a.d.localeCompare(b.d))};
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const corta = d => +d.slice(8) + ' ' + MESES[+d.slice(5, 7) - 1], cuantas = (n, a, b) => n + ' ' + (n === 1 ? a : b);
function agenda(p, dia) {
  const {hoy, tarde} = separa(tareas(p.id).concat(deProyectos(p)), dia), titulo = DIAS[new Date(dia + 'T12:00:00Z').getUTCDay()] + ' ' + corta(dia), T = 25;
  const fila = (a, t) => '<tr><td width="76" style="width:76px;padding:7px 10px 7px 0;white-space:nowrap;vertical-align:top;color:#50628a;font-size:15px">' + a + '</td><td style="padding:7px 0;font-size:16px;line-height:1.35">' + (t.alta ? '<b>' + escapa(t.n) + '</b> <span style="color:#b52a2a;font-size:13px">prioridad alta</span>' : escapa(t.n)) + (t.de ? '<br><span style="color:#50628a;font-size:13px">' + escapa(t.de) + '</span>' : '') + '</td></tr>';
  const lista = (l, f) => '<table role="presentation" style="width:100%;border-collapse:collapse">' + l.slice(0, T).map(f).join('') + '</table>' + (l.length > T ? '<p style="font-size:14px;color:#50628a">Y ' + (l.length - T) + ' más en la app.</p>' : '');
  const asunto = hoy.length || tarde.length ? [hoy.length && cuantas(hoy.length, 'tarea para hoy', 'tareas para hoy'), tarde.length && cuantas(tarde.length, 'atrasada', 'atrasadas')].filter(Boolean).join(' y ') : 'Hoy no tienes nada pendiente';
  return {vacia: !hoy.length && !tarde.length, asunto: asunto + ' · ' + titulo,
    texto: [hoy.length ? 'HOY\n' + hoy.slice(0, T).map(t => '- ' + (t.h ? t.h + ' ' : '') + t.n + (t.de ? ' [' + t.de + ']' : '')).join('\n') : 'Hoy no tienes tareas.', tarde.length && 'ATRASADAS\n' + tarde.slice(0, T).map(t => '- ' + t.n + ' (' + corta(t.d) + ')' + (t.de ? ' [' + t.de + ']' : '')).join('\n'), 'Abrir Textocalendar: ' + SITIO, 'Para cambiar la hora o apagarlo: Perfil, Correo diario.'].filter(Boolean).join('\n\n'),
    html: '<div style="background:#eef3f8;padding:24px 12px;font-family:Arial,sans-serif;color:#1c2b4a"><div style="max-width:500px;margin:auto;background:#fff;border:2px solid #1c2b4a;border-radius:12px;padding:22px"><table role="presentation"><tr><td><img src="' + SITIO + 'westie.png" width="52" height="74" alt=""></td><td style="padding-left:14px"><b style="font-size:20px">¡Guau! Esta es tu agenda</b><br><span style="color:#50628a">' + titulo + '</span></td></tr></table>'
      + '<h3 style="margin:20px 0 4px">Hoy' + (hoy.length ? ' (' + hoy.length + ')' : '') + '</h3>' + (hoy.length ? lista(hoy, t => fila(t.h || 'Sin hora', t)) : '<p>No tienes tareas para hoy.</p>')
      + (tarde.length ? '<h3 style="margin:20px 0 4px;color:#b52a2a">Atrasadas (' + tarde.length + ')</h3>' + lista(tarde, t => fila(corta(t.d), t)) : '')
      + '<p style="margin:22px 0 8px;text-align:center"><a href="' + SITIO + '" style="background:#1c4fa0;color:#fff;text-decoration:none;font-weight:bold;font-size:17px;padding:13px 24px;border-radius:9px;display:inline-block">Abrir Textocalendar</a></p><p style="font-size:13px;color:#50628a;text-align:center">Para cambiar la hora o apagarlo: Perfil › Correo diario.</p></div></div>'};
}
const manda = (p, a) => MailApp.sendEmail({to: p.e, name: 'Textocalendar', subject: a.asunto, body: a.texto, htmlBody: a.html});
const fecha = (z, f) => Utilities.formatDate(new Date(), z, f);

// Se ejecuta sola cada 15 minutos: envía a quien ya le llegó su hora y todavía no recibió el de hoy
function revisar() {
  const candado = LockService.getScriptLock(); if (!candado.tryLock(5000)) return; const inicio = Date.now(), P = PropertiesService.getScriptProperties();
  try {
    const r = leer(':runQuery', {structuredQuery: {from: [{collectionId: 'diario'}], where: {fieldFilter: {field: {fieldPath: 'r'}, op: 'EQUAL', value: {stringValue: lector().id}}}}});
    for (const x of r) {
      if (!x.document) continue; if (Date.now() - inicio > 270000 || MailApp.getRemainingDailyQuota() <= RESERVA) break;
      try {
        const p = persona(x.document), h = +fecha(p.z, 'H'), dia = fecha(p.z, 'yyyy-MM-dd'); if (h < p.h || h > p.h + 4 || P.getProperty('d-' + p.id) === dia) continue;
        const a = agenda(p, dia); if (!a.vacia) manda(p, a); P.setProperty('d-' + p.id, dia);
      } catch (e) { console.error(String(e.message || e)); }
    }
  } finally { candado.releaseLock(); }
}

// Lo que pide la app: «lector» para dar el permiso y «ahora» para recibir uno de prueba
function diario(d) {
  const quien = identidad(d.t); if (d.q === 'lector') return {r: lector().id}; if (d.q !== 'ahora') throw new Error('Pedido incompleto');
  const caja = CacheService.getScriptCache(), k = 'a-' + quien.localId, n = +(caja.get(k) || 0); if (n >= 3) throw new Error('Ya pediste varios. Espera unas horas.');
  if (MailApp.getRemainingDailyQuota() <= RESERVA) throw new Error('Se acabaron los correos de hoy');
  const p = persona(leer('/diario/' + quien.localId)); manda(p, agenda(p, fecha(p.z, 'yyyy-MM-dd'))); caja.put(k, String(n + 1), 21600); return {};
}

// Ejecuta esta función una vez, después de pegar el código: da los permisos, programa el envío diario y manda un correo de prueba a esta cuenta.
function instalar() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'revisar').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('revisar').timeBased().everyMinutes(15).create(); lector(); revisar();
  MailApp.sendEmail({to: Session.getEffectiveUser().getEmail(), name: 'Textocalendar', subject: 'Textocalendar: correo diario listo', body: '¡Guau! El correo diario quedó programado. Hoy quedan ' + MailApp.getRemainingDailyQuota() + ' correos.'});
}
