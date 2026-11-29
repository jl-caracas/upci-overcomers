/* global self, clients */
self.addEventListener("push", (event) => {
  event.waitUntil(self.registration.showNotification("Overcomers Church", {
    body: event.data?.text() === "enabled"
      ? "Device notifications are enabled."
      : "You have a new update in the member portal.",
    icon: "/overcomers/app-icon-192.png",
    tag: "overcomers-portal-update",
  }));
});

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
