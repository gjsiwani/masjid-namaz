/* Jamat Finder: page ke rang din bhar suraj ke saath dheere dheere badalte hain (dono theme, har page).
   index.html aur har program page ise apne <style> ke theek baad, head mein load karte hain, taaki page pehli baar
   dikhne se pehle hi abhi ke waqt ke rang mein ho.

   - Rang page ke apne CSS ke 4 blocks se aate hain: :root (raat), :root[data-mode="day"] (din),
     :root[data-theme="classic"] aur :root[data-theme="classic"][data-mode="day"]. Naya rang (token) sirf CSS mein
     jodein; naya text ya icon ka rang ho to uska naam neeche INK mein bhi, aur nayi sataah jis par text ho to SURFACE mein.
   - Isha se Fajr tak raat ke rang, bilkul waise hi. Dopahar ke aas paas din ke rang, bilkul waise hi (safed nahi).
     Beech mein: Fajr ke baad raat ke rang dheere dheere halke hote hain; suraj nikalne par din ke rang (thode dhime),
     jo Zuhr ki taraf poore khulte hain. Zuhr ke baad ulta: Maghrib tak din ke rang dhime, phir Isha tak raat.
   - Text hamesha saaf padha jaaye (WCAG AA): raat ki taraf jitne rang halke, text utna aur halka; din ki taraf
     jitne rang dhime, text utna aur gehra. Text sirf suraj nikalne aur Maghrib par halke se gehra (ya ulta) hota hai.
     Khule page par tab poora page halke se fade hota hai.
   - Jis page ke aasmaan mein neeche ka rang (--sky-3) hai, uska ufuq suraj nikalte aur doobte waqt narangi hota hai.
     Taare (--night) dheere dheere chhupte aur nikalte hain.
   - <script data-auto> wala page (program page) khud har minute rang badalta hai. index.html apni script se
     (JF_SKY.paint, shehar ke sahi waqt ke saath). */
(function (doc) {
  'use strict';
  var root = doc.documentElement;
  /* Shehar ki jagah [lat, lng], index.html ke CITY_CENTER jaisi (test dono ko milata hai). Na mile to Nanded. */
  var CITY = { Nanded: [19.1383, 77.3210], Mumbra: [19.1859, 73.0205] };
  /* Text aur icon ke rang (aur beete waqt ke text ka halkapan): inhe beech wala (dhundhla) rang kabhi nahi milta */
  var INK = ['--text', '--text-2', '--text-3', '--placeholder', '--placeholder-2', '--accent', '--accent-2', '--good', '--good-fg', '--good-fg-2',
    '--warn-fg', '--bad-fg', '--err', '--hm-fg', '--i-chev', '--i-search', '--past-op'];
  /* Raat ya din ka hi rang, bina mel ke: halki parat (lakeer, sheesha), filter ki patti ka andar, poster par likhi pill, text ki parchhaai */
  var SIDE = ['--fg-rgb', '--track', '--zoom-bg', '--tsh-tag', '--tsh-time', '--tsh-tz'];
  /* Jin par text likha hai (aasmaan, pattiyan, card, popup): raat ki taraf CAP se halke nahi, din ki taraf FLOOR se gehre nahi */
  var SURFACE = ['--page', '--sky', '--sky-1', '--sky-2', '--sky-3', '--surf-rgb', '--surf2-rgb', '--surf3-rgb', '--bar', '--bar-blur', '--card', '--facade', '--facade-2',
    '--card-1', '--card-2', '--card-3', '--card-done-1', '--card-done-2', '--card-done-3', '--cell', '--cell-done', '--tile-1', '--tile-2', '--num-bg', '--well', '--thead', '--dlg', '--toast-bg'];
  var LIFT = .45;   /* suraj nikalte aur Maghrib par raat ke rang din ki taraf kitne (0 = raat, 1 = din) */
  var DIM = .55;    /* suraj nikalte aur Maghrib par din ke rang kitne; Zuhr ki taraf 1 (poore din ke rang) */
  var FULL = .75;   /* suraj nikalne se Zuhr tak ke is hisse ke baad (aur Zuhr ke baad utni der) poore din ke rang */
  var CAP = .475, FLOOR = .63;   /* sataah ki roshni (OKLab L) ki had: raat ki taraf, din ki taraf */
  var HI = .985, LO = .14;   /* text palatne ke waqt text ki roshni: raat ki taraf, din ki taraf */
  var EARLY = .6;   /* text is hisse tak (0-1, palatne ki taraf) poora halka / gehra ho jaata hai: sataah had tak pahunchne se pehle */
  var WARM = { green: [[255, 182, 122], [255, 140, 96]], classic: [[255, 168, 124], [255, 118, 112]] };   /* ufuq: [subah, shaam] */

  /* ---- Rang: sRGB [r, g, b, alpha] <-> OKLab [L, a, b] (aankh jaisa: beech ke rang saaf, dhundhle nahi) ---- */
  function lin(v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
  function gam(v) { return 255 * (v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055); }
  function lab(c) {
    var r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
    var l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b),
      s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
  }
  function rgb(x) {
    var l = Math.pow(x[0] + .3963377774 * x[1] + .2158037573 * x[2], 3), m = Math.pow(x[0] - .1055613458 * x[1] - .0638541728 * x[2], 3),
      s = Math.pow(x[0] - .0894841775 * x[1] - 1.291485548 * x[2], 3);
    return [gam(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), gam(-.0041960863 * l - .7034186147 * m + 1.707614701 * s)];
  }
  function onScreen(c) { return c[0] > -.5 && c[0] < 255.5 && c[1] > -.5 && c[1] < 255.5 && c[2] > -.5 && c[2] < 255.5; }
  function fit(x) {   /* jo rang screen par na ban sake: wahi roshni aur rangat, thoda kam gaadha */
    var lo = 0, hi = 1, k;
    if (onScreen(rgb(x))) return rgb(x);
    for (var i = 0; i < 14; i++) { k = (lo + hi) / 2; if (onScreen(rgb([x[0], x[1] * k, x[2] * k]))) lo = k; else hi = k; }
    return rgb([x[0], x[1] * lo, x[2] * lo]);
  }
  function mix(p, q, f) {   /* do rang ka mel, f = 0 (p) se 1 (q) */
    if (!p[3]) p = [q[0], q[1], q[2], 0];   /* transparent: sirf alpha badle */
    if (!q[3]) q = [p[0], p[1], p[2], 0];
    var a = lab(p), b = lab(q);
    return fit([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]).concat(p[3] + (q[3] - p[3]) * f);
  }
  function color(s) {   /* "#0D1C17", "%23FFDF96", "rgba(70, 200, 150, .14)", "transparent", "255 255 255" */
    if (s === 'transparent') return [0, 0, 0, 0];
    var h = /^(?:#|%23)([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (h) {
      var x = h[1].length === 3 ? h[1].replace(/./g, '$&$&') : h[1], n = parseInt(x, 16);
      return [n >> 16, n >> 8 & 255, n & 255, 1];
    }
    var p = s.replace(/^rgba?\(|\)$/gi, '').split(/[\s,/]+/).filter(Boolean);
    return [+p[0], +p[1], +p[2], p.length > 3 ? (/%$/.test(p[3]) ? parseFloat(p[3]) / 100 : +p[3]) : 1];
  }
  function byte(v) { return Math.round(Math.max(0, Math.min(255, v))); }
  function hex(c) { return c.slice(0, 3).map(function (v) { v = byte(v); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function css(c, kind) {   /* kind: 'u' = data URI ke andar (%23...), 't' = "r g b" (--*-rgb), warna aam CSS */
    if (kind === 't') return c.slice(0, 3).map(byte).join(' ');
    if (kind === 'u') return '%23' + hex(c);
    return c[3] >= .9995 ? '#' + hex(c) : 'rgba(' + c.slice(0, 3).map(byte).join(', ') + ', ' + Math.round(c[3] * 1000) / 1000 + ')';
  }

  /* ---- Value ke tukde: text, rang { c } aur ank { n, u } ("0 14px 34px -14px rgba(...)", gradient, data URI) ---- */
  var TOK = /(#(?:[0-9a-f]{6}|[0-9a-f]{3})\b|%23[0-9a-f]{6}|rgba?\(\s*[\d.]+(?:\s*,\s*|\s+)[\d.]+(?:\s*,\s*|\s+)[\d.]+(?:\s*[,/]\s*[\d.]+%?)?\s*\)|\btransparent\b)|(-?(?:\d+\.?\d*|\.\d+)(?:[a-z]+|%)?)/gi;
  function split(name, v) {
    if (/-rgb$/.test(name)) return ['', { c: color('rgb(' + v + ')'), k: 't', s: v }, ''];   /* "255 255 255" */
    var out = [], last = 0, m;
    TOK.lastIndex = 0;
    while ((m = TOK.exec(v))) {
      out.push(v.slice(last, m.index), m[1] ? { c: color(m[1]), k: m[1].charAt(0) === '%' ? 'u' : '', s: m[1] } : { n: parseFloat(m[2]), u: m[2].replace(/^-?[\d.]+/, ''), s: m[2] });
      last = TOK.lastIndex;
    }
    out.push(v.slice(last));
    return out;
  }
  function shape(p) { return p.map(function (x) { return typeof x === 'string' ? x : x.c ? '\u0001' + x.k : '\u0002' + x.u; }).join(''); }
  function text(p) { return p.map(function (x) { return typeof x === 'string' ? x : x.s; }).join(''); }
  function blend(p, q, f) {   /* raat aur din ki value ka mel (dono ki banawat ek jaisi) */
    return p.map(function (x, i) {
      var y = q[i];
      if (typeof x === 'string' || x.s === y.s) return typeof x === 'string' ? x : x.s;
      return x.c ? css(mix(x.c, y.c, f), x.k) : Math.round((x.n + (y.n - x.n) * f) * 1000) / 1000 + x.u;
    }).join('');
  }
  function ink(p, to, k) {   /* text ka rang: roshni (L) 'to' ki taraf k (0-1) jitni; rangat (hue) wahi. Akela ank (halkapan): 1 ki taraf */
    if (p.length === 3 && !p[0] && !p[2] && p[1].u === '' && p[1].n != null) return String(Math.round((p[1].n + (1 - p[1].n) * k) * 1000) / 1000);
    return p.map(function (x) {
      if (typeof x === 'string' || !x.c) return typeof x === 'string' ? x : x.s;
      var l = lab(x.c);
      if (k <= 0 || (to > l[0] ? l[0] >= to : l[0] <= to)) return x.s;
      return css(fit([l[0] + (to - l[0]) * k, l[1], l[2]]).concat(x.c[3]), x.k);
    }).join('');
  }

  function held(name, v, own, day) {   /* sataah: raat ki taraf CAP se halki nahi, din ki taraf FLOOR se gehri nahi (text ke liye jagah) */
    var p = split(name, v), i = 0;
    return p.map(function (x) {
      if (typeof x === 'string' || !x.c) return typeof x === 'string' ? x : x.s;
      var l = lab(x.c), o = own[i++];
      if (!o || !(day ? lab(o)[0] > FLOOR && l[0] < FLOOR : lab(o)[0] < CAP && l[0] > CAP)) return x.s;
      return css(fit([day ? FLOOR : CAP, l[1], l[2]]).concat(x.c[3]), x.k);
    }).join('');
  }

  /* ---- Page ke CSS se raat aur din ke rang (har theme ke), ek baar padh kar yaad ---- */
  var rules = null, pals = {};
  function readRules() {
    var out = [];
    Array.prototype.forEach.call(doc.querySelectorAll('style'), function (el) {
      var list;
      try { list = el.sheet && el.sheet.cssRules; } catch (e) { list = null; }
      for (var i = 0; list && i < list.length; i++) {
        var sel = (list[i].selectorText || '').replace(/["'\s]/g, ''), st = list[i].style;
        if (!st || !/^:root(\[data-(theme|mode)=\w+\])*$/.test(sel)) continue;
        var props = {};
        for (var j = 0; j < st.length; j++) if (st[j].slice(0, 2) === '--') props[st[j]] = st.getPropertyValue(st[j]).trim();
        out.push({ theme: (/theme=(\w+)/.exec(sel) || [])[1], mode: (/mode=(\w+)/.exec(sel) || [])[1], spec: sel.split('[').length, at: out.length, props: props });
      }
    });
    return out;
  }
  function merged(theme, mode) {   /* CSS ki tarah: zyada khaas selector, phir baad wala, jeet-ta hai */
    var out = {};
    rules.filter(function (r) { return (!r.theme || r.theme === theme) && (!r.mode || r.mode === mode); })
      .sort(function (a, b) { return a.spec - b.spec || a.at - b.at; })
      .forEach(function (r) { for (var k in r.props) out[k] = r.props[k]; });
    return out;
  }
  function pal(theme) {
    if (pals[theme]) return pals[theme];
    if (!rules) rules = readRules();
    var n = merged(theme, 'night'), d = merged(theme, 'day'), list = [];
    Object.keys(d).forEach(function (k) {
      if (k === '--night' || n[k] == null || n[k] === d[k]) return;
      var a = split(k, n[k]), b = split(k, d[k]);
      list.push({ k: k, a: a, b: b, ink: INK.indexOf(k) > -1, mix: SIDE.indexOf(k) < 0 && shape(a) === shape(b), surf: SURFACE.indexOf(k) > -1 });
    });
    return (pals[theme] = { list: list, n: n, d: d, sky3: !!d['--sky-3'] });
  }

  /* ---- Abhi ke rang: w = { fajr, sunrise, zuhr, maghrib, isha }, now = IST mein aadhi raat se minute ---- */
  function part(x, a, b) { return b > a ? Math.max(0, Math.min(1, (x - a) / (b - a))) : 0; }
  var set = {}, want = null, side = null, meta = doc.querySelector('meta[name="theme-color"]');
  function apply() {
    var v = want, st = root.style, k;
    if (!v) return;
    root.setAttribute('data-mode', v.day ? 'day' : 'night');
    for (k in set) if (set[k] && !v.vals[k]) { st.removeProperty(k); set[k] = ''; }
    for (k in v.vals) if (set[k] !== v.vals[k]) { if (v.vals[k]) st.setProperty(k, v.vals[k]); else st.removeProperty(k); set[k] = v.vals[k]; }
    st.setProperty('--night', v.night.toFixed(3));
    if (meta && v.bar) meta.setAttribute('content', v.bar);   /* phone ke browser ki upar wali patti: aasmaan ka upar ka rang */
  }
  function paint(w, now) {
    var theme = root.getAttribute('data-theme') === 'classic' ? 'classic' : 'green', P = pal(theme);
    var day = now >= w.sunrise && now < w.maghrib, m, k, warm, night, vals = {};
    if (day) {   /* u: suraj nikalne / Maghrib par 0, Zuhr par 1 */
      var u = now < w.zuhr ? part(now, w.sunrise, w.zuhr) : 1 - part(now, w.zuhr, w.maghrib);
      m = DIM + (1 - DIM) * Math.sin(Math.min(1, u / FULL) * Math.PI / 2);
      k = (1 - m) / (1 - DIM);
      warm = u < .5 ? Math.pow(1 - u / .5, 2) : 0;
      night = 0;
    } else {   /* s: Fajr se pehle / Isha ke baad 0, suraj nikalne / Maghrib par 1 */
      var s = now < w.sunrise ? part(now, w.fajr, w.sunrise) : 1 - part(now, w.maghrib, w.isha);
      m = LIFT * Math.pow(s, 1.5);
      k = Math.pow(s, 1.5);
      warm = s * s;
      night = 1 - Math.pow(s, 1.5);
    }
    var edge = day ? m >= 1 : m <= 0;   /* poora din / poori raat: CSS ke rang hi, koi badlav nahi */
    P.list.forEach(function (t) {
      var v = edge ? '' : t.ink ? ink(day ? t.b : t.a, day ? LO : HI, Math.min(1, k / EARLY)) : t.mix ? blend(t.a, t.b, m) : text(day ? t.b : t.a);
      if (v && t.surf) v = held(t.k, v, (day ? t.b : t.a).filter(function (x) { return x.c; }).map(function (x) { return x.c; }), day);
      vals[t.k] = v;
    });
    var W = P.sky3 && WARM[theme][now < w.zuhr ? 0 : 1];
    if (W && warm > 0 && !edge) {   /* ufuq: wahi roshni, rangat narangi ki taraf */
      var wl = lab(W), wc = Math.sqrt(wl[1] * wl[1] + wl[2] * wl[2]);
      [['--sky-3', .85], ['--sky-2', .35]].forEach(function (x) {
        if (!vals[x[0]]) return;
        var c = color(vals[x[0]]), l = lab(c), f = warm * x[1];
        vals[x[0]] = css(fit([l[0], l[1] + (wl[1] / wc * .07 - l[1]) * f, l[2] + (wl[2] / wc * .07 - l[2]) * f]).concat(1));
      });
    }
    if (vals['--sky-glow']) {   /* aasmaan ki roshni: subah / shaam narangi; raat ki taraf aasmaan halka hone ke saath dheemi (text saaf rahe) */
      var g = color(vals['--sky-glow']);
      if (W && warm > 0) g = mix(g, W.concat(day ? .3 : g[3]), warm * .9);
      if (!day) g[3] *= 1 - k;
      vals['--sky-glow'] = css(g);
    }
    var top = vals['--sky-1'] || vals['--sky'] || (day ? P.d : P.n)['--sky-1'] || (day ? P.d : P.n)['--sky'] || '', bar = /(#[0-9a-f]{6}|rgba?\([^)]*\))/i.exec(top);
    want = { day: day, vals: vals, night: night, bar: bar ? '#' + hex(color(bar[1])) : '' };
    var flip = side !== null && side !== day;
    side = day;
    if (flip && doc.startViewTransition && doc.visibilityState === 'visible' && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) doc.startViewTransition(apply);
    else apply();
    return night;
  }

  /* ---- Shehar ke us din ke waqt (IST, aadhi raat se minute): index.html ke namazTimes jaisa hisaab ---- */
  function times(lat, lng, date) {
    var D = Math.PI / 180, n = new Date(date.getTime() + 330 * 6e4), y = n.getUTCFullYear(), mo = n.getUTCMonth() + 1, d = n.getUTCDate();
    if (mo <= 2) { y -= 1; mo += 12; }
    var A = Math.floor(y / 100), j0 = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (mo + 1)) + d + 2 - A + Math.floor(A / 4) - 1524.5 - lng / 360;
    function sun(h) {   /* declination aur equation of time (US Naval Observatory) */
      var x = j0 + h / 24 - 2451545, g = (357.529 + .98560028 * x) * D, q = 280.459 + .98564736 * x, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * D, e = (23.439 - .00000036 * x) * D;
      var eq = q / 15 - Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / D / 15;
      return { decl: Math.asin(Math.sin(e) * Math.sin(L)) / D, eqt: eq - 24 * Math.round(eq / 24) };
    }
    function noon(h) { return 12 - sun(h).eqt; }
    function at(alt, h, before) {   /* suraj jab is unchai (degree) par ho */
      var s = sun(h), c = (Math.sin(alt * D) - Math.sin(s.decl * D) * Math.sin(lat * D)) / (Math.cos(s.decl * D) * Math.cos(lat * D));
      var t = Math.acos(Math.max(-1, Math.min(1, c))) / D / 15;
      return noon(h) + (before ? -t : t);
    }
    var w = { fajr: 5, sunrise: 6, zuhr: 12, maghrib: 18, isha: 18 }, out = {}, shift = 5.5 - lng / 15;
    for (var i = 0; i < 2; i++) w = { fajr: at(-18, w.fajr, true), sunrise: at(-.833, w.sunrise, true), zuhr: noon(w.zuhr), maghrib: at(-.833, w.maghrib, false), isha: at(-18, w.isha, false) };
    for (var key in w) out[key] = key === 'sunrise' ? Math.floor((w[key] + shift) * 60) : Math.ceil((w[key] + shift) * 60);
    return out;
  }
  function paintNow() {   /* chune hue shehar ke aaj ke waqt se abhi ke rang */
    var c = CITY.Nanded, t = new Date(), n = new Date(t.getTime() + 330 * 6e4);
    try { c = CITY[localStorage.getItem('mjt-city')] || c; } catch (e) { /* Nanded */ }
    return paint(times(c[0], c[1], t), n.getUTCHours() * 60 + n.getUTCMinutes() + n.getUTCSeconds() / 60);
  }

  var me = doc.currentScript;
  window.JF_SKY = { paint: paint, now: paintNow };   /* index.html: paint(waqt, abhi); program page: now() jab theme badle */
  try { paintNow(); } catch (e) { /* purana browser: CSS ke din / raat ke rang */ }
  if (me && me.hasAttribute('data-auto')) (function loop() { setTimeout(function () { try { paintNow(); } catch (e) { /* agli baar */ } loop(); }, 60500 - Date.now() % 60000); })();
})(document);
