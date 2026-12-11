// Service worker mínimo: guarda la cubierta de la app para abrirla sin señal dentro del súper.
// Las llamadas a la API no se guardan aquí; la lista y el catálogo se guardan en localStorage.
const CACHE = "pantry-shell-v2";

self.addEventListener("install", (event) => {
  // También el manifiesto y los íconos de "Gasto rápido", para que esa pantalla abra sin señal.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(["/index.html", "/manifest-gasto.json", "/gasto192.png", "/gasto512.png", "/gasto-maskable512.png"])
      )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Navegación: red primero, y si no hay señal, la página guardada.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put("/index.html", copy));
          return response;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Archivos con hash (js, css, imágenes): se guardan al verlos la primera vez.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
    )
  );
});
