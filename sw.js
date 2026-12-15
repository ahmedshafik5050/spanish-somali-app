const APP_CACHE = 'es-so-app-v20';
const AUDIO_CACHE = 'es-so-audio-v1';
const SETTINGS_CACHE = 'es-so-settings-v1';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  // Atomic shell install: './' and './index.html' MUST land fresh, or
  // the whole install fails (no skipWaiting, old worker + old cache
  // keep serving untouched). Optional assets stay best-effort.
  const stamp = Date.now();
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => Promise.all(CORE.map((u) => {
        const required = u === './' || u === './index.html';
        // Never cache-add the shell here: that request passes through
        // the OLD worker's cache-first fetch handler (and the HTTP
        // cache), so the new cache gets poisoned with the old
        // index.html. The stale page then keeps detecting a newer
        // sw.js on the server and re-shows the update button forever.
        // The update-check marker (with a timestamp, so no CDN edge
        // can answer from a stale copy of the marker URL) makes the
        // old handler go straight to the network with no-store;
        // store the fresh copy under the clean URL.
        return fetch(u + '?update-check=' + APP_CACHE + '-' + stamp, { cache: 'no-store' })
          .then((response) => {
            if (response && response.ok) return cache.put(u, response);
            if (required) throw new Error('shell install failed: ' + u);
            return undefined;
          })
          .catch((err) => { if (required) throw err; return undefined; });
      })))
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
      .then(() => caches.open(APP_CACHE).then((cache) => cache.keys()
        .then((reqs) => Promise.all(reqs
          .filter((r) => r.url.includes('update-check='))
          .map((r) => cache.delete(r))))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Never intercept cross-origin requests (e.g. Google Fonts): a hanging
  // third-party request must not block first paint / splash dismissal.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/audio-cache/')) {
    event.respondWith(
      caches.open(AUDIO_CACHE)
        .then((cache) => cache.match(event.request))
        .then((hit) => hit || new Response('', { status: 404 }))
    );
    return;
  }
  // Update checks must always see the network copy.
  if (url.pathname.endsWith('/sw.js') || url.searchParams.has('update-check')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }
  const isAudioPackage = /\/audio\/[^/]+\.json$/.test(url.pathname);
  if (isAudioPackage) {
    // Transport only; extracted MP3 in AUDIO_CACHE is the offline copy.
    event.respondWith(fetch(event.request).catch(() => new Response('', { status: 404 })));
    return;
  }
  // App shell / navigation: cache-first with background revalidation.
  // The installed app must open instantly from cache even on a slow or
  // hanging network; network-first here left it stuck on the splash
  // screen waiting for a fetch that might never settle.
  // Revalidate against the network copy (no-cache), never a stale
  // HTTP-cache copy, and refresh both shell keys so '/' and
  // '/index.html' can never disagree about the app version.
  // waitUntil is registered synchronously, before respondWith, so the
  // browser cannot kill the worker before the background cache write
  // lands (registering it inside a .then was too late).
  const network = fetch(event.request.url, { cache: 'no-cache' })
    .then((response) => {
      if (response && response.ok) {
        const copy = response.clone();
        const isShell = url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
        return caches.open(APP_CACHE).then((cache) => Promise.all([
          cache.put(event.request, copy.clone()).catch(() => {}),
          isShell ? cache.put('./index.html', copy.clone()).catch(() => {}) : null,
          isShell ? cache.put('./', copy).catch(() => {}) : null
        ])).catch(() => {}).then(() => response);
      }
      return response;
    })
    .catch(() => null);
  event.waitUntil(network);
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true })
      .then((hit) => hit || network.then((response) => response || caches.match('./index.html')))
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
        // Periodic Background Sync timing is browser-controlled and cannot
        // guarantee the exact chosen minute; still honor the chosen time
        // as the earliest point and notify at most once per local day.
        const now = new Date();
        const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
        if (setting.lastReminderDate === today) return undefined;
        const parts = String(setting.reminderTime || '19:00').split(':');
        let hh = parseInt(parts[0], 10), mm = parseInt(parts[1], 10);
        if (isNaN(hh) || hh < 0 || hh > 23) hh = 19;
        if (isNaN(mm) || mm < 0 || mm > 59) mm = 0;
        const due = new Date(now); due.setHours(hh, mm, 0, 0);
        if (now < due) return undefined;
        return self.registration.showNotification('وقت المذاكرة 📚', {
          body: 'خمس دقائق إسباني أو صومالي النهارده هتفرق. افتح التطبيق وكمّل درس.',
          icon: './icon.svg',
          tag: 'daily-study'
        }).then(() => caches.open(SETTINGS_CACHE).then((cache) => cache.put(
          new URL('./reminder-setting.json', self.registration.scope).href,
          new Response(JSON.stringify(Object.assign({}, setting, { lastReminderDate: today })),
            { headers: { 'Content-Type': 'application/json' } })
        )));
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
