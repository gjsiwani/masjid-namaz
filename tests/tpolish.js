// Finishing details: labels that fit on one line, hints that are not cut off, wording for one masjid, keyboard focus
// above the phone tab bar, spoken names that match what is shown, and no slow colour fade of the sky.
const { chromium } = require('playwright');
const { serve, fbMock } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8799, BASE = `http://localhost:${PORT}/`, AT = '2026-12-03T10:00:00Z';   /* Thursday 3:30 PM IST: Zuhr is over everywhere */
const LANGS = ['hing', 'en', 'ur', 'gu'];

/* every text node inside the element on one line? (returns the texts that wrap) */
const wrapped = sels => {
  const out = [];
  for (const el of document.querySelectorAll(sels)) {
    const r = el.getBoundingClientRect(); if (!r.width || el.closest('[hidden]')) continue;
    const wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; (n = wk.nextNode());) {
      if (!n.nodeValue.trim() || n.parentElement.closest('.vh')) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const tops = [...rg.getClientRects()].filter(x => x.width > 1).map(x => Math.round(x.top));
      if (tops.some(t => Math.abs(t - tops[0]) > 3)) out.push(n.nodeValue.trim());
    }
  }
  return out;
};

(async () => {
  const srv = await serve(PORT); const b = await chromium.launch(); const errs = [];
  const page = async ({ lang = 'en', w = 390, h = 844, db = false, acc = 20, motion = 'reduce', at = AT } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: motion, geolocation: { latitude: 19.1383, longitude: 77.321, accuracy: acc }, permissions: ['geolocation'] });
    await ctx.addInitScript(l => { try { localStorage.setItem('mjt-lang', l); localStorage.setItem('mjt-city', 'Nanded'); } catch (e) {} }, lang);
    if (db) await ctx.route('https://fb.example.com/**', fbMock);
    await ctx.route('https://unpkg.com/**', r => r.fulfill({ path: require('path').join(__dirname, 'leaflet-stub.js'), contentType: 'text/javascript' }));
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(lang + ': ' + e.message));
    await pg.clock.install({ time: new Date(at) });
    await pg.goto(BASE + (db ? 'fb.html' : '')); await pg.waitForTimeout(500); await pg.evaluate(() => document.fonts.ready);
    pg.done = () => ctx.close();
    return pg;
  };

  // 1. one-line labels: masjid card buttons, near-me buttons and the "Showing 1-6 of 27" line
  const wraps = [];
  for (const lang of LANGS) for (const w of [360, 375, 390, 414, 768, 1024, 1440]) {
    const pg = await page({ lang, w });
    const found = await pg.evaluate(wrapped, '#list .actions .btn, #nearBtn' + (w < 768 ? ', #count' : ''));
    await pg.click('#nearBtn'); await pg.waitForTimeout(500);
    found.push(...await pg.evaluate(wrapped, '#nearBar .nb-btns button'));
    if (found.length) wraps.push(`${lang}/${w}: ${found.join(' | ')}`);
    await pg.done();
  }
  chk('one-line labels: "View on Maps" / "Directions", the near-me buttons and the masjid count, 360 px phones to laptops, all 4 languages', !wraps.length, wraps);

  // 2. the narrowest phones: card buttons may sit one above the other, but never break a label
  const tiny = [];
  for (const lang of LANGS) {
    const pg = await page({ lang, w: 320 });
    const r = await pg.evaluate(wrapped, '#list .actions .btn');
    const fit = await pg.evaluate(() => [...document.querySelectorAll('#list .actions .btn')].every(x => { const a = x.getBoundingClientRect(), c = x.closest('.card').getBoundingClientRect(); return a.left >= c.left && a.right <= c.right; }));
    if (r.length || !fit) tiny.push({ lang, r, fit });
    await pg.done();
  }
  chk('320 px phone: card button labels still on one line and inside the card', !tiny.length, tiny);

  // 3. hints in the search box and the map search are not cut off (phones, all languages)
  const cut = [];
  for (const lang of LANGS) for (const w of [320, 360, 390]) {
    const pg = await page({ lang, w, db: true });
    const room = sel => pg.evaluate(s => {
      const el = document.querySelector(s), ps = getComputedStyle(el, '::placeholder'), c = document.createElement('canvas').getContext('2d');
      c.font = `${ps.fontStyle} ${ps.fontWeight} ${ps.fontSize} ${ps.fontFamily}`;
      return Math.floor(el.clientWidth - c.measureText(el.placeholder).width);   /* clientWidth: the text area of the field */
    }, sel);
    const q = await room('#q');
    await pg.click('#list [data-upd]'); await pg.click('#uTabL'); await pg.waitForTimeout(700);   /* the map search: Location part of the Update form */
    const m = await room('#mapQ');
    if (q < 0 || m < 0) cut.push({ lang, w, search: q, map: m });
    await pg.done();
  }
  chk('search hint and map search hint fit their boxes (320-390 px, all languages)', !cut.length, cut);

  // 4. wording for one masjid
  const one = {}, want = { hing: '1 masjid dikh rahi hai', en: 'Showing 1 masjid', ur: '1 مسجد نظر آ رہی ہے', gu: '1 મસ્જિદ દેખાય છે' };
  for (const lang of LANGS) {
    const pg = await page({ lang });
    await pg.fill('#q', 'Suleman'); await pg.waitForTimeout(250);
    one[lang] = await pg.$eval('#count', e => e.textContent);
    await pg.done();
  }
  chk('one result reads "1 masjid" (not "1 masjids") in every language', LANGS.every(l => one[l] === want[l]), one);

  // 5. location accuracy: shown when the phone gives one, never "±0 m"
  const acc = {};
  for (const a of [0, 25]) {
    const pg = await page({ acc: a });
    await pg.click('#nearBtn'); await pg.waitForTimeout(600);
    acc[a] = await pg.$eval('#nearS', e => e.textContent);
    await pg.done();
  }
  chk('near me: accuracy "±25 m" when known, left out (no "±0 m") when the phone gives none', acc[25].startsWith('Location accuracy: ±25 m') && !acc[0].includes('±'), acc);
  {
    const pg = await page({ w: 360 });
    await pg.click('#nearBtn'); await pg.waitForTimeout(600);
    const title = await pg.$eval('#nearT', e => e.textContent);
    chk('near me title keeps the count with its words ("you (20)")', /you\u00a0\(\d+\)/.test(title), title);   /* any number: masjids keep getting a location */
    await pg.done();
  }

  // 6. Jumuah cell: Urdu does not repeat the word, Gujarati names the day
  const jum = {};
  for (const lang of ['ur', 'gu', 'en']) {
    const pg = await page({ lang });
    jum[lang] = await pg.$eval('#list .card .cell:nth-child(3)', e => [e.querySelector('.n').textContent.trim(), (e.querySelector('.note') || {}).textContent || '']);
    await pg.done();
  }
  chk('Jumuah on a weekday: "جمعہ" once in Urdu, "શુક્રવાર" (Friday) in Gujarati, "Friday" in English', jum.ur[0] === 'جمعہ' && jum.ur[1] === '' && jum.gu[1] === 'શુક્રવાર' && jum.en[1] === 'Friday', jum);

  // 7. a separator dot always stays with the word before it
  {
    const pg = await page({ w: 320 });
    const r = await pg.evaluate(() => { const n = document.querySelector('#allDone .ad-n'); return n ? { text: n.textContent, starts: (() => { const rg = document.createRange(); rg.selectNodeContents(n); const lines = {}; const wk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let t; (t = wk.nextNode());) for (let i = 0; i < t.length; i++) { rg.setStart(t, i); rg.setEnd(t, i + 1); const b = rg.getBoundingClientRect(); if (!b.width) continue; const k = Math.round(b.top); if (!(k in lines)) lines[k] = t.nodeValue[i]; } return Object.values(lines); })() } : null; });
    chk('"Next Jamat: Asr · 4:30 PM · masjid": no line starts with "·" or "PM" (320 px phone)', r && r.text.includes('\u00a0·') && !/ ·/.test(r.text) && r.text.includes('4:30\u00a0PM') && r.starts.every(c => c !== '·' && c !== 'P'), r);
    await pg.done();
  }

  // 8. keyboard focus on a phone stays above the bottom tab bar
  {
    const pg = await page();
    const under = [];
    for (let i = 0; i < 60; i++) {
      await pg.keyboard.press('Tab'); await pg.waitForTimeout(30);
      const r = await pg.evaluate(() => {
        const a = document.activeElement, bar = [...document.querySelectorAll('.tabs-bottom')].find(n => getComputedStyle(n).display !== 'none');
        if (!a || !bar || bar.contains(a)) return null;
        const x = a.getBoundingClientRect(), y = bar.getBoundingClientRect();
        return x.bottom > y.top + 2 && x.top < y.bottom ? (a.id || a.className) : null;
      });
      if (r) under.push(r);
    }
    chk('phone: Tab never leaves the focused control behind the bottom tab bar (search box, menus, cards)', !under.length, under);
    await pg.done();
  }

  // 9. spoken names match what is shown
  {
    const names = {};
    for (const lang of LANGS) {
      const pg = await page({ lang, w: 1440, h: 900 });
      names[lang] = await pg.evaluate(() => ({ shown: document.getElementById('langCur').textContent, name: document.getElementById('langBtn').getAttribute('aria-label') }));
      await pg.done();
    }
    chk('language button: its spoken name contains the language shown on it', LANGS.every(l => names[l].shown && names[l].name.includes(names[l].shown) && names[l].name.startsWith('Language')), names);
    const pg = await page();
    const cal = async (open, grid) => {
      await pg.click(open); await pg.waitForTimeout(300);
      const r = await pg.evaluate(g => [...document.querySelectorAll(g + ' button.cd')].map(x => ({ shown: x.textContent.trim(), name: x.getAttribute('aria-label'), h: getComputedStyle(x.querySelector('.cd-h') || x, '::before').content })), grid);
      await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
      return r;
    };
    const days = (await cal('#calBtn', '#calGrid')).concat(await (async () => { await pg.evaluate(() => { location.hash = '#programs'; }); await pg.waitForTimeout(300); return cal('#pvCalBtn', '#pcalGrid'); })());
    const badDays = days.filter(d => !new RegExp('(^|\\D)' + d.shown + '(\\D|$)').test(d.name) || !/^"\d+"$/.test(d.h));
    chk('calendar days (both calendars): the shown date is in the spoken name, the Islamic day is still shown', days.length > 50 && !badDays.length, badDays.slice(0, 3));
    const leg = await pg.evaluate(() => { location.hash = ''; const l = document.querySelector('.legend'); return [l.getAttribute('role'), l.getAttribute('aria-label')]; });
    chk('colour legend is a named group', leg[0] === 'group' && !!leg[1], leg);
    await pg.done();
  }

  // 10. no colour fade on the page root (it re-styled the whole page on every frame and slowed the first paint)
  {
    const pg = await page({ motion: 'no-preference' });
    const tr = await pg.evaluate(() => getComputedStyle(document.documentElement).transitionProperty);
    chk('no transition on the sky colours (fast first paint)', !/--sky|--night/.test(tr), tr);
    await pg.done();
  }

  // 11. name, tagline and the clock's headings
  {
    const want = { hing: ['Jamat Finder', 'Namaz jamat ke saath padhein', 'India Standard Time (IST)'], en: ['Jamat Finder', 'Pray namaz with jamat', 'India Standard Time (IST)'],
      ur: ['جماعت فائنڈر', 'نماز باجماعت ادا کریں', 'انڈین اسٹینڈرڈ ٹائم (IST)'], gu: ['જમાત ફાઇન્ડર', 'નમાજ જમાત સાથે પઢો', 'ઇન્ડિયન સ્ટાન્ડર્ડ ટાઈમ (IST)'] };
    const seen = {}, bad = [];
    for (const lang of LANGS) for (const w of [320, 390, 768, 1440]) {
      const pg = await page({ lang, w });
      const r = await pg.evaluate(() => {
        const tz = document.querySelector('.stage .tz'), t = document.querySelector('.stage .time'), st = document.querySelector('.stage'), a = tz.getBoundingClientRect(), b = t.getBoundingClientRect(), s = st.getBoundingClientRect();
        const rg = document.createRange(); rg.selectNodeContents(tz); const lines = new Set([...rg.getClientRects()].map(x => Math.round(x.top))).size;
        const k = s.width / 400, half = Math.sqrt(Math.max(0, 150 * 150 - (198 - (a.top - s.top) / k) ** 2)) * k;   /* the dome: centre (200, 198), radius 150 in its 400 x 210 box */
        const label = document.querySelector('.clock-label'), name = document.querySelector('.topbar .brand-name'), tag = document.querySelector('.topbar .brand-tag');
        return { brand: name.textContent, tagline: document.querySelector('.tagline').textContent, barTag: tag.textContent, tagUnderName: tag.getBoundingClientRect().top >= name.getBoundingClientRect().bottom - 1 && tag.getBoundingClientRect().height > 0,
          noCityInBar: !/Nanded/.test(document.querySelector('.topbar').textContent), noTopTag: !document.querySelector('.hero .hero-tag, .hero [data-i="tagline"]'), arSize: parseFloat(getComputedStyle(label).fontSize), tz: tz.textContent, title: document.title,
          arabic: label.textContent.trim(), arLang: label.getAttribute('lang'), under: a.top >= b.bottom - 2, lines, inDome: rg.getBoundingClientRect().width / 2 <= half - 4 && a.bottom <= s.top + 197.8 * k };
      });
      seen[lang] = r;
      if (r.brand !== want[lang][0] || r.tagline !== want[lang][1] || r.barTag !== want[lang][1] || !r.tagUnderName || !r.noCityInBar || !r.noTopTag || r.arSize < 26 || r.tz !== want[lang][2] || r.title !== 'Jamat Finder - Nanded' || r.arabic !== 'أَوْقَاتُ الصَّلَاة' || r.arLang !== 'ar' || !r.under || r.lines !== 1 || !r.inDome) bad.push({ lang, w, ...r });
      await pg.done();
    }
    chk('"Jamat Finder" in the header with the tagline under it (no city there), the tab title, the tagline also in the footer, "أَوْقَاتُ الصَّلَاة" (at least 26 px) above the clock and "India Standard Time" on one line under it, inside the dome (all languages, 320 px to laptop)', !bad.length, bad.slice(0, 3));
    // with the shared database on there is still no edit button in the top bar (Update is on each masjid card), so the name and
    // tagline stay on small phones; the logo is round like the bar and its buttons (here and on the programme message page)
    const dbBad = [];
    for (const lang of LANGS) for (const w of [320, 390]) {
      const pg = await page({ lang, w, db: true });
      const r = await pg.evaluate(() => { const n = document.querySelector('.topbar .brand-name'), t = document.querySelector('.topbar .brand-tag'), logo = [...document.querySelectorAll('.topbar .logo')].find(x => getComputedStyle(x).display !== 'none');
        return { name: n.getBoundingClientRect().width > 0 && getComputedStyle(n.parentNode).position !== 'absolute', tag: t.getBoundingClientRect().height > 0, edit: !!document.getElementById('adminBtn'), round: getComputedStyle(logo).borderRadius,
          cards: document.querySelectorAll('#list [data-upd]').length, fits: document.documentElement.scrollWidth <= innerWidth }; });
      if (!r.name || !r.tag || r.edit || r.round !== '50%' || !r.cards || !r.fits) dbBad.push({ lang, w, r });
      await pg.done();
    }
    const pctx = await b.newContext({ viewport: { width: 390, height: 844 } }), ppg = await pctx.newPage();
    await ppg.goto(BASE + 'programs/jalsa-siddiq-e-akbar-2026-12-06.html'); await ppg.waitForTimeout(300);
    const progLogo = await ppg.evaluate(() => [...document.querySelectorAll('.brand img')].filter(x => getComputedStyle(x).display !== 'none').map(x => getComputedStyle(x).borderRadius).join());
    await pctx.close();
    chk('with the shared database on: no edit button in the top bar, name and tagline still on 320 / 390 px phones; the logo is round (main page and programme page)', !dbBad.length && progLogo === '50%', { dbBad: dbBad.slice(0, 3), progLogo });
    const fs = require('fs'), html = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8'), man = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
    const meta = n => (html.match(new RegExp('<meta (?:name|property)="' + n + '" content="([^"]*)">')) || [])[1];
    chk('link preview, search description and app description carry the name and tagline; previews point to jamatfinder.com',
      meta('og:title') === 'Jamat Finder – Pray namaz with jamat' && meta('og:site_name') === 'Jamat Finder' && meta('description').startsWith('Pray namaz with jamat. ') &&
      meta('og:url') === 'https://jamatfinder.com/' && meta('og:image') === 'https://jamatfinder.com/icons/og-image.jpg' && man.description.startsWith('Pray namaz with jamat. ') && !/Masjid Jamaa?t Times/i.test(html),
      { title: meta('og:title'), url: meta('og:url'), image: meta('og:image'), desc: man.description });
  }

  // 12. "Jamat" with one a in everything people read or hear (to match jamatfinder.com); the heading's gold word still works
  {
    const left = [];
    for (const lang of ['hing', 'en']) {
      const pg = await page({ lang, db: true });
      const r = await pg.evaluate(() => {
        const out = [], wk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n; (n = wk.nextNode());) if (!n.parentElement.closest('script, style') && /jamaat|jama[’']at/i.test(n.nodeValue)) out.push(n.nodeValue.trim().slice(0, 60));
        document.querySelectorAll('[placeholder], [aria-label], [title], [alt]').forEach(e => ['placeholder', 'aria-label', 'title', 'alt'].forEach(a => { const v = e.getAttribute(a); if (v && /jamaat|jama[’']at/i.test(v)) out.push(a + ': ' + v); }));
        if (/jamaat|jama[’']at/i.test(document.title)) out.push('title: ' + document.title);
        return { out, acc: (document.querySelector('.intro h1 .acc') || {}).textContent };
      });
      if (r.out.length || r.acc !== 'Jamat') left.push({ lang, ...r });
      await pg.done();
    }
    const fs = require('fs'), path = require('path'), html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const metas = [...html.matchAll(/<meta (?:name|property)="[^"]+" content="([^"]*)">/g)].map(m => m[1]).filter(v => /jamaat|jama[’']at/i.test(v));
    const man = fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8');
    chk('"Jamat" with one a (no "jamaat", no "jama’at") in all text, spoken labels, page descriptions and the app manifest (English and Hinglish); the heading\'s gold word is "Jamat"',
      !left.length && !metas.length && !/jamaat|jama[’']at/i.test(man), { left, metas });
  }

  chk('no page errors', !errs.length, errs);
  await b.close(); srv.close();
  console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
