#!/usr/bin/env node
// Turns the burn-unit tab rows (from fetch_sheet.py) into data/<event>_units.json
// using the app's own planningRowsToUnits, and fills in missing coordinates.
//
// Location order: COORDINATES column in the sheet → address (US Census
// geocoder) → unit name (OpenStreetMap Nominatim) → locations file.
// data/<event>_locations.json holds hand-checked locations ("manual": true,
// always win over a lookup) and remembers lookups, so each name is looked up
// once, and again if its ADDRESS changes. Units still without a location are
// listed in "unlocated".
//
// The output only changes (and only gets committed) when the units change.
// Usage: node build.js ROWS.json EVENT_ID
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { load } = require('../../tests/load.js');
const B = load(['DIRS', 'WIND_NONE', 'windGradesToRx', 'parseCsvText', 'parseLatLon', 'planningRowsToUnits']);

const [rowsFile, eventId = 'burnweek2027'] = process.argv.slice(2);
const DATA = path.join(__dirname, '..', '..', 'data');
const OUT = path.join(DATA, eventId + '_units.json');
const LOC = path.join(DATA, eventId + '_locations.json');
const { tab, rows } = JSON.parse(fs.readFileSync(rowsFile, 'utf8'));
const locs = fs.existsSync(LOC) ? JSON.parse(fs.readFileSync(LOC, 'utf8')) : {};
const PARTNER_COUNTY = { OCPR: 'Ottawa' };       // partners whose rows leave COUNTY blank
const MI = { s: 41.6, n: 48.4, w: -90.5, e: -82.1 };
const inMI = (la, lo) => la > MI.s && la < MI.n && lo > MI.w && lo < MI.e;
const key = n => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'BurnWindow-sync/1.0 (github.com/karl-dykema/burnwindow)' };

async function census(addr) {
  const u = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=' + encodeURIComponent(addr);
  const m = (await (await fetch(u, { headers: UA })).json())?.result?.addressMatches?.[0];
  return m && inMI(m.coordinates.y, m.coordinates.x) ? { lat: +m.coordinates.y.toFixed(5), lon: +m.coordinates.x.toFixed(5), source: 'address (Census geocoder)' } : null;
}
async function osm(q) {
  await sleep(1200); // Nominatim: max 1 request/second
  const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=us&q=' + encodeURIComponent(q);
  const res = await (await fetch(u, { headers: UA })).json();
  const ok = res.find(r => ['leisure', 'boundary', 'natural', 'landuse', 'tourism'].includes(r.category) && inMI(+r.lat, +r.lon));
  return ok ? { lat: +(+ok.lat).toFixed(5), lon: +(+ok.lon).toFixed(5), source: 'OSM: ' + ok.display_name.split(',')[0] } : null;
}
async function locate(u) {
  const k = key(u.name), hit = locs[k], addr = (u.addr || '').trim();
  const sameAddr = hit && (hit.addr || '') === addr;   // address edited in the sheet → look it up again
  if (hit?.manual || (hit && !hit.miss && (sameAddr || !addr))) return hit;
  if (hit?.miss && sameAddr && Date.now() - Date.parse(hit.at) < 3 * 864e5) return null; // retry misses every 3 days
  let r = null;
  try {
    if (u.addr) r = await census(u.addr);
    const base = u.name.split(/\s+[-–]\s+/)[0].trim();
    const county = (u.info?.county || PARTNER_COUNTY[u.info?.partner] || '').trim();
    if (!r && county) r = await osm(`${base}, ${county} County, Michigan`);
    if (!r) r = await osm(`${base}, Michigan`);
  } catch (e) { console.warn('lookup failed for', u.name, e.message); return hit && !hit.miss ? hit : null; }
  const stamp = { name: u.name, addr, at: new Date().toISOString() };
  locs[k] = r ? { ...r, ...stamp } : { miss: true, ...stamp };
  return r;
}

(async () => {
  const units = B.planningRowsToUnits(rows);
  if (!units) throw new Error('no BURN UNIT NAME header in tab ' + tab);
  if (!units.length) throw new Error('tab ' + tab + ' has no unit rows; keeping the last unit file');
  const out = [], unlocated = [];
  for (const r of units) {
    const u = { name: r.name, lat: r.lat, lon: r.lon, acres: r.acres, habitat: r.habitat, rx: r.rx, info: r.info || {} };
    if (u.lat == null) {
      const l = await locate(r);
      if (l) { u.lat = l.lat; u.lon = l.lon; u.info.locSource = l.source; }
      else { unlocated.push(r.name); continue; }
    }
    if (r.addr) u.info.address = r.addr;
    out.push(u);
  }
  fs.writeFileSync(LOC, JSON.stringify(locs, null, 1) + '\n');
  const body = { event: eventId, tab, units: out, unlocated };
  const hash = crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 12);
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
  if (prev?.hash === hash) { console.log('no change', hash); return; }
  fs.writeFileSync(OUT, JSON.stringify({ ...body, hash, changedAt: new Date().toISOString() }, null, 1) + '\n');
  console.log(`updated ${hash}: ${out.length} units, ${unlocated.length} unlocated`);
})().catch(e => { console.error(e); process.exit(1); });
