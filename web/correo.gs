// Envía las invitaciones de Textocalendar. Se pega en script.google.com con la cuenta de la app.
// Solo manda correos de invitaciones que ya existen y que creó quien lo pide.
const CLAVE = 'AIzaSyCbvzdpfGcFrPa-_0vw3hxxAgGRE95lXRU', PROYECTO = 'textocalendar-9787e', SITIO = 'https://textocalendarapp.github.io/textocalendar/';
const POR_PERSONA = 20; // correos por persona al día

function doPost(e) {
  try { enviar(JSON.parse(e.postData.contents)); return salida({ok: true}); }
  catch (x) { return salida({ok: false, error: String(x.message || x).slice(0, 120)}); }
}
const salida = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
// Los nombres los escriben personas: se quitan enlaces, etiquetas y saltos de línea, y "algo.com" deja de ser enlace
const limpio = s => String(s || '').replace(/https?:\/\/\S+|www\.\S+/gi, '').replace(/[\r\n<>]+/g, ' ').replace(/\.(?=[a-z]{2})/gi, '. ').replace(/\s+/g, ' ').trim().slice(0, 80);
const escapa = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), html = s => escapa(limpio(s));

function enviar(d) {
  if (!d || !/^[\w-]{20,80}$/.test(d.c || '') || typeof d.t !== 'string') throw new Error('Pedido incompleto');
  // Google confirma quién es
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + CLAVE, {method: 'post', contentType: 'application/json', payload: JSON.stringify({idToken: d.t}), muteHttpExceptions: true});
  const quien = r.getResponseCode() === 200 && (JSON.parse(r.getContentText()).users || [])[0];
  if (!quien || !quien.emailVerified) throw new Error('Cuenta sin confirmar');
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

// Ejecuta esta función una vez para dar permiso y recibir un correo de prueba en esta misma cuenta.
function probar() {
  UrlFetchApp.fetch(SITIO, {muteHttpExceptions: true}); PropertiesService.getScriptProperties().setProperty('cuenta', '{}');
  MailApp.sendEmail({to: Session.getEffectiveUser().getEmail(), name: 'Textocalendar', subject: 'Prueba de Textocalendar', body: '¡Guau! Los correos funcionan. Hoy quedan ' + MailApp.getRemainingDailyQuota() + '.'});
}
