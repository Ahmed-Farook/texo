// texō's website without a connection. Built by the offlineWebsite plugin in vite.config.ts, which fills
// in the lists below. Only the website uses it; notes themselves are never kept here.
const VERSION = __VERSION__;
const CORE = __CORE__; // What the first screen needs
const REST = __REST__; // Whiteboards, formulas, diagrams...: fetched once the app is running
const NAME = `texo-${VERSION}`;
const PAGE = '/index.html';
const files = new Set([...CORE, ...REST]);

/** Files under /assets/ have their contents in their name, so an earlier copy is still right. */
async function keep(cache, path) {
  if (await cache.match(path)) return;
  const earlier = path.startsWith('/assets/') && (await caches.match(path));
  const response = earlier || (await fetch(path, { cache: 'no-cache' }));
  // A missing file comes back as the page itself
  const isPage = (response.headers.get('content-type') || '').includes('text/html');
  if (!response.ok || isPage !== (path === PAGE)) throw new Error(`Couldn't get ${path}`);
  await cache.put(path, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(NAME);
      await Promise.all(CORE.map((path) => keep(cache, path)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // The version before this one stays, for pages that still have it open
      const names = (await caches.keys()).filter((name) => name.startsWith('texo-') && name !== NAME);
      await Promise.all(names.slice(0, -1).map((name) => caches.delete(name)));
    })()
  );
});

let filling = null;
async function fill() {
  const cache = await caches.open(NAME);
  const queue = [...REST];
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) await keep(cache, queue.shift()).catch(() => {});
    })
  );
}
self.addEventListener('message', (event) => {
  if (event.data !== 'texo:fill') return;
  filling ??= fill().finally(() => (filling = null));
  event.waitUntil(filling);
});

const savedPage = async () => (await (await caches.open(NAME)).match(PAGE)) || caches.match(PAGE);

/** The newest version if there's a connection; the saved one if there isn't, or it takes too long. */
async function openPage(request) {
  const online = fetch(request);
  const saved = savedPage();
  try {
    const response = await Promise.race([
      online,
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), 4000)),
    ]);
    if (response.status < 500) return response;
    return (await saved) || response;
  } catch (_) {
    return (await saved) || online;
  }
}

async function getFile(request, path) {
  const cache = await caches.open(NAME);
  const saved = (await cache.match(path)) || (await caches.match(path));
  if (saved) return saved;
  const response = await fetch(request);
  if (files.has(path) && response.ok && !(response.headers.get('content-type') || '').includes('text/html')) {
    cache.put(path, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Everything else (the cloud, the page for confirmed emails) goes straight to the network
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    if (!/\.[a-z0-9]+$/i.test(url.pathname) || url.pathname === PAGE) event.respondWith(openPage(request));
  } else if (files.has(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith(getFile(request, url.pathname));
  }
});
