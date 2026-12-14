const APP_CACHE = 'es-so-app-v4';
const AUDIO_CACHE = 'es-so-audio-v1';
const SETTINGS_CACHE = 'es-so-settings-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Update only the app shell. Never delete the persistent audio
      // cache or the settings mirror.
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('es-so-app-') && k !== APP_CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.pathname.includes('/audio-cache/')) {
    event.respondWith(
      caches.open(AUDIO_CACHE)
        .then((cache) => cache.match(event.request))
        .then((hit) => hit || new Response('', { status: 404 }))
    );
    return;
  }
  const isAudioPackage = url.origin === self.location.origin && /\/audio\/[^/]+\.json$/.test(url.pathname);
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok && url.origin === self.location.origin) {
          const copy = response.clone();
          // Audio packages go to the persistent audio cache (survives app
          // updates); everything else to the versioned app-shell cache.
          // waitUntil keeps the worker alive until the write finishes.
          const write = caches.open(isAudioPackage ? AUDIO_CACHE : APP_CACHE)
            .then((cache) => cache.put(event.request, copy))
            .catch(() => {});
          event.waitUntil(write);
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })
        .then((hit) => hit || (isAudioPackage
          ? new Response('', { status: 404 })
          : caches.match('./index.html'))))
  );
});

// Best-effort only: Periodic Background Sync is browser-controlled and is
// not a substitute for a Push server when the app is fully closed.
// The page mirrors the reminder flag into SETTINGS_CACHE because a service
// worker cannot read localStorage; a disabled reminder never notifies.
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'daily-study-reminder') return;
  event.waitUntil(
    caches.open(SETTINGS_CACHE)
      .then((cache) => cache.match(new URL('./reminder-setting.json', self.registration.scope).href))
      .then((res) => (res ? res.json() : null))
      .then((setting) => {
        if (!setting || setting.reminderEnabled !== true) return undefined;
        return self.registration.showNotification('وقت المذاكرة 📚', {
          body: 'خمس دقائق إسباني أو صومالي النهارده هتفرق. افتح التطبيق وكمّل درس.',
          icon: './icon.svg',
          tag: 'daily-study'
        });
      })
      .catch(() => {})
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./');
      return undefined;
    })
  );
});
