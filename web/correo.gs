// Los correos y las notificaciones de Textocalendar: invitaciones, agenda diaria y avisos en el teléfono. Se pega en script.google.com con la cuenta de la app.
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

// El aspecto de cada quien: un color y una imagen pequeña que viaja dentro del correo. Solo se aceptan PNG o JPG; lo demás se ignora
function aspecto(m) {
  const o = {a: '#1c4fa0', img: null, src: SITIO + 'westie.png'}; if (!m || typeof m !== 'object') return o;
  if (/^#[\da-f]{6}$/i.test(m.a || '')) o.a = m.a; if (m.x === true) o.src = '';
  const q = /^data:image\/(png|jpeg);base64,([\w+/]+={0,2})$/.exec(typeof m.i === 'string' && m.i.length <= 60000 ? m.i : '');
  if (q) try { const b = Utilities.base64Decode(q[2]), png = (b[0] & 255) === 137 && b[1] === 80, jpg = (b[0] & 255) === 255 && (b[1] & 255) === 216; if (q[1] === 'png' ? png : jpg) { o.img = Utilities.newBlob(b, 'image/' + q[1], 'logo'); o.src = 'cid:logo'; } } catch (x) {}
  return o;
}
// La mascota de siempre es alta; un logo propio se ajusta sin deformarse
const imagen = (v, alto) => !v.src ? '' : v.img ? '<img src="cid:logo" alt="" style="max-width:' + (alto > 100 ? 200 : 74) + 'px;max-height:' + alto + 'px;height:auto;width:auto">' : '<img src="' + v.src + '" width="' + Math.round(alto * 110 / 156) + '" height="' + alto + '" alt="">';
const adjunta = v => v.img ? {inlineImages: {logo: v.img}} : {};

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
    const hace = v('kind') === 'lead' ? 'lideres' : v('role') === 'admin' ? 'administres' : 'colabores en', enlace = SITIO + '?i=' + d.c, v1 = aspecto(d.m);
    MailApp.sendEmail({to: v('email'), name: 'Textocalendar', subject: limpio(v('byn')) + ' te invitó a «' + limpio(v('on')) + '»',
      body: limpio(v('byn')) + ' quiere que ' + hace + ' «' + limpio(v('on')) + '», de ' + limpio(v('orgn')) + '.\n\nAceptar invitación: ' + enlace + '\n\nEs solo para ' + v('email') + ' y vence en 7 días. Si no conoces a esta persona, ignora este correo.',
      htmlBody: '<div style="background:#eef3f8;padding:24px 12px;font-family:Arial,sans-serif;color:#1c2b4a"><div style="max-width:460px;margin:auto;background:#fff;border:2px solid #1c2b4a;border-radius:12px;padding:26px 22px;text-align:center">' + imagen(v1, 156) + '<h2 style="margin:12px 0">Tienes una invitación</h2><p style="font-size:17px;line-height:1.45"><b>' + html(v('byn')) + '</b> quiere que ' + hace + ' <b>' + html(v('on')) + '</b>, de ' + html(v('orgn')) + '.</p><p style="margin:22px 0"><a href="' + enlace + '" style="background:' + v1.a + ';color:#fff;text-decoration:none;font-weight:bold;font-size:17px;padding:14px 26px;border-radius:9px;display:inline-block">Aceptar invitación</a></p><p style="font-size:14px;color:#50628a;line-height:1.4">Es solo para ' + escapa(v('email')) + ' y vence en 7 días. Si no conoces a esta persona, ignora este correo.</p></div></div>', ...adjunta(v1)});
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
const persona = d => { const f = d.fields; return {id: d.name.split('/').pop(), h: +f.h.integerValue, z: f.z.stringValue, e: f.e.stringValue, m: !f.m || f.m.booleanValue !== false, b: !!(f.b && f.b.booleanValue), a: f.a ? +f.a.integerValue : 10, v: (m => m ? {a: (m.a || {}).stringValue, i: (m.i || {}).stringValue, x: (m.x || {}).booleanValue === true} : null)(((((f.p || {}).mapValue || {}).fields || {})['~'] || {mapValue: {}}).mapValue.fields), p: Object.entries(((f.p || {}).mapValue || {}).fields || {}).filter(([k]) => k !== '~').map(([k, v]) => { const g = (v.mapValue || {}).fields || {}, s = q => (g[q] || {}).stringValue || ''; return {k: k, de: [s('o'), s('c'), s('n')].filter(Boolean).join(' › ')}; })}; };
const CABEZA = /^Inicio: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))? \| Fin: (\d{4}-\d\d-\d\d)?(?: ?(\d\d:\d\d))?(?:\n|$)/;
// Ya hizo su parte y espera a otra persona: su renglón va en las notas de la tarea
const espera = (n, id) => { for (const l of String(n || '').split('\n')) { const m = /^Espera: (\S+) (\d{4}-\d\d-\d\d) (\d{4}-\d\d-\d\d|-)(?: (.*))?$/.exec(l); if (m && m[1] === id) return {q: m[4] || '', d: m[2], r: m[3] === '-' ? '' : m[3]}; } };
// Las tareas de sus organizaciones que tiene asignadas, cada una con su organización, comité o área y proyecto
function deProyectos(p) {
  const l = [];
  for (const q of p.p.slice(0, 80)) {
    if (!/^[\w-]+\/[\w-]+$/.test(q.k)) continue; const [o, id] = q.k.split('/'); let r;
    // Una persona responsable va en w; si son varias, en ws
    const pide = (campo, op) => { try { return leer('/orgs/' + o + '/projects/' + id + ':runQuery', {structuredQuery: {from: [{collectionId: 'items'}], where: {fieldFilter: {field: {fieldPath: campo}, op: op, value: {stringValue: p.id}}}}}); } catch (e) { if (/\(40[34]\)/.test(e.message)) return []; throw e; } }; // ya no está en ese proyecto
    r = pide('w', 'EQUAL').concat(pide('ws', 'ARRAY_CONTAINS')); const vistas = {};
    for (const x of r) {
      if (!x.document || vistas[x.document.name]) continue; vistas[x.document.name] = 1; const f = x.document.fields; if (f.ws && !(f.ws.arrayValue.values || []).some(v => v.stringValue === p.id)) continue; const d = f.d.stringValue || '', s = +f.s.integerValue, m = CABEZA.exec(f.n.stringValue || ''), si = m && (m[3] || '') === d; if (s === 3) continue;
      const ini = si && m[1] || d, h = si && m[2], fin = si && m[4]; l.push({id: x.document.name.split('/').pop(), pri: ['Alta', 'Media', 'Baja'][f.pr ? +f.pr.integerValue : 1], title: f.t.stringValue, start: ini, end: d, rem: h ? ini + 'T' + h : fin ? d + 'T' + fin : '', status: s === 1 ? 'En proceso' : 'Inicio', de: q.de, esp: espera(f.n.stringValue, p.id)});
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
  const vivas = l.filter(t => t.status !== 'Finalizado'), abiertas = vivas.filter(t => !t.esp), de = abiertas.filter(t => toca(t) || t.status === 'En proceso'), pri = t => ['Alta', 'Media', 'Baja'].indexOf(t.pri || 'Media');
  const hora = t => s(t.rem).startsWith(hoy) ? s(t.rem).slice(11, 16) : '';
  return {hoy: de.map(t => ({n: s(t.title), de: s(t.de), h: hora(t), alta: t.pri === 'Alta', p: pri(t)})).sort((a, b) => a.p - b.p || (a.h || '99').localeCompare(b.h || '99')),
    tarde: abiertas.filter(t => vence(t) && vence(t) < hoy && !de.includes(t)).map(t => ({n: s(t.title), de: s(t.de), d: vence(t), alta: t.pri === 'Alta'})).sort((a, b) => a.d.localeCompare(b.d)),
    quietas: vivas.filter(t => t.esp).map(t => ({n: s(t.title), de: s(t.de), q: s(t.esp.q).slice(0, 40), toca: !!t.esp.r && t.esp.r <= hoy})).sort((a, b) => b.toca - a.toca)};
}
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const corta = d => +d.slice(8) + ' ' + MESES[+d.slice(5, 7) - 1], cuantas = (n, a, b) => n + ' ' + (n === 1 ? a : b);
function agenda(p, dia) {
  const todas = tareas(p.id).map(t => ({...t, k: 't:' + t.id})).concat(deProyectos(p).map(t => ({...t, k: 'p:' + t.id}))), {hoy, tarde, quietas} = separa(todas, dia), tocan = quietas.filter(t => t.toca).length, titulo = DIAS[new Date(dia + 'T12:00:00Z').getUTCDay()] + ' ' + corta(dia), T = 25, v1 = aspecto(p.v);
  const fila = (a, t) => '<tr><td width="76" style="width:76px;padding:7px 10px 7px 0;white-space:nowrap;vertical-align:top;color:#50628a;font-size:15px">' + a + '</td><td style="padding:7px 0;font-size:16px;line-height:1.35">' + (t.alta ? '<b>' + escapa(t.n) + '</b> <span style="color:#b52a2a;font-size:13px">prioridad alta</span>' : escapa(t.n)) + (t.de ? '<br><span style="color:#50628a;font-size:13px">' + escapa(t.de) + '</span>' : '') + '</td></tr>';
  const lista = (l, f) => '<table role="presentation" style="width:100%;border-collapse:collapse">' + l.slice(0, T).map(f).join('') + '</table>' + (l.length > T ? '<p style="font-size:14px;color:#50628a">Y ' + (l.length - T) + ' más en la app.</p>' : '');
  const asunto = hoy.length || tarde.length ? [hoy.length && cuantas(hoy.length, 'tarea para hoy', 'tareas para hoy'), tarde.length && cuantas(tarde.length, 'atrasada', 'atrasadas')].filter(Boolean).join(' y ') : tocan ? cuantas(tocan, 'tarea en espera por preguntar', 'tareas en espera por preguntar') : 'Hoy no tienes nada pendiente';
  return {img: adjunta(v1), todas: todas, vacia: !hoy.length && !tarde.length && !tocan, cuenta: asunto, primeras: hoy.concat(tarde, quietas.filter(t => t.toca)).slice(0, 4).map(t => (t.h ? t.h + ' ' : '') + t.n).join('\n'), asunto: asunto + ' · ' + titulo,
    texto: [hoy.length ? 'HOY\n' + hoy.slice(0, T).map(t => '- ' + (t.h ? t.h + ' ' : '') + t.n + (t.de ? ' [' + t.de + ']' : '')).join('\n') : 'Hoy no tienes tareas.', tarde.length && 'ATRASADAS\n' + tarde.slice(0, T).map(t => '- ' + t.n + ' (' + corta(t.d) + ')' + (t.de ? ' [' + t.de + ']' : '')).join('\n'), quietas.length && 'EN ESPERA DE OTROS\n' + quietas.slice(0, T).map(t => '- ' + t.n + (t.q ? ' (' + t.q + ')' : '') + (t.toca ? ' · pregúntale' : '')).join('\n'), 'Abrir Textocalendar: ' + SITIO, 'Para cambiar la hora o apagarlo: Perfil, Correo diario.'].filter(Boolean).join('\n\n'),
    html: '<div style="background:#eef3f8;padding:24px 12px;font-family:Arial,sans-serif;color:#1c2b4a"><div style="max-width:500px;margin:auto;background:#fff;border:2px solid #1c2b4a;border-radius:12px;padding:22px"><table role="presentation"><tr>' + (v1.src ? '<td style="padding-right:14px">' + imagen(v1, 74) + '</td>' : '') + '<td><b style="font-size:20px">Esta es tu agenda</b><br><span style="color:#50628a">' + titulo + '</span></td></tr></table>'
      + '<h3 style="margin:20px 0 4px">Hoy' + (hoy.length ? ' (' + hoy.length + ')' : '') + '</h3>' + (hoy.length ? lista(hoy, t => fila(t.h || 'Sin hora', t)) : '<p>No tienes tareas para hoy.</p>')
      + (tarde.length ? '<h3 style="margin:20px 0 4px;color:#b52a2a">Atrasadas (' + tarde.length + ')</h3>' + lista(tarde, t => fila(corta(t.d), t)) : '')
      + (quietas.length ? '<div style="background:#e9ebee;border-radius:8px;padding:2px 12px 8px;margin-top:20px"><h3 style="margin:12px 0 4px;color:#5b6575">En espera de otros (' + quietas.length + ')</h3>' + lista(quietas, t => fila(t.toca ? '<b style="color:#b52a2a">Pregunta</b>' : 'En espera', {...t, n: t.n + (t.q ? ' · ' + t.q : '')})) + '</div>' : '')
      + '<p style="margin:22px 0 8px;text-align:center"><a href="' + SITIO + '" style="background:' + v1.a + ';color:#fff;text-decoration:none;font-weight:bold;font-size:17px;padding:13px 24px;border-radius:9px;display:inline-block">Abrir Textocalendar</a></p><p style="font-size:13px;color:#50628a;text-align:center">Para cambiar la hora o apagarlo: Perfil › Correo diario.</p></div></div>'};
}
const manda = (p, a) => MailApp.sendEmail({to: p.e, name: 'Textocalendar', subject: a.asunto, body: a.texto, htmlBody: a.html, ...a.img});
const fecha = (z, f) => Utilities.formatDate(new Date(), z, f);

// Se ejecuta sola cada 15 minutos: envía a quien ya le llegó su hora y todavía no recibió el de hoy
function revisar() { try { revisa(); late('r'); } catch (e) { late('r', e); throw e; } }
function revisa() {
  const candado = LockService.getScriptLock(); if (!candado.tryLock(5000)) return; const inicio = Date.now(), P = PropertiesService.getScriptProperties();
  try {
    const r = leer(':runQuery', {structuredQuery: {from: [{collectionId: 'diario'}], where: {fieldFilter: {field: {fieldPath: 'r'}, op: 'EQUAL', value: {stringValue: lector().id}}}}});
    for (const x of r) {
      if (!x.document) continue; if (Date.now() - inicio > 270000) break;
      try {
        const p = persona(x.document), h = +fecha(p.z, 'H'), dia = fecha(p.z, 'yyyy-MM-dd'); if (h < p.h || h > p.h + 4 ) continue;
        const correo = p.m && P.getProperty('d-' + p.id) !== dia && MailApp.getRemainingDailyQuota() > RESERVA, movil = p.b && P.getProperty('b-' + p.id) !== dia; if (!correo && !movil) continue;
        const a = agenda(p, dia); if (correo) { if (!a.vacia) manda(p, a); P.setProperty('d-' + p.id, dia); }
        if (movil) { P.setProperty('b-' + p.id, dia); if (!a.vacia) resumen(p, a); }
      } catch (e) { console.error(String(e.message || e)); }
    }
  } finally { candado.releaseLock(); }
}

// Lo que pide la app: «lector» para dar el permiso y «ahora» para recibir uno de prueba
function diario(d) {
  const quien = identidad(d.t); if (d.q === 'lector') return {r: lector().id}; if (d.q === 'clave') return {r: lector().id, k: claves().k}; if (d.q === 'prueba') return prueba(quien.localId); if (d.q === 'estado') return estado(); if (d.q !== 'ahora') throw new Error('Pedido incompleto');
  const caja = CacheService.getScriptCache(), k = 'a-' + quien.localId, n = +(caja.get(k) || 0); if (n >= 3) throw new Error('Ya pediste varios. Espera unas horas.');
  if (MailApp.getRemainingDailyQuota() <= RESERVA) throw new Error('Se acabaron los correos de hoy');
  const p = persona(leer('/diario/' + quien.localId)); manda(p, agenda(p, fecha(p.z, 'yyyy-MM-dd'))); caja.put(k, String(n + 1), 21600); return {};
}

// ---------- Notificaciones en el teléfono ----------
// Van directo a Apple, Google o Mozilla, cifradas para cada aparato (normas RFC 8291 y RFC 8292). Nadie en el camino puede leerlas.
const B = x => BigInt(x), HX = b => b.map(x => ('0' + (x & 255).toString(16)).slice(-2)).join(''), deHex = h => h.match(/../g).map(x => parseInt(x, 16)), firmados = b => b.map(x => x > 127 ? x - 256 : x), sin = b => b.map(x => x & 255);
const letras = s => sin(Utilities.newBlob(s).getBytes()), b64 = b => Utilities.base64EncodeWebSafe(firmados(b)).replace(/=+$/, ''), de64 = s => sin(Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4)));
const hmac = (k, d) => sin(Utilities.computeHmacSha256Signature(firmados(d), firmados(k))), sha = d => sin(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, firmados(d)));
const EP = B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), EN = B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'), EB = B('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
const EG = [B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')], C0 = B(0), C1 = B(1), C2 = B(2), C3 = B(3), C4 = B(4), C8 = B(8);
const mod = (a, m) => { const r = a % m; return r < C0 ? r + m : r; }, inv = (a, m) => { let x = mod(a, m), y = m, u = C1, v = C0; while (x > C1) { const q = y / x; [x, y] = [y - q * x, x]; [u, v] = [v - q * u, u]; } return mod(u, m); };
const doble = ([x, y, z]) => { if (!z) return [x, y, z]; const d = mod(z * z, EP), g = mod(y * y, EP), b = mod(x * g, EP), a = mod(C3 * (x - d) * (x + d), EP), x3 = mod(a * a - C8 * b, EP); return [x3, mod(a * (C4 * b - x3) - C8 * g * g, EP), mod((y + z) * (y + z) - g - d, EP)]; };
function suma(p, q) { // q con z = 1
  if (!p[2]) return [q[0], q[1], C1]; const zz = mod(p[2] * p[2], EP), h = mod(q[0] * zz - p[0], EP), r = mod(q[1] * zz * p[2] - p[1], EP); if (!h) return r ? [C1, C1, C0] : doble(p);
  const hh = mod(h * h, EP), hhh = mod(h * hh, EP), v = mod(p[0] * hh, EP), x = mod(r * r - hhh - C2 * v, EP); return [x, mod(r * (v - x) - p[1] * hhh, EP), mod(p[2] * h, EP)];
}
function veces(k, q) { let r = [C1, C1, C0]; for (const c of k.toString(2)) { r = doble(r); if (c === '1') r = suma(r, q); } const i = inv(r[2], EP), ii = mod(i * i, EP); return [mod(r[0] * ii, EP), mod(r[1] * ii * i, EP)]; }
const n32 = n => deHex(('0'.repeat(64) + n.toString(16)).slice(-64)), punto = p => [4].concat(n32(p[0]), n32(p[1]));
function punteo(b) { if (b.length !== 65 || b[0] !== 4) throw new Error('aparato'); const x = B('0x' + HX(b.slice(1, 33))), y = B('0x' + HX(b.slice(33))); if (x >= EP || y >= EP || mod(y * y - x * x * x + C3 * x - EB, EP)) throw new Error('aparato'); return [x, y]; }
const azar = () => hmac(letras(Utilities.getUuid() + Utilities.getUuid()), letras(Utilities.getUuid() + Date.now())), secreto = extra => mod(B('0x' + HX(azar().concat(hmac(azar(), extra || [0])))), EN - C1) + C1;
function claves() {
  const P = PropertiesService.getScriptProperties(); let c = JSON.parse(P.getProperty('avisos') || 'null');
  if (!c) { const d = secreto(); c = {d: HX(n32(d)), k: b64(punto(veces(d, EG)))}; P.setProperty('avisos', JSON.stringify(c)); } return c;
}
function firma(origen) {
  const c = claves(), d = B('0x' + c.d), t = b64(letras(JSON.stringify({typ: 'JWT', alg: 'ES256'}))) + '.' + b64(letras(JSON.stringify({aud: origen, exp: Math.floor(Date.now() / 1000) + 39600, sub: SITIO}))), h = sha(letras(t)), z = B('0x' + HX(h));
  let r, s; do { const k = secreto(n32(d).concat(h)); r = mod(veces(k, EG)[0], EN); s = mod(inv(k, EN) * (z + r * d), EN); } while (!r || !s); return 'vapid t=' + t + '.' + b64(n32(r).concat(n32(s))) + ', k=' + c.k;
}
const SB = (() => { const s = [99]; let p = 1, q = 1; do { p = (p ^ (p << 1) ^ (p & 128 ? 0x11b : 0)) & 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const r = n => (q << n | q >> (8 - n)) & 255; s[p] = (q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 99) & 255; } while (p !== 1); return s; })();
function aes(k) {
  const w = k.slice(); for (let i = 16, c = 1; i < 176; i += 4) { let t = w.slice(i - 4, i); if (i % 16 === 0) { t = [SB[t[1]] ^ c, SB[t[2]], SB[t[3]], SB[t[0]]]; c = (c << 1) ^ (c & 128 ? 0x11b : 0); } for (let j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j]; }
  const x2 = a => ((a << 1) ^ (a & 128 ? 0x1b : 0)) & 255;
  return b => { let s = b.map((x, i) => x ^ w[i]); for (let n = 1; n <= 10; n++) { let t = s.map((_, i) => SB[s[(i + 4 * (i % 4)) % 16]]); if (n < 10) t = t.map((_, i) => { const c = i - i % 4, a = j => t[c + (i + j) % 4]; return x2(a(0)) ^ x2(a(1)) ^ a(1) ^ a(2) ^ a(3); }); s = t.map((x, i) => x ^ w[16 * n + i]); } return s; };
}
function gcm(k, iv, d) {
  const E = aes(k), cero = Array(16).fill(0), H = B('0x' + HX(E(cero))), R = B('0xe1000000000000000000000000000000'), alto = B(127); let n = 1; const cuenta = () => iv.concat([0, 0, n >> 8 & 255, n++ & 255]), T = E(cuenta()), out = [];
  for (let i = 0; i < d.length; i += 16) { const s = E(cuenta()); d.slice(i, i + 16).forEach((x, j) => out.push(x ^ s[j])); }
  const por = x => { let z = C0, v = H; for (let i = alto; i >= C0; i -= C1) { if (x >> i & C1) z ^= v; v = v & C1 ? v >> C1 ^ R : v >> C1; } return z; };
  const m = out.concat(Array((16 - out.length % 16) % 16).fill(0)), largo = out.length * 8; m.push(...Array(12).fill(0), largo >> 24 & 255, largo >> 16 & 255, largo >> 8 & 255, largo & 255);
  let y = C0; for (let i = 0; i < m.length; i += 16) y = por(y ^ B('0x' + HX(m.slice(i, i + 16)))); const g = deHex(('0'.repeat(32) + y.toString(16)).slice(-32)); return out.concat(g.map((x, i) => x ^ T[i]));
}
function cifra(s, texto) {
  const ua = de64(s.p), auth = de64(s.a), d = secreto(), mia = punto(veces(d, EG)), junto = n32(veces(d, punteo(ua))[0]), sal = azar().slice(0, 16), uno = [1];
  const ikm = hmac(hmac(auth, junto), letras('WebPush: info').concat([0], ua, mia, uno)), prk = hmac(sal, ikm), k = hmac(prk, letras('Content-Encoding: aes128gcm').concat([0], uno)).slice(0, 16), iv = hmac(prk, letras('Content-Encoding: nonce').concat([0], uno)).slice(0, 12);
  return sal.concat([0, 0, 16, 0, 65], mia, gcm(k, iv, letras(texto).concat([2])));
}
// Solo se escribe a los servicios de notificaciones conocidos
const CASAS = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)\/[\w\-./:=%?&+~]+$/;
// Devuelve 'ok', 'fuera' si ese aparato ya no existe, o 'no'
function empuja(s, o) {
  try {
    if (!CASAS.test(s.e)) return 'fuera'; const origen = s.e.match(/^https:\/\/[^/]+/)[0], cabeza = {Authorization: firma(origen), TTL: '7200', Urgency: 'high'}, txt = JSON.stringify({a: String(o.a).slice(0, 120), b: String(o.b || '').slice(0, 300), k: String(o.k || '').slice(0, 60)});
    let r; try { r = UrlFetchApp.fetch(s.e, {method: 'post', headers: {...cabeza, 'Content-Encoding': 'aes128gcm'}, contentType: 'application/octet-stream', payload: firmados(cifra(s, txt)), muteHttpExceptions: true}); }
    catch (x) { if (x.message === 'aparato') return 'fuera'; r = UrlFetchApp.fetch(s.e, {method: 'post', headers: cabeza, muteHttpExceptions: true}); } // sin texto: el aparato muestra un aviso general
    const c = r.getResponseCode(); if (c >= 200 && c < 300) return 'ok'; if (c === 404 || c === 410) return 'fuera'; console.error('aviso ' + c + ' ' + r.getContentText().slice(0, 200)); return 'no';
  } catch (x) { console.error('aviso ' + String(x.message || x)); return 'no'; }
}
const ficha = d => { const f = d.fields || {}, s = {}, m = ((f.s || {}).mapValue || {}).fields || {}; for (const k in m) { const g = m[k].mapValue.fields || {}, v = q => (g[q] || {}).stringValue || ''; s[k] = {e: v('e'), p: v('p'), a: v('a')}; } let l = []; try { l = JSON.parse((f.l || {}).stringValue || '[]'); } catch (x) {} return {nombre: d.name, id: d.name.split('/').pop(), s: s, l: Array.isArray(l) ? l : [], cambio: d.updateTime, crudo: m, n: +((f.n || {}).integerValue || 0)}; };
const casa = id => '/avisos/' + lector().id + '/gente/' + id;
function anota(f, campos) { // si la persona cambió algo mientras tanto, manda lo suyo
  const r = UrlFetchApp.fetch(BASE + ':commit', {method: 'post', headers: {Authorization: 'Bearer ' + lector().t}, contentType: 'application/json', payload: JSON.stringify({writes: [{update: {name: f.nombre, fields: campos}, updateMask: {fieldPaths: Object.keys(campos)}, currentDocument: {updateTime: f.cambio}}]}), muteHttpExceptions: true}), c = r.getResponseCode();
  if (c !== 200 && c !== 400 && c !== 409) console.error('anotar ' + c);
}
function reparte(f, o) { let n = 0; const fuera = []; for (const k in f.s) { const r = empuja(f.s[k], o); if (r === 'ok') n++; if (r === 'fuera') fuera.push(k); } fuera.forEach(k => { delete f.s[k]; delete f.crudo[k]; f.menos = true; }); return n; }
const ESPERA = 36e5, ANTES = 15e4;
// Se ejecuta sola cada 5 minutos: envía los avisos que tocan
function avisar() { try { avisa(); late('a'); } catch (e) { late('a', e); throw e; } }
function avisa() {
  const inicio = Date.now(), lim = inicio + ANTES, caja = CacheService.getScriptCache(), campo = (op, v) => ({fieldFilter: {field: {fieldPath: 'n'}, op: op, value: {integerValue: String(v)}}});
  const r = leer('/avisos/' + lector().id + ':runQuery', {structuredQuery: {from: [{collectionId: 'gente'}], where: {compositeFilter: {op: 'AND', filters: [campo('GREATER_THAN', 0), campo('LESS_THAN_OR_EQUAL', lim)]}}, limit: 300}});
  for (const x of r) {
    if (!x.document) continue; if (Date.now() - inicio > 240000) break;
    try {
      const f = ficha(x.document);
      for (const o of f.l) { if (!(o.t <= lim) || o.t < inicio - ESPERA) continue; const ya = 'v-' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, f.id + o.k + o.t)); if (caja.get(ya)) continue; caja.put(ya, '1', 21600); reparte(f, o); }
      const sig = f.l.map(o => +o.t).filter(t => t > lim).sort((a, b) => a - b)[0] || 0; anota(f, {n: {integerValue: String(sig)}, ...(f.menos ? {s: {mapValue: {fields: f.crudo}}} : {})});
    } catch (e) { console.error(String(e.message || e)); }
  }
}
// Buenos días en el teléfono. De paso suma las tareas de hoy con hora que su app no alcanzó a programar, como las que le asignó otra persona
function resumen(p, a) {
  let d; try { d = leer(casa(p.id)); } catch (e) { return; } const f = ficha(d); reparte(f, {a: 'Buenos días: ' + a.cuenta.charAt(0).toLowerCase() + a.cuenta.slice(1), b: a.primeras, k: 'dia'});
  const hoy = fecha(p.z, 'yyyy-MM-dd'), ahora = Date.now(), nuevas = a.todas.filter(t => t.status !== 'Finalizado' && !t.esp && String(t.rem || '').startsWith(hoy) && !f.l.some(o => o.k === t.k)).map(t => ({k: t.k, t: +Utilities.parseDate(t.rem.slice(0, 16), p.z, "yyyy-MM-dd'T'HH:mm") - p.a * 6e4, a: String(t.title).slice(0, 110), b: 'A las ' + t.rem.slice(11) + (t.de ? ' · ' + t.de : '')})).filter(o => o.t > ahora).slice(0, 30);
  if (!nuevas.length && !f.menos) return; const l = f.l.concat(nuevas); anota(f, {l: {stringValue: JSON.stringify(l)}, n: {integerValue: String(l.map(o => +o.t).filter(t => t > ahora).sort((x, y) => x - y)[0] || 0)}, ...(f.menos ? {s: {mapValue: {fields: f.crudo}}} : {})});
}
function prueba(id) {
  const caja = CacheService.getScriptCache(), k = 'n-' + id, n = +(caja.get(k) || 0); if (n >= 6) throw new Error('Ya pediste varias. Espera unas horas.'); caja.put(k, String(n + 1), 21600);
  let d; try { d = leer(casa(id)); } catch (e) { throw new Error('Enciende primero las notificaciones'); } const f = ficha(d), c = reparte(f, {a: 'Las notificaciones funcionan', b: 'Así te avisaré antes de cada tarea con hora.', k: 'prueba'}); if (f.menos) anota(f, {s: {mapValue: {fields: f.crudo}}}); return {c: c};
}

// ---------- Que el envío automático no se quede dormido ----------
// Cada revisión anota su hora y, si falla, el motivo
function late(q, e) { try { PropertiesService.getScriptProperties().setProperty('late-' + q, JSON.stringify({t: Date.now(), e: e ? String(e.message || e).slice(0, 120) : ''})); } catch (x) {} }
function programa() {
  ScriptApp.getProjectTriggers().filter(t => ['revisar', 'avisar'].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('revisar').timeBased().everyMinutes(15).create(); ScriptApp.newTrigger('avisar').timeBased().everyMinutes(5).create();
}
// La app pregunta si el envío automático está vivo. Si lleva rato sin correr, se vuelve a encender aquí mismo
function estado() {
  const P = PropertiesService.getScriptProperties(), lee = q => JSON.parse(P.getProperty('late-' + q) || '{"t":0,"e":""}'), a = lee('a'), r = lee('r'), ahora = Date.now(); let f = false;
  if ((ahora - a.t > 12e5 || ahora - r.t > 36e5) && ahora - (+P.getProperty('programado') || 0) > 9e5) {
    const candado = LockService.getScriptLock(); if (candado.tryLock(3000)) try { P.setProperty('programado', String(ahora)); programa(); f = true; } finally { candado.releaseLock(); }
  } else if (ahora - a.t > 12e5) f = true;
  return {a: a.t, r: r.t, f: f, e: a.e || r.e, now: ahora};
}

// Ejecuta esta función una vez, después de pegar el código: da los permisos, programa el envío diario y manda un correo de prueba a esta cuenta.
function instalar() {
  programa(); lector(); claves(); revisar();
  try { avisar(); } catch (e) { throw new Error(/\(403\)/.test(e.message) ? 'Primero publica los permisos nuevos en Firebase y luego ejecuta instalar otra vez.' : e.message); }
  MailApp.sendEmail({to: Session.getEffectiveUser().getEmail(), name: 'Textocalendar', subject: 'Textocalendar: correo y notificaciones listos', body: 'El correo diario y las notificaciones quedaron programados. Hoy quedan ' + MailApp.getRemainingDailyQuota() + ' correos.'});
}
