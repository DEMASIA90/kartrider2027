// TURBO KART service worker — makes the game installable and loadable offline (AI race).
// Game files: network first (so every update shows up immediately), cache as fallback.
// Three.js / icons: cache first (they never change).
const CACHE = "turbo-kart-v6";
const CORE = [
  "./", "./index.html", "./style.css", "./app.mjs", "./core.mjs", "./visual.mjs", "./p2p.mjs", "./netsync.mjs",
  "./firebase-config.js", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png",
  "./vendor/three.module.min.js", "./vendor/three.core.min.js",
  "./vendor/addons/postprocessing/EffectComposer.js", "./vendor/addons/postprocessing/RenderPass.js",
  "./vendor/addons/postprocessing/UnrealBloomPass.js", "./vendor/addons/postprocessing/OutputPass.js",
  "./vendor/addons/postprocessing/Pass.js", "./vendor/addons/postprocessing/ShaderPass.js", "./vendor/addons/postprocessing/MaskPass.js",
  "./vendor/addons/shaders/CopyShader.js", "./vendor/addons/shaders/LuminosityHighPassShader.js", "./vendor/addons/shaders/OutputShader.js",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request,
    url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/")) return; // Firebase / server API: never cached
  const stable = url.pathname.includes("/vendor/") || url.pathname.includes("/icons/");
  if (stable) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => (caches.open(CACHE).then((c) => c.put(req, res.clone())), res))));
    return;
  }
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("./index.html"))),
  );
});
