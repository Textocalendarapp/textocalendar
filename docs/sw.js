// Recibe las notificaciones aunque la app esté cerrada. No guarda páginas ni datos.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let o = {}; try { o = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(o.a || 'Textocalendar', {body: o.b || (o.a ? '' : 'Tienes una tarea ahora. Toca para verla.'), tag: o.k || 'aviso', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png', lang: 'es'}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(l => l.length ? l[0].focus() : self.clients.openWindow('./')));
});
