#!/usr/bin/env node
// Burn Week shared data copy. Runs on GitHub's servers after the unit sync
// (burnweek-sync.yml). Writes into OUTDIR, which the workflow force-pushes as
// the single-commit `wxcache` branch (no history build-up), served to phones
// from raw.githubusercontent.com:
//   wx/<lat>_<lon>.json  Open-Meteo forecast per unit, the exact request the app
//                        makes (wxUrl from burnwindow.html); refreshed when
//                        older than WX_EVERY
//   raws.json            latest RAWS/ASOS obs for every unit's 12 nearest
//                        stations, one Synoptic request (SYNOPTIC_TOKEN secret)
//   aqi.json             AirNow AQI per unit (AIRNOW_KEY secret)
// Phones use a copy only while it is fresh enough for that unit; otherwise
// they fetch live as before. Tokens never reach the phones or the repo.
// Usage: node precache.js UNITS.json OUTDIR
const fs = require('fs'), path = require('path');
const { load } = require('../../tests/load.js');
const B = load(['wxUrl', 'haversineKm', 'STATION_DB', 'findNearestStations', 'fetchSynopticStid']);

const [unitsFile, OUT] = process.argv.slice(2);
// RAWS report hourly; ~every 20 min keeps one Synoptic request per run well
// inside a free plan's monthly request allowance (~2,200 requests/month).
const WX_EVERY = 25 * 60e3, RAWS_EVERY = 18 * 60e3, AQI_EVERY = 25 * 60e3;
const units = JSON.parse(fs.readFileSync(unitsFile, 'utf8')).units;
fs.mkdirSync(path.join(OUT, 'wx'), { recursive: true });
const readJ = f => { try { return JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')); } catch (e) { return null; } };
const writeJ = (f, d) => fs.writeFileSync(path.join(OUT, f), JSON.stringify(d));
const age = d => d?.fetchedAt ? Date.now() - Date.parse(d.fetchedAt) : Infinity;
const ll = u => u.lat + '_' + u.lon;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => new Date().toISOString();

async function wx() {
  let n = 0;
  const keep = new Set(units.map(u => ll(u) + '.json'));
  for (const f of fs.readdirSync(path.join(OUT, 'wx'))) if (!keep.has(f)) fs.unlinkSync(path.join(OUT, 'wx', f));
  for (const u of units) {
    const f = 'wx/' + ll(u) + '.json';
    if (age(readJ(f)) < WX_EVERY) continue;
    try {
      const r = await fetch(B.wxUrl(u.lat, u.lon));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      writeJ(f, { fetchedAt: now(), d: await r.json() }); n++;
    } catch (e) { console.warn('wx failed', u.name, e.message); }
    await sleep(300);
  }
  console.log('wx: refreshed', n, 'of', units.length);
}

async function raws() {
  const tok = process.env.SYNOPTIC_TOKEN;
  if (!tok) return console.log('raws: no SYNOPTIC_TOKEN, skipped');
  if (age(readJ('raws.json')) < RAWS_EVERY) return console.log('raws: fresh');
  // RAWS only (STATION_DB type 1): a free Synoptic plan refuses the whole
  // request when it includes networks outside the plan (e.g. ASOS), and the
  // app gets airport stations free from weather.gov anyway.
  const near = Object.fromEntries(units.map(u => [ll(u), B.findNearestStations(u.lat, u.lon, 12).filter(s => s.type === 1).map(s => s.stid)]));
  const all = [...new Set(Object.values(near).flat())];
  console.log('raws: asking Synoptic for', all.length, 'RAWS stations');
  if (process.env.SYNOPTIC_DIAG) {
    // Diagnostics without revealing the token: its shape, then how Synoptic
    // answers with and without a browser-style Referer, and a known-bad token
    console.log('diag: token length', tok.length, 'hex-only', /^[0-9a-f]+$/.test(tok), 'whitespace', /\s/.test(tok));
    const base = 'https://api.synopticdata.com/v2/stations/latest?within=1440&units=metric&stid=' + all.join(',') + '&token=';
    for (const [label, t, h] of [['real token', tok.trim(), {}], ['real token + Referer', tok.trim(), { Referer: 'https://karl-dykema.github.io/burnwindow/burnwindow.html', Origin: 'https://karl-dykema.github.io' }], ['fake token', '0'.repeat(31) + 'a', {}]]) {
      try { const r = await fetch(base + encodeURIComponent(t), { headers: h }); const b = (await r.text()).replace(/[0-9a-f]{32}/g, '[token]');
        console.log('diag:', label, '→', r.status, r.headers.get('content-type'), b.slice(0, 220).replace(/\s+/g, ' ')); }
      catch (e) { console.log('diag:', label, 'error', e.message); }
    }
  }
  try {
    const st = await B.fetchSynopticStid(tok, all);
    const byId = Object.fromEntries(st.map(s => [s.STID, s]));
    const out = {};
    for (const [k, ids] of Object.entries(near)) out[k] = ids.map(id => byId[id]).filter(Boolean);
    writeJ('raws.json', { fetchedAt: now(), units: out });
    console.log('raws:', st.length, 'stations for', units.length, 'units');
  } catch (e) { console.warn('raws failed:', e.message); }
}

// Same order as the app's fetchUnitAQI: live observation, then AirNow's forecast
async function aqi() {
  const key = process.env.AIRNOW_KEY;
  if (!key) return console.log('aqi: no AIRNOW_KEY, skipped');
  if (age(readJ('aqi.json')) < AQI_EVERY) return console.log('aqi: fresh');
  const pick = rows => rows.find(r => (r.parameterName ?? r.ParameterName) === 'PM2.5') || rows.find(r => /ozone/i.test(r.parameterName ?? r.ParameterName ?? '')) || rows[0];
  const shape = (r, source) => ({ aqi: r.nowcastAQI ?? r.aqi ?? r.AQI, param: (r.parameterName ?? r.ParameterName) === 'OZONE' ? 'Ozone' : (r.parameterName ?? r.ParameterName),
    area: (r.reportingAreaName ?? r.reportingArea ?? r.ReportingArea ?? '') + ((r.stateCode ?? r.StateCode) ? ', ' + (r.stateCode ?? r.StateCode) : ''), source });
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
  const out = {};
  for (const u of units) {
    const q = `?format=application/json&latitude=${u.lat.toFixed(4)}&longitude=${u.lon.toFixed(4)}&API_KEY=${encodeURIComponent(key)}`;
    try {
      let rows = await (await fetch('https://www.airnowapi.org/aq/observation/current/ziplatlong/' + q)).json();
      if (Array.isArray(rows) && rows.length) out[ll(u)] = shape(pick(rows), 'AIR QUALITY (obs)');
      else {
        rows = await (await fetch('https://www.airnowapi.org/aq/forecast/current/' + q + '&date=' + date)).json();
        if (Array.isArray(rows) && rows.length) out[ll(u)] = shape(pick(rows), 'AIR QUALITY (fcst)');
      }
    } catch (e) { console.warn('aqi failed', u.name, e.message); }
    await sleep(300);
  }
  writeJ('aqi.json', { fetchedAt: now(), units: out });
  console.log('aqi:', Object.keys(out).length, 'of', units.length, 'units');
}

(async () => { await wx(); await raws(); await aqi(); })().catch(e => { console.error(e); process.exit(1); });
