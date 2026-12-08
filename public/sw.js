/* global self, clients */
const ocrRuntimeCache = "giving-ocr-runtime-v1";
const ocrAssets = /^\/giving-ocr\/(?:trocr\/(?:worker\.mjs|transformers\.min\.js|ort-wasm-simd-threaded\.(?:mjs|wasm))|worker\.min\.js|eng\.traineddata\.gz|tesseract-core-(?:lstm|simd-lstm|relaxedsimd-lstm)\.wasm\.js)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("giving-ocr-runtime-") && key !== ocrRuntimeCache)
      .map((key) => caches.delete(key)));
    await clients.claim();
  })());
});

// Keep copies of scanner software files so they can be reused offline. Portal records stay out of this cache.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || event.request.headers.has("Range") ||
      url.origin !== self.location.origin || !ocrAssets.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(ocrRuntimeCache).catch(() => null);
    const cached = await cache?.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (cache && response.ok && response.status === 200) {
      event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
    }
    return response;
  })());
});

// Show a phone notification even when the portal is closed.
self.addEventListener("push", (event) => {
  const text = event.data?.text();
  let notification;
  try {
    notification = JSON.parse(text)?.notification;
  } catch {
    // Earlier deployments sent a short string.
  }
  event.waitUntil(self.registration.showNotification(notification?.title ?? "Overcomers Church", {
    body: notification?.body ?? (text === "enabled"
      ? "Phone push notifications are working."
      : "You have a new update in the member portal."),
    icon: "/overcomers/app-icon-192.png",
    tag: notification?.tag ?? "overcomers-portal-update",
  }));
});

// Take the member to the notification inbox when they tap an alert.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL("/portal?inbox=1", self.location.origin);
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const portal = windows.find((client) => new URL(client.url).pathname === "/portal");
    if (portal) {
      await portal.focus();
      portal.postMessage("open-notifications");
    } else {
      await clients.openWindow(url.href);
    }
  })());
});
