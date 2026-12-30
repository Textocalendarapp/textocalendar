// Organizaciones: organización → comité o área → proyecto → tarea, con su categoría. Los permisos los hace cumplir firestore.rules.
import {collection, doc, query, where, onSnapshot, writeBatch, updateDoc, setDoc, deleteDoc, getDoc, getDocs, getCountFromServer, serverTimestamp, arrayUnion, arrayRemove, deleteField, Timestamp} from 'firebase/firestore';
import {unpack, pack, covers, label} from './horas.mjs';

const STATES = ['Por hacer', 'En curso', 'Atascado', 'Hecho'], DONE = 3, DAYS = 7;
const uniq = a => [...new Set(a)], same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const newId = () => [...crypto.getRandomValues(new Uint8Array(18))].map(n => n.toString(16).padStart(2, '0')).join('');
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);

export function makeProjects({db, me, token, mailUrl, app, changed}) {
  const {el, btn, twice, field, pick, lab, dot, svg, link, DOG, PAL, letters, human, isDay, today, mailOk, copyText, go, render} = app.ui, say = app.say, val = id => (app.ui.state[id] || '').trim(), clear = id => { app.ui.state[id] = ''; };
  const S = {screen: 'orgs', org: '', pid: '', tid: '', tab: 'Tablero', item: null, month: today().slice(0, 7), day: today(), role: 'collab', teams: [], kind: 'comite', last: null, denied: false, wrong: ''};
  const D = {orgs: new Map(), invites: new Map(), teams: new Map(), projects: new Map(), items: new Map(), leads: {}}, got = {}, counts = new Map(), healed = new Set(), subs = {};
  const uid = me().uid, col = (...p) => collection(db, ...p), ref = (...p) => doc(db, ...p);
  const oref = () => ref('orgs', S.org), tref = t => ref('orgs', S.org, 'teams', t), pref = p => ref('orgs', S.org, 'projects', p);
  const org = () => D.orgs.get(S.org), leader = () => !!org() && org().leaders.includes(uid), word = () => org() && org().kind === 'area' ? 'área' : 'comité', a = () => word() === 'área' ? 'un área' : 'un comité';
  const myself = () => ({n: (app.who() || me().email.split('@')[0]).slice(0, 60), e: me().email.toLowerCase()});
  const bosses = p => uniq(Object.values(p.boss || {}).flat()), runs = p => leader() || p.admins.includes(uid) || bosses(p).includes(uid);
  // Tablero de tareas generales de un comité: un proyecto con id fijo, así valen los mismos permisos
  const GEN = 'Tareas generales', gid = t => 'gen-' + t, isGen = p => p.teams.length === 1 && p.id === gid(p.teams[0]), full = p => isGen(p) ? GEN + ' de ' + p.tn[p.teams[0]] : p.name;
  const views = p => uniq([...bosses(p), ...p.admins, ...p.collab]);

  const refresh = () => { const f = document.activeElement; if (app.ui.state.tab !== 'Proyectos' || document.querySelector('[data-ok]') || f && f.closest('#view') && (f.tagName === 'SELECT' || /date|time|color/.test(f.type))) return; render(); };
  const oops = e => say(e && e.code === 'permission-denied' ? 'No tienes permiso para eso, o algo cambió. Recarga e intenta de nuevo.' : e && e.code === 'unavailable' ? 'Necesitas conexión para hacer esto.' : e && !e.code && e.message || 'No se pudo guardar. Intenta de nuevo.');
  let busy = false;
  async function run(f, ok) { if (busy) return; if (navigator.onLine === false) return say('Necesitas conexión para hacer esto.'); busy = true; say('Guardando…'); try { const r = await f(); say(typeof r === 'string' ? r : ok || ''); } catch (e) { console.error(e.code || e.message); oops(e); } busy = false; refresh(); }

  /* ---------- escuchar solo lo que se está mirando ---------- */
  function sub(key, q, map, after) {
    if (subs[key.split('|')[0]]?.key === key) return; stop(key.split('|')[0]); map.clear(); got[key.split('|')[0]] = false;
    const off = onSnapshot(q, s => { map.clear(); s.docs.forEach(d => map.set(d.id, {...d.data({serverTimestamps: 'estimate'}), ...(map === D.invites ? {} : {id: d.id})})); got[key.split('|')[0]] = true; if (after) after(); refresh(); },
      e => { got[key.split('|')[0]] = true; if (key.startsWith('orgs')) S.denied = e.code === 'permission-denied'; delete subs[key.split('|')[0]]; refresh(); });
    subs[key.split('|')[0]] = {key, off};
  }
  const stop = k => { if (subs[k]) { subs[k].off(); delete subs[k]; } };
  function start() { sub('orgs', query(col('orgs'), where('members', 'array-contains', uid)), D.orgs, () => { watch(); watchMine(); }); if (me().verified) sub('invites', query(col('invites'), where('email', '==', me().email.toLowerCase())), D.invites); }
  function watch() {
    if (S.org && !org()) { S.org = ''; S.pid = ''; S.screen = 'orgs'; } const l = leader();
    if (!S.org) { ['teams', 'projects', 'items', 'leads'].forEach(stop); return; }
    sub('teams|' + S.org + l, l ? col('orgs', S.org, 'teams') : query(col('orgs', S.org, 'teams'), where('admins', 'array-contains', uid)), D.teams, heal);
    sub('projects|' + S.org + l, l ? col('orgs', S.org, 'projects') : query(col('orgs', S.org, 'projects'), where('viewers', 'array-contains', uid)), D.projects, () => { if (S.pid && !D.projects.has(S.pid) && got.projects) { S.pid = ''; S.screen = 'org'; stop('items'); } heal(); tally(); });
    if (l) { if (!subs.leads || subs.leads.key !== S.org) { stop('leads'); D.leads = {}; subs.leads = {key: S.org, off: onSnapshot(ref('orgs', S.org, 'priv', 'lead'), s => { D.leads = s.exists() ? s.data().pend || {} : {}; refresh(); }, () => {})}; } } else { stop('leads'); D.leads = {}; }
    if (S.pid) sub('items|' + S.org + S.pid, col('orgs', S.org, 'projects', S.pid, 'items'), D.items); else stop('items');
  }
  async function tally(force) { for (const p of D.projects.values()) { const c = counts.get(p.id); if (c && !force) continue; counts.set(p.id, c || {n: 0, d: 0}); const q = col('orgs', S.org, 'projects', p.id, 'items'); try { const [n, d] = await Promise.all([getCountFromServer(q), getCountFromServer(query(q, where('s', '==', DONE)))]); counts.set(p.id, {n: n.data().count, d: d.data().count}); refresh(); } catch (e) { counts.delete(p.id); return; } } }
  // Si cambió quién administra un comité, sus proyectos se ponen al día
  async function heal() { if (!got.teams || !got.projects) return; for (const p of [...D.projects.values()]) for (const t of p.teams) { const T = D.teams.get(t); if (!T || same(p.boss[t] || [], T.admins)) continue; const k = p.id + t + T.admins.join(); if (healed.has(k)) continue; healed.add(k); try { await relink(p, t, T.admins, T.people); } catch (e) { console.error(e.code); } } }
  const relink = (p, t, admins, people) => { const boss = {...p.boss, [t]: admins}, q = {...p, boss}, viewers = views(q), all = {...p.people, ...people}; return updateDoc(pref(p.id), {boss, viewers, people: Object.fromEntries(viewers.filter(u => all[u]).map(u => [u, all[u]]))}); };
  async function setAdmins(t, admins, people) { const T = D.teams.get(t); await updateDoc(tref(t), {admins, people: Object.fromEntries(admins.filter(u => people[u]).map(u => [u, people[u]]))}); for (const p of [...D.projects.values()]) if (p.teams.includes(t)) await relink(p, t, admins, people); return T; }
  const saveProject = (p, x) => { const q = {...p, ...x}, viewers = views(q); return updateDoc(pref(p.id), {...x, viewers, people: Object.fromEntries(viewers.filter(u => q.people[u]).map(u => [u, q.people[u]]))}); };

  /* ---------- categorías: las de la organización van en who.cats, que solo cambia quien lidera; las de un solo proyecto, en sus grupos ---------- */
  const CATS = [{id: 'correo', n: 'Correo', i: '📧', c: 3}, {id: 'publicacion', n: 'Publicación', i: '📣', c: 1}, {id: 'canva', n: 'Canva', i: '🎨', c: 6}, {id: 'video', n: 'Video', i: '🎥', c: 5}, {id: 'evento', n: 'Evento', i: '🗓️', c: 0}, {id: 'capacitacion', n: 'Capacitación', i: '🎓', c: 2}];
  const HINT = {correo: /\b(correos?|e-?mails?|mails?|newsletter|boletin(es)?)\b/, publicacion: /\b(publicar|publicacion(es)?|posts?|reels?|historias?|instagram|facebook|linkedin|blog|redes)\b/, canva: /\b(canva|disenar|disenos?|flyers?|afiches?|banners?|piezas? graficas?|plantillas?|logos?)\b/, video: /\b(videos?|grabar|grabacion|youtube|tiktok)\b/, evento: /\b(eventos?|feria|encuentro|conversatorio|foro|congreso|lanzamiento|logistica)\b/, capacitacion: /\b(capacitacion(es)?|capacitar|talleres|taller|cursos?|webinars?|entrenamiento|formacion|induccion)\b/};
  const NOCAT = {id: '', n: 'Sin categoría', i: '📌', c: 7}, tidy = l => l.filter(g => g && typeof g.id === 'string' && g.id && typeof g.n === 'string').map(g => ({id: g.id, n: g.n.slice(0, 40), i: typeof g.i === 'string' && g.i.length < 9 ? g.i : '📌', c: +g.c || 0}));
  const orgCats = o => { const l = o && o.who && o.who.cats; return Array.isArray(l) ? tidy(l).slice(0, 40) : CATS; }, ownCats = p => tidy(p.groups || []).filter(g => !/^(por organizar|tareas)$/i.test(g.n));
  const catsOf = (o, p) => [...orgCats(o), ...ownCats(p)], catIn = (l, it) => l.find(c => c.id === it.g) || NOCAT;
  const guess = (l, t) => { const q = plain(t), has = n => (' ' + q.replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ').includes(' ' + n + ' '); return (l.find(c => has(plain(c.n))) || l.find(c => HINT[c.id] && HINT[c.id].test(q)) || NOCAT).id; };

  /* ---------- lo que tengo asignado, en todas mis organizaciones ---------- */
  const W = {subs: new Map(), projs: new Map(), items: new Map(), ready: new Set()};
  // De dónde viene una tarea: organización › comité o área › proyecto
  const origin = (o, p) => { const O = D.orgs.get(o), k = O && O.kind === 'area' ? 'Área ' : 'Comité '; return {o: O ? O.name : '', c: Object.values(p.tn || {}).map(n => /^(comit[eé]|[aá]rea)(\s|$)/i.test(n) ? n : k + n).join(' + ').slice(0, 200), n: isGen(p) ? '' : p.name}; };
  const from = (o, p) => { const q = origin(o, p); return [q.o, q.c, q.n].filter(Boolean).join(' › '); };
  const quit = k => { const f = W.subs.get(k); if (f) f(); W.subs.delete(k); W.items.delete(k); W.projs.delete(k); W.ready.delete(k); };
  // Las tareas con una persona responsable están en w; las de varias, en ws
  const hear = (k, f, t) => { const l = W.items.get(k) || {}; l[f] = t.docs.map(d => ({...d.data(), id: d.id})); W.items.set(k, l); changed(true); if (/^(Inicio|Tareas)$/.test(app.ui.state.tab)) app.calm(); };
  const both = (k, o, p) => { quit(k + '/ws'); W.subs.set(k + '/ws', onSnapshot(query(col('orgs', o, 'projects', p.id, 'items'), where('ws', 'array-contains', uid)), t => hear(k, 'ws', t), () => {})); };
  const held = k => { const l = W.items.get(k) || {}; return [...new Map([...(l.w || []), ...(l.ws || [])].filter(i => whoOf(i).includes(uid)).map(i => [i.id, i])).values()]; };
  function watchMine() {
    for (const k of [...W.subs.keys()]) if (!D.orgs.has(k.split('/')[0])) quit(k);
    for (const o of D.orgs.keys()) if (!W.subs.has(o)) W.subs.set(o, onSnapshot(query(col('orgs', o, 'projects'), where('viewers', 'array-contains', uid)), {includeMetadataChanges: true}, s => {
      const l = new Map(s.docs.map(d => [o + '/' + d.id, {...d.data(), id: d.id}])); W.projs.set(o, l); if (!s.metadata.fromCache) W.ready.add(o);
      for (const k of [...W.subs.keys()]) if (k.startsWith(o + '/') && !l.has(k.split('/').slice(0, 2).join('/'))) quit(k);
      for (const [k, p] of l) if (!W.subs.has(k)) W.subs.set(k, onSnapshot(query(col('orgs', o, 'projects', p.id, 'items'), where('w', '==', uid)), t => hear(k, 'w', t), () => quit(k)), both(k, o, p));
      changed(); if (/^(Inicio|Tareas)$/.test(app.ui.state.tab)) app.calm();
    }, () => quit(o)));
    changed();
  }
  const mine = all => [...W.projs].flatMap(([o, l]) => [...l].flatMap(([k, p]) => held(k).filter(i => all || i.s !== DONE).map(it => ({it, o, p, ...unpack(it)}))));
  // Mis tareas de proyecto con la misma forma que las personales, para ordenarlas juntas en Hoy
  const NOW = ['Inicio', 'En proceso', 'Inicio', 'Finalizado'], PR = ['Alta', 'Media', 'Baja'];
  const twin = (it, o, p) => { const {x, n, ic, es = {}} = unpack(it), one = x.sd === x.ed, m = v => +v.slice(0, 2) * 60 + +v.slice(3), len = one && x.st && x.et ? m(x.et) - m(x.st) : 0; const O = D.orgs.get(o), L = catsOf(O, p), c = catIn(L, it), q = origin(o, p); return {orgn: q.o, com: q.c, proj: isGen(p) ? GEN : p.name, cat: {...c, col: color(c.c)}, cats: [NOCAT, ...L], esp: it.s !== DONE && es[uid] || undefined, mine: whoOf(it).includes(uid), ready: ready(it, p), others: p.viewers.filter(u => u !== uid && p.people[u]).sort((a, b) => whoOf(it).includes(b) - whoOf(it).includes(a)).map(u => p.people[u].n), pj: {o, p: p.id, it}, id: 'p:' + it.id, title: it.t, icon: ic, ix: !!ic, notes: n, pri: PR[it.pr ?? 1], status: NOW[it.s], stuck: it.s === 2, start: x.sd, end: x.ed, rem: x.st && x.sd ? x.sd + 'T' + x.st : x.et && x.ed ? x.ed + 'T' + x.et : '', dur: len > 0 ? len : '', people: whoOf(it).filter(u => p.people[u]).map(u => p.people[u]), rep: '', sec: '', from: from(o, p), key: p.id}; };
  const todo = all => mine(all).map(q => twin(q.it, q.o, q.p));
  const change = (t, x) => updateDoc(ref('orgs', t.pj.o, 'projects', t.pj.p, 'items', t.pj.it.id), {...x, at: serverTimestamp()}).catch(oops), times = t => ({...unpack(t.pj.it).x}), setTimes = (t, x) => { const u = unpack(t.pj.it); return change(t, pack(x, u.n, u.ic, u.es)); };
  const looks = () => [...D.orgs.values()].filter(wears).map(o => ({name: o.name, look: wears(o)}));
  // «En espera» es de cada persona: su renglón va en las notas. Al terminar la tarea se borran todos
  const ready = (it, p) => it.s === DONE ? [] : Object.entries(unpack(it).es || {}).filter(([u]) => u !== uid && p.people[u] && whoOf(it).includes(u)).map(([u, e]) => ({u, n: p.people[u].n, ...e}));
  const waiting = it => it.s !== DONE && whoOf(it).includes(uid) && (unpack(it).es || {})[uid];
  const live = t => held(t.pj.o + '/' + t.pj.p).find(i => i.id === t.pj.it.id) || (S.pid === t.pj.p && D.items.get(t.pj.it.id)) || t.pj.it;
  function lines(it, f) { const u = unpack(it), es = {...u.es}; f(es); const q = pack(u.x, u.n, u.ic, es); return {n: q.n, d: q.d}; }
  const wait4 = (t, e, s, who = uid) => { const it = live(t), u = unpack(it); if (e && u.n.length > 2700) { say('Las notas de esta tarea son muy largas. Acórtalas un poco para dejarla en espera.'); return false; } change(t, {...lines(it, es => { if (e) es[who] = e; else delete es[who]; }), ...(s === undefined ? {} : {s})}); };
  const mark = (t, s) => { const it = live(t); return change(t, {s, ...(unpack(it).es ? lines(it, es => { for (const u in es) if (s === DONE || u === uid) delete es[u]; }) : {})}); };
  const visit = t => { go('Proyectos'); S.org = t.pj.o; S.pid = t.pj.p; S.item = {...t.pj.it}; S.screen = 'item'; watch(); render(); };
  // Para el correo diario: mis proyectos con su origen, y el permiso para leer mis tareas en cada uno
  const boards = () => Object.fromEntries([...W.projs].flatMap(([o, l]) => [...l].map(([k, p]) => [k, origin(o, p)])).sort(([a], [b]) => a < b ? -1 : 1).slice(0, 80));
  const board1 = (k, r) => { const [o, p] = k.split('/'); return ref('orgs', o, 'projects', p, 'lector', r); };
  const lend = (r, keys) => Promise.all(keys.map(k => setDoc(board1(k, r), {v: arrayUnion(uid)}, {merge: true})));
  const unlend = (r, keys) => Promise.all(keys.map(k => updateDoc(board1(k, r), {v: arrayRemove(uid)}).catch(() => {})));
  const settled = () => got.orgs === true && [...D.orgs.keys()].every(o => W.ready.has(o));

  /* ---------- invitaciones ---------- */
  const url = c => location.origin + location.pathname + '?i=' + c;
  async function invite(kind, id, role, name) {
    const email = val('g-mail').toLowerCase(); if (!mailOk(email)) return say('Escribe un correo válido.'); if (!me().verified) return say('Primero confirma tu correo en Mi perfil.');
    const here = kind === 'lead' ? org().who : kind === 'team' ? D.teams.get(id).people : D.projects.get(id).people; if (kind !== 'proj' && Object.values(here || {}).some(p => p.e === email)) return say('Esa persona ya está aquí.');
    await run(async () => {
      const code = newId(), b = writeBatch(db), who = myself(), target = kind === 'lead' ? ref('orgs', S.org, 'priv', 'lead') : kind === 'team' ? tref(id) : pref(id);
      b.set(ref('invites', code), {org: S.org, kind, id, role, email, on: name.slice(0, 80), orgn: org().name, by: uid, byn: who.n, exp: Timestamp.fromMillis(Date.now() + DAYS * 864e5)});
      const mark = {e: email, r: role}; if (kind === 'lead') b.set(target, {pend: {[code]: mark}}, {merge: true}); else b.update(target, {['pend.' + code]: mark});
      await b.commit(); clear('g-mail'); S.last = {code, email, name, sent: false};
      if (!mailUrl) return 'Invitación creada. Comparte el enlace.';
      try { const r = await fetch(mailUrl, {method: 'POST', body: JSON.stringify({t: await token(), c: code, m: await app.badge(wears(org()) || app.data.look)})}), j = await r.json(); if (!j.ok) throw new Error(j.error || ''); S.last.sent = true; await (kind === 'lead' ? setDoc(target, {pend: {[code]: {...mark, m: true}}}, {merge: true}) : updateDoc(target, {['pend.' + code + '.m']: true})); return 'Invitación enviada a ' + email + '.'; }
      catch (e) { return 'La invitación quedó creada, pero el correo no salió. Comparte el enlace.'; }
    });
  }
  const cancel = (kind, id, code) => run(async () => { const b = writeBatch(db); if (kind === 'lead') b.set(ref('orgs', S.org, 'priv', 'lead'), {pend: {[code]: deleteField()}}, {merge: true}); else b.update(kind === 'team' ? tref(id) : pref(id), {['pend.' + code]: deleteField()}); const old = await getDoc(ref('invites', code)).catch(() => null); if (!old || old.exists()) b.delete(ref('invites', code)); if (S.last && S.last.code === code) S.last = null; await b.commit(); }, 'Invitación cancelada.');
  async function accept(i) {
    if (!app.who() && !val('g-myname')) return say('Escribe tu nombre para que te reconozcan.'); if (val('g-myname')) { app.setName(val('g-myname')); clear('g-myname'); }
    await run(async () => {
      const b = writeBatch(db), P = myself(), o = ref('orgs', i.org), base = {via: i.id_, ['people.' + uid]: P, ['pend.' + i.id_]: deleteField()};
      b.update(o, {members: arrayUnion(uid), via: i.id_, ...(i.kind === 'lead' ? {leaders: arrayUnion(uid), ['who.' + uid]: P} : {})});
      if (i.kind === 'team') b.update(ref('orgs', i.org, 'teams', i.id), {...base, admins: arrayUnion(uid)});
      if (i.kind === 'proj') b.update(ref('orgs', i.org, 'projects', i.id), {...base, viewers: arrayUnion(uid), ...(i.role === 'admin' ? {admins: arrayUnion(uid), collab: arrayRemove(uid)} : {collab: arrayUnion(uid)})});
      b.delete(ref('invites', i.id_)); await b.commit();
      // Las tareas que ya me esperaban con mi correo
      if (i.kind === 'proj') try { const E = me().email.toLowerCase(), l = await getDocs(query(col('orgs', i.org, 'projects', i.id, 'items'), where('we', 'array-contains', E))); for (const d of l.docs) { const x = d.data(); await updateDoc(d.ref, {...assign(uniq([...whoOf(x), uid]), x.we.filter(e => e !== E), x), at: serverTimestamp()}); } } catch (e) { console.warn(e.code || e.message); }
      if (i.kind === 'team') { const t = await getDoc(ref('orgs', i.org, 'teams', i.id)); for (const p of t.data().projs || []) await updateDoc(ref('orgs', i.org, 'projects', p), {['boss.' + i.id]: arrayUnion(uid), viewers: arrayUnion(uid), ['people.' + uid]: P}).catch(() => {}); }
      ['teams', 'projects'].forEach(stop); S.org = i.org; S.pid = i.kind === 'proj' ? i.id : ''; S.screen = i.kind === 'proj' ? 'proj' : 'org'; S.wrong = ''; watch();
    }, '¡Listo! Ya estás en «' + i.on + '».');
  }

  /* ---------- crear, salir y borrar ---------- */
  const open = (screen, x = {}) => { say(''); Object.assign(S, {last: null}, x, {screen}); clear('g-name'); watch(); render(); scrollTo(0, 0); };
  function newOrg() { const name = val('g-name'); if (!name) return say('Escribe el nombre.'); run(async () => { const r = doc(col('orgs')); await setDoc(r, {name: name.slice(0, 80), kind: S.kind, leaders: [uid], members: [uid], who: {[uid]: myself()}}); clear('g-name'); S.org = r.id; S.screen = 'org'; watch(); }, 'Organización creada.'); }
  function newTeam() { const name = val('g-name'); if (!name) return say('Escribe el nombre.'); run(async () => { await setDoc(doc(col('orgs', S.org, 'teams')), {name: name.slice(0, 80), c: D.teams.size % PAL.length, admins: [], people: {}, projs: [], pend: {}}); clear('g-name'); S.screen = 'org'; }, 'Creado. Tócalo para invitar a quien lo administra.'); }
  function newProject() {
    const name = val('g-name'), teams = S.teams.filter(t => D.teams.has(t)); if (!name) return say('Escribe el nombre.'); if (!teams.length && !leader()) return say('Elige al menos ' + a() + '.');
    run(async () => {
      const r = doc(col('orgs', S.org, 'projects')), b = writeBatch(db), T = teams.map(t => D.teams.get(t)), p = {name: name.slice(0, 80), c: teams.length ? T[0].c : D.projects.size % PAL.length, teams, tn: Object.fromEntries(T.map(t => [t.id, t.name])), boss: Object.fromEntries(T.map(t => [t.id, t.admins])), admins: [uid], collab: [], groups: [], pend: {}, people: Object.assign({}, ...T.map(t => t.people), {[uid]: myself()})};
      p.viewers = views(p); b.set(r, p); teams.forEach(t => b.update(tref(t), {projs: arrayUnion(r.id)})); await b.commit(); clear('g-name'); S.pid = r.id; S.screen = 'proj'; watch();
    }, 'Proyecto creado.');
  }
  const openGeneral = T => run(async () => {
    const id = gid(T.id); if (!D.projects.has(id)) {
      const mine = T.admins.includes(uid), p = {name: GEN, c: T.c, teams: [T.id], tn: {[T.id]: T.name}, boss: {[T.id]: T.admins}, admins: mine ? [] : [uid], collab: [], groups: [], pend: {}, people: {...T.people, ...(mine ? {} : {[uid]: myself()})}}, b = writeBatch(db);
      p.viewers = views(p); b.set(pref(id), p); b.update(tref(T.id), {projs: arrayUnion(id)}); await b.commit();
    }
    S.pid = id; S.tab = 'Tablero'; S.screen = 'proj'; watch();
  });
  async function dropProject(o, id, teams) { const it = await getDocs(col('orgs', o, 'projects', id, 'items')); for (let i = 0; i < it.docs.length; i += 400) { const b = writeBatch(db); it.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); } await deleteDoc(ref('orgs', o, 'projects', id)); for (const t of teams || []) await updateDoc(ref('orgs', o, 'teams', t), {projs: arrayRemove(id)}).catch(() => {}); }
  async function dropOrg(o) { const ps = await getDocs(col('orgs', o, 'projects')); for (const p of ps.docs) await dropProject(o, p.id); for (const t of (await getDocs(col('orgs', o, 'teams'))).docs) await deleteDoc(t.ref); await deleteDoc(ref('orgs', o, 'priv', 'lead')); await deleteDoc(ref('orgs', o)); }
  async function leaveProject(o, p) { const q = {...p, admins: p.admins.filter(u => u !== uid), collab: p.collab.filter(u => u !== uid)}, viewers = views(q), people = {...p.people}; if (!viewers.includes(uid)) delete people[uid]; await updateDoc(ref('orgs', o, 'projects', p.id), {admins: q.admins, collab: q.collab, viewers, people}); }
  async function leaveOrg(o, O) {
    const l = O.leaders.includes(uid); if (l && O.leaders.length === 1) { if (O.members.length > 1) throw new Error('Eres la única persona que lidera «' + O.name + '». Invita a otra líder o borra la organización primero.'); return dropOrg(o); }
    const mine = async (k, f) => (await getDocs(query(col('orgs', o, k), where(f, 'array-contains', uid)))).docs.map(d => ({id: d.id, ...d.data()}));
    for (const t of await mine('teams', 'admins')) { const admins = t.admins.filter(u => u !== uid), people = {...t.people}; delete people[uid]; await updateDoc(ref('orgs', o, 'teams', t.id), {admins, people}); for (const p of await mine('projects', 'viewers')) if (p.teams.includes(t.id)) { const q = {...p, boss: {...p.boss, [t.id]: admins}}; await updateDoc(ref('orgs', o, 'projects', p.id), {boss: q.boss, viewers: views(q), people: Object.fromEntries(Object.entries(p.people).filter(([u]) => views(q).includes(u)))}); } }
    for (const p of await mine('projects', 'viewers')) await leaveProject(o, p);
    await updateDoc(ref('orgs', o), {members: O.members.filter(u => u !== uid), leaders: O.leaders.filter(u => u !== uid), who: Object.fromEntries(Object.entries(O.who).filter(([u]) => u !== uid))});
  }
  async function leaveAll() { let s; try { s = await getDocs(query(col('orgs'), where('members', 'array-contains', uid))); } catch (e) { if (e.code === 'permission-denied') return; throw e; } const l = s.docs.map(d => [d.id, d.data()]), stuck = l.find(([, O]) => O.leaders.length === 1 && O.leaders[0] === uid && O.members.length > 1); if (stuck) throw new Error('Eres la única persona que lidera «' + stuck[1].name + '». Invita a otra líder o borra la organización primero.'); for (const [o, O] of l) await leaveOrg(o, O); if (me().verified) for (const i of (await getDocs(query(col('invites'), where('email', '==', me().email.toLowerCase())))).docs) await deleteDoc(i.ref); }
  // Responsables: w es la primera persona y ws la lista completa cuando son varias. we son correos invitados que aún no entran
  const whoOf = it => it.ws ? it.ws : it.w ? [it.w] : [];
  const assign = (l, inv = [], it = {}) => ({w: l[0] || '', ...(l.length > 1 || it.ws ? {ws: l.slice(0, 20)} : {}), ...(inv.length || it.we ? {we: inv.slice(0, 20)} : {})});
  const NEW = ['ws', 'we', 'pr'], store = (r, x, make) => { const f = y => make ? setDoc(r, {...y, at: serverTimestamp()}) : updateDoc(r, {...y, at: serverTimestamp()}); return f(x).catch(e => { if (e.code !== 'permission-denied' || !NEW.some(k => k in x)) return oops(e); const y = {...x}; NEW.forEach(k => delete y[k]); return f(y).then(() => say('Guardé la tarea, pero sin prioridad y con una sola persona. Falta publicar los permisos nuevos en Firebase.'), oops); }); };
  const setItem = (it, x) => store(ref('orgs', S.org, 'projects', S.pid, 'items', it.id), x);
  const plain = v => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), finder = p => n => p.viewers.find(u => p.people[u] && [p.people[u].n, p.people[u].n.split(' ')[0], p.people[u].e].some(v => plain(v) === plain(n)));
  function addItem(g, id = 'n-' + g, more = {}) {
    const raw = val(id); if (!raw) return say('Escribe la tarea.'); const x = app.read(raw) || {title: raw, notes: '', people: []}, p = D.projects.get(S.pid), who = (x.people || []).map(q => q.n);
    // Si nombra a alguien del proyecto, queda como responsable
    const hit = finder(p), ws = uniq(who.map(hit).filter(Boolean)), rest = who.filter(n => !hit(n)), pr = PR.indexOf(x.pri), tm = x.start || x.end || x.rem ? app.formTimes(x) : {sd: '', st: '', ed: '', et: '', alarm: ''};
    const {d, n} = pack(tm, [tm.alarm && 'Aviso: ' + human(tm.alarm.slice(0, 10)) + ' ' + tm.alarm.slice(11), !tm.st && +x.dur > 0 && 'Duración: ' + app.span(x.dur), rest.length > 0 && 'Responsables: ' + rest.join(', '), x.notes].filter(Boolean).join('\n'));
    clear(id); store(doc(col('orgs', S.org, 'projects', S.pid, 'items')), {t: x.title.slice(0, 200), g: g === null ? guess(catsOf(org(), p), x.title) : g, s: 0, ...assign(ws), ...(pr === 0 || pr === 2 ? {pr} : {}), d, n, o: Date.now(), by: uid, ...more}, true); app.log(raw + '  (' + full(p) + ')'); render(); if (d) say('Agregada para ' + human(d) + '.');
  }

  /* ---------- piezas de pantalla ---------- */
  const color = i => PAL[(+i || 0) % PAL.length], hue = u => PAL[[...u].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % PAL.length];
  const face = (u, P) => { const e = el('span', {className: 'who', title: P ? P.n : ''}, P ? letters(P.n).toUpperCase() : '·'); if (P) e.style.background = `color-mix(in srgb, ${hue(u)} 55%, #fff)`; return e; };
  const faces = (list, people) => el('span', {className: 'faces'}, ...list.slice(0, 5).map(u => face(u, people[u])), list.length > 5 && el('span', {className: 'who', textContent: '+' + (list.length - 5)}));
  const tint = (e, c) => { e.style.setProperty('--c', c); return e; };
  const card = (...k) => el('div', {className: 'card'}, ...k), info = t => el('small', {textContent: t}), dog = (...t) => el('div', {className: 'hi'}, app.pet(), el('div', {className: 'say'}, ...t));
  const form = (id, ph, t, f) => el('form', {className: 'row', onsubmit: e => { e.preventDefault(); f(); }}, field(id, {placeholder: ph, className: 'grow', maxLength: 80, aria: {label: ph}}), el('button', {type: 'submit', className: 'p', textContent: t}));
  const seg = (list, cur, f) => el('div', {className: 'seg'}, ...list.map(([k, t]) => btn(t, () => { f(k); render(); }, '', {pressed: k === cur})));
  function inviting(kind, id, name, roles) {
    const L = S.last; return el('form', {className: 'note inv', onsubmit: e => { e.preventDefault(); invite(kind, id, roles ? S.role : 'admin', name); }}, el('h3', {style: 'margin:4px 0 8px', textContent: 'Invitar a alguien'}), field('g-mail', {type: 'email', placeholder: 'correo@ejemplo.com', autocapitalize: 'none', autocomplete: 'off', aria: {label: 'Correo de la persona'}, style: 'width:100%'}),
      roles && el('div', {className: 'row'}, ...[['admin', 'Administra'], ['collab', 'Colabora']].map(([k, t]) => btn(t, () => { S.role = k; render(); }, '', {pressed: S.role === k}))),
      el('div', {className: 'row'}, el('button', {type: 'submit', className: 'p', style: 'flex:1', textContent: mailUrl ? '📧 Enviar invitación' : '🔗 Crear invitación'})),
      L && el('div', {}, el('p', {textContent: (L.sent ? 'Correo enviado a ' : 'Invitación lista para ') + L.email + '.'}), ...share(L.code, L.name)));
  }
  const share = (code, name) => [el('div', {className: 'row'}, link('📲 WhatsApp', 'https://wa.me/?text=' + encodeURIComponent('Te invité a «' + name + '» en Textocalendar. Entra con el correo que invité: ' + url(code))), btn('🔗 Copiar enlace', () => copyText(url(code), 'Enlace copiado.')))];
  const pending = (kind, id, pend, name) => Object.entries(pend || {}).map(([c, i]) => el('div', {className: 'mb'}, el('span', {className: 'who'}, '?'), el('div', {className: 'grow'}, el('b', {textContent: i.e}), el('small', {textContent: (i.m ? 'Correo enviado' : 'Invitación creada') + (i.r === 'collab' ? ' · colabora' : ' · administra')})), btn('🔗', () => copyText(url(c), 'Enlace copiado.'), 'i', {label: 'Copiar enlace de ' + i.e}), btn('🗑️', () => cancel(kind, id, c), 'i', {label: 'Cancelar invitación de ' + i.e})));
  const member = (u, P, right) => el('div', {className: 'mb'}, face(u, P), el('div', {className: 'grow'}, el('b', {textContent: (P ? P.n : 'Alguien') + (u === uid ? ' (tú)' : '')}), el('small', {textContent: P ? P.e : ''})), right);
  // El logo y los colores van dentro de «who», que las reglas solo dejan cambiar a quien lidera; «look» no puede chocar con el id de una persona
  const LK = {a: '#1c4fa0', b: '#f08a8a', f: '#fdfefe', t: null, logo: '', m: '', ic: {}}, clean = l => { const v = app.okLook(l); if (v) { delete v.n; delete v.k; } return v; };
  const wears = o => clean(o && o.who && o.who.look);
  const look = () => { const o = S.screen !== 'orgs' && org(), l = o && (S.screen === 'look' && S.look || wears(o)); return l ? {...l, name: o.name} : null; };
  const known = () => { const m = {...(org().who || {})}; delete m.look; delete m.cats; for (const t of D.teams.values()) Object.assign(m, t.people); for (const p of D.projects.values()) Object.assign(m, p.people); return m; };
  const wait = t => el('p', {className: 'soft', textContent: t || 'Cargando…'});

  /* ---------- pantallas ---------- */
  function orgs() {
    if (S.denied) return [dog('Las organizaciones todavía no están activadas.'), card(el('p', {textContent: 'Falta un paso de quien administra Textocalendar: publicar las reglas nuevas en Firebase.'}))];
    const v = []; if (!me().verified) v.push(dog('Primero confirma tu correo, para saber que eres tú.'), card(el('p', {textContent: 'Te enviamos un correo a ' + me().email + ' cuando creaste la cuenta. Ábrelo y toca el enlace.'}), el('div', {className: 'row'}, btn('Ya lo confirmé', () => window.TC.refresh().then(ok => { if (ok) start(); render(); say(ok ? '¡Listo! Correo confirmado.' : 'Todavía no aparece confirmado.'); }, e => say(e.message)), 'p'), btn('📧 Reenviar correo', () => window.TC.verify().then(() => say('Enviado. Mira también en no deseados.'), e => say(e.message))))));
    if (S.wrong) v.push(card(el('p', {textContent: S.wrong})));
    for (const [code, i] of D.invites) if (i.exp && i.exp.toMillis() > Date.now()) { const x = {...i, id_: code}; v.push(el('div', {className: 'note'}, el('h3', {style: 'margin:4px 0', textContent: i.byn + ' te invitó a «' + i.on + '»'}), el('p', {textContent: (i.kind === 'lead' ? 'Vas a liderar' : i.role === 'admin' ? 'Vas a administrar' : 'Vas a colaborar') + ' en ' + i.orgn + '.'}), !app.who() && field('g-myname', {placeholder: 'Tu nombre', autocomplete: 'name', maxLength: 60, aria: {label: 'Tu nombre'}, style: 'width:100%'}), el('div', {className: 'row'}, btn('Aceptar invitación', () => accept(x), 'p'), twice('Rechazar', '¿Rechazar? Toca otra vez', () => run(() => deleteDoc(ref('invites', code)), 'Invitación rechazada.'))))); }
    if (!got.orgs) return [...v, wait()];
    for (const o of D.orgs.values()) v.push(el('button', {type: 'button', className: 'big', onclick: () => open('org', {org: o.id, pid: ''})}, wears(o) && wears(o).logo ? el('span', {className: 'ol'}, el('img', {src: wears(o).logo, alt: ''})) : '🏢', el('div', {}, o.name, el('span', {textContent: o.leaders.includes(uid) ? 'Lideras' : 'Participas'}))));
    if (!D.orgs.size && me().verified) v.push(dog('Aquí trabajas con otras personas. Crea tu organización o espera una invitación.'));
    if (me().verified) v.push(card(el('h3', {textContent: 'Crear organización'}), el('div', {className: 'lab'}, 'Se divide en', seg([['comite', 'Comités'], ['area', 'Áreas']], S.kind, k => { S.kind = k; })), form('g-name', 'Nombre de la organización', 'Crear', newOrg)));
    return v;
  }
  const row = (p, tid) => { const c = counts.get(p.id) || {n: 0, d: 0}, others = p.teams.filter(t => t !== tid).map(t => p.tn[t]); return el('button', {type: 'button', className: 'sb', onclick: () => open('proj', {pid: p.id, tab: 'Tablero'})}, el('span', {className: 'grow'}, p.name, el('small', {textContent: plural(c.n, 'tarea', 'tareas') + (c.n ? ' · ' + Math.round(c.d / c.n * 100) + ' %' : '') + (tid && others.length ? ' · con ' + others.join(', ') : '')})), faces(uniq([...p.admins, ...p.collab]), p.people)); };
  function home() {
    if (!got.teams || !got.projects) return [wait()]; const l = leader(), ps = [...D.projects.values()].sort((x, y) => isGen(y) - isGen(x) || x.name.localeCompare(y.name)), seen = new Map(); for (const t of D.teams.values()) seen.set(t.id, {name: t.name, c: t.c, T: t}); for (const p of ps) for (const t of p.teams) if (!seen.has(t)) seen.set(t, {name: p.tn[t], c: p.c});
    const v = [...seen].sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([t, x]) => tint(el('div', {className: 'cm'}, el('div', {className: 'ct'}, el('h3', {textContent: x.name}), x.T && btn('⚙️', () => open('team', {tid: t}), 'i', {label: 'Administrar ' + x.name})), x.T && !D.projects.has(gid(t)) && el('button', {type: 'button', className: 'sb', onclick: () => openGeneral(x.T)}, el('span', {className: 'grow'}, GEN, el('small', {textContent: 'Las que no son de un proyecto'})), '➕'), ...ps.filter(p => p.teams.includes(t)).map(p => row(p, t)), x.T && !ps.some(p => p.teams.includes(t) && !isGen(p)) && el('small', {style: 'display:block;padding:0 14px 10px', textContent: x.T.admins.length ? 'Todavía no tiene proyectos.' : 'Toca el engranaje para invitar a quien lo administra.'})), color(x.c)));
    const free = ps.filter(p => !p.teams.length); if (free.length) v.push(tint(el('div', {className: 'cm'}, el('div', {className: 'ct'}, el('h3', {textContent: 'Toda la organización'})), ...free.map(p => row(p))), PAL[7]));
    if (!v.length) v.push(dog(l ? 'Empecemos por crear ' + a() + '.' : 'Todavía no tienes proyectos aquí.')); else if (!l && !D.teams.size) v.push(dog('Aquí solo ves los proyectos donde participas.'));
    if (l || D.teams.size) v.push(el('div', {className: 'row'}, D.teams.size > 0 || l ? btn('➕ Crear proyecto', () => open('newproj', {teams: D.teams.size === 1 ? [...D.teams.keys()] : []}), D.teams.size ? 'p' : '') : null, l && btn('➕ Crear ' + word(), () => open('newteam'), D.teams.size ? '' : 'p')));
    v.push(el('div', {className: 'row'}, l && btn('👥 Líderes y ajustes', () => open('orgset')), l && btn('📌 Categorías', () => open('cats', {catE: null, pid: ''})), l && btn('🎨 Logo, colores y mascota', openLook), !l && twice('Salir de la organización', '¿Salir? Toca otra vez', () => run(async () => { const o = S.org, O = org(); await leaveOrg(o, O); }, 'Saliste de la organización.'), 'danger')));
    return v;
  }
  const newteam = () => [card(el('p', {textContent: 'Después podrás invitar a quien lo administra.'}), form('g-name', 'Nombre del ' + word(), 'Crear', newTeam))];
  const checks = (list, on, f) => el('div', {}, ...list.map(t => el('label', {className: 'chk'}, el('input', {type: 'checkbox', checked: on.includes(t.id), onchange: e => f(t.id, e.target.checked)}), dot(color(t.c)), t.name)));
  const newproj = () => [card(D.teams.size > 0 && el('div', {}, el('b', {textContent: '¿Qué ' + (word() === 'área' ? 'áreas' : 'comités') + ' participan?'}), checks([...D.teams.values()], S.teams, (t, on) => { S.teams = on ? uniq([...S.teams, t]).slice(0, 4) : S.teams.filter(x => x !== t); render(); }), info('Máximo 4. Quien administra cada uno podrá ver y gestionar el proyecto.')), form('g-name', 'Nombre del proyecto', 'Crear', newProject))];

  function rename(id, cur, f) { return el('form', {className: 'row', onsubmit: e => { e.preventDefault(); const n = val(id); if (!n) return say('Escribe el nombre nuevo.'); clear(id); run(() => f(n.slice(0, 80)), 'Nombre cambiado.'); }}, field(id, {placeholder: cur, className: 'grow', maxLength: 80, aria: {label: 'Nombre nuevo'}}), el('button', {type: 'submit', textContent: 'Cambiar nombre'})); }
  function teamView() {
    const T = D.teams.get(S.tid); if (!T) return [wait('Ya no está disponible.')]; const l = leader(), all = known(), more = Object.keys(all).filter(u => !T.admins.includes(u) && org().members.includes(u));
    return [inviting('team', T.id, T.name), el('h2', {textContent: 'Administran'}), ...T.admins.map(u => member(u, T.people[u], btn('🗑️', () => run(() => setAdmins(T.id, T.admins.filter(x => x !== u), T.people), 'Listo.'), 'i', {label: 'Quitar a ' + (T.people[u] || {}).n}))), ...pending('team', T.id, T.pend, T.name), !T.admins.length && !Object.keys(T.pend).length && el('p', {textContent: 'Todavía nadie. Invita por correo.'}),
      more.length > 0 && pick([['', 'Añadir a alguien de la organización'], ...more.map(u => [u, all[u].n + ' · ' + all[u].e])], '', u => u && run(() => setAdmins(T.id, [...T.admins, u], {...T.people, [u]: all[u]}), 'Listo.'), {id: 'g-add', aria: {label: 'Añadir a alguien de la organización'}}),
      info('Quien administra ve y gestiona todos los proyectos donde participa ' + T.name + '.'), card(rename('g-ren', T.name, async n => { await updateDoc(tref(T.id), {name: n}); for (const p of D.projects.values()) if (p.teams.includes(T.id)) await updateDoc(pref(p.id), {tn: {...p.tn, [T.id]: n}}); })),
      l && twice('Eliminar ' + word(), 'Sus proyectos y tareas se conservan. ¿Eliminar?', () => run(async () => { for (const p of [...D.projects.values()]) if (p.teams.includes(T.id)) await unlink(p, T.id, isGen(p) ? {name: full(p).slice(0, 80)} : {}); await deleteDoc(tref(T.id)); S.screen = 'org'; }, 'Eliminado.'), 'danger')];
  }
  const unlink = (p, t, x = {}) => { const boss = {...p.boss}, tn = {...p.tn}; delete boss[t]; delete tn[t]; return saveProject(p, {teams: p.teams.filter(y => y !== t), boss, tn, ...x}); };
  function orgset() {
    const o = org(), all = known(), more = Object.keys(all).filter(u => !o.leaders.includes(u) && o.members.includes(u));
    return [inviting('lead', '', o.name), el('h2', {textContent: 'Lideran'}), ...o.leaders.map(u => member(u, o.who[u], o.leaders.length > 1 && twice('Quitar', '¿Seguro?', () => run(() => { const who = {...o.who}; delete who[u]; return updateDoc(oref(), {leaders: o.leaders.filter(x => x !== u), who}); }, 'Ya no lidera.')))), ...pending('lead', '', D.leads, o.name),
      more.length > 0 && pick([['', 'Nombrar líder a alguien'], ...more.map(u => [u, all[u].n + ' · ' + all[u].e])], '', u => u && run(() => updateDoc(oref(), {leaders: [...o.leaders, u], who: {...o.who, [u]: all[u]}}), 'Ahora también lidera.'), {id: 'g-add', aria: {label: 'Nombrar líder a alguien'}}), info('Quien lidera ve y gestiona todo: comités, proyectos y tareas.'),
      card(rename('g-ren', o.name, n => updateDoc(oref(), {name: n})), el('div', {className: 'row'}, 'Se divide en', seg([['comite', 'Comités'], ['area', 'Áreas']], o.kind, k => run(() => updateDoc(oref(), {kind: k}))))),
      twice('Eliminar la organización', 'Se borra todo para todas las personas. ¿Seguro?', () => run(async () => { const id = S.org; await dropOrg(id); }, 'Organización eliminada.'), 'danger')];
  }
  /* ---------- logo y colores de la organización ---------- */
  function openLook() { S.look = {...LK, ic: {}, ...wears(org())}; open('look'); }
  function lookView() {
    const o = org(), l = S.look; if (!l || !leader()) return [wait('Solo quien lidera puede cambiar esto.')];
    const keep = v => run(async () => { await updateDoc(oref(), {'who.look': v}); S.screen = 'org'; S.look = null; }, v === null ? 'Volvió al aspecto original.' : 'Guardado. Así lo verá toda la organización.');
    return [el('p', {textContent: 'Así verán la parte de Organizaciones todas las personas de ' + o.name + ', y así saldrán sus invitaciones por correo. Lo que cambies se ve de una vez en esta pantalla.'}), ...app.lookEditor(l, {redraw: () => { const y = scrollY; render(); scrollTo(0, y); }}),
      el('div', {className: 'row stick2'}, btn('💾 Guardar', () => keep(clean(l)), 'p'), wears(o) && twice('Volver al original', '¿Quitar logo, colores y letra?', () => keep(null)))];
  }
  /* ---------- editar categorías ---------- */
  const CIC = ['📧', '📣', '🎨', '🎥', '🗓️', '🎓', '📌', '📝', '📞', '👥', '💡', '📊', '📷', '🎵', '📚', '💻', '🔧', '💰', '🛒', '✈️', '🎁', '⭐', '❤️', '🌱', '🔗', '📦'];
  function catsView() {
    const o = org(), p = S.pid ? D.projects.get(S.pid) : null, l = leader(), many = n => plural(n, 'tarea', 'tareas'), count = id => p ? [...D.items.values()].filter(i => i.g === id).length : 0;
    const put = (r, x, m) => { say(m); updateDoc(r, x).catch(oops); render(); }, saveOrg = (list, m) => put(oref(), {'who.cats': list}, m), saveOwn = (list, m) => put(pref(p.id), {groups: list}, m), E = S.catE;
    const form1 = (key, cur, done) => { if (!E || E.key !== key) return null; return el('form', {className: 'secf', onsubmit: e => { e.preventDefault(); const n = E.n.trim(); if (!n) return say('Escribe el nombre.'); if ([...orgCats(o), ...(p ? ownCats(p) : [])].some(c => c.id !== (cur && cur.id) && plain(c.n) === plain(n))) return say('Ya hay una categoría con ese nombre.'); S.catE = null; done({id: cur ? cur.id : newId().slice(0, 8), n: n.slice(0, 40), i: E.i, c: E.c}); }},
      el('input', {id: 'k-n', value: E.n, maxLength: 40, placeholder: 'Nombre de la categoría', aria: {label: 'Nombre de la categoría'}, oninput: e => { E.n = e.target.value; }}), el('div', {className: 'ics', role: 'group', aria: {label: 'Ícono'}}, ...CIC.map(i => btn(i, () => { E.i = i; render(); }, 'i', {pressed: E.i === i, label: 'Ícono ' + i}))),
      el('div', {className: 'sws', role: 'group', aria: {label: 'Color'}}, ...PAL.map((c, i) => { const b = btn('', () => { E.c = i; render(); }, E.c === i ? 'on' : '', {pressed: E.c === i, label: 'Color ' + (i + 1)}); b.style.background = c; return b; })), el('div', {className: 'row'}, el('button', {type: 'submit', className: 'p', textContent: '💾 Guardar'}), btn('Cancelar', () => { S.catE = null; render(); }))); };
    const kill = (c, f) => { const b = twice('🗑️', '¿Eliminar?', f, 'i'); b.title = 'Eliminar ' + c.n; return b; };
    const one = (c, i, list, save, can, k) => form1(k + c.id, c, x => save(list.map(y => y.id === c.id ? x : y), 'Categoría cambiada.')) || tint(el('div', {className: 'mb ck'}, el('span', {className: 'ici'}, c.i), el('b', {className: 'grow'}, c.n, p && count(c.id) > 0 && el('small', {textContent: many(count(c.id))})), can && i > 0 && btn('⬆️', () => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; save(n, 'Listo.'); }, 'i', {label: 'Subir ' + c.n}), can && btn('✏️', () => { S.catE = {key: k + c.id, n: c.n, i: c.i, c: c.c % PAL.length}; render(); }, 'i', {label: 'Editar ' + c.n}), can && kill(c, () => save(list.filter(y => y.id !== c.id), 'Categoría eliminada. Sus tareas quedan sin categoría.'))), color(c.c));
    const plus1 = (k, t, list, save) => form1(k, null, x => save([...list, x], 'Categoría creada.')) || btn(t, () => { S.catE = {key: k, n: '', i: '📌', c: list.length % PAL.length}; render(); }, 'p');
    const L = orgCats(o), own = p ? ownCats(p) : [], can = p && runs(p);
    return [card(el('h3', {textContent: 'De toda la organización'}), ...L.map((c, i) => one(c, i, L, saveOrg, l, 'o-')), !L.length && el('p', {textContent: 'No hay ninguna.'}), l ? L.length < 40 && plus1('o+', '➕ Nueva categoría', L, saveOrg) : info('Las cambia quien lidera la organización.')),
      p && (can || own.length > 0) && card(el('h3', {textContent: 'Solo de ' + full(p)}), ...own.map((c, i) => one(c, i, own, saveOwn, can, 'p-')), can && own.length < 30 && plus1('p+', '➕ Categoría solo para este proyecto', own, saveOwn)),
      l && o.who.cats && twice('Volver a las categorías de siempre', 'Correo, Publicación, Canva, Video, Evento y Capacitación. ¿Seguro?', () => saveOrg(CATS, 'Listo.')), info('La categoría se elige sola según el nombre de la tarea, y se puede cambiar en cada una.')];
  }
  const status = it => { const me1 = whoOf(it).includes(uid), w = waiting(it), p = D.projects.get(S.pid), s = pick([...STATES.map((t, i) => [String(i), t]), ...(me1 ? [['4', 'En espera']] : [])], w ? '4' : String(it.s), v => { if (v === '4') return app.waitOn(twin(it, S.org, p)); me1 && p ? app.status(twin(it, S.org, p), +v) : setItem(it, {s: +v, ...(+v === DONE && unpack(it).es ? lines(it, es => { for (const u in es) delete es[u]; }) : {})}); }, {className: 'st st' + (w ? 4 : it.s), aria: {label: 'Estado de ' + it.t}}); return s; };
  const byHour = (a, b) => (unpack(a).x.st || '99').localeCompare(unpack(b).x.st || '99');
  const short = d => isDay(d) ? new Date(d + 'T00:00').toLocaleDateString('es', {day: 'numeric', month: 'short'}) : '';
  const crew = (l, p) => l.length < 2 ? l.length ? face(l[0], p.people[l[0]]) : el('span', {}) : el('span', {className: 'faces', title: l.map(u => p.people[u].n).join(', ')}, face(l[0], p.people[l[0]]), l.length === 2 ? face(l[1], p.people[l[1]]) : el('span', {className: 'who', textContent: '+' + (l.length - 1)}));
  const face1 = it => { const {ic} = unpack(it); return app.iconOf({title: it.t, icon: ic, ix: !!ic}); };
  const line = (it, p) => { const {x, n} = unpack(it), h = label(x, short); return el('div', {className: 'it' + (it.s === DONE ? ' ok' : waiting(it) ? ' esp' : '')}, el('button', {type: 'button', className: 'nm', onclick: () => open('item', {item: {...it}})}, it.pr === 0 && el('b', {className: 'hot', textContent: '🔴 '}), el('span', {className: 'ti'}, face1(it)), it.t, n && el('small', {textContent: ' · nota'}), S.showCat !== false && it.g && catIn(catsOf(org(), p), it).id && tint(el('small', {className: 'ct1', textContent: catIn(catsOf(org(), p), it).n}), color(catIn(catsOf(org(), p), it).c)), h && el('small', {className: 'hr', textContent: h}), waiting(it) && el('small', {className: 'hr', textContent: 'Esperando' + (waiting(it).q ? ' a ' + waiting(it).q : '') + ', ' + app.since(waiting(it).d)}), ...ready(it, p).map(q => el('small', {className: 'hr', textContent: q.n + ' ya hizo su parte' + (q.q ? ', espera a ' + q.q : '')}))), crew(whoOf(it).filter(u => p.people[u]), p), status(it), el('time', {className: it.d && it.d < today() && it.s !== DONE && !waiting(it) ? 'late' : '', textContent: short(it.d)})); };
  const sorted = () => [...D.items.values()].sort((x, y) => x.o - y.o);
  function board() {
    const p = D.projects.get(S.pid); if (!p) return [wait()]; const all = sorted(), can = runs(p), v = [el('div', {className: 'row', style: 'justify-content:space-between;flex-wrap:nowrap'}, faces(p.viewers, p.people), btn(can ? '👪 Invitar' : '👥 Personas', () => open('people'))), seg([['Tablero', 'Tablero'], ['Calendario', 'Calendario'], ['Mías', 'Mis tareas']], S.tab, k => { S.tab = k; })];
    if (!got.items) return [...v, wait()];
    S.showCat = true; if (S.tab === 'Mías') { const m = all.filter(i => whoOf(i).includes(uid)).sort((x, y) => (x.s === DONE) - (y.s === DONE) || !!waiting(x) - !!waiting(y) || (x.d || '9').localeCompare(y.d || '9')); return [...v, m.length ? tint(el('div', {className: 'gp'}, ...m.map(i => line(i, p))), PAL[3]) : dog('Aquí no tienes tareas asignadas.'), ...(m.some(i => i.s !== DONE && !waiting(i)) ? [el('div', {className: 'row'}, btn('📅 Pasar las pendientes a Outlook', () => app.outlook(m.filter(i => i.s !== DONE && !waiting(i)).map(i => { const u = unpack(i); return {id: i.id, t: i.t, n: ['De: ' + from(S.org, p), u.n].filter(Boolean).join('\n'), x: u.x, q: folk(i, p)}; }))))] : [])]; }
    if (S.tab === 'Calendario') return [...v, ...month(all, p)];
    const L = catsOf(org(), p), by = app.data.vistaP || 'cat', bucket = d => !d ? 'Sin fecha' : d < today() ? 'Atrasadas' : d === today() ? 'Hoy' : 'Próximas', B = ['Atrasadas', 'Hoy', 'Próximas', 'Sin fecha'];
    if (S.cat && S.cat !== 'auto' && !L.some(c => c.id === S.cat)) S.cat = 'auto';
    v.push(el('form', {className: 'card nt', onsubmit: e => { e.preventDefault(); addItem(!S.cat || S.cat === 'auto' ? null : S.cat, 'n-new'); }}, el('div', {className: 'row', style: 'margin:0;flex-wrap:nowrap'}, field('n-new', {placeholder: 'Nueva tarea', className: 'grow', maxLength: 200, enterKeyHint: 'send', aria: {label: 'Añadir tarea'}}), el('button', {type: 'submit', className: 'p', textContent: '➕ Añadir'})),
      el('div', {className: 'row scroll', role: 'group', aria: {label: 'Categoría de la tarea nueva'}}, ...[{id: 'auto', n: 'Automática', i: '✨', c: 7}, ...L].map(c => { const b = tint(btn(c.i + ' ' + c.n, () => { S.cat = c.id; render(); }, 'cc', {pressed: (S.cat || 'auto') === c.id}), color(c.c)); return b; }))));
    v.push(el('div', {className: 'row bar2'}, el('label', {}, 'Agrupar por ', pick([['cat', 'Categoría'], ['s', 'Estado'], ['w', 'Responsable'], ['pr', 'Prioridad'], ['d', 'Fecha']], by, k => { app.data.vistaP = k === 'cat' ? '' : k; window.TC.save(); render(); }, {id: 'g-by'})), can && btn('📌 Editar categorías', () => open('cats', {catE: null}))));
    const names = i => { const l = whoOf(i).filter(u => p.people[u]); return l.length ? l.map(u => p.people[u].n).join(', ') : 'Sin responsable'; };
    const G = by === 'cat' ? [...L, NOCAT].map(c => ({k: c.id || 'sin', n: c.n, i: c.i, c: color(c.c), l: all.filter(x => catIn(L, x).id === c.id), add: c.id})) : by === 's' ? [0, 1, 2, 4, 3].map(k => ({k: 's' + k, n: STATES[k] || 'En espera', c: ['#7d8cab', '#f0a800', '#c9304f', '#1f7d46', '#6b7585'][k], l: all.filter(x => k === 4 ? waiting(x) : x.s === k && !waiting(x)), more: {s: k}, no: k === 4})) : by === 'pr' ? PR.map((n, k) => ({k: 'p' + k, n: 'Prioridad ' + n.toLowerCase(), c: ['#d23b3b', '#f0a800', '#45b058'][k], l: all.filter(x => (x.pr ?? 1) === k), more: {pr: k}})) : by === 'd' ? B.map((n, k) => ({k: 'd' + k, n, c: ['#c9304f', PAL[0], PAL[3], PAL[7]][k], l: all.filter(x => bucket(x.d) === n), no: k < 3})) : uniq(all.map(names)).sort((x, y) => (x === 'Sin responsable') - (y === 'Sin responsable') || x.localeCompare(y)).map((n, k) => ({k: 'w' + k, n, c: PAL[k % PAL.length], l: all.filter(x => names(x) === n), no: true}));
    S.showCat = by !== 'cat'; const full1 = G.filter(g => g.l.length); if (!full1.length) v.push(dog('Todavía no hay tareas. Escribe la primera arriba y elige su categoría.'));
    for (const g of full1) v.push(tint(el('div', {className: 'gp'}, el('div', {className: 'gh'}, el('h3', {}, g.i && el('span', {className: 'gi'}, g.i), g.n), el('small', {textContent: g.l.length})), ...g.l.map(x => line(x, p)), !g.no && el('form', {className: 'ad', onsubmit: e => { e.preventDefault(); addItem(by === 'cat' ? g.add : null, 'n-' + g.k, g.more); }}, field('n-' + g.k, {placeholder: 'Añadir tarea', maxLength: 200, enterKeyHint: 'send', aria: {label: 'Añadir tarea en ' + g.n}}), el('button', {type: 'submit', className: 'i', ariaLabel: 'Añadir'}, '➕'))), g.c));
    return v;
  }
  // Detalles sin salir del calendario; editar abre la tarea
  const see = (it, p) => app.peek(twin(it, S.org, p));
  function month(all, p) {
    const [y, m] = S.month.split('-').map(Number), move = n => { const d = new Date(y, m - 1 + n, 1); S.month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); render(); }, cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => el('b', {textContent: d})); for (let i = (new Date(y, m - 1, 1).getDay() + 6) % 7; i > 0; i--) cells.push(el('span'));
    const L0 = catsOf(org(), p), C = i => color(catIn(L0, i).c); for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) { const k = S.month + '-' + String(d).padStart(2, '0'), l = all.filter(i => covers(unpack(i).x, k) && i.s !== DONE).sort(byHour), F = app.fiestas(k); cells.push(el('button', {type: 'button', className: (k === today() ? 'today' : '') + (F.length ? ' fe' : ''), aria: {pressed: k === S.day, label: human(k) + ', ' + plural(l.length, 'tarea', 'tareas') + F.map(f => ', festivo en ' + f.c + ': ' + f.n).join('')}, onclick: e => { const q = e.target.closest('i'); S.day = k; if (q && innerWidth > 760) return see(l[+q.dataset.n], p); render(); const h = document.getElementById('dia'); if (h && h.getBoundingClientRect().top > innerHeight * .72) h.scrollIntoView({behavior: 'smooth', block: 'center'}); }}, String(d), F.length > 0 && el('em', {textContent: F[0].n + ' · ' + F.map(f => f.k).join(' ')}), ...l.slice(0, 3).map((i, n) => { const q = tint(el('i', {className: waiting(i) ? 'esp' : ''}, face1(i) + ' ' + i.t), waiting(i) ? '#8a94a6' : C(i)); q.dataset.n = n; return q; }), ...(l.length > 3 ? [el('small', {}, '+' + (l.length - 3), el('span', {textContent: ' más'}))] : []))); }
    const l = all.filter(i => covers(unpack(i).x, S.day)).sort(byHour); return [el('div', {className: 'row'}, btn('◀️', () => move(-1), '', {label: 'Mes anterior'}), btn('⏩', () => move(1), '', {label: 'Mes siguiente'}), el('b', {textContent: new Date(y, m - 1, 1).toLocaleDateString('es', {month: 'long', year: 'numeric'})})), el('div', {className: 'cal'}, ...cells), el('h3', {id: 'dia', textContent: new Date(S.day + 'T00:00').toLocaleDateString('es', {weekday: 'long', day: 'numeric', month: 'long'})}), ...app.fiestas(S.day).map(app.fiesta), l.length ? tint(el('div', {className: 'gp'}, ...l.map(i => line(i, p))), PAL[3]) : el('p', {textContent: 'No hay tareas para este día.'})];
  }
  const folk = (it, p) => whoOf(it).filter(u => p.people[u]).map(u => p.people[u]);
  // Responsables de una tarea: una o varias personas, cada una con su correo
  function team(i, p) {
    const free = p.viewers.filter(u => p.people[u] && !i.who.includes(u)), row = (f, n, e, off) => el('div', {className: 'mb'}, f, el('div', {className: 'grow'}, el('b', {textContent: n}), e && el('small', {textContent: e})), btn('❌', () => { off(); render(); }, 'i', {label: 'Quitar a ' + n}));
    const add = async () => {
      const e = val('i-mail').toLowerCase(); if (!mailOk(e)) return say('Escribe un correo válido.'); const u = p.viewers.find(x => p.people[x] && p.people[x].e === e);
      if (u) { if (!i.who.includes(u)) i.who.push(u); clear('i-mail'); return render(); } if (i.inv.includes(e)) return say('Ese correo ya está.'); if (!runs(p)) return say('Esa persona no está en el proyecto. Pide a quien lo administra que la invite.');
      if (!Object.values(p.pend || {}).some(x => x.e === e)) { app.ui.state['g-mail'] = e; S.last = null; await invite('proj', p.id, 'collab', full(p)); if (!S.last || S.last.email !== e) return; }
      if (S.item !== i) return; i.inv.push(e); clear('i-mail'); render(); say(S.last && !S.last.sent ? 'Invitación creada. Compártele el enlace desde Personas y guarda la tarea.' : 'Invité a ' + e + '. Quedará como responsable cuando acepte. Guarda la tarea.');
    };
    return el('div', {className: 'team', role: 'group', aria: {label: 'Responsables'}}, el('b', {textContent: 'Responsables' + (i.who.length + i.inv.length > 1 ? ' (' + (i.who.length + i.inv.length) + ')' : '')}),
      ...i.who.filter(u => p.people[u]).map(u => row(face(u, p.people[u]), p.people[u].n, p.people[u].e, () => { i.who = i.who.filter(x => x !== u); })), ...i.inv.map(e => row(el('span', {className: 'who', textContent: '·'}), e, 'Invitación enviada, aún no entra', () => { i.inv = i.inv.filter(x => x !== e); })),
      free.length > 0 && pick([['', i.who.length ? 'Añadir a otra persona' : 'Elegir responsable'], ...free.map(u => [u, p.people[u].n + ' · ' + p.people[u].e])], '', u => { if (u) i.who.push(u); render(); }, {id: 'i-who', aria: {label: 'Añadir responsable'}}),
      el('div', {className: 'row', style: 'margin:0;flex-wrap:nowrap'}, field('i-mail', {type: 'email', placeholder: 'O escribe su correo', className: 'grow', autocomplete: 'off', aria: {label: 'Correo de otra persona responsable'}, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}), btn('➕', add, 'i', {label: 'Añadir ese correo'})));
  }
  function itemView() {
    const p = D.projects.get(S.pid), i = S.item; if (!p || !i) return [wait()]; if (!i.x) { const u = unpack(i); i.x = u.x; i.n = u.n; i.ic = u.ic; i.esp = i.s !== DONE && (u.es || {})[uid]; i.esp = i.esp ? {...i.esp} : null; i.old = i.t; i.who = [...whoOf(i)]; i.inv = [...(i.we || [])]; i.pr ??= 1; } const cur = D.items.get(i.id) || i;
    // Si el nombre trae otra fecha u hora, se cambia sola
    const T = app.timeFields(i.x, 'i-', () => 0, () => {}), face0 = app.iconField(() => ({title: i.t, icon: i.ic || '', ix: !!i.ic}), v => { i.ic = v; }), hint = el('small', {id: 'i-hint', role: 'status', textContent: 'Si escribes aquí una fecha u hora nueva, la cambio sola.'});
    const reread = () => { const k = app.relee(i.t, i.old, true); if (!k) return ''; if (k.q) app.retime(i.x, k.q, 0); if (k.pri) i.pr = PR.indexOf(k.pri); if (k.notes) i.n = [i.n, k.notes].filter(Boolean).join('\n'); const hit = finder(p), lost = []; for (const q of k.people) { const u = hit(q.n); if (!u) lost.push('@' + q.n); else if (!i.who.includes(u)) i.who.push(u); } i.t = i.old = [k.title, ...lost].join(' '); return app.oido(i.x, k.q, k) || 'listo'; };
    const heard = () => { const k = app.relee(i.t, i.old, true); if (!k) { hint.textContent = ''; return; } const y = {...i.x}; if (k.q) app.retime(y, k.q, 0); hint.textContent = 'Entendí: ' + app.oido(y, k.q, k); };
    const nameI = el('input', {id: 'i-t', value: i.t, maxLength: 200, oninput: e => { i.t = e.target.value; face0.sync(); heard(); }, onchange: () => { const m = reread(); if (!m) return; nameI.value = i.t; T.sync(); face0.sync(); const q = document.getElementById('i-pr'), n = document.getElementById('i-n'); if (q) q.value = String(i.pr); if (n) n.value = i.n; hint.textContent = 'Cambiado: ' + m; }});
    if (app.relee(i.t, i.old, true)) heard();
    // Los enlaces de calendario usan lo que se ve en pantalla, aunque no se haya guardado
    const out = () => ({...i, n: ['De: ' + from(S.org, p), i.n].filter(Boolean).join('\n'), q: folk({ws: i.who}, p)}), noDay = () => app.timeError(i.x) || (i.x.sd || i.x.ed ? '' : 'Ponle un día a la tarea para pasarla al calendario.');
    const toG = link('📅 Añadir a Google Calendar', 'https://calendar.google.com/'); toG.addEventListener('click', e => { const no = noDay(); if (no) { e.preventDefault(); return say(no); } toG.href = app.google(out()); });
    return [el('form', {className: 'card', style: 'display:grid;gap:12px', onsubmit: e => { e.preventDefault(); reread(); if (!i.t.trim()) return say('Ponle un nombre a la tarea.'); const no = app.timeError(i.x); if (no) return say(no); const es = i.s === DONE ? {} : {...unpack(cur).es}; if (i.esp && i.who.includes(uid) && i.s !== DONE) es[uid] = {...i.esp, q: i.esp.q.trim()}; else delete es[uid]; if (es[uid] && i.n.length > 2700) return say('Las notas son muy largas. Acórtalas un poco para dejarla en espera.'); setItem(i, {t: i.t.trim().slice(0, 200), g: i.g, s: i.s, ...assign(i.who.filter(u => p.people[u]), i.inv, i), ...(i.pr !== 1 || 'pr' in cur ? {pr: i.pr} : {}), ...pack(i.x, i.n, i.ic, es)}); if (es[uid]) { app.pause(twin(cur, S.org, p)); window.TC.save(); } else if (i.s !== cur.s && i.who.includes(uid)) app.status(twin({...cur, t: i.t}, S.org, p), i.s, true); open('proj'); say('Tarea guardada.'); }},
      lab('Tarea', nameI), hint, face0, el('div', {className: 'row', style: 'margin:0'}, lab('Estado', pick([...STATES.map((t, k) => [String(k), t]), ...(i.who.includes(uid) || i.esp ? [['4', 'En espera']] : [])], i.esp ? '4' : String(i.s), v => { if (v === '4') { i.esp = app.newWait(); if (i.s === 0 || i.s === DONE) i.s = 1; } else { i.esp = null; i.s = +v; } render(); }, {id: 'i-s'})), lab('Prioridad', pick(PR.map((t, k) => [String(k), t]), String(i.pr), v => { i.pr = +v; }, {id: 'i-pr'}))), i.esp && el('div', {className: 'wbox'}, ...app.waitFields(i.esp, p.viewers.filter(u => u !== uid && p.people[u]).map(u => p.people[u].n), render)), ...ready(cur, p).map(q => el('div', {className: 'mb wbox'}, el('div', {className: 'grow'}, el('b', {textContent: q.n + ' ya hizo su parte'}), el('small', {textContent: (q.q ? 'Espera a ' + q.q + ', ' : '') + app.since(q.d)})), btn('↩️ Le toca otra vez', () => { if (wait4({pj: {o: S.org, p: p.id, it: cur}}, null, undefined, q.u) !== false) say(q.n + ' la ve activa otra vez.'); setTimeout(render, 60); }))), team(i, p),
      ...T, el('div', {className: 'row', style: 'margin:0'}, lab('Categoría', pick([NOCAT, ...catsOf(org(), p)].map(c => [c.id, c.n]), catIn(catsOf(org(), p), i).id, v => { i.g = v; }, {id: 'i-cat'}))), lab('Notas', el('textarea', {id: 'i-n', rows: 4, maxLength: 2940, value: i.n, oninput: e => { i.n = e.target.value; }})),
      el('div', {className: 'row', style: 'margin:0'}, el('button', {type: 'submit', className: 'p', textContent: '💾 Guardar'}), i.id && toG, i.id && btn('📅 Pasar a Outlook', () => { const no = noDay(); no ? say(no) : app.outlook([out()]); }), (cur.by === uid || runs(p)) && twice('🗑️ Eliminar', '¿Eliminar? Toca otra vez', () => { deleteDoc(ref('orgs', S.org, 'projects', S.pid, 'items', i.id)).catch(oops); open('proj'); say('Tarea eliminada.'); }))), p.people[cur.by] && info('La creó ' + p.people[cur.by].n + '.')];
  }
  function people() {
    const p = D.projects.get(S.pid); if (!p) return [wait()]; const can = runs(p), g = isGen(p), l = leader(), B = bosses(p), all = known(), more = Object.keys(all).filter(u => !p.viewers.includes(u) && org().members.includes(u)), join = [...D.teams.values()].filter(t => !p.teams.includes(t.id));
    const role = u => p.admins.includes(u) ? 'admin' : 'collab', set = (u, r) => run(() => saveProject(p, {admins: r === 'admin' ? uniq([...p.admins, u]) : p.admins.filter(x => x !== u), collab: r === 'collab' ? uniq([...p.collab, u]) : p.collab.filter(x => x !== u), people: {...p.people, ...(all[u] ? {[u]: all[u]} : {})}}), 'Permisos actualizados.');
    const v = []; if (can) v.push(inviting('proj', p.id, full(p), true)); v.push(el('h2', {textContent: 'Personas'}));
    for (const u of p.viewers) { const by = p.teams.filter(t => (p.boss[t] || []).includes(u)).map(t => p.tn[t]), own = p.admins.includes(u) || p.collab.includes(u); v.push(member(u, p.people[u], by.length ? el('small', {textContent: 'Administra ' + by.join(', ')}) : can && own ? pick([['admin', 'Administra'], ['collab', 'Colabora'], ['', 'Quitar']], role(u), r => set(u, r), {aria: {label: 'Permiso de ' + (p.people[u] || {}).n}}) : el('small', {textContent: role(u) === 'admin' ? 'Administra' : 'Colabora'}))); }
    if (can) { v.push(...pending('proj', p.id, p.pend, full(p))); if (more.length) v.push(pick([['', 'Añadir a alguien de la organización'], ...more.map(u => [u, all[u].n + ' · ' + all[u].e])], '', u => u && set(u, S.role), {id: 'g-add', aria: {label: 'Añadir a alguien de la organización'}})); }
    v.push(info(g ? 'Estas tareas las ven quienes administran ' + p.tn[p.teams[0]] + ', las personas que invites aquí y quienes lideran la organización.' : 'Administra: invita, cambia permisos y edita o borra el proyecto. Colabora: crea y actualiza tareas. Quienes lideran ven todos los proyectos.'));
    if (!g) v.push(el('h2', {textContent: word() === 'área' ? 'Áreas que participan' : 'Comités que participan'}), ...p.teams.map(t => el('div', {className: 'mb'}, dot(color((D.teams.get(t) || p).c)), el('b', {className: 'grow', textContent: p.tn[t]}), (l || (p.boss[t] || []).includes(uid)) && (l || p.teams.length > 1) && twice('Quitar', '¿Seguro?', () => run(() => unlink(p, t), 'Listo.')))), !p.teams.length && el('p', {textContent: 'Ninguno: es de toda la organización.'}));
    if (can && !g && join.length && p.teams.length < 4) v.push(pick([['', 'Sumar ' + a()], ...join.map(t => [t.id, t.name])], '', t => { if (!t) return; const T = D.teams.get(t); run(async () => { await saveProject(p, {teams: [...p.teams, t], tn: {...p.tn, [t]: T.name}, boss: {...p.boss, [t]: T.admins}, people: {...p.people, ...T.people}}); await updateDoc(tref(t), {projs: arrayUnion(p.id)}); }, T.name + ' ya participa.'); }, {id: 'g-join', aria: {label: 'Sumar ' + a()}}));
    if (can && !g) v.push(card(rename('g-ren', p.name, n => updateDoc(pref(p.id), {name: n}))));
    if (p.admins.includes(uid) || p.collab.includes(uid)) if (!B.includes(uid)) v.push(twice(g ? 'Salir de estas tareas' : 'Salir del proyecto', '¿Salir? Toca otra vez', () => run(async () => { await leaveProject(S.org, p); }, 'Listo, saliste.'), 'danger'));
    if (can) v.push(twice(g ? 'Eliminar las tareas generales' : 'Eliminar el proyecto', 'Se borra para todas las personas. ¿Seguro?', () => run(async () => { await dropProject(S.org, p.id, p.teams); S.pid = ''; S.screen = 'org'; }, 'Eliminado.'), 'danger'));
    return v;
  }
  const VIEW = {orgs, org: home, newteam, newproj, team: teamView, orgset, look: lookView, proj: board, item: itemView, cats: catsView, people};
  function title() {
    const o = org(), p = D.projects.get(S.pid), list = () => open('orgs', {org: '', pid: ''}), toOrg = () => { open('org', {pid: ''}); tally(true); }, toP = () => open('proj');
    if (S.screen === 'orgs' || !o) return ['Organizaciones', 'Lo que haces con otras personas', null];
    const nt = D.teams.size, sub = leader() ? 'Lideras: ves toda la organización' : nt ? 'Administras ' + plural(nt, word(), word() === 'área' ? 'áreas' : 'comités') : (n => n ? 'Colaboras en ' + plural(n, 'proyecto', 'proyectos') : 'Colaboras en tareas generales')([...D.projects.values()].filter(p => !isGen(p)).length);
    return {org: [o.name, sub, list], newteam: [word() === 'área' ? 'Nueva área' : 'Nuevo comité', o.name, toOrg], newproj: ['Nuevo proyecto', o.name, toOrg], team: [(D.teams.get(S.tid) || {}).name || '', o.name, toOrg], orgset: ['Líderes y ajustes', o.name, toOrg], cats: ['Categorías', p ? p.name : o.name, () => { S.catE = null; p ? toP() : toOrg(); }], look: ['Logo, colores y mascota', o.name, () => { S.look = null; toOrg(); }], proj: [p ? p.name : 'Proyecto', p ? [o.name, origin(S.org, p).c].filter(Boolean).join(' › ') : '', toOrg], item: ['Tarea', p ? from(S.org, p) : '', toP], people: ['Personas', p ? p.name : '', toP]}[S.screen];
  }
  function homeTab() { S.last = null; S.item = null; if (S.screen !== 'orgs' && S.org) { S.screen = 'org'; S.pid = ''; } else if (D.orgs.size === 1 && !D.invites.size) { S.org = [...D.orgs.keys()][0]; S.screen = 'org'; } watch(); if (S.org) tally(true); }
  async function arrive(code) { S.screen = 'orgs'; S.org = ''; go('Proyectos'); if (!me().verified) return; try { const d = await getDoc(ref('invites', code)); if (!d.exists()) throw 0; } catch (e) { S.wrong = 'Esa invitación ya se usó, venció o es para otro correo. Entraste con ' + me().email + '.'; refresh(); } }
  return {wait: wait4, start, look, looks, change, times, setTimes, any: () => D.orgs.size > 0, editing: () => /^(item|look|cats|newproj|newteam)$/.test(S.screen), view: () => (VIEW[S.screen] || orgs)().filter(Boolean), title, home: homeTab, arrive, leaveAll, todo, mark, visit, boards, lend, unlend, settled, pendingCount: () => D.invites.size};
}
