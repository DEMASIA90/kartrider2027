// Pengu Dash v1.1 — network-first, exact-version offline cache.
const VERSION = '1.1.0';
const CACHE = 'turbo-kart-v10-' + VERSION;
const base = self.registration.scope;
const abs = p => new URL(p, base).href;
const versioned = p => abs(p + '?v=' + VERSION);
const shell = versioned('index.html');
const ASSETS = [
  ...['course.mjs','style.css','view-config.mjs','app.mjs','audio.mjs','core.mjs','karts.mjs','visual.mjs','p2p.mjs','netsync.mjs','account.mjs','firebase-config.js','manifest.webmanifest'].map(versioned),
  ...['icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png','icons/apple-touch-icon.png',
  'vendor/three.module.min.js','vendor/three.core.min.js','vendor/firebase-auth.mjs',
  ...['EffectComposer','RenderPass','UnrealBloomPass','OutputPass','Pass','ShaderPass','MaskPass'].map(x=>'vendor/addons/postprocessing/'+x+'.js'),
  ...['CopyShader','LuminosityHighPassShader','OutputShader'].map(x=>'vendor/addons/shaders/'+x+'.js')].map(abs)
];
const known = new Set(ASSETS);
function valid(res, url) {
  if (!res || !res.ok || res.redirected) return false;
  const type = res.headers.get('content-type') || '';
  const path = new URL(url).pathname;
  if (/\.(mjs|js)$/.test(path)) return /javascript|ecmascript/i.test(type);
  if (/\.css$/.test(path)) return /text\/css/i.test(type);
  if (/\.html$/.test(path)) return /text\/html/i.test(type);
  if (/\.webmanifest$/.test(path)) return /json|manifest/i.test(type);
  if (/\.png$/.test(path)) return /image\/png/i.test(type);
  return false;
}
async function precache() {
  const cache = await caches.open(CACHE);
  // Commit the offline shell last: a partial install must not advertise an offline-ready release.
  for (const group of [ASSETS, [shell]]) {
    await Promise.all(group.map(async url => {
      const res = await fetch(url, {cache:'no-store'});
      if (!valid(res,url)) throw new Error('Invalid asset: '+url);
      await cache.put(url,res);
    }));
  }
}
self.addEventListener('install', e => {
  e.waitUntil((async()=>{
    // An offline/failed precache must never prevent online recovery.
    try { await precache(); } catch(e) { console.warn('Offline precache incomplete',e); }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async()=>{
    for (const key of await caches.keys()) if (key.startsWith('turbo-kart-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || !url.href.startsWith(base) || url.pathname.includes('/api/')) return;
  const nav = req.mode === 'navigate';
  if (!nav && !known.has(url.href)) return; // No interception of old/unversioned game modules or unrelated files.
  e.respondWith((async()=>{
    try {
      const res = await fetch(req, {cache:'no-store'});
      if (nav) return res; // Never overwrite the exact-version offline shell with a later release.
      if (valid(res,url.href)) return res;
      // Never serve HTML or an incorrect MIME type as JavaScript/CSS.
      if (res.ok) throw new Error('Unexpected asset content type');
      return res;
    } catch(err) {
      const hit = await (await caches.open(CACHE)).match(nav ? shell : url.href);
      if (hit && valid(hit,nav ? shell : url.href)) return hit;
      return new Response('Pengu Dash: network asset unavailable', {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    }
  })());
});
