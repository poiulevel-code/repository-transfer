self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const { title, body } = event.data.json();
    await self.registration.showNotification(title, {
      body,
      icon: "/icon-180.png",
      badge: "/icon-180.png",
      tag: "siec-prayer",
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const home = new URL("/", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url === home);
    if (existing) await existing.focus();
    else await self.clients.openWindow("/");
  })());
});