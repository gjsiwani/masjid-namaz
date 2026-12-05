// Builds the site's icons and its link preview image from icons/icon.svg.
// Run it from the repository root after changing the logo or the site name:
//   node icons/make.js
// It needs Playwright (see "Tests" in README.md) and an internet connection for the font.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const NAME = 'Masjid Jamaat Times';   // the site name on the link preview image
const TAGLINE = 'Jamaat timings of masajid';
const FEATURES = 'Next jamaat · Prayer times · Islamic date';
const DIR = __dirname;
const ROOT = path.join(__dirname, '..');
const SVG = fs.readFileSync(path.join(DIR, 'icon.svg'), 'utf8');

// Square tile without rounded corners and a smaller mark: for home screens that cut their own shape (Android, iPhone)
function fullBleed(scale) {
  const tile = '<rect id="tile" width="512" height="512" rx="112"';
  const mark = '<g id="mark">';
  if (!SVG.includes(tile) || !SVG.includes(mark)) throw new Error('icon.svg: the #tile rect or the #mark group was not found');
  return SVG.replace(tile, '<rect id="tile" width="512" height="512" rx="0"')
    .replace(mark, `<g id="mark" transform="translate(256 256) scale(${scale}) translate(-256 -256)">`);
}
const dataUrl = svg => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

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
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@700;800&family=Fraunces:opsz,wght@72,600&display=block">
    <style>
      html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
      body { position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 64px; padding: 0 88px; color: #F8F4EA;
        font-family: 'Atkinson Hyperlegible Next', system-ui, sans-serif;
        background: radial-gradient(60% 90% at 24% 105%, rgba(124, 108, 240, .34), transparent 70%), linear-gradient(165deg, #161C55 0%, #0B1033 52%, #04071A 100%); }
      body::before { content: ""; position: absolute; inset: 0;   /* the site's 8-point star pattern */
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Cg fill='none' stroke='%23F4C35A' stroke-opacity='.14' stroke-width='1.2'%3E%3Crect x='10' y='10' width='28' height='28'/%3E%3Crect x='10' y='10' width='28' height='28' transform='rotate(45 24 24)'/%3E%3C/g%3E%3C/svg%3E");
        -webkit-mask-image: radial-gradient(110% 120% at 0% 0%, #000 20%, transparent 70%); mask-image: radial-gradient(110% 120% at 0% 0%, #000 20%, transparent 70%); }
      body::after { content: ""; position: absolute; top: 0; left: 0; width: 3px; height: 3px; border-radius: 50%; background: transparent;   /* a few stars */
        box-shadow: 720px 70px #fff, 980px 132px rgba(255, 255, 255, .7), 1110px 58px rgba(255, 255, 255, .85), 860px 560px rgba(255, 255, 255, .5), 1060px 470px rgba(255, 255, 255, .6), 560px 40px rgba(255, 255, 255, .55); }
      img { position: relative; flex: none; width: 300px; height: 300px; border-radius: 66px; box-shadow: 0 0 0 2px rgba(244, 195, 90, .55), 0 34px 70px -24px rgba(0, 0, 0, .8), 0 0 90px -20px rgba(124, 108, 240, .6); }
      .t { position: relative; }
      .name { font-family: 'Fraunces', Georgia, serif; font-weight: 600; font-size: 80px; line-height: 1.02; letter-spacing: -.02em; }
      .tag { margin-top: 20px; font-weight: 700; font-size: 38px; color: #FFDF96; }
      .feat { margin-top: 26px; font-weight: 700; font-size: 28px; color: #D2D2E3; }
    </style></head><body>
    <img src="${dataUrl(SVG)}" alt="">
    <div class="t"><div class="name">${NAME}</div><div class="tag">${TAGLINE}</div><div class="feat">${FEATURES}</div></div>
    </body></html>`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  save('icons/og-image.jpg', await page.screenshot({ type: 'jpeg', quality: 86 }));   /* small file: WhatsApp skips big preview images */
  await browser.close();
})();
