// オフラインで開けるように、画面を構成するファイルだけを端末に残す。
const CACHE = "koe-no-moto";
const FIXED = ["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];

/** 最新の index.html と、そこから読み込まれるファイルを保存し、使われなくなった古いファイルを消す。 */
async function store(response) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  const wanted = [...FIXED, ...assets];
  for (const path of wanted) if (!(await cache.match(path))) await cache.add(path);
  // 部品がそろってから入れ替えるので、途中で通信が切れても前の版が開ける
  await cache.put("/", response);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/" && !wanted.includes(pathname)) await cache.delete(request);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/", { cache: "no-cache" }).then(store).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(request.mode === "navigate" ? openPage(event) : openFile(request));
});

async function openPage(event) {
  try {
    const response = await fetch(event.request, { signal: AbortSignal.timeout(3000) });
    if (response.ok) event.waitUntil(store(response.clone()).catch(() => undefined));
    return response;
  } catch {
    return (await caches.match("/")) ?? Response.error();
  }
}

async function openFile(request) {
  return (await caches.match(request)) ?? fetch(request);
}
