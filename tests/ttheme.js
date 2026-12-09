// Themes: Green (the default) and Classic, each bright from sunrise to Maghrib and dark at night; the theme popup,
// the saved choice, the logo, gold accents in both themes, tinted (not white) day colours, and every colour token defined
// in every theme. Nanded on Thursday 3 December 2026: sunrise 6:38 AM, Maghrib 5:42 PM.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const { serve } = require('./helpers');
let ok = 0, bad = 0; const chk = (n, c, x) => { (c ? ok++ : bad++); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x))); };
const PORT = 8800, BASE = `http://localhost:${PORT}/`;
const IST = hm => { const [h, m] = hm.split(':').map(Number); return new Date(Date.UTC(2026, 11, 3, h, m) - 330 * 60000).toISOString(); };

(async () => {
  const srv = await serve(PORT); const b = await chromium.launch(); const errs = [];
  const page = async ({ at = IST('23:00'), theme = null, w = 390, lang = 'en' } = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: 844 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(([l, t]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('mjt-lang', l); localStorage.setItem('mjt-city', 'Nanded'); if (t) localStorage.setItem('mjt-theme', t); }, [lang, theme]);
    const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push(e.message));
    await pg.clock.install({ time: new Date(at) });
    await pg.goto(BASE); await pg.waitForTimeout(400);
    pg.done = () => ctx.close();
    return pg;
  };
  const look = pg => pg.evaluate(() => {
    const r = document.documentElement, v = n => getComputedStyle(r).getPropertyValue(n).trim();
    return { theme: r.dataset.theme, mode: r.dataset.mode, meta: document.querySelector('meta[name="theme-color"]').content.toLowerCase(), sky: v('--sky-1'),
      logo: [...document.querySelectorAll('.brand .logo')].filter(i => getComputedStyle(i).display !== 'none').map(i => i.getAttribute('src')).join(),
      tab: document.querySelector('link[rel="icon"][type="image/svg+xml"]').getAttribute('href'),
      fill: v('--accent-fill').toUpperCase(), card: v('--card-1').toUpperCase(), dlg: v('--dlg').toUpperCase(), facade: v('--facade').toUpperCase(),
      saved: localStorage.getItem('mjt-theme'), sideways: document.documentElement.scrollWidth > innerWidth };
  });

  // 1. Green is the default; night at 11 PM; the green logo; the browser bar follows the sky
  let pg = await page(); let l = await look(pg);
  chk('Green is the default theme for everyone (nothing saved), dark at night, green logo and tab icon, browser bar the colour of the sky',
    l.theme === 'green' && l.mode === 'night' && l.saved === null && l.logo === 'icons/icon-green.svg' && l.tab === 'icons/icon-green.svg' && /^#[0-9a-f]{6}$/.test(l.meta) && l.meta !== '#0d1238' && !l.sideways, l);
  const greenNight = l; await pg.done();

  // 2. day and night follow the sun for the city: just before / after sunrise and Maghrib
  const modes = {};
  for (const t of ['06:37', '06:39', '13:00', '17:41', '17:43']) { pg = await page({ at: IST(t) }); modes[t] = (await look(pg)).mode; await pg.done(); }
  chk('day from sunrise (6:38 AM) to Maghrib (5:42 PM), night otherwise', JSON.stringify(modes) === JSON.stringify({ '06:37': 'night', '06:39': 'day', '13:00': 'day', '17:41': 'day', '17:43': 'night' }), modes);
  pg = await page({ at: IST('17:41') }); const before = (await look(pg)).mode; await pg.clock.runFor(150000); const after = await look(pg);
  chk('an open page turns to night colours at Maghrib by itself (no reload)', before === 'day' && after.mode === 'night' && after.sky !== '' && after.meta !== '', { before, after: after.mode });
  await pg.done();

  // 3. day colours are light tints of the theme, not white; gold buttons in both themes
  const days = {};
  for (const th of ['green', 'classic']) { pg = await page({ at: IST('13:00'), theme: th }); days[th] = await look(pg); await pg.done(); }
  const white = x => /^#F[EF]F[EF]F[EF]$/.test(x) || x === '#FFF' || x === 'WHITE';
  chk('by day the cards, popups and masjid wall are a light tint of the theme (not white)',
    ['green', 'classic'].every(th => ![days[th].card, days[th].dlg, days[th].facade].some(white) && days[th].mode === 'day') && days.green.card !== days.classic.card, days);
  pg = await page({ theme: 'classic' }); const classicNight = await look(pg); await pg.done();
  chk('Green uses the same gold as Classic for buttons and highlights (night and day)', greenNight.fill === classicNight.fill && greenNight.fill === '#F4C35A' && days.green.fill === days.classic.fill, { gn: greenNight.fill, cn: classicNight.fill, gd: days.green.fill, cd: days.classic.fill });
  const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(classicNight.card.slice(i, i + 2), 16));   /* dark navy: blue strongest, still dark */
  chk('Classic at night stays night blue (navy cards) with the navy logo', classicNight.theme === 'classic' && classicNight.mode === 'night' && cb > cg && cg >= cr && cb < 110 && classicNight.logo === 'icons/icon.svg', classicNight);

  // 4. the theme popup: two choices, saved, follows on reload, keyboard friendly
  pg = await page();
  await pg.click('#themeBtn'); await pg.waitForTimeout(150);
  const pop = await pg.evaluate(() => ({ open: !document.getElementById('themeBox').hidden, opts: [...document.querySelectorAll('#themeMain .theme-opt')].map(x => x.dataset.th + ':' + x.getAttribute('aria-pressed')),
    focus: document.activeElement.dataset.th, label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('the palette button opens "Choose a theme" with Green (chosen) and Classic; focus on the chosen one', pop.open && JSON.stringify(pop.opts) === '["green:true","classic:false"]' && pop.focus === 'green' && pop.label === 'Theme: Green', pop);
  for (let i = 0; i < 6; i++) await pg.keyboard.press('Tab');
  const trapped = await pg.evaluate(() => document.getElementById('themeBox').contains(document.activeElement));
  await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
  const esc = await pg.evaluate(() => ({ closed: document.getElementById('themeBox').hidden, focus: document.activeElement.id }));
  chk('Tab stays inside the popup; Escape closes it and returns focus to the button', trapped && esc.closed && esc.focus === 'themeBtn', { trapped, esc });
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="classic"]'); await pg.waitForTimeout(150);
  l = await look(pg);
  const after2 = await pg.evaluate(() => ({ closed: document.getElementById('themeBox').hidden, focus: document.activeElement.id, label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('choosing Classic switches at once (colours, sky, browser bar, logo, tab icon), saves it and closes the popup',
    l.theme === 'classic' && l.saved === 'classic' && l.logo === 'icons/icon.svg' && l.tab === 'icons/icon.svg' && l.meta !== greenNight.meta && l.sky !== greenNight.sky && after2.closed && after2.focus === 'themeBtn' && after2.label === 'Theme: Classic', { l, after2 });
  await pg.reload(); await pg.waitForTimeout(300); l = await look(pg);
  chk('the choice is remembered after a reload (set before the page shows, no flash of the other theme)', l.theme === 'classic' && l.mode === 'night' && l.tab === 'icons/icon.svg', l);
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="green"]'); await pg.waitForTimeout(150); l = await look(pg);
  chk('back to Green', l.theme === 'green' && l.saved === 'green' && l.logo === 'icons/icon-green.svg' && l.tab === 'icons/icon-green.svg', l);
  await pg.done();

  // 5. the popup in Urdu, and nothing pushes the page sideways on a small phone in any of the four looks
  pg = await page({ lang: 'ur', w: 320 }); await pg.click('#themeBtn'); await pg.waitForTimeout(150);
  const ur = await pg.evaluate(() => ({ title: document.getElementById('themeTitle').textContent, names: [...document.querySelectorAll('#themeMain .theme-opt')].map(x => x.textContent), label: document.getElementById('themeBtn').getAttribute('aria-label') }));
  chk('theme popup and button label in the chosen language (Urdu)', ur.title === 'تھیم منتخب کریں' && /سبز/.test(ur.names[0]) && /کلاسک/.test(ur.names[1]) && ur.label === 'تھیم: سبز', ur);
  await pg.done();
  const side = [];
  for (const th of ['green', 'classic']) for (const t of ['13:00', '23:00']) { pg = await page({ theme: th, at: IST(t), w: 320 }); if ((await look(pg)).sideways) side.push(th + ' ' + t); await pg.done(); }
  chk('no sideways scroll at 320 px in Green and Classic, by day and at night', !side.length, side);

  // 6. every theme block defines the same colour tokens, and every token the page uses is defined
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), css = html.slice(0, html.indexOf('</style>'));
  const block = sel => { const i = css.indexOf(sel + ' {\n'), j = css.indexOf('\n}\n', i); return [...css.slice(i, j).matchAll(/^\s+(--[\w-]+):/gm)].map(m => m[1]); };
  const root = block(':root'), day = block(':root[data-mode="day"]'), cl = block(':root[data-theme="classic"]'), cld = block(':root[data-theme="classic"][data-mode="day"]');
  const mode = new Set(day.filter(n => !cl.includes(n))), theme = x => x.filter(n => cl.includes(n)).sort().join();
  const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1])), defined = new Set([...root, ...day, ...cl, ...cld, '--p', '--i', '--k', '--d', '--mx', '--my']);
  chk('Green (night, day) and Classic (night, day) each define all ' + cl.length + ' colour tokens; every token used is defined',
    cl.length > 80 && theme(root) === theme(cl) && theme(day) === theme(cl) && cld.slice().sort().join() === cl.slice().sort().join() && [...mode].every(n => root.includes(n)) && [...used].every(n => defined.has(n)),
    { missingGreenNight: cl.filter(n => !root.includes(n)), missingGreenDay: cl.filter(n => !day.includes(n)), missingClassicDay: cl.filter(n => !cld.includes(n)), undefinedUsed: [...used].filter(n => !defined.has(n)) });

  chk('no script errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  process.exitCode = bad ? 1 : 0;
  await b.close(); srv.close();
})();
