#!/usr/bin/env node
// Burn Week shared data copy. Runs on GitHub's servers after the unit sync
// (burnweek-sync.yml). Writes into OUTDIR, which the workflow force-pushes as
// the single-commit `wxcache` branch (no history build-up), served to phones
// from raw.githubusercontent.com:
//   wx/<lat>_<lon>.json  Open-Meteo forecast per unit, the exact request the app
//                        makes (wxUrl from burnwindow.html); refreshed when
//                        older than WX_EVERY
//   raws.json            latest obs from each unit's 4 nearest RAWS and 8
//                        nearest airports, via weather.gov (free, no key; the
//                        app's own fetchWeatherGovObs). Synoptic was dropped:
//                        the event's free account has no data access.
//   aqi.json             AirNow AQI per unit (AIRNOW_KEY secret)
// Phones use a copy only while it is fresh enough for that unit; otherwise
// they fetch live as before. Tokens never reach the phones or the repo.
// Usage: node precache.js UNITS.json OUTDIR
const fs = require('fs'), path = require('path');
const { load } = require('../../tests/load.js');
const B = load(['wxUrl', 'haversineKm', 'STATION_DB', 'ASOS_WX_DB', 'findNearestStations', 'findNearestAsosWxGov', 'fetchWeatherGovObs']);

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
  if (age(readJ('raws.json')) < RAWS_EVERY) return console.log('raws: fresh');
  // Each station is fetched once, then shared by every unit near it
  const perUnit = Object.fromEntries(units.map(u => [ll(u),
    B.findNearestStations(u.lat, u.lon, 12).filter(s => s.type === 1).slice(0, 4).concat(B.findNearestAsosWxGov(u.lat, u.lon, 8))]));
  const uniq = {}; Object.values(perUnit).flat().forEach(s => { uniq[s.stid] = s; });
  const got = {};
  const list = Object.values(uniq);
  for (let i = 0; i < list.length; i += 6) {           // a few at a time, politely
    (await B.fetchWeatherGovObs(list.slice(i, i + 6))).forEach(st => { got[st.STID] = st; });
    await sleep(500);
  }
  const out = {};
  for (const u of units) out[ll(u)] = perUnit[ll(u)].map(s => got[s.stid])
    .filter(Boolean).map(st => ({ ...st, DISTANCE: B.haversineKm(u.lat, u.lon, st.LATITUDE, st.LONGITUDE) }));
  const nRaws = Object.values(got).filter(s => s._raws).length;
  writeJ('raws.json', { fetchedAt: now(), source: 'weather.gov', units: out });
  console.log('raws:', Object.keys(got).length, 'of', list.length, 'stations reporting (' + nRaws + ' RAWS)');
}

// Same order as the app's fetchUnitAQI: live observation, then AirNow's forecast
async function aqi() {
  const key = process.env.AIRNOW_KEY;
  if (!key) return console.log('aqi: no AIRNOW_KEY, skipped');
  if (age(readJ('aqi.json')) < AQI_EVERY) return console.log('aqi: fresh');
  const pick = rows => rows.find(r => (r.parameterName ?? r.ParameterName) === 'PM2.5') || rows.find(r => /ozone/i.test(r.parameterName ?? r.ParameterName ?? '')) || rows[0];
  // Category-only forecast rows (AQI -1 or no number): estimate from the
  // category, as the app does; rows with neither are skipped.
  const num = r => { const v = r.nowcastAQI ?? r.aqi ?? r.AQI, c = r.categoryNumber ?? r.Category?.Number;
    return v >= 0 ? v : (c ? (c - 1) * 50 + 1 : null); };
  const shape = (r, source) => num(r) == null ? null : ({ aqi: num(r), param: (r.parameterName ?? r.ParameterName) === 'OZONE' ? 'Ozone' : (r.parameterName ?? r.ParameterName),
    area: (r.reportingAreaName ?? r.reportingArea ?? r.ReportingArea ?? '') + ((r.stateCode ?? r.StateCode) ? ', ' + (r.stateCode ?? r.StateCode) : ''), source });
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Detroit' });
  // A unit whose request fails keeps its last reading if under 2 h old
  const prev = readJ('aqi.json'), out = {};
  for (const u of units) {
    if (typeof u.lat !== 'number' || typeof u.lon !== 'number') continue;
    if (prev?.units?.[ll(u)] && age(prev) < 2 * 36e5) out[ll(u)] = prev.units[ll(u)];
    const q = `?format=application/json&latitude=${u.lat.toFixed(4)}&longitude=${u.lon.toFixed(4)}&API_KEY=${encodeURIComponent(key)}`;
    try {
      let rows = await (await fetch('https://www.airnowapi.org/aq/observation/current/ziplatlong/' + q)).json();
      let a = Array.isArray(rows) && rows.length ? shape(pick(rows), 'AIR QUALITY (obs)') : null;
      if (!a) {
        rows = await (await fetch('https://www.airnowapi.org/aq/forecast/current/' + q + '&date=' + date)).json();
        if (Array.isArray(rows) && rows.length) a = shape(pick(rows), 'AIR QUALITY (fcst)');
      }
      if (a) out[ll(u)] = a;
    } catch (e) { console.warn('aqi failed', u.name, e.message); }
    await sleep(300);
  }
  writeJ('aqi.json', { fetchedAt: now(), units: out });
  console.log('aqi:', Object.keys(out).length, 'of', units.length, 'units');
}

// sync.json: when this job last checked the sheet, so the page can say
// "checked 12 min ago" even when no unit changed (units file not rewritten)
(async () => { await wx(); await raws(); await aqi(); writeJ('sync.json', { checkedAt: now() }); })().catch(e => { console.error(e); process.exit(1); });
