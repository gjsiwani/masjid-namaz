// Builds the site's icons and its link preview image from icons/icon-green.svg (the logo of the Green theme, which
// everyone gets first; icons/icon.svg is the Classic logo, shown in the page when Classic is chosen).
// Run it from the repository root after changing the logo or the site name:
//   node icons/make.js
// (node icons/make.js badge builds only the notifications' badge.)
// It needs Playwright (see "Tests" in README.md) and an internet connection for the font.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const NAME = 'Jamat Finder';   // the site name on the link preview image
const TAGLINE = 'Pray namaz with jamat';
const FEATURES = 'Next jamat · Prayer times · Islamic date';
const DIR = __dirname;
const ROOT = path.join(__dirname, '..');
const SVG = fs.readFileSync(path.join(DIR, 'icon-green.svg'), 'utf8');

// Square tile without rounded corners and a smaller mark: for home screens that cut their own shape (Android, iPhone)
function fullBleed(scale) {
  const tile = '<rect id="tile" width="512" height="512" rx="112"';
  const mark = '<g id="mark">';
  if (!SVG.includes(tile) || !SVG.includes(mark)) throw new Error('icon-green.svg: the #tile rect or the #mark group was not found');
  return SVG.replace(tile, '<rect id="tile" width="512" height="512" rx="0"')
    .replace(mark, `<g id="mark" transform="translate(256 256) scale(${scale}) translate(-256 -256)">`);
}
const dataUrl = svg => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

// The notifications' badge (the small icon in Android's status bar, which shows only its shape): the logo's moon, masjid and
// clock in white on nothing (the clock's face cut out, its hands drawn), the same shapes as #mark in icon-green.svg
function badge() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="76 61 360 360"><defs>
    <mask id="moon"><rect width="512" height="512" fill="#fff"/><circle cx="268" cy="92" r="24" fill="#000"/></mask>
    <mask id="face"><rect width="512" height="512" fill="#fff"/><circle cx="256" cy="318" r="62" fill="#000"/></mask></defs>
    <g fill="#fff"><circle cx="256" cy="104" r="30" mask="url(#moon)"/><rect x="248" y="128" width="16" height="40" rx="8"/>
    <path d="M96 408V300C96 232 170 196 256 160C342 196 416 232 416 300V408Z" mask="url(#face)"/></g>
    <path d="M256 318V276M256 318L290 338" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round"/></svg>`;
}

// favicon.ico holding PNG images (supported by every current browser)
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);   // type: icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size, e); head.writeUInt8(size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);   // colour planes, bits per pixel
    head.writeUInt32LE(png.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([head].concat(images.map(x => x.png)));
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  async function png(svg, size) {   // the SVG drawn at size x size; transparent outside the tile
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html, body { margin: 0; background: transparent; } img { display: block; }</style>
      <img src="${dataUrl(svg)}" width="${size}" height="${size}" alt="">`);
    await page.waitForFunction(() => document.images[0].complete && document.images[0].naturalWidth > 0);
    return page.screenshot({ omitBackground: true });
  }
  function save(file, buf) { fs.writeFileSync(path.join(ROOT, file), buf); console.log(file, buf.length, 'bytes'); }

  save('icons/badge-96.png', await png(badge(), 96));
  if (process.argv[2] === 'badge') { await browser.close(); return; }

  save('icons/icon-192.png', await png(SVG, 192));
  save('icons/icon-512.png', await png(SVG, 512));
  save('icons/icon-maskable-512.png', await png(fullBleed(0.8), 512));   // the mark stays inside the safe circle
  save('icons/apple-touch-icon.png', await png(fullBleed(0.9), 180));
  const small = [];
  for (const size of [16, 32, 48]) small.push({ size, png: await png(SVG, size) });
  save('favicon.ico', ico(small));

  // Link preview image (WhatsApp, Facebook, X ...): 1200 x 630
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@600..800&display=block">
    <style>
      html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
      body { position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 64px; padding: 0 88px; color: #EEF5F0;
        font-family: 'Source Sans 3', system-ui, sans-serif;
        background: radial-gradient(60% 90% at 24% 105%, rgba(70, 200, 150, .26), transparent 70%), linear-gradient(165deg, #1B4A39 0%, #0C2A20 52%, #06150F 100%); }
      body::before { content: ""; position: absolute; inset: 0;   /* the site's 8-point star pattern */
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Cg fill='none' stroke='%23F4C35A' stroke-opacity='.14' stroke-width='1.2'%3E%3Crect x='10' y='10' width='28' height='28'/%3E%3Crect x='10' y='10' width='28' height='28' transform='rotate(45 24 24)'/%3E%3C/g%3E%3C/svg%3E");
        -webkit-mask-image: radial-gradient(110% 120% at 0% 0%, #000 20%, transparent 70%); mask-image: radial-gradient(110% 120% at 0% 0%, #000 20%, transparent 70%); }
      body::after { content: ""; position: absolute; top: 0; left: 0; width: 3px; height: 3px; border-radius: 50%; background: transparent;   /* a few stars */
        box-shadow: 720px 70px #fff, 980px 132px rgba(255, 255, 255, .7), 1110px 58px rgba(255, 255, 255, .85), 860px 560px rgba(255, 255, 255, .5), 1060px 470px rgba(255, 255, 255, .6), 560px 40px rgba(255, 255, 255, .55); }
      img { position: relative; flex: none; width: 300px; height: 300px; border-radius: 66px; box-shadow: 0 0 0 2px rgba(244, 195, 90, .55), 0 34px 70px -24px rgba(0, 0, 0, .8), 0 0 90px -20px rgba(70, 200, 150, .5); }
      .t { position: relative; }
      .name { font-weight: 700; font-size: 84px; line-height: 1.02; letter-spacing: -.01em; }
      .tag { margin-top: 20px; font-weight: 700; font-size: 38px; color: #FFDF96; }
      .feat { margin-top: 26px; font-weight: 600; font-size: 30px; color: #C2D5CB; }
    </style></head><body>
    <img src="${dataUrl(SVG)}" alt="">
    <div class="t"><div class="name">${NAME}</div><div class="tag">${TAGLINE}</div><div class="feat">${FEATURES}</div></div>
    </body></html>`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  save('icons/og-image.jpg', await page.screenshot({ type: 'jpeg', quality: 86 }));   /* small file: WhatsApp skips big preview images */
  await browser.close();
})();
