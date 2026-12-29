// Recibe las notificaciones aunque la app esté cerrada. No guarda páginas ni datos.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let o = {}; try { o = e.data ? e.data.json() : {}; } catch (x) {}
  // Si la persona puso su logo o mascota, la notificación sale con esa imagen
  const mio = caches.open('tc-aspecto').then(c => c.match('icono')).then(r => r ? r.text() : '').catch(() => '');
  e.waitUntil(mio.then(i => self.registration.showNotification(o.a || 'Textocalendar', {body: o.b || (o.a ? '' : 'Tienes una tarea ahora. Toca para verla.'), tag: o.k || 'aviso', renotify: true, icon: /^data:image\/png;/.test(i) ? i : 'icon-192.png', badge: 'icon-192.png', lang: 'es'})));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(l => l.length ? l[0].focus() : self.clients.openWindow('./')));
});
