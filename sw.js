const CACHE_NAME = 'swanarh-classroom-v27';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/icon.svg',
];

const IS_PREVIEW_HOST =
  self.location.hostname.includes('.run.app') ||
  self.location.hostname.includes('.googleusercontent.com');

function cleanRedirectedResponse(response) {
  if (!response || !response.redirected) {
    return Promise.resolve(response);
  }
  return response.blob().then(
    (bodyBlob) =>
      new Response(bodyBlob, {
        status: response.status || 200,
        statusText: response.statusText,
        headers: response.headers,
      })
  );
}

function fetchWithTimeout(request, timeoutMs, fetchOptions) {
  return new Promise((resolve, reject) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('SW navigation timeout'));
    }, timeoutMs);

    const opts = Object.assign(
      { cache: 'no-store', credentials: 'same-origin' },
      fetchOptions || {},
      controller ? { signal: controller.signal } : {}
    );

    const targetUrl = typeof request === 'string' ? request : request.url;
    fetch(targetUrl, opts)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (IS_PREVIEW_HOST) {
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        PRECACHE_ASSETS.map((assetUrl) =>
          fetch(assetUrl, { cache: 'reload' })
            .then((res) => {
              if (res && res.status === 200 && !res.redirected) {
                return cache.put(assetUrl, res);
              }
              return undefined;
            })
            .catch(() => {})
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  if (IS_PREVIEW_HOST) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => self.registration.unregister())
        .catch(() => {})
    );
    return;
  }

  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      ),
    ]).then(() => {
      // Notify all open tabs that the newest version is active
      return self.clients.matchAll({ type: 'window' }).then((clients) => {
        clients.forEach((client) => {
          try {
            client.postMessage({ type: 'SW_ACTIVATED', version: CACHE_NAME });
          } catch {}
        });
      });
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'CLEAR_CACHES') {
    caches.keys().then((keys) => {
      keys.forEach((key) => caches.delete(key));
    });
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          try {
            client.postMessage({
              type: 'NOTIFICATION_CLICKED',
              courseId: notifData.courseId,
              targetTab: notifData.targetTab,
            });
          } catch {}
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept AI Studio / Cloud Run preview hosts or __aistudio_auth_token handshake redirects
  if (
    IS_PREVIEW_HOST ||
    url.hostname.includes('.run.app') ||
    url.hostname.includes('.googleusercontent.com') ||
    url.search.includes('__aistudio_auth_token')
  ) {
    if (IS_PREVIEW_HOST) {
      self.registration.unregister().catch(() => {});
    }
    return;
  }

  // Strict Network-Only for external API calls (Supabase REST/Auth) and /api/* endpoints
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('supabase.co')
  ) {
    if (url.pathname.startsWith('/api/')) {
      event.respondWith(fetch(request, { cache: 'no-store' }));
    }
    return;
  }

  // Strict Network-First for HTML navigation/documents so GitHub Pages deployments apply immediately
  if (
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    url.pathname.endsWith('.html') ||
    url.pathname === '/'
  ) {
    event.respondWith(
      fetchWithTimeout(request, 4000, { cache: 'no-store' })
        .then((response) => cleanRedirectedResponse(response))
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned)).catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match('/') || caches.match('/index.html'))
            .then((cached) => cleanRedirectedResponse(cached))
        )
    );
    return;
  }

  // Strict Network-First for JS and CSS bundles so code/style updates apply immediately on student phones
  if (
    request.destination === 'script' ||
    request.destination === 'style' ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css')
  ) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          const ct = (response && response.headers && response.headers.get('content-type')) || '';
          if (
            response &&
            response.status === 200 &&
            response.type === 'basic' &&
            !response.redirected &&
            !ct.toLowerCase().includes('text/html')
          ) {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Network-First for static PWA icons and manifest with offline fallback
  if (PRECACHE_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.status === 200 && !response.redirected) {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
  }
});
