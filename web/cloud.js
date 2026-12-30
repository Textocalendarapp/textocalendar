// Cuentas y guardado en la nube. Lo usa index.html a través de window.TC.
import {initializeApp} from 'firebase/app';
import {initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, browserPopupRedirectResolver, connectAuthEmulator, onAuthStateChanged, GoogleAuthProvider, EmailAuthProvider, signInWithPopup, reauthenticateWithPopup, reauthenticateWithCredential, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, setPersistence, signOut, deleteUser, updatePassword, updateProfile} from 'firebase/auth';
import {initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache, connectFirestoreEmulator, collection, doc, onSnapshot, writeBatch, getDocFromServer, getDocsFromServer, setDoc, updateDoc, deleteField, deleteDoc, serverTimestamp, waitForPendingWrites, terminate, clearIndexedDbPersistence} from 'firebase/firestore';

import {makeProjects} from './projects.js';
import {readPhoto, readInk, readPage, thin, warmUp} from './foto.js';

const $ = id => document.getElementById(id);
const cfg = window.FIREBASE_CONFIG || {}, KINDS = ['meta', 'tasks', 'pages'], MAX = 880000;
let projects = null, code = new URLSearchParams(location.search).get('i') || '', auth, db, user = null, app = null, booted = false, timer = 0, stops = [], leaving = false, tooBig = false;
const shadow = {meta: {}, tasks: {}, pages: {}}; // cómo estaba cada cosa la última vez que coincidió con la nube
const raw = {meta: {}, tasks: {}, pages: {}};    // el texto exacto que hay en la nube

const ERR = {
  'auth/invalid-credential': 'El correo o la contraseña no coinciden.', 'auth/wrong-password': 'El correo o la contraseña no coinciden.', 'auth/user-not-found': 'El correo o la contraseña no coinciden.',
  'auth/email-already-in-use': 'Ese correo ya tiene cuenta. Entra, o recupera tu contraseña.', 'auth/invalid-email': 'Ese correo no parece válido.', 'auth/weak-password': 'Usa una contraseña más larga.', 'auth/password-does-not-meet-requirements': 'Usa una contraseña más larga, con letras y números.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.', 'auth/network-request-failed': 'No hay conexión. Intenta de nuevo.', 'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permítela e intenta de nuevo.',
  'auth/popup-closed-by-user': 'Cerraste la ventana de Google antes de terminar.', 'auth/cancelled-popup-request': '', 'auth/user-disabled': 'Esta cuenta está desactivada.', 'auth/operation-not-allowed': 'Esa forma de entrar aún no está activada.', 'auth/unauthorized-domain': 'Este sitio aún no está autorizado para entrar con Google.',
  'auth/account-exists-with-different-credential': 'Ese correo ya tiene cuenta con contraseña. Entra con ella.', 'auth/user-mismatch': 'Elige la misma cuenta con la que entraste.'};
const explain = e => ERR[e && e.code] ?? 'Algo falló. Intenta de nuevo.';
const plain = f => async (...a) => { try { return await f(...a); } catch (e) { throw new Error(e && e.code ? explain(e) : e.message); } };
const badPass = (p, m) => p.length < 8 || !/\d/.test(p) || !/\p{L}/u.test(p) ? 'La contraseña necesita al menos 8 caracteres, con letras y números.' : p.toLowerCase().includes(m.split('@')[0].toLowerCase()) ? 'No uses tu correo dentro de la contraseña.' : '';

/* ---------- pantalla de entrada ---------- */
let mode = 'in';
const note = (t, ok) => { $('l-msg').textContent = t; $('l-msg').className = ok ? 'ok' : ''; };
const lock = on => document.querySelectorAll('#login button,#login input').forEach(e => { e.disabled = on; });
function setMode(m) {
  mode = m; const up = m === 'up';
  $('l-title').textContent = up ? 'Crear cuenta' : 'Entrar';
  $('l-send').textContent = up ? 'Crear mi cuenta' : 'Entrar';
  $('l-swap').textContent = up ? 'Ya tengo cuenta' : 'Crear una cuenta';
  $('l-forgot').hidden = up; $('l-hint').hidden = !up;
  $('l-pass').autocomplete = up ? 'new-password' : 'current-password'; note('');
}
const screen = s => { $('login').hidden = s === 'app'; $('l-form').hidden = s !== 'form'; $('l-wait').hidden = s !== 'wait'; $('app').hidden = s !== 'app'; };
async function enter(f) {
  lock(true); note('');
  try { const mine = $('l-mine').checked; try { localStorage.setItem('tc-mine', mine ? '1' : '0'); } catch (e) {} await setPersistence(auth, mine ? indexedDBLocalPersistence : browserSessionPersistence); await f(); }
  catch (e) { note(explain(e)); }
  lock(false);
}
function submit(ev) {
  ev.preventDefault(); const m = $('l-mail').value.trim(), p = $('l-pass').value;
  if (!m || !p) return note('Escribe tu correo y tu contraseña.');
  if (mode === 'up') {
    const no = badPass(p, m); if (no) return note(no);
    return enter(async () => { const c = await createUserWithEmailAndPassword(auth, m, p); $('l-pass').value = ''; sendEmailVerification(c.user).catch(() => {}); });
  }
  return enter(async () => { await signInWithEmailAndPassword(auth, m, p); $('l-pass').value = ''; });
}
async function forgot() {
  const m = $('l-mail').value.trim(); if (!m) return note('Escribe tu correo arriba y vuelve a tocar.');
  lock(true); try { await sendPasswordResetEmail(auth, m); note('Si ese correo tiene cuenta, te llegará un enlace. Mira también en no deseados.', true); }
  catch (e) { e.code === 'auth/user-not-found' ? note('Si ese correo tiene cuenta, te llegará un enlace. Mira también en no deseados.', true) : note(explain(e)); }
  lock(false);
}

/* ---------- guardar y recibir ---------- */
const pack = () => {
  const {tasks, pages, secs, contacts, dayStart, dayEnd, noLunch, phone, name, photo, ritmo, curso, paises, noHint, work, look, start, vista, vistaP} = app.data;
  return {meta: {settings: JSON.stringify({secs, contacts, dayStart, noLunch: !!noLunch, phone, name, photo, dayEnd, ritmo, curso, paises, noHint, work, look, start, vista, vistaP})}, tasks: Object.fromEntries(tasks.map(t => [t.id, JSON.stringify(t)])), pages: Object.fromEntries(pages.map(p => [p.id, JSON.stringify(p)]))};
};
// Nunca espera más de 5 segundos. Mientras se escribe a mano (slow) sube cada 8, porque cada trazo ya quedó en el aparato
let since = 0;
function save(slow) { if (!booted || leaving) return; if (slow === true) { if (!timer) timer = setTimeout(flush, 8000); return; } since ||= Date.now(); clearTimeout(timer); timer = setTimeout(flush, Math.max(0, Math.min(700, since + 5000 - Date.now()))); }
function flush() { pushSoon();
  clearTimeout(timer); timer = since = 0; if (!booted || leaving) return;
  const now = pack(), ops = []; tooBig = false;
  for (const k of KINDS) {
    for (const id in now[k]) if (now[k][id] !== shadow[k][id]) { if (new Blob([now[k][id]]).size > MAX) { tooBig = true; continue; } ops.push([k, id, now[k][id]]); }
    for (const id in shadow[k]) if (!(id in now[k])) ops.push([k, id, null]);
  }
  let size = 0, group = []; const send = () => {
    if (!group.length) return; const b = writeBatch(db), mine = group; group = []; size = 0;
    for (const [k, id, j] of mine) { const r = doc(db, 'users', user.uid, k, id); if (j === null) { b.delete(r); delete shadow[k][id]; delete raw[k][id]; } else { b.set(r, {j, u: serverTimestamp()}); shadow[k][id] = raw[k][id] = j; } }
    b.commit().then(status, () => { for (const [k, id] of mine) { delete shadow[k][id]; delete raw[k][id]; } app.warn('No se pudo guardar el último cambio en tu cuenta. Revisa tu conexión y vuelve a intentarlo.'); });
  };
  for (const o of ops) { const n = o[2] ? o[2].length : 0; if (group.length >= 400 || size + n > 4e6) send(); group.push(o); size += n; } send(); status();
}
const status = () => { if (app && booted) app.warn(tooBig ? 'Una página del cuaderno es demasiado grande para guardarla. Divídela en dos.' : navigator.onLine === false ? 'Sin conexión. Tus cambios se guardarán en tu cuenta cuando vuelva.' : ''); };
function receive(k, snap) {
  let changed = false; const now = pack();
  for (const c of snap.docChanges()) {
    if (c.doc.metadata.hasPendingWrites) continue; const id = c.doc.id, dirty = id in shadow[k] && now[k][id] !== shadow[k][id];
    if (c.type === 'removed') { if (!(id in raw[k]) || dirty) continue; delete raw[k][id]; delete shadow[k][id]; app.drop(k, id); changed = true; continue; }
    const j = c.doc.data().j; if (j === raw[k][id]) continue; raw[k][id] = j; if (dirty) continue;
    let o; try { o = JSON.parse(j); } catch (e) { continue; } const got = app.put(k, id, o); shadow[k][id] = k === 'meta' ? pack().meta.settings : got ? JSON.stringify(got) : j; changed = true;
  }
  if (changed && booted) { app.quiet(); pushSoon(); }
}
function listen() {
  screen('wait'); const first = {}, held = {meta: [], tasks: [], pages: []};
  const slow = setTimeout(() => { $('l-wait').textContent = 'Está tardando. La primera vez necesitas conexión a internet.'; }, 9000);
  const boot = () => {
    if (booted || KINDS.some(k => !first[k])) return; const cached = !first.meta.empty; if (!cached && KINDS.some(k => first[k].metadata.fromCache)) return;
    clearTimeout(slow); for (const k of KINDS) held[k].forEach(s => receive(k, s)); booted = true; screen('app'); app.ready(); status(); if (!shadow.meta.settings) flush();
    projects = makeProjects({db, me, token: () => user.getIdToken(), mailUrl: cfg.mailUrl || '', app, changed: items => { pushSoon(); if (items) return; clearTimeout(boardT); boardT = setTimeout(syncDaily, 2500); }}); pushStart(); fresh().then(() => { projects.start(); if (code) { history.replaceState(null, '', location.pathname); projects.arrive(code); code = ''; } });
  };
  for (const k of KINDS) stops.push(onSnapshot(collection(db, 'users', user.uid, k), {includeMetadataChanges: true}, s => { first[k] = s; if (booted) receive(k, s); else { held[k].push(s); boot(); } }, e => { if (leaving) return; clearTimeout(slow); if (booted) app.warn('Se cortó la conexión con tu cuenta. Recarga la página.'); else { $('l-wait').textContent = 'No se pudo abrir tu agenda. Recarga la página.'; console.error(e.code); } }));
}

/* ---------- cuenta ---------- */
const wipe = async () => { stops.forEach(f => f()); stops = []; try { await terminate(db); await clearIndexedDbPersistence(db); } catch (e) {} };
async function out(force) {
  flush(); const ok = await Promise.race([waitForPendingWrites(db).then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 4000))]);
  if (!ok && !force) return false; if (ok && pushR) await Promise.race([unhook().catch(() => {}), new Promise(r => setTimeout(r, 4000))]); leaving = true; app.forget(); await wipe(); await signOut(auth); location.reload(); return true;
}
// ---------- correo diario ----------
const mine = () => doc(db, 'diario', user.uid);
async function askMail(q) {
  let j; try { const r = await fetch(cfg.mailUrl, {method: 'POST', body: JSON.stringify({q, t: await user.getIdToken(true)})}); j = await r.json(); } catch (e) { throw new Error('No hay conexión con el correo. Intenta de nuevo en un momento.'); }
  if (!j.ok || q === 'lector' && !j.r) throw new Error(j.error === 'Pedido incompleto' || j.ok ? 'El servicio de correo todavía no está actualizado.' : j.error || 'El correo no respondió.'); return j;
}
const daily = {
  get: async () => { let d; try { d = await getDocFromServer(mine()); } catch (e) { if (e.code === 'permission-denied') return {on: false, h: 7}; throw e; } return d.exists() ? {on: d.data().m !== false, h: d.data().h} : {on: false, h: 7}; },
  on: async h => { const {r} = await askMail('lector'), base = {r, h, z: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota', e: user.email.toLowerCase(), u: serverTimestamp()}; try { const p = projects.boards(); await projects.lend(r, Object.keys(p)); const old = await getDocFromServer(mine()); await setDoc(mine(), {...base, p: await withLook(p), ...(old.exists() && 'm' in old.data() ? {m: true} : {})}, {merge: true}); } catch (e) { if (e.code !== 'permission-denied') throw e; await setDoc(mine(), base); } },
  off: async all => { const d = await getDocFromServer(mine()); if (all !== true && d.exists() && 'm' in d.data() && await devices(d.data().r)) return setDoc(mine(), {m: false, u: serverTimestamp()}, {merge: true}); if (d.exists() && projects) await projects.unlend(d.data().r, boardsIn(d.data().p)); await deleteDoc(mine()); }, now: () => askMail('ahora')
};
// Mi logo o mascota y mi color, para que el correo diario salga igual que mi app. Va en p con una clave que no puede ser de un proyecto
let badgeK = '', badgeV = null;
async function withLook(p) { const l = app.data.look, k = JSON.stringify(l || ''); if (k !== badgeK) { badgeV = await app.badge(l); badgeK = k; } const q = Object.fromEntries(Object.entries(p).slice(0, 79)); return badgeV ? {...q, '~': badgeV} : q; }
const boardsIn = p => Object.keys(p || {}).filter(k => k !== '~');
// Si entro o salgo de un proyecto, o cambia de nombre, el correo diario se entera
let boardT = 0;
async function syncDaily() {
  if (!cfg.mailUrl || leaving || !projects || !projects.settled()) return;
  try {
    const d = await getDocFromServer(mine()); if (!d.exists()) return; const x = d.data(), p = projects.boards(), q = await withLook(p), flat = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k].o, o[k].c, o[k].n, o[k].a, o[k].i, o[k].x]));
    if (x.p && flat(q) === flat(x.p)) return; await projects.lend(x.r, Object.keys(p).filter(k => !x.p || !x.p[k])); await setDoc(mine(), {p: q, u: serverTimestamp()}, {mergeFields: ['p', 'u']});
  } catch (e) { console.warn('correo diario', e.code || e.message); }
}
// ---------- notificaciones en el teléfono ----------
const box = r => doc(db, 'avisos', r, 'gente', user.uid), SETUP = 'Falta publicar los permisos nuevos en Firebase.';
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const engine = () => navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready);
const mySub = async () => { if (!canPush()) return null; const g = await navigator.serviceWorker.getRegistration(); return g ? g.pushManager.getSubscription() : null; };
const tag = async s => 'd' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.endpoint)))].slice(0, 12).map(n => n.toString(16).padStart(2, '0')).join('');
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), raw64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const card = s => ({e: s.endpoint, p: b64(s.getKey('p256dh')), a: b64(s.getKey('auth'))});
const devices = async r => { try { const d = await getDocFromServer(box(r)); return d.exists() ? Object.keys(d.data().s || {}).length : 0; } catch (e) { return 0; } };
let pushR = '', lead = 10, pushT = 0, known = null, keyP = null;
const key = () => keyP ||= askMail('clave').then(j => { if (!j.k) throw new Error('El servicio de correo todavía no está actualizado.'); return j; }).catch(e => { keyP = null; throw e; });
const denied = e => { throw e.code === 'permission-denied' ? new Error(SETUP) : e; };
async function pushGet() {
  const s = await mySub(), d = await getDocFromServer(mine()).catch(e => { if (e.code === 'permission-denied') return null; throw e; }), x = d && d.exists() ? d.data() : {}, o = {can: canPush(), blocked: canPush() && Notification.permission === 'denied', a: x.a ?? 10, b: x.b !== false, h: x.h ?? 7, n: 0, here: false};
  if (x.r) { const g = await getDocFromServer(box(x.r)).catch(() => null), l = g && g.exists() ? g.data().s || {} : {}; o.n = Object.keys(l).length; o.here = !!s && (await tag(s)) in l; if (o.n) { await pushGo(); let k = known; if (!k) try { k = JSON.parse(g.data().l || '[]'); } catch (e) {} o.l = ahead(k); } } if (o.can && user.emailVerified) key().catch(() => {}); return o;
}
async function pushOn(o) {
  // El permiso se pide de primero: Safari solo lo acepta justo después del toque
  if (await Notification.requestPermission() !== 'granted') throw new Error('No diste permiso para las notificaciones. Puedes darlo en los ajustes de tu aparato.');
  const {r, k} = await key(), g = await engine(); let s = await g.pushManager.getSubscription();
  if (s && s.options && s.options.applicationServerKey && b64(s.options.applicationServerKey) !== k) { await s.unsubscribe(); s = null; }
  if (!s) try { s = await g.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: raw64(k)}); } catch (e) { throw new Error('Este aparato no pudo encender las notificaciones. Cierra la app, ábrela otra vez e intenta de nuevo.'); }
  const d = await getDocFromServer(mine()).catch(denied), x = d.exists() ? d.data() : null, p = projects.boards(), id = await tag(s);
  await projects.lend(r, Object.keys(p)).catch(denied);
  await setDoc(mine(), {r, h: o.h, z: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota', e: user.email.toLowerCase(), p, m: x ? x.m !== false : false, b: x ? x.b !== false : true, a: x && x.a !== undefined ? x.a : o.a, u: serverTimestamp()}).catch(denied);
  await setDoc(box(r), {s: {[id]: card(s)}, u: serverTimestamp()}, {merge: true}).catch(denied); try { localStorage.setItem('tc-aparato', id); } catch (e) {}
  pushR = r; lead = x && x.a !== undefined ? x.a : o.a; known = null; await pushSync(); return {l: ahead(known), here: true, n: await devices(r), b: x ? x.b !== false : true, a: lead};
}
async function unhook() { // quita este aparato
  const s = await mySub(); let id = s ? await tag(s) : ''; try { id ||= localStorage.getItem('tc-aparato') || ''; localStorage.removeItem('tc-aparato'); } catch (e) {}
  if (pushR && id) await updateDoc(box(pushR), {['s.' + id]: deleteField(), u: serverTimestamp()}).catch(() => {}); if (s) await s.unsubscribe().catch(() => {}); return pushR ? devices(pushR) : 0;
}
async function pushOff() { const n = await unhook(); if (!n && pushR) { const d = await getDocFromServer(mine()); if (d.exists() && d.data().m === false) await daily.off(true); await deleteDoc(box(pushR)).catch(() => {}); pushR = ''; } return {here: false, n}; }
const pushSet = async v => { await setDoc(mine(), {...v, u: serverTimestamp()}, {merge: true}).catch(denied); if (v.a !== undefined) { lead = v.a; known = sent(); await pushSync(); } };
const pushGo = () => { pushT = 0; return pushSync().catch(e => console.warn('avisos', e.code || e.message)); };
function pushSoon() { if (!pushR || leaving) return; clearTimeout(pushT); pushT = setTimeout(pushGo, 1500); }
// Si cierran la app, no se espera: los avisos pendientes salen ya
function pushNow() { if (pushT) { clearTimeout(pushT); pushGo(); } }
const sent = () => (known || []).filter(o => String(o.k).startsWith('s:') && o.t <= Date.now()), ahead = l => (l || []).filter(o => o.t > Date.now());
// Deja en la nube los próximos avisos. El servicio de Textocalendar los envía a su hora
async function pushSync() {
  if (!pushR || !projects || leaving) return; if (!projects.settled()) return pushSoon();
  if (!known) { const d = await getDocFromServer(box(pushR)); try { known = JSON.parse(d.data().l || '[]'); } catch (e) { known = []; } }
  const l = app.reminders(lead, known), j = JSON.stringify(l); if (j === JSON.stringify(known) && l.length) return;
  await setDoc(box(pushR), {l: j, n: (l.find(o => o.t > Date.now() - 6e5) || {t: 0}).t, u: serverTimestamp()}, {merge: true}); known = l;
}
async function pushStart() {
  if (!cfg.mailUrl) return;
  // Si las enciendo en otro aparato con esta ventana abierta, esta también empieza a programar avisos
  let liveT = 0; stops.push(onSnapshot(mine(), d => { const x = d.exists() ? d.data() : {}; clearTimeout(liveT); if (leaving || !x.r || x.b === undefined) return; if (pushR === x.r) { if ((x.a ?? 10) !== lead) { lead = x.a ?? 10; known = null; pushSoon(); } return; } liveT = setTimeout(async () => { if (!pushR && await devices(x.r)) { pushR = x.r; lead = x.a ?? 10; known = null; pushSoon(); } }, 4000); }, () => {}));
  try {
    const d = await getDocFromServer(mine()); if (d.exists()) wake(); if (!d.exists() || d.data().b === undefined) return; const x = d.data(), g = await getDocFromServer(box(x.r)); if (!g.exists() || !Object.keys(g.data().s || {}).length) return;
    pushR = x.r; lead = x.a ?? 10; pushSoon();
    // El aparato a veces cambia de dirección: se actualiza al abrir
    let id = ''; try { id = localStorage.getItem('tc-aparato') || ''; } catch (e) {} if (!id) return; const s = await mySub(); if (s) engine().catch(() => {}); if (!s || await tag(s) === id && id in g.data().s) return;
    const now = await tag(s); await setDoc(box(x.r), {s: {[now]: card(s)}, u: serverTimestamp()}, {merge: true}); if (now !== id) { await updateDoc(box(x.r), {['s.' + id]: deleteField(), u: serverTimestamp()}); localStorage.setItem('tc-aparato', now); }
  } catch (e) { console.warn('avisos', e.code || e.message); }
}
// Al abrir la app, cada pocas horas, comprueba que el envío automático siga vivo; si no, el servicio se enciende solo
function wake() { let t = 0; try { t = +localStorage.getItem('tc-pulso') || 0; } catch (e) {} if (Date.now() - t < 108e5 || !user.emailVerified) return; askMail('estado').then(() => localStorage.setItem('tc-pulso', Date.now())).catch(() => {}); }
async function erase(pass) {
  if (user.providerData.some(p => p.providerId === 'google.com')) await reauthenticateWithPopup(user, new GoogleAuthProvider());
  else await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass));
  if (projects) await projects.leaveAll();
  leaving = true; clearTimeout(timer);
  try { for (const k of KINDS) { const s = await getDocsFromServer(collection(db, 'users', user.uid, k)); for (let i = 0; i < s.docs.length; i += 400) { const b = writeBatch(db); s.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); } } await unhook().catch(() => {}); if (pushR) await deleteDoc(box(pushR)).catch(() => {}); await daily.off(true).catch(() => {}); await deleteUser(user); }
  catch (e) { leaving = false; throw e; }
  await wipe(); location.reload();
}
const byGoogle = () => user.providerData.some(p => p.providerId === 'google.com');
const me = () => user ? {uid: user.uid, name: user.displayName || '', email: user.email || '', photo: /^https:\/\/lh3\.googleusercontent\.com\//.test(user.photoURL || '') ? user.photoURL : '', google: byGoogle(), verified: user.emailVerified} : {};
async function newPass(old, p) { const no = badPass(p, user.email); if (no) throw new Error(no); await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, old)); await updatePassword(user, p); }
// Si confirmó el correo y solo recargó, el permiso guardado todavía dice que no: se renueva antes de abrir Proyectos
const fresh = () => user.emailVerified ? Promise.race([user.getIdTokenResult().then(r => r.claims.email_verified ? 0 : user.getIdToken(true)), new Promise(r => setTimeout(r, 4000))]).catch(() => {}) : Promise.resolve();
const refresh = async () => { await user.reload(); await user.getIdToken(true); return user.emailVerified; };

window.TC = {branded: () => { clearTimeout(boardT); boardT = setTimeout(syncDaily, 1500); }, push: cfg.mailUrl ? {get: plain(pushGet), on: plain(pushOn), off: plain(pushOff), set: plain(pushSet), test: plain(() => askMail('prueba')), state: plain(() => askMail('estado')), sync: plain(async () => { await pushSync(); return ahead(known); })} : null, save, me, readPhoto, readInk, readPage, thin, warmUp, daily: cfg.mailUrl ? {get: plain(daily.get), on: plain(daily.on), off: plain(daily.off), now: plain(daily.now)} : null, projects: {view: () => projects ? projects.view() : [], todo: all => projects ? projects.todo(all) : [], any: () => !!projects && projects.any(), looks: () => projects ? projects.looks() : [], change: (t, x) => projects.change(t, x), wait: (t, e, s) => projects.wait(t, e, s), times: t => projects.times(t), setTimes: (t, x) => projects.setTimes(t, x), editing: () => !!projects && projects.editing(), mark: (t, s) => projects.mark(t, s), visit: t => projects.visit(t), title: () => projects && projects.title(), look: () => projects && projects.look(), home: () => projects && projects.home(), pending: () => projects ? projects.pendingCount() : 0}, out: f => out(f), erase: plain(erase), newPass: plain(newPass), reset: plain(() => sendPasswordResetEmail(auth, user.email)), verify: plain(() => sendEmailVerification(user)), refresh: plain(refresh), named: n => updateProfile(user, {displayName: n}).catch(() => {}), attach(a) { app = a; begin(); }};
function begin() {
  if (window.top !== window.self) { screen('wait'); $('l-wait').textContent = 'Abre Textocalendar en su propia pestaña para entrar.'; return; }
  if (!cfg.apiKey) { screen('wait'); $('l-wait').textContent = 'Falta conectar el proyecto de Firebase en config.js.'; return; }
  const fb = initializeApp(cfg);
  auth = initializeAuth(fb, {persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence], popupRedirectResolver: browserPopupRedirectResolver}); auth.languageCode = 'es';
  if (cfg.emulator) connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
  $('l-form').onsubmit = submit; $('l-swap').onclick = () => setMode(mode === 'in' ? 'up' : 'in'); $('l-forgot').onclick = forgot;
  $('l-google').onclick = () => enter(() => { const g = new GoogleAuthProvider(); g.setCustomParameters({prompt: 'select_account'}); return signInWithPopup(auth, g); });
  $('l-see').onclick = () => { const s = $('l-pass').type === 'password'; $('l-pass').type = s ? 'text' : 'password'; $('l-see').textContent = s ? 'Ocultar' : 'Ver'; };
  setMode('in'); screen('wait'); if (/^[\w-]{20,80}$/.test(code)) { $('l-invite').hidden = false; } else code = '';
  onAuthStateChanged(auth, u => {
    if (leaving) return; if (user && (!u || u.uid !== user.uid)) { leaving = true; location.reload(); return; }
    if (!u) return screen('form'); if (user) return; user = u;
    let mine = true; try { mine = localStorage.getItem('tc-mine') !== '0'; } catch (e) {}
    db = initializeFirestore(fb, {localCache: mine ? persistentLocalCache({tabManager: persistentMultipleTabManager()}) : memoryLocalCache()});
    if (cfg.emulator) connectFirestoreEmulator(db, '127.0.0.1', 8085); listen();
  });
}
addEventListener('online', status); addEventListener('offline', status);
document.addEventListener('visibilitychange', () => { if (!document.hidden) return; if (timer) flush(); pushNow(); }); addEventListener('pagehide', () => { if (timer) flush(); pushNow(); });
