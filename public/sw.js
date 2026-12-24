// Only handles notifications. Nothing is cached, so the app is always the latest version.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  const m = e.data ? e.data.json() : { title: 'Recall', body: 'Your next session is ready.', url: '/' };
  e.waitUntil(self.registration.showNotification(m.title, {
    body: m.body, icon: '/icon-192.png', tag: 'recall', data: m,
    actions: m.sessionId ? [{ action: 'open', title: 'Open session' }, { action: 'snooze', title: 'Snooze until tomorrow' }] : [],
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url = '/', sessionId } = e.notification.data ?? {};
  if (e.action === 'snooze') {
    e.waitUntil(fetch('/api/push/snooze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ by: '1d', sessionId }) }));
    return;
  }
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) { await open.focus(); return open.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
