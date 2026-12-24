/* Jamat Finder: service worker. Isse site app ki tarah install hoti hai aur bina internet ke bhi khulti hai.
   - Page (index.html, admin.html) aur app ka manifest: pehle internet se, taaki naye waqt (aur app ka naya naam /
     icon) turant milein. Internet na ho (ya 4 second mein jawab na aaye) to pichhli saved copy.
   - App ke icon ka address "?v=2" jaisa: icon badlein to yeh number badha dein (manifest, index.html aur
     neeche CORE mein), taaki har phone nayi tasveer le, purani saved copy nahi.
   - Icons, posters, fonts aur sky.js (page ke rang): saved copy turant, aur peeche se nayi copy le kar save (agli baar ke liye).
     Naye poster (posters/<program id>/<naam>.jpg) ka naam kabhi nahi badalta: ek baar save, phir internet se dobara nahi.
   - Database (Firebase), map, jagah ki search, site ka /api/ (photo bhejna) aur saboot ki photo (/proofs/, sirf admin):
     hamesha internet se, kabhi save nahi hoti.
   - Notifications (neeche, NOTIFICATIONS): site ka Cloudflare code Firebase Cloud Messaging se sirf data bhejta hai; yahan us se
     alert banta hai, phone ki bhasha mein.
   Is file mein kuch badlein (jaise CORE list) to VERSION badha dein: purani saved files apne aap hat jaati hain.
   index.html aur posters badalne par VERSION badhane ki zaroorat nahi. */
var VERSION = 'v8';   /* v8: Urdu alerts mein "·" ki jagah "،". v7: notifications ka chhota nishaan (badge). v6: naye poster (Cloudflare se) ek hi baar; /api/ aur /proofs/ kabhi save nahi. v5: sky.js (rang suraj ke saath). v4: app ka hara icon (naya address), manifest internet se pehle. v3: Green theme aur naya font. v2: app ka naam Jamat Finder */
var CACHE = 'mjt-' + VERSION;
var CORE = ['./', 'sky.js', 'manifest.webmanifest', 'favicon.ico', 'icons/icon.svg', 'icons/icon-green.svg', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/icon-maskable-512.png?v=2', 'icons/apple-touch-icon.png?v=2', 'icons/badge-96.png'];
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

/* =====================================================================
   NOTIFICATIONS. Site ka Cloudflare code (worker/notify.js) Firebase Cloud Messaging se sirf data bhejta hai (k = kis cheez ka
   alert). Yahan us data se alert banta hai, phone ki bhasha mein: page (index.html) is bhasha ka text cache 'jf-notify' mein
   '/__notify' par rakhta hai, saath mein phone ke topics; na ho to English. Har push par ek alert zaroor dikhta hai (browser ka
   niyam). Ek hi cheez ke alert (jaise ek hi waqt ki do masjidon ki jamaat, ek masjid ki kai khabrein) ek hi alert mein judte hain.
   ===================================================================== */
var N_EN = {
  nJ: '{p} jamat in {n} min', nJNow: '{p} jamat now', nAlso: 'also {t}', nTimesChg: '{p} jamat now {b} (was {a})', nTimesNew: '{p} jamat: {b}',
  nTimesGone: '{p} jamat time removed', nTimesUpd: 'Namaz times updated', nMgGap: 'Maghrib jamat {n} min after the azan', nSpAdd: '{s} added: {d}',
  nSpChg: '{s} changed: {d}', nSpDel: '{s} removed', nPNew: 'New programme: {t}', nPChg: 'Programme changed: {t}', nPPost: 'Programme postponed: {t}',
  nPCan: 'Programme cancelled: {t}', nPDel: 'Programme removed: {t}', nCityT: 'New in {c}', nNewM: 'New masjid: {m}', nEveT: 'Tomorrow: special namaz',
  nTonight: 'Tonight', nTomorrow: 'Tomorrow', nMoon: 'if the moon is sighted', nPinT: 'Please confirm the times', nPinB: '{m}: not confirmed for {n} days. Tap to check and save.',
  nOpen: 'Open', dir: 'Directions', p_fajr: 'Fajr', p_zuhr: 'Zuhr', p_asr: 'Asr', p_maghrib: 'Maghrib', p_isha: 'Isha', p_jumuah: 'Jumuah', uSpecial: 'Special namaz',
  sp_taraweeh: 'Taraweeh', sp_eidUlFitr: 'Eid-ul-Fitr namaz', sp_eidUlAdha: 'Eid-ul-Adha namaz', sp_nafil: 'Nafil namaz', sp_other: 'Other',
  hMonths: 'Muharram|Safar|Rabi ul Awwal|Rabi us Sani|Jamadi ul Awwal|Jamadi us Sani|Rajab|Shaban|Ramzan|Shawwal|Zil Qada|Zil Hijja', hEra: 'Hijri',
  oNewYear: 'Islamic New Year', oAshura: 'Ashura', oMilad: 'Eid Milad-un-Nabi', oMeraj: 'Shab-e-Meraj', oBarat: 'Shab-e-Barat', oRamzan: 'Ramadan begins',
  oQadr: 'Shab-e-Qadr', oEidFitr: 'Eid ul Fitr', oArafah: 'Day of Arafah', oEidAdha: 'Eid ul Adha'
};
var N_ADMIN = {   /* admin page English mein hai (worker/index.js NOTIFY jaisa) */
  masjid: 'A new masjid is waiting for approval', program: 'A new programme is waiting for approval', masjidEdit: 'Changes to a masjid are waiting for approval',
  programEdit: 'Changes to a programme are waiting for approval', removal: 'A request to remove a masjid is waiting'
};
var N_ICON = 'icons/icon-192.png?v=2', N_BADGE = 'icons/badge-96.png', N_MONTH_START = ['oNewYear', 'oRamzan', 'oEidFitr'];
var nChain = Promise.resolve();   /* ek ke baad ek: saath aaye do alert ek doosre ko na mitayein */

function nSaved() {
  return caches.open('jf-notify').then(function (c) { return c.match('/__notify'); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
}
function nFill(s, v) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v[k] !== undefined ? v[k] : m; }); }
function nList(x) { try { var a = JSON.parse(x); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function nText(L) {   /* is phone ki bhasha ke text, tareekh aur ank */
  var T = {}, s = (L && L.s) || {};
  Object.keys(N_EN).forEach(function (k) { T[k] = typeof s[k] === 'string' ? s[k] : N_EN[k]; });
  var loc = (L && L.loc) || 'en-IN', nu = (L && L.nu) || '', fmt;
  try { fmt = new Intl.DateTimeFormat(loc + '-u-nu-latn', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }); } catch (e) { fmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }); }
  T.dg = function (x) { return nu ? String(x).replace(/[0-9]/g, function (c) { return nu.charAt(+c); }) : String(x); };   /* tareekh aur ginti (ghadi ka waqt 0-9 hi) */
  T.dot = L && L.dir === 'rtl' ? '، ' : ' · ';   /* beech ka nishaan: Urdu mein "·" sifr "۰" jaisa dikhta hai, wahan "،" (page ka dot() bhi yahi) */
  T.day = function (ymd) { var a = String(ymd || '').split('-'); return a.length === 3 ? T.dg(fmt.format(new Date(Date.UTC(+a[0], +a[1] - 1, +a[2])))) : ''; };
  return T;
}
function t12(s) {   /* "19:30" -> "7:30 PM" */
  var m = /^(\d\d):(\d\d)$/.exec(s || '');
  if (!m) return s || '';
  var h = +m[1];
  return (h % 12 || 12) + ':' + m[2] + ' ' + (h >= 12 ? 'PM' : 'AM');
}
function times12(s) { return String(s || '').split(',').filter(Boolean).map(t12).join(', '); }
function nSpName(T, type, title) { return title || T['sp_' + type] || T.uSpecial; }
function nPName(T, p, sp) { return p === 'special' ? (T['sp_' + sp] || sp || T.uSpecial) : (T['p_' + p] || p); }

/* data -> { tag, title, lines, url, dir (raaste ka link), actions } */
function nBuild(d, L) {
  var T = nText(L), k = d.k;
  if (k === 'j') {   /* jamaat se pehle: ek masjid, ya ek hi waqt ki kai (jin topics par phone hai, wahi) */
    var items = nList(d.i), mine = L && Array.isArray(L.topics) ? L.topics : null;
    if (d.tp && mine) {
      var own = items.filter(function (x) { return mine.indexOf('j_' + x[0] + '_' + x[2] + '_' + x[4]) > -1; });
      if (own.length) items = own;
    }
    if (!items.length) return null;
    var x = items[0], at = +x[8] || 0, mins = Math.round((at - Date.now()) / 60000), pName = nPName(T, x[2], x[7]);
    var lines = items.map(function (y) {
      var all = String(y[5] || '').split(',').filter(function (z) { return z && z !== y[3]; });
      return y[1] + T.dot + t12(y[3]) + (all.length ? ' (' + nFill(T.nAlso, { t: all.map(t12).join(', ') }) + ')' : '');
    });
    var one = items.length === 1;
    return { kind: 'j', tag: 'j-' + x[2] + '-' + x[3], title: mins > 0 ? nFill(T.nJ, { p: pName, n: T.dg(mins) }) : nFill(T.nJNow, { p: pName }), lines: lines,
      url: one ? './#m-' + x[0] : './', dir: one && x[6] ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(x[6]) : '',
      actions: one && x[6] ? [{ action: 'dir', title: T.dir }] : [{ action: 'open', title: T.nOpen }], urgent: true };
  }
  if (k === 'u') {   /* follow ki hui masjid ki khabar */
    var out = [], prog = '';
    nList(d.i).forEach(function (y) {
      if (y[0] === 't') {
        if (y.length < 2) { out.push(T.nTimesUpd); return; }
        var p = nPName(T, y[1]), a = y[2] || '', b = y[3] || '';
        if (y[1] === 'maghrib') out.push(b ? nFill(T.nMgGap, { n: T.dg(b.replace('+', '')) }) : T.nTimesUpd);
        else if (a && b) out.push(nFill(T.nTimesChg, { p: p, a: times12(a), b: times12(b) }));
        else if (b) out.push(nFill(T.nTimesNew, { p: p, b: times12(b) }));
        else out.push(nFill(T.nTimesGone, { p: p }));
      } else if (y[0] === 's') {
        var nm = nSpName(T, y[2], y[3]), when = T.day(y[4]) + (y[5] ? ' – ' + T.day(y[5]) : '') + (y[6] ? T.dot + times12(y[6]) : '');
        out.push(nFill(y[1] === 'add' ? T.nSpAdd : y[1] === 'chg' ? T.nSpChg : T.nSpDel, { s: nm, d: when }));
      } else if (y[0] === 'p') {
        var key = { 'new': 'nPNew', chg: 'nPChg', postponed: 'nPPost', cancelled: 'nPCan', deleted: 'nPDel' }[y[1]] || 'nPChg';
        out.push(nFill(T[key], { t: y[3] + (y[4] && y[1] !== 'deleted' ? T.dot + T.day(y[4]) : '') }));
        prog = prog === '' ? y[2] : null;
      }
    });
    if (!out.length) return null;
    return { kind: 'u', tag: 'm-' + d.m, title: d.mn || 'Jamat Finder', lines: out, url: prog && out.length === 1 ? './#p-' + prog : './#m-' + d.m, actions: [{ action: 'open', title: T.nOpen }] };
  }
  if (k === 'e') {   /* kal khaas namaz (ek shaam pehle) */
    var sp = nList(d.i).map(function (y) { return nSpName(T, y[0], y[1]) + T.dot + times12(y[2]); });
    if (!sp.length) return null;
    return { kind: 'e', tag: 'e-' + d.d, title: T.nEveT, lines: [d.mn + ': ' + sp.join('; ')], url: './#m-' + d.m, actions: [{ action: 'open', title: T.nOpen }] };
  }
  if (k === 'c') {   /* shehar mein naya */
    var it = nList(d.i), cl = it.map(function (y) { return y[0] === 'm' ? nFill(T.nNewM, { m: y[2] }) : nFill(T.nPNew, { t: y[2] + (y[3] ? T.dot + T.day(y[3]) : '') }); });
    if (!cl.length) return null;
    var progs = it.every(function (y) { return y[0] === 'p'; });
    return { kind: 'c', tag: 'c-' + d.c, title: nFill(T.nCityT, { c: d.cn || '' }), lines: cl,
      url: it.length === 1 ? (it[0][0] === 'm' ? './#m-' : './#p-') + it[0][1] : (progs ? './#programs' : './'), actions: [{ action: 'open', title: T.nOpen }] };
  }
  if (k === 'i') {   /* Islami din */
    var h = String(d.h || '').split('-'), months = T.hMonths.split('|');
    var hd = h.length === 3 ? T.dg(h[0]) + ' ' + (months[+h[1] - 1] || '') + ' ' + T.dg(h[2]) + ' ' + T.hEra : '';
    var moon = d.w === 'd' && N_MONTH_START.indexOf(d.o) > -1 ? ' (' + T.nMoon + ')' : '';
    return { kind: 'i', tag: 'i-' + d.o, title: T[d.o] || d.o, lines: [(d.w === 'n' ? T.nTonight : T.nTomorrow) + moon + (hd ? T.dot + hd : '')], url: './', actions: [] };
  }
  if (k === 'pin') {   /* PIN wale phone ko: waqt confirm karein */
    return { kind: 'pin', tag: 'pin-' + d.m, title: T.nPinT, lines: [nFill(T.nPinB, { m: d.mn || '', n: T.dg(d.d || '') })], url: './#u-' + d.m, actions: [{ action: 'open', title: T.nOpen }] };
  }
  if (k === 'a') {   /* admin: kuch manzoori ke liye aaya */
    return { kind: 'a', tag: 'admin', title: 'Jamat Finder admin', lines: [(N_ADMIN[d.kind] || 'Something is waiting for you') + '.'], url: './admin', actions: [], urgent: true };
  }
  return null;
}
/* Pehle se dikh raha usi tag ka alert ho to dono ki lines ek alert mein (naya alert dobara awaaz nahi karta) */
function nMerge(x) {
  return self.registration.getNotifications({ tag: x.tag }).then(function (old) {
    var o = old && old[0], prev = o && o.data && Array.isArray(o.data.lines) ? o.data.lines : null;
    if (!prev) return x;
    var lines = prev.slice();
    x.lines.forEach(function (l) { if (lines.indexOf(l) < 0) lines.push(l); });
    x.lines = lines.slice(-8);
    x.quiet = true;
    if (x.kind === 'j' && x.lines.length > 1) { x.url = './'; x.dir = ''; x.actions = [{ action: 'open', title: x.open }]; }   /* kai masjidein: raasta kisi ek ka nahi */
    return x;
  }).catch(function () { return x; });
}
function nShow(d) {
  return nSaved().then(function (L) {
    var x = nBuild(d || {}, L);
    if (!x) x = { kind: 'x', tag: 'jf', title: 'Jamat Finder', lines: [], url: './', actions: [] };
    x.open = nText(L).nOpen;
    return nMerge(x).then(function (y) {
      return self.registration.showNotification(y.title, {
        body: y.lines.join('\n'), tag: y.tag, renotify: !y.quiet, icon: N_ICON, badge: N_BADGE, lang: (L && L.lang) || 'en', dir: (L && L.dir) || 'auto',
        requireInteraction: false, data: { url: y.url, dir: y.dir || '', lines: y.lines }, actions: y.actions || []
      });
    });
  });
}
self.addEventListener('push', function (e) {
  var d = {};
  try { var j = e.data ? e.data.json() : null; d = (j && j.data) || {}; } catch (err) { d = {}; }
  var job = nChain.then(function () { return nShow(d); }).catch(function () {   /* kuch bhi ho, ek alert zaroor */
    return self.registration.showNotification('Jamat Finder', { icon: N_ICON, badge: N_BADGE, tag: 'jf', data: { url: './' } });
  });
  nChain = job;
  e.waitUntil(job);
});
/* Alert par tap: app (wahi page, usi masjid / program par); "Raasta": Google Maps */
self.addEventListener('notificationclick', function (e) {
  var d = e.notification.data || {};
  e.notification.close();
  if (e.action === 'dir' && d.dir) { e.waitUntil(self.clients.openWindow(d.dir)); return; }
  var target = new URL(d.url || './', self.registration.scope), page = function (u) { return u.pathname.replace(/\/index\.html$/, '/'); };
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var w = list.filter(function (c) { var u = new URL(c.url); return u.origin === target.origin && page(u) === page(target); })[0];
    if (w && w.navigate) return w.navigate(target.href).then(function (c) { return (c || w).focus(); }).catch(function () { return self.clients.openWindow(target.href); });
    return self.clients.openWindow(target.href);
  }));
});
