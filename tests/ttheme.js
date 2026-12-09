// Themes: Green (the default) and Classic, each dark at night and bright around midday, changing little by little with the
// sun in between (sky.js); the theme popup, the saved choice, the logo, gold accents in both themes, tinted (not white) day
// colours, readable text at every time of day, and every colour token defined in every theme.
// Nanded on Thursday 3 December 2026: Fajr 5:22 AM, sunrise 6:38 AM, Zuhr 12:11 PM, Maghrib 5:42 PM, Isha 7:00 PM.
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

  // 7. colours follow the sun little by little (sky.js): today's night colours from Isha to Fajr, today's day colours around
  //    Zuhr, in between a little every minute; text stays readable all the time; only a small step at sunrise and Maghrib
  const rgbOf = s => { s = s.trim(); const h = /^#([0-9a-f]{6})$/i.exec(s); if (h) { const n = parseInt(h[1], 16); return [n >> 16, n >> 8 & 255, n & 255]; } return /rgba?\(([^)]+)\)/.exec(s)[1].split(/[\s,/]+/).slice(0, 3).map(Number); };
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const Y = s => { const c = rgbOf(s); return .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]); };
  const L = s => Math.cbrt(Y(s)), ratio = (a, b) => { const x = Y(a), y = Y(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const tok = (sel, n) => { const i = css.indexOf(sel + ' {\n'), blk = css.slice(i, css.indexOf('\n}\n', i)); return (blk.match(new RegExp('\\n\\s+' + n + ': ([^;]+);')) || [])[1]; };
  const PAL = { green: { night: tok(':root', '--card-1'), day: tok(':root[data-mode="day"]', '--card-1') }, classic: { night: tok(':root[data-theme="classic"]', '--card-1'), day: tok(':root[data-theme="classic"][data-mode="day"]', '--card-1') } };
  const look2 = p => p.evaluate(() => { const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
    return { mode: document.documentElement.dataset.mode, night: +v('--night'), card: v('--card-1'), dlg: v('--dlg'), sky1: v('--sky-1'), sky3: v('--sky-3'), text: v('--text'), text2: v('--text-2'), text3: v('--text-3'), acc: v('--accent-2'), meta: document.querySelector('meta[name="theme-color"]').content }; });
  const DAY = ['19:30', '05:10', '05:45', '06:10', '06:30', '06:37', '06:39', '07:10', '08:30', '10:00', '13:00', '15:30', '17:00', '17:41', '17:43', '18:10', '18:40', '19:30'];
  const days2 = {};
  for (const th of ['green', 'classic']) { days2[th] = []; for (const t of DAY) { pg = await page({ theme: th, at: IST(t) }); days2[th].push(Object.assign({ t }, await look2(pg))); await pg.done(); } }
  const at = (th, t) => days2[th].find(x => x.t === t);
  chk('Isha to Fajr: exactly today\'s night colours; around Zuhr: exactly today\'s day colours (not white)', ['green', 'classic'].every(th =>
    ['19:30', '05:10'].every(t => at(th, t).card.toUpperCase() === PAL[th].night && at(th, t).night === 1) && at(th, '13:00').card.toUpperCase() === PAL[th].day && at(th, '13:00').night === 0), { PAL, g: days2.green.map(x => x.t + ' ' + x.card), c: days2.classic.map(x => x.t + ' ' + x.card) });
  const ups = th => { const l = days2[th].map(x => L(x.card)), noon = DAY.indexOf('13:00'); return l.slice(1, noon + 1).every((v, i) => v >= l[i] - 2e-3) && l.slice(noon).every((v, i, a) => !i || v <= a[i - 1] + 2e-3) && new Set(l.map(v => v.toFixed(3))).size >= 12; };   /* 2e-3: same lightness, hue a touch different */
  chk('in between the colours change a little at a time: lighter from Fajr to Zuhr, darker from Zuhr to Isha (cards, sky, browser bar)',
    ['green', 'classic'].every(th => ups(th) && days2[th].every(x => /^#[0-9a-f]{6}$/.test(x.meta))) && L(at('green', '06:10').card) > L(at('green', '05:10').card) && L(at('green', '17:00').card) < L(at('green', '15:30').card),
    ['green', 'classic'].map(th => days2[th].map(x => x.t + ' ' + L(x.card).toFixed(3)).join(', ')));
  const step = th => [['06:37', '06:39'], ['17:43', '17:41']].map(([n, d]) => L(at(th, d).card) - L(at(th, n).card)), range = th => L(at(th, '13:00').card) - L(at(th, '05:10').card);
  chk('at sunrise and Maghrib (text turns dark / light) the page only takes a small step, not night to day at once',
    ['green', 'classic'].every(th => step(th).every(s => s > 0 && s < .2 && s < range(th) / 3) && at(th, '06:37').mode === 'night' && at(th, '06:39').mode === 'day' && at(th, '17:41').mode === 'day' && at(th, '17:43').mode === 'night'),
    { green: step('green').map(s => s.toFixed(3)), classic: step('classic').map(s => s.toFixed(3)), range: range('green').toFixed(3) });
  const weak = [];
  for (const th of ['green', 'classic']) for (const x of days2[th]) for (const ink of ['text', 'text2', 'text3', 'acc']) for (const bg of ['card', 'dlg', 'sky1', 'sky3']) { const r = ratio(x[ink], x[bg]); if (r < 4.5) weak.push(`${th} ${x.t} ${ink} on ${bg}: ${r.toFixed(2)}`); }
  chk('text colours stay readable on cards, popups and the sky at every time of day (WCAG AA, 4.5:1)', !weak.length, weak.slice(0, 8));
  chk('stars fade out before sunrise and come back after Maghrib', ['green', 'classic'].every(th => at(th, '06:10').night > 0 && at(th, '06:10').night < 1 && at(th, '18:10').night > 0 && at(th, '18:10').night < 1 && at(th, '06:39').night === 0 && at(th, '17:41').night === 0),
    days2.green.map(x => x.t + ' ' + x.night));
  pg = await page({ at: IST('06:10') }); const c1 = (await look2(pg)).card; await pg.clock.runFor(300000); const c2 = await look2(pg);
  await pg.click('#themeBtn'); await pg.click('.theme-opt[data-th="classic"]'); await pg.waitForTimeout(150); const c3 = await look2(pg); await pg.done();
  pg = await page({ theme: 'classic', at: IST('06:15') }); const c4 = await look2(pg); await pg.done();
  const near = (a, b) => rgbOf(a).every((v, i) => Math.abs(v - rgbOf(b)[i]) <= 2);   /* same moment, give or take a few seconds */
  chk('an open page keeps changing by itself (no reload), and switching theme in between shows that theme\'s colours for the moment',
    L(c2.card) > L(c1) && near(c3.card, c4.card) && near(c3.sky1, c4.sky1) && near(c3.text, c4.text) && c3.card.toUpperCase() !== PAL.classic.night, { c1, c2: c2.card, c3: c3.card, c4: c4.card });
  const sky = fs.readFileSync(path.join(__dirname, '..', 'sky.js'), 'utf8'), cityOf = (src, re) => JSON.parse(re.exec(src)[1].replace(/(\w+):/g, '"$1":'));
  chk('sky.js knows every city of index.html (for the colours before the page has loaded)',
    JSON.stringify(cityOf(sky, /var CITY = (\{[^}]+\})/)) === JSON.stringify(cityOf(html, /var CITY_CENTER = (\{[^}]+\})/)), { sky: cityOf(sky, /var CITY = (\{[^}]+\})/), page: cityOf(html, /var CITY_CENTER = (\{[^}]+\})/) });

  chk('no script errors', !errs.length, errs);
  console.log(`\n${ok} passed, ${bad} failed`);
  process.exitCode = bad ? 1 : 0;
  await b.close(); srv.close();
})();
