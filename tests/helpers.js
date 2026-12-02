// Shared paths and a small local server for the Playwright scripts in this folder.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');

const INDEX = path.join(__dirname, '..', 'index.html');
const PAGE_URL = pathToFileURL(INDEX).href;
const STUB = path.join(__dirname, 'leaflet-stub.js');
const out = name => path.join(__dirname, 'output', name);   // screenshots (git ignored)

// index.html as served to the tests. Leaflet's integrity hashes are removed so the
// stub served in place of unpkg can load. fb.html is the same page with FIREBASE_URL set.
function pageHtml(firebase) {
  let html = fs.readFileSync(INDEX, 'utf8');
  const sri = /(css|js)\.integrity = '[^']*'; /g;
  if ((html.match(sri) || []).length !== 2) throw new Error('Leaflet integrity lines not found in index.html');
  html = html.replace(sri, '');
  if (firebase) {
    const line = "var FIREBASE_URL = '';";
    if (!html.includes(line)) throw new Error('FIREBASE_URL line not found in index.html');
    html = html.replace(line, "var FIREBASE_URL = 'https://fb.example.com';");
  }
  return html;
}

// Serves / and /index.html (the page) and /fb.html (the page with Firebase on).
function serve(port) {
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    const firebase = p === '/fb.html';
    if (!firebase && p !== '/' && p !== '/index.html') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pageHtml(firebase));
  });
  return new Promise(resolve => srv.listen(port, () => resolve(srv)));
}

// Masjids that have lat/lng written in index.html itself (the tests assume the rest have none).
const BUNDLED = (fs.readFileSync(INDEX, 'utf8').match(/^\s+lat: \d/gm) || []).length;

module.exports = { INDEX, PAGE_URL, STUB, out, serve, BUNDLED };
