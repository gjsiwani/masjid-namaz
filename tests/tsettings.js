// Settings: the gear in the top bar opens one popup with the language and the theme (Install stays in the top bar).
// A choice applies at once and Settings stays open, in the new language; a first visit uses the phone's language when it is
// one of the four (Hindi gets Hinglish), otherwise English, and a saved choice always wins.
const { chromium } = require('playwright');
const { serve, dbMock, ready, CITY } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8861, BASE = `http://localhost:${PORT}/`;

(async () => {
  const srv = await serve(PORT); const b = await chromium.launch(); const errs = [];
  // opts: w, h, lang (saved before the page opens; null: nothing saved), locale (the browser's language), langs (navigator.languages)
  const page = async ({ w = 390, h = 844, lang = 'en', locale, langs } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', ...(locale ? { locale } : {}) });
    await dbMock(ctx);
    await ctx.addInitScript(([l, c, ls]) => {
      if (ls) Object.defineProperty(Navigator.prototype, 'languages', { get: () => ls });
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('mjt-city', c); if (l) localStorage.setItem('mjt-lang', l);
    }, [lang, CITY.Nanded, langs || null]);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(BASE); await ready(pg);
    pg.done = () => ctx.close();
    return pg;
  };
  const state = pg => pg.evaluate(() => {
    const $ = id => document.getElementById(id), box = $('setBox'), r = box.querySelector('.dialog').getBoundingClientRect();
    return {
      open: !box.hidden, lang: document.documentElement.lang, dir: document.documentElement.dir, saved: localStorage.getItem('mjt-lang'),
      title: $('setTitle').textContent, langHead: $('langTitle').textContent, themeHead: $('themeHead').textContent, close: $('setClose').textContent,
      langs: [...document.querySelectorAll('#langMain .lang-opt')].map(x => x.dataset.l + ':' + x.textContent.replace('✓', '').trim() + ':' + x.getAttribute('aria-pressed') + (x.dir === 'rtl' ? ':rtl' : '')),
      themes: [...document.querySelectorAll('#themeMain .theme-opt')].map(x => x.dataset.th + ':' + x.getAttribute('aria-pressed')),
      focus: document.activeElement.id || document.activeElement.dataset.l || document.activeElement.dataset.th || document.activeElement.tagName,
      cols: getComputedStyle($('langMain')).gridTemplateColumns.split(' ').length, h1: document.querySelector('.intro h1').textContent.trim(),
      box: { left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), w: Math.round(r.width) },
      sideways: document.documentElement.scrollWidth > innerWidth
    };
  });

  // 1. the top bar: Install (when the browser offers it) and the gear; the old theme and language buttons are gone
  let pg = await page();
  const top = await pg.evaluate(() => {
    const g = document.getElementById('setBtn'), r = g.getBoundingClientRect();
    return { buttons: [...document.querySelectorAll('.top-actions button')].map(x => x.id), name: g.getAttribute('aria-label'), tip: g.title, popup: g.getAttribute('aria-haspopup'),
      text: g.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), old: !!document.querySelector('#langBtn, #themeBtn, #langBox, #themeBox') };
  });
  chk('top bar: Install and the Settings gear only (no theme or language button); the gear is 48 x 48, says "Settings" to a screen reader and as a tooltip, and opens a popup',
    JSON.stringify(top.buttons) === '["installBtn","setBtn"]' && !top.old && top.name === 'Settings' && top.tip === 'Settings' && top.popup === 'dialog' && top.text === '' && top.w === 48 && top.h === 48, top);

  // 2. opening Settings: Language (each in its own script, Urdu right-to-left) and Theme; focus on the chosen language
  await pg.click('#setBtn'); await pg.waitForTimeout(200);
  let s = await state(pg);
  chk('Settings opens with "Language / ભાષા / زبان" (English chosen), each language in its own script, and the Theme choice (Green chosen); focus on English',
    s.open && s.title === 'Settings' && s.langHead === 'Language / ભાષા / زبان' && s.themeHead === 'Theme' && s.close === 'Close' &&
    JSON.stringify(s.langs) === '["en:English:true","hing:Hinglish:false","ur:اردو:false:rtl","gu:ગુજરાતી:false"]' && JSON.stringify(s.themes) === '["green:true","classic:false"]' && s.focus === 'en', s);
  chk('on a phone (390 px) Settings is a sheet from the bottom, full width, with the four languages in two columns', s.box.left === 0 && s.box.right === 0 && s.box.bottom === 0 && s.cols === 2 && !s.sideways, s.box);

  // 3. choosing a language: the page and Settings change at once, Settings stays open with the choice marked and focused
  await pg.click('#langMain [data-l="ur"]'); await pg.waitForTimeout(200);
  s = await state(pg);
  chk('choosing اردو: the page turns Urdu and right-to-left at once and saves it; Settings stays open, in Urdu, with اردو marked and focused',
    s.open && s.lang === 'ur' && s.dir === 'rtl' && s.saved === 'ur' && s.title === 'ترتیبات' && s.themeHead === 'تھیم' && s.langHead === 'Language / ભાષા / زبان' &&
    s.langs[2] === 'ur:اردو:true:rtl' && s.langs[0] === 'en:English:false' && s.focus === 'ur' && /جماعت/.test(s.h1), s);
  await pg.click('#langMain [data-l="gu"]'); await pg.waitForTimeout(200); s = await state(pg);
  chk('then ગુજરાતી: left-to-right again, Settings in Gujarati', s.open && s.lang === 'gu' && s.dir === 'ltr' && s.title === 'સેટિંગ્સ' && s.focus === 'gu' && s.saved === 'gu', s);
  await pg.click('#themeMain [data-th="classic"]'); await pg.waitForTimeout(200);
  const th = await pg.evaluate(() => ({ theme: document.documentElement.dataset.theme, saved: localStorage.getItem('mjt-theme'), focus: document.activeElement.dataset.th, open: !document.getElementById('setBox').hidden }));
  chk('choosing Classic in the same popup: applied and saved, Settings still open, focus on Classic', th.theme === 'classic' && th.saved === 'classic' && th.focus === 'classic' && th.open, th);

  // 4. closing: the button, Escape and a tap outside; focus goes back to the gear
  await pg.click('#setClose'); await pg.waitForTimeout(150);
  const c1 = await pg.evaluate(() => ({ closed: document.getElementById('setBox').hidden, focus: document.activeElement.id, inert: document.querySelectorAll('[inert]').length }));
  await pg.click('#setBtn'); await pg.waitForTimeout(150); await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
  const c2 = await pg.evaluate(() => ({ closed: document.getElementById('setBox').hidden, focus: document.activeElement.id }));
  await pg.click('#setBtn'); await pg.waitForTimeout(150); await pg.mouse.click(195, 30); await pg.waitForTimeout(150);
  const c3 = await pg.evaluate(() => ({ closed: document.getElementById('setBox').hidden, focus: document.activeElement.id }));
  chk('Close, Escape and a tap outside each close Settings and give focus back to the gear (nothing left inert)',
    c1.closed && c1.focus === 'setBtn' && !c1.inert && c2.closed && c2.focus === 'setBtn' && c3.closed && c3.focus === 'setBtn', { c1, c2, c3 });
  await pg.reload(); await ready(pg);
  const again = await pg.evaluate(() => ({ lang: document.documentElement.lang, theme: document.documentElement.dataset.theme }));
  chk('the choices are remembered after a reload', again.lang === 'gu' && again.theme === 'classic', again);
  await pg.done();

  // 5. a first visit (nothing chosen yet) follows the phone's language when it is one of the four
  const first = {};
  for (const [k, o] of Object.entries({ ur: { locale: 'ur-PK' }, gu: { locale: 'gu-IN' }, hi: { locale: 'hi-IN' }, mr: { locale: 'mr-IN' }, fr: { locale: 'fr-FR' }, enGB: { locale: 'en-GB' },
    mrHi: { langs: ['mr-IN', 'hi-IN', 'en-US'] }, enUr: { langs: ['en-IN', 'ur'] }, savedEn: { locale: 'ur-PK', lang: 'en' }, savedHing: { locale: 'gu-IN', lang: 'hing' } })) {
    const p = await page({ lang: o.lang || null, locale: o.locale, langs: o.langs });
    first[k] = await p.evaluate(() => ({ lang: document.documentElement.lang, saved: localStorage.getItem('mjt-lang'), title: document.getElementById('setTitle').textContent }));
    await p.done();
  }
  const L = k => first[k].lang;
  chk('first visit: an Urdu phone gets Urdu, a Gujarati phone Gujarati, a Hindi phone Hinglish; Marathi, French and English phones get English',
    L('ur') === 'ur' && L('gu') === 'gu' && L('hi') === 'hi-Latn' && L('mr') === 'en' && L('fr') === 'en' && L('enGB') === 'en' && first.ur.title === 'ترتیبات', first);
  chk('the phone\'s list of languages is read in its order (Marathi, Hindi, English: Hinglish; English, Urdu: English)', L('mrHi') === 'hi-Latn' && L('enUr') === 'en', first);
  chk('a language chosen before always wins over the phone\'s; a first visit saves nothing until a language is chosen',
    L('savedEn') === 'en' && L('savedHing') === 'hi-Latn' && first.ur.saved === null && first.hi.saved === null, first);

  // 6. a small phone (320 px) and a laptop (1280 px)
  pg = await page({ w: 320, h: 640, lang: 'ur' });
  await pg.click('#setBtn'); await pg.waitForTimeout(200); s = await state(pg);
  const fit = await pg.evaluate(() => [...document.querySelectorAll('#setBox .lang-opt, #setBox .set-h, #setClose')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.textContent.trim()));
  chk('320 px phone in Urdu: Settings fits the width, nothing cut off, languages still in two columns', !s.sideways && s.box.w === 320 && s.cols === 2 && !fit.length, { s: s.box, fit });
  await pg.done();
  pg = await page({ w: 1280, h: 800 });
  await pg.click('#setBtn'); await pg.waitForTimeout(200); s = await state(pg);
  chk('laptop: Settings is a window in the middle of the screen', s.box.left > 300 && Math.abs(s.box.left - s.box.right) <= 2 && s.box.top > 20 && s.box.bottom > 20 && s.box.w <= 540, s.box);
  await pg.done();

  chk('no page errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  await b.close(); srv.close();
  process.exitCode = bad ? 1 : 0;
})();
