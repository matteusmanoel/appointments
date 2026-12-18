const CACHE_NAME = "navalhia-v4";
const CORE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/logo-v5.png",
  "/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  // Apaga caches de versões anteriores, inclusive HTML antigo e
  // respostas HTML gravadas por engano no lugar de JS/CSS.
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isHtml(response) {
  const type = (response && response.headers.get("content-type")) || "";
  return type.toLowerCase().includes("text/html");
}

function isNavigationRequest(request, url) {
  return (
    request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname === "/index.html"
  );
}

// HTML sempre vem da rede primeiro, para um deploy novo nunca ficar preso a um
// index.html antigo que aponta para bundles que já não existem.
async function networkFirstHtml(request) {
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.status === 200 && isHtml(networkResponse)) {
      const copy = networkResponse.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy).catch(() => {}));
    }
    return networkResponse;
  } catch (error) {
    const cached =
      (await caches.match(request)) ||
      (await caches.match("/index.html")) ||
      (await caches.match("/"));
    return cached || Response.error();
  }
}

// Arquivos estáticos: cache primeiro, mas nunca aceitar HTML no lugar de JS/CSS
// (o rewrite da SPA devolvia index.html com 200 para assets antigos).
async function cacheFirstAsset(request, url) {
  const isAsset = url.pathname.startsWith("/assets/");
  const cached = await caches.match(request);
  if (cached && !(isAsset && isHtml(cached))) return cached;

  try {
    const networkResponse = await fetch(request);
    if (!networkResponse || networkResponse.status !== 200) return networkResponse;
    // Nunca gravar HTML no lugar de /assets/*, /sw.js ou /manifest.json.
    const neverCacheHtml =
      isAsset || url.pathname === "/sw.js" || url.pathname === "/manifest.json";
    if (!(neverCacheHtml && isHtml(networkResponse))) {
      const copy = networkResponse.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy).catch(() => {}));
    }
    return networkResponse;
  } catch (error) {
    // Falha de rede em JS/CSS/asset: erro de rede, nunca o HTML da página.
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isLocal =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]" ||
    url.hostname.endsWith(".local");
  const isViteModule =
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/node_modules/") ||
    url.searchParams.has("t") ||
    url.searchParams.has("v");

  // Nunca interceptar HMR/módulos do Vite — cache stale duplica React context (useAuth fora do Provider).
  if (isLocal || isViteModule) return;

  // API nunca entra no cache. Um /api/auth/me antigo reabria o modal de senha
  // mesmo com must_change_password=false no banco. fetch cache: no-store não fura o SW.
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // O próprio service worker nunca é servido pelo cache.
  if (url.pathname === "/sw.js") return;

  if (isNavigationRequest(request, url)) {
    event.respondWith(networkFirstHtml(request));
    return;
  }

  event.respondWith(cacheFirstAsset(request, url));
});
