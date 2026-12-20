/* Jamat Finder: service worker. Isse site app ki tarah install hoti hai aur bina internet ke bhi khulti hai.
   - Page (index.html, admin.html) aur app ka manifest: pehle internet se, taaki naye waqt (aur app ka naya naam /
     icon) turant milein. Internet na ho (ya 4 second mein jawab na aaye) to pichhli saved copy.
   - App ke icon ka address "?v=2" jaisa: icon badlein to yeh number badha dein (manifest, index.html aur
     neeche CORE mein), taaki har phone nayi tasveer le, purani saved copy nahi.
   - Icons, posters, fonts aur sky.js (page ke rang): saved copy turant, aur peeche se nayi copy le kar save (agli baar ke liye).
     Naye poster (posters/<program id>/<naam>.jpg) ka naam kabhi nahi badalta: ek baar save, phir internet se dobara nahi.
   - Database (Firebase), map, jagah ki search, site ka /api/ (photo bhejna) aur saboot ki photo (/proofs/, sirf admin):
     hamesha internet se, kabhi save nahi hoti.
   Is file mein kuch badlein (jaise CORE list) to VERSION badha dein: purani saved files apne aap hat jaati hain.
   index.html aur posters badalne par VERSION badhane ki zaroorat nahi. */
var VERSION = 'v6';   /* v6: naye poster (Cloudflare se) ek hi baar; /api/ aur /proofs/ kabhi save nahi. v5: sky.js (rang suraj ke saath). v4: app ka hara icon (naya address), manifest internet se pehle. v3: Green theme aur naya font. v2: app ka naam Jamat Finder */
var CACHE = 'mjt-' + VERSION;
var CORE = ['./', 'sky.js', 'manifest.webmanifest', 'favicon.ico', 'icons/icon.svg', 'icons/icon-green.svg', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/icon-maskable-512.png?v=2', 'icons/apple-touch-icon.png?v=2'];
var FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
var PAGE_WAIT = 4000;   /* itni der internet ka intezar, phir saved copy */

function noop() {}
/* Saved copy ka naam: poora address; page ke liye bina ?query ke, aur ".../index.html" = ".../" */
function keyFor(req) {
  var u = new URL(req.url);
  u.hash = '';
  if (req.mode === 'navigate') { u.search = ''; u.pathname = u.pathname.replace(/\/index\.html$/, '/'); }
  return u.href;
}
function okToSave(res) { return !!res && (res.ok || res.type === 'opaque'); }
/* Nayi copy save; copy usi waqt banti hai, jawab browser ko dene se pehle */
function saveCopy(key, res) {
  if (!okToSave(res)) return Promise.resolve();
  var copy = res.clone();
  return caches.open(CACHE).then(function (c) { return c.put(key, copy); }).catch(noop);
}
function savedCopy(key) { return caches.open(CACHE).then(function (c) { return c.match(key, { ignoreVary: true }); }); }

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(CORE.map(function (u) {   /* ek file na mile to baaki phir bhi save hon */
      return fetch(new Request(u, { cache: 'reload' })).then(function (res) {
        if (res.ok) return c.put(new URL(u, self.registration.scope).href, res);
      }).catch(noop);
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('mjt-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Page: internet pehle; na mile ya der lage to saved copy; dono na hon to browser ka apna "offline" page */
function pageFirst(e) {
  var key = keyFor(e.request), net = fetch(e.request);
  e.waitUntil(net.then(function (res) { return res.type === 'basic' ? saveCopy(key, res) : null; }, noop));   /* worker copy save hone tak zinda */
  return new Promise(function (resolve, reject) {
    var done = false, timer;
    function finish(res) { if (!done) { done = true; clearTimeout(timer); resolve(res); } }
    timer = setTimeout(function () { savedCopy(key).then(function (hit) { if (hit) finish(hit); }); }, PAGE_WAIT);
    net.then(finish, function (err) {
      savedCopy(key).then(function (hit) {
        if (hit) finish(hit);
        else if (!done) { done = true; clearTimeout(timer); reject(err); }
      });
    });
  });
}

/* Icons, posters, fonts: saved copy turant; internet se nayi copy peeche se */
function savedFirst(e) {
  var key = keyFor(e.request), net = fetch(e.request);
  e.waitUntil(net.then(function (res) { return saveCopy(key, res); }, noop));   /* copy pehle, phir jawab page ko */
  return savedCopy(key).then(function (hit) { return hit || net; });
}
/* Naya poster: saved copy ho to wahi (naam kabhi nahi badalta), warna internet se le kar save */
var FIXED = /\/posters\/[A-Za-z0-9-]{8,40}\/[0-9a-z-]+\.jpg$/;
function savedOnly(e) {
  var key = keyFor(e.request);
  return savedCopy(key).then(function (hit) {
    return hit || fetch(e.request).then(function (res) { return saveCopy(key, res).then(function () { return res; }); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;   /* save karna (database) seedha internet par */
  if (url.origin === self.location.origin && /^\/(api|proofs)\//.test(url.pathname)) return;   /* photo bhejna, admin ki photo: browser khud */
  if (url.origin === self.location.origin && FIXED.test(url.pathname)) e.respondWith(savedOnly(e));
  else if (url.origin === self.location.origin) e.respondWith(req.mode === 'navigate' || /\/manifest\.webmanifest$/.test(url.pathname) ? pageFirst(e) : savedFirst(e));   /* manifest: install ki hui app ko naya icon / naam turant mile */
  else if (FONT_HOSTS.indexOf(url.hostname) > -1) e.respondWith(savedFirst(e));
  /* baaki sab (database, map, jagah ki search): browser khud internet se */
});

/* Page batata hai kaun si files kaam ki hain (posters, fonts): jo save nahi, unhe abhi save kar lo */
self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type !== 'save' || !Array.isArray(d.urls)) return;
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(d.urls.slice(0, 60).map(function (u) {
      var url;
      try { url = new URL(String(u), self.registration.scope); } catch (err) { return null; }
      if (url.origin !== self.location.origin && FONT_HOSTS.indexOf(url.hostname) < 0) return null;
      url.hash = '';
      return c.match(url.href, { ignoreVary: true }).then(function (hit) {
        if (hit) return null;
        return fetch(url.href).then(function (res) { if (res.ok) return c.put(url.href, res); }).catch(noop);
      });
    }));
  }));
});
