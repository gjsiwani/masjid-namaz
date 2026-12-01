# Masjid Jamaat Times

Single-file website (`index.html`) showing masjid jamaat timings. Mobile first, green and gold theme, large readable fonts. No build step: open `index.html` or host it as is (Netlify).

## Features
- Masjid cards per city (Nanded, Mumbra) with next jamaat, all prayer times, Jumuah, details.
- 12 languages (default Hinglish): Hinglish, English, Urdu, Gujarati, Hindi, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi.
- "Update the timings" button on every card (WhatsApp message to admin) and a password protected admin form.
- "Show Mosques Near Me": GPS, sorted by distance with the next jamaat.
- "Update masjid location": GPS, map tap / drag pin, place search, or pasted WhatsApp / Google Maps link.
  Map = OpenStreetMap + Leaflet (no key, no email). Search = Nominatim, nearby masjids = Overpass.
- Optional shared database (Firebase Realtime Database REST) when `FIREBASE_URL` is set.

## Settings (top of the script in `index.html`)
- `FIREBASE_URL`, `REPORT_NUMBER` (admin WhatsApp number), `ADMIN_PASSWORD`, `SHOW_DUMMY`.
- Masjid data: the `C('Nanded', ...)` / `C('Mumbra', ...)` blocks. `M(name, area, {times, lat, lng, ...})`.

## Notes
- Map, GPS and search work only on https (for example Netlify), not inside sandboxed previews.
- No masjid coordinates are bundled; they are added through the location dialog.
- Follow the OpenStreetMap tile, Nominatim and Overpass usage policies.

## Tests (`tests/`)
Playwright scripts used during development. `leaflet-stub.js` is a tiny fake Leaflet for offline tests.
`loc_i18n.js` and `map_i18n.js` are the source of the nearby/map translations (already merged into `index.html`).
