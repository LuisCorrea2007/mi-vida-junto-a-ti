// No authenticated pages, private requests, signed URLs or user content enter Cache Storage.
const CACHE = "nuestro-espacio-v7";
const OFFLINE = "/offline.html";
const MAX_ASSETS = 100;
const PREF_KEY = "ne-push-preference-v1";
const kinds = {
  chat: "Tienes un mensaje",
  recuerdos: "Tienes un aviso de recuerdos",
  planes: "Tienes un aviso de planes",
  otros: "Tienes un nuevo aviso",
};
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE, { credentials: "omit", cache: "reload" })))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("nuestro-espacio") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
function staticAsset(req, url) {
  if (url.search || url.hash || req.headers?.has("authorization") || req.headers?.has("range"))
    return false;
  // Only content-hashed bundler files; unversioned icons and manifests may change.
  return /^\/assets\/[\w.-]+-[\w-]{8,}\.(js|css|woff2?|png|webp|avif|svg|jpg|jpeg|ico)$/i.test(
    url.pathname,
  );
}
function canCache(res, url) {
  const mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = url.pathname.split(".").pop().toLowerCase();
  const types = {
    js: ["text/javascript", "application/javascript", "application/x-javascript"],
    css: ["text/css"],
    woff: ["font/woff", "application/font-woff", "application/x-font-woff"],
    woff2: ["font/woff2", "application/font-woff2", "application/x-font-woff2"],
    png: ["image/png"],
    webp: ["image/webp"],
    avif: ["image/avif"],
    svg: ["image/svg+xml"],
    jpg: ["image/jpeg"],
    jpeg: ["image/jpeg"],
    ico: ["image/x-icon", "image/vnd.microsoft.icon"],
  };
  if (res.redirected || !types[ext]?.includes(mime)) return false;
  const vary = (res.headers.get("vary") || "")
    .toLowerCase()
    .split(",")
    .map((name) => name.trim());
  if (vary.some((name) => ["*", "cookie", "authorization", "proxy-authorization"].includes(name)))
    return false;
  const control = res.headers.get("cache-control") || "";
  const bytes = Number(res.headers.get("content-length"));
  return (
    res.status === 200 &&
    res.type !== "opaque" &&
    !/private|no-store|no-cache/i.test(control) &&
    bytes > 0 &&
    bytes <= 3 * 1024 * 1024
  );
}
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-store" }).catch(
        async () =>
          (await caches.match(OFFLINE)) ||
          new Response("Sin conexión. Vuelve a intentarlo.", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
          }),
      ),
    );
    return;
  }
  if (!staticAsset(req, url)) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      const res = await fetch(req, { credentials: "omit", cache: "no-store" });
      if (canCache(res, url)) {
        try {
          const keys = await cache.keys();
          const assets = keys.filter((k) => new URL(k.url).pathname !== OFFLINE);
          if (assets.length >= MAX_ASSETS) await cache.delete(assets[0]);
          await cache.put(req, res.clone());
        } catch {
          /* offline or quota failure must never prevent current response */
        }
      }
      return res;
    }),
  );
});
// idb-keyval's store is used only to read the current device's non-content push preferences.
function readPreference() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (!done) {
        done = true;
        resolve(value);
      }
    };
    try {
      const req = indexedDB.open("keyval-store");
      req.onupgradeneeded = () => {
        req.transaction.abort();
        finish(null);
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction("keyval", "readonly");
          const child = tx.objectStore("keyval").get(PREF_KEY);
          child.onsuccess = () => finish(child.result);
          child.onerror = () => finish(null);
          tx.oncomplete = () => db.close();
          tx.onabort = () => {
            db.close();
            finish(null);
          };
        } catch {
          db.close();
          finish(null);
        }
      };
    } catch {
      finish(null);
    }
  });
}
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data;
      try {
        data = event.data?.json();
      } catch {
        return;
      }
      const pref = await readPreference();
      if (
        !data ||
        !pref ||
        !pref.owner ||
        data.recipient !== pref.owner ||
        !Object.prototype.hasOwnProperty.call(kinds, data.kind) ||
        !Array.isArray(pref.categories) ||
        !pref.categories.includes(data.kind)
      )
        return;
      // Never display sender-supplied text or a private deep-link on a lock screen.
      await self.registration.showNotification("Nuestro Espacio", {
        body: pref.showCategory === true ? kinds[data.kind] : "Tienes un nuevo aviso",
        icon: "/icon-192.png?v=3",
        badge: "/icon-192.png?v=3",
        tag: "ne-" + data.kind,
        data: { link: "/panel", recipient: pref.owner },
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const pref = await readPreference();
      // Suppress obsolete notifications across logout/switch. Never trust deep links.
      if (!pref || event.notification.data?.recipient !== pref.owner) return;
      const url = new URL("/panel", self.location.origin).href;
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = clients.find((c) => "focus" in c);
      if (open) {
        await open.navigate(url);
        return open.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});
