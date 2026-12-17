/* Jamat Finder: aasmaan ke rang din bhar suraj ke saath (dono theme, har page). index.html ise apne
   <style> ke theek baad, head mein load karte hain, taaki page pehli baar dikhne se pehle hi abhi ke rang mein ho.

   - Card, pattiyan, popup aur text hamesha apne saaf rang mein rehte hain: suraj nikalne se Maghrib tak din wale (halke),
     baaki waqt raat wale (gehre), jaise CSS ke :root aur [data-mode="day"] blocks mein hain. Beech ka dhundhla rang kabhi nahi.
   - Waqt ka rang aasmaan dikhata hai (--sky-1 upar, --sky-2 beech, --sky-3 neeche / ufuq, --sky-glow roshni, --night taare):
     Fajr ke baad gehra aasmaan, suraj nikalne se pehle gulaabi ufuq; suraj nikalne ke baad thodi der halka aadu (peach), phir
     din ka aasmaan; Maghrib se pehle aakhri ghante mein sunehra, phir narangi-gulaabi; Maghrib ke baad gulaabi ufuq, Isha tak raat.
     Rang neeche SKY mein hain; har theme ke raat aur din wale rang CSS jaise hi rakhein (test milata hai).
   - Raat ki taraf aasmaan itna gehra rehta hai ki halka text saaf padha jaaye, din ki taraf itna halka ki gehra text (WCAG AA).
   - Suraj nikalte aur Maghrib par page din / raat ke rang mein badalta hai; khule page par halke se fade hota hai.
   - <script data-auto> wala page khud har minute rang badalta hai; index.html apni script se
     (JF_SKY.paint, shehar ke sahi waqt ke saath). */
(function (doc) {
  'use strict';
  var root = doc.documentElement;
  /* Chune hue shehar ki jagah: index.html use database se le kar 'mjt-city-ll' mein rakhta hai ("19.1383,77.321"). Na ho to Nanded. */
  var HOME = [19.1383, 77.3210];
  function cityLL() {
    try {
      var ll = String(localStorage.getItem('mjt-city-ll') || '').split(','), lat = +ll[0], lng = +ll[1];
      if (ll.length === 2 && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98) return [lat, lng];   /* Bharat ke andar */
    } catch (e) { /* Nanded */ }
    return HOME;
  }
  /* Har theme ka aasmaan. Qatar: [kab, upar, beech, neeche, roshni [r, g, b, alpha], taare 0-1]. Sirf [kab] = yahan se din ka aasmaan.
     dawn / dusk (raat ki taraf): kab = 0 Fajr / Isha (poori raat) se 1 suraj nikalna / Maghrib.
     morning: suraj nikalne ke kitne minute baad; evening: Maghrib se kitne minute pehle. Narangi sirf suraj nikalne aur doobne
     ke paas (subah ~45 minute tak, shaam aakhri ~60 minute mein). Green theme mein upar aur beech hara hi rehta hai, garam rang
     sirf ufuq par (hara thoda zyada). */
  var SKY = {
    green: {
      night: ['#0D1C17', '#132820', '#1A372C', [70, 200, 150, .14], 1],
      day: ['#ABC4B5', '#BDCFC4', '#C9D4CC', [255, 242, 210, .24], 0],
      dawn: [[.35, '#0B1D19', '#102A24', '#143933', [90, 200, 170, .11], .8], [.7, '#0C1F1A', '#132D23', '#4F2121', [240, 140, 110, .12], .35],
        [1, '#0D211B', '#172F23', '#5C1F0A', [255, 150, 90, .13], 0]],
      morning: [[0, '#A2C3B8', '#BFCCB9', '#F1B385', [255, 190, 135, .36], 0], [20, '#A8C4B6', '#C0CEBD', '#E5C29B', [255, 215, 165, .3], 0], [45]],
      evening: [[0, '#A3C3B6', '#BFCAB5', '#F6AB81', [255, 165, 105, .4], 0], [20, '#A7C4B5', '#C0CDB9', '#EFB98E', [255, 185, 120, .35], 0],
        [40, '#AAC4B5', '#C1CFBE', '#E2C69F', [255, 212, 150, .3], 0], [60]],
      dusk: [[.35, '#0B1D18', '#0F2923', '#133732', [90, 200, 170, .11], .75], [.7, '#0C1F19', '#122B22', '#4C1E21', [235, 125, 110, .12], .3],
        [1, '#0C221B', '#172E22', '#5E1C0F', [255, 135, 80, .13], 0]]
    },
    classic: {
      night: ['#090D19', '#10152D', '#1C1A3F', [110, 100, 255, .2], 1],
      day: ['#A3B6D1', '#B7C5D7', '#C7CED9', [255, 240, 205, .26], 0],
      dawn: [[.35, '#0A1121', '#161835', '#281F45', [140, 120, 255, .14], .8], [.7, '#0B172C', '#281D43', '#4C1C43', [230, 120, 190, .12], .35],
        [1, '#091D36', '#391E45', '#5D192B', [255, 140, 120, .12], 0]],
      morning: [[0, '#A1B7D5', '#CAB6CE', '#E7B8A4', [255, 196, 150, .34], 0], [20, '#A2B7D3', '#C1BFD5', '#DDC6B4', [255, 225, 190, .28], 0], [45]],
      evening: [[0, '#B2B3D6', '#D5AEBF', '#EBAC97', [255, 160, 120, .36], 0], [20, '#AAB5D4', '#D9B9AD', '#E9B99A', [255, 190, 130, .34], 0],
        [40, '#A4B7D4', '#D1C1AF', '#DBC3A3', [255, 215, 150, .3], 0], [60]],
      dusk: [[.35, '#0B1023', '#181535', '#271A44', [140, 110, 240, .16], .75], [.7, '#0F132E', '#2C1641', '#4A183C', [220, 100, 170, .13], .3],
        [1, '#111736', '#41153F', '#611322', [255, 120, 90, .13], 0]]
    }
  };

  /* ---- Do rang ke beech ka rang OKLab mein (aankh jaisa: beech ke rang saaf rehte hain, dhundhle nahi) ---- */
  function lin(v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
  function gam(v) { v = v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055; return Math.round(Math.max(0, Math.min(255, v * 255))); }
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
  function px(h) { var n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
  function hex(c) { return '#' + c.map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function mix(p, q, f) { var a = lab(p), b = lab(q); return rgb([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]); }

  /* ---- Abhi ka aasmaan: w = { fajr, sunrise, zuhr, maghrib, isha }, now = IST mein aadhi raat se minute ---- */
  function part(x, a, b) { return b > a ? Math.max(0, Math.min(1, (x - a) / (b - a))) : 0; }
  function skyAt(T, seg, f) {   /* [upar, beech, neeche, roshni, taare]; null = poori raat / poora din (CSS ke rang hi) */
    var dark = seg === 'dawn' || seg === 'dusk', list = T[seg].map(function (r) { return r.length > 1 ? r : [r[0]].concat(T.day); });
    if (dark) list = [[0].concat(T.night)].concat(list);
    if (dark ? f <= 0 : f >= list[list.length - 1][0]) return null;
    var i = 0;
    while (i < list.length - 2 && f > list[i + 1][0]) i++;
    var a = list[i], b = list[i + 1], t = Math.max(0, Math.min(1, (f - a[0]) / (b[0] - a[0]))), g = mix(a[4], b[4], t);
    return [hex(mix(px(a[1]), px(b[1]), t)), hex(mix(px(a[2]), px(b[2]), t)), hex(mix(px(a[3]), px(b[3]), t)),
      'rgba(' + g.join(', ') + ', ' + Math.round((a[4][3] + (b[4][3] - a[4][3]) * t) * 1000) / 1000 + ')', a[5] + (b[5] - a[5]) * t];
  }
  var want = null, side = null, meta = doc.querySelector('meta[name="theme-color"]');
  function apply() {
    var v = want, st = root.style;
    if (!v) return;
    root.setAttribute('data-mode', v.day ? 'day' : 'night');
    ['--sky-1', '--sky-2', '--sky-3', '--sky-glow'].forEach(function (k, i) { if (v.sky) st.setProperty(k, v.sky[i]); else st.removeProperty(k); });
    st.setProperty('--night', v.night.toFixed(3));
    if (!meta) return;   /* phone ke browser ki upar wali patti: page ke upar ka rang (page ka apna --sky ho to uska pehla rang, warna --sky-1) */
    var top = /#[0-9a-f]{6}/i.exec(getComputedStyle(root).getPropertyValue('--sky'));
    meta.setAttribute('content', top ? top[0].toLowerCase() : v.bar);
  }
  function paint(w, now) {
    var T = SKY[root.getAttribute('data-theme') === 'classic' ? 'classic' : 'green'], day = now >= w.sunrise && now < w.maghrib, sky;
    if (day) sky = now < w.zuhr ? skyAt(T, 'morning', now - w.sunrise) : skyAt(T, 'evening', w.maghrib - now);
    else sky = now < w.sunrise ? skyAt(T, 'dawn', part(now, w.fajr, w.sunrise)) : skyAt(T, 'dusk', 1 - part(now, w.maghrib, w.isha));
    var night = sky ? sky[4] : day ? 0 : 1;
    want = { day: day, sky: sky, night: night, bar: (sky ? sky[0] : (day ? T.day : T.night)[0]).toLowerCase() };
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
  function paintNow() {   /* chune hue shehar ke aaj ke waqt se abhi ka aasmaan */
    var c = cityLL(), t = new Date(), n = new Date(t.getTime() + 330 * 6e4);
    return paint(times(c[0], c[1], t), n.getUTCHours() * 60 + n.getUTCMinutes() + n.getUTCSeconds() / 60);
  }

  var me = doc.currentScript;
  window.JF_SKY = { paint: paint, now: paintNow };   /* index.html: paint(waqt, abhi); data-auto wala page: now() jab theme badle */
  try { paintNow(); } catch (e) { /* purana browser: CSS ke din / raat ke rang */ }
  if (me && me.hasAttribute('data-auto')) (function loop() { setTimeout(function () { try { paintNow(); } catch (e) { /* agli baar */ } loop(); }, 60500 - Date.now() % 60000); })();
})(document);
