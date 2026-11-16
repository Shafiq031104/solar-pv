// Service worker ringkas (tiada cache) - hanya supaya Android boleh "Install app".
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
