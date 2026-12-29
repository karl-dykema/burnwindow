#!/usr/bin/env node
// BurnWindow calculation tests. Run from the repo root:  node tests/run.js
//
// The functions under test are pulled straight out of burnwindow.html (see
// load.js), so these test the shipped code, not a copy. Reference values
// come from the Canadian Forest Service's cffdrs R package — regenerate with
// `Rscript tests/ref/make_ref.R`.
//
// Exit code is non-zero if any check FAILs. KNOWN lines are documented gaps
// that are not fixed yet; they print but do not fail the run.
const fs = require('fs');
const path = require('path');
const { load } = require('./load.js');

let failed = 0, passed = 0;
function check(name, ok, detail){
  if(ok){ passed++; console.log('  PASS  ' + name); }
  else  { failed++; console.log('  FAIL  ' + name + (detail ? '\n        ' + detail : '')); }
}
function known(name, detail){ console.log('  KNOWN ' + name + (detail ? ' — ' + detail : '')); }
function csv(file){
  const rows = fs.readFileSync(path.join(__dirname, 'ref', file), 'utf8').trim().split('\n');
  const hdr = rows.shift().replace(/"/g, '').split(',');
  return rows.map(r => Object.fromEntries(r.replace(/"/g, '').split(',').map((v, i) => [hdr[i], v === 'NA' ? null : (isNaN(+v) ? v : +v)])));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nFWI System vs cffdrs (48-day test_fwi sequence)');
{
  const B = load(['stepFFMC', 'stepDMC', 'stepDC', 'computeFWI']);
  const ref = csv('fwi_cffdrs.csv');
  const TOL = 0.6; // app rounds FFMC/DMC/DC to 0.1 each day
  let st = { ffmc: 85, dmc: 6, dc: 15 };
  const worst = {};
  for(const r of ref){
    const c = B.computeFWI(r.TEMP, r.RH, r.WS, r.PREC, st, r.MON);
    st = { ffmc: c.ffmc, dmc: c.dmc, dc: c.dc };
    for(const f of ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi']){
      const d = Math.abs(c[f] - r[f.toUpperCase()]);
      if(!(worst[f] >= d)) worst[f] = d;
    }
  }
  for(const f of ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi'])
    check(`${f.toUpperCase()} within ${TOL} of cffdrs on every day`, worst[f] <= TOL, `max error ${worst[f].toFixed(2)}`);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nOpen-Meteo unit guard');
{
  const B = load(['WX_UNIT_CONV', 'WX_FIELD_KIND', 'normalizeWxUnits']);
  // What the API really returns with imperial params (checked live 2026-12-18)
  const d = B.normalizeWxUnits({
    hourly_units: { boundary_layer_height: 'ft', snow_depth: 'ft', temperature_2m: '°F', wind_speed_10m: 'mp/h', precipitation: 'inch' },
    hourly: { boundary_layer_height: [3280.84], snow_depth: [1], temperature_2m: [50], wind_speed_10m: [10], precipitation: [0.5] },
    daily_units: { snowfall_sum: 'inch', precipitation_sum: 'inch' },
    daily: { snowfall_sum: [1], precipitation_sum: [1] },
  });
  check('boundary layer height ft → m', Math.abs(d.hourly.boundary_layer_height[0] - 1000) < 0.01, d.hourly.boundary_layer_height[0]);
  check('snow depth ft → m', Math.abs(d.hourly.snow_depth[0] - 0.3048) < 1e-6, d.hourly.snow_depth[0]);
  check('snowfall inch → cm', Math.abs(d.daily.snowfall_sum[0] - 2.54) < 1e-6, d.daily.snowfall_sum[0]);
  check('°F / mph / inch rain pass through unchanged',
    d.hourly.temperature_2m[0] === 50 && d.hourly.wind_speed_10m[0] === 10 && d.daily.precipitation_sum[0] === 1);
  const again = B.normalizeWxUnits(d);
  check('normalising twice is a no-op (cached data)', again.hourly.boundary_layer_height[0] === d.hourly.boundary_layer_height[0]);
  let threw = false;
  try{ B.normalizeWxUnits({ hourly_units: { temperature_2m: 'K' }, hourly: { temperature_2m: [280] } }); }catch(e){ threw = true; }
  check('unknown unit throws instead of passing a wrong number through', threw);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nUnit-local "today" and "now"');
{
  const B = load(['browserLocalDate', 'wxLocalNow', 'wxNowIdx', 'todayHourlyIndices']);
  const times = [];
  for(const d of ['2026-12-18', '2026-12-19']) for(let h = 0; h < 24; h++) times.push(`${d}T${String(h).padStart(2, '0')}:00`);
  const cases = [
    ['7:30 PM Eastern (00:30 UTC next day)', '2026-12-19T00:30:00Z', -18000, '2026-12-18', 19],
    ['11 PM Eastern', '2026-12-19T04:00:00Z', -18000, '2026-12-18', 23],
    ['4:30 PM Pacific', '2026-12-19T00:30:00Z', -28800, '2026-12-18', 16],
    ['00:30 Eastern (new day)', '2026-12-19T05:30:00Z', -18000, '2026-12-19', 0],
  ];
  for(const [lbl, iso, off, date, hour] of cases){
    B.__ctx.__now = Date.parse(iso);
    const wx = { utc_offset_seconds: off, hourly: { time: times } };
    const n = B.wxLocalNow(wx);
    const bar = B.todayHourlyIndices(times, wx);
    check(`${lbl}: today=${date}, hour=${hour}, hourly bar uses ${date}`,
      n.date === date && n.hour === hour && times[bar[0].i].startsWith(date) && times[B.wxNowIdx(wx)] === `${date}T${String(hour).padStart(2, '0')}:00`,
      `got ${n.date} ${n.hour}h, bar ${times[bar[0].i]}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nKBDI');
{
  const B = load(['stepKBDI', 'KBDI_START', 'computeKBDIFromForecast', 'browserLocalDate']);
  check('1.0" of rain on a cold day lowers KBDI 300 by 80 (net of first 0.20")',
    Math.round(B.stepKBDI(300, 40, 1.0, 0).Q) === 220, Math.round(B.stepKBDI(300, 40, 1.0, 0).Q));
  const a = B.stepKBDI(300, 40, 0.15, 0), b = B.stepKBDI(a.Q, 40, 0.15, a.spellIn);
  check('two 0.15" days in a row count as one 0.30" spell (net 0.10")', Math.round(b.Q) === 290, Math.round(b.Q));
  check('rain-free hot day only increases KBDI', B.stepKBDI(300, 90, 0, 0).Q > 300);
  const daily = { time: ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04'],
    temperature_2m_max: [90, 90, 90, 90], precipitation_sum: [0, 2.0, 0, 0] };
  const k3 = B.computeKBDIFromForecast(0, 0, daily, '2026-06-03');
  const k4 = B.computeKBDIFromForecast(0, 0, daily, '2026-06-04');
  // Rain is applied first, then that day's drying: 800×(0.968e^(0.0486·90)−8.3)/(1+10.88e^(−0.0441·34))/1000 ≈ 16
  check('a 2" rain day resets KBDI to 0 before that day\'s drying (≈16 at 90°F)', k3 >= 15 && k3 <= 17, k3);
  check('KBDI for a date only uses days before it (one more hot day → higher)', k4 > k3, `${k3} → ${k4}`);
  check('same input → same answer (stateless)', B.computeKBDIFromForecast(0, 0, daily, '2026-06-04') === k4);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nFWI chain + noon inputs');
{
  const B = load(['stepFFMC', 'stepDMC', 'stepDC', 'computeEMC', 'computeFWI', 'FWI_OBS_HOUR', 'fwiDailyInputs',
    'FM_LAG10', 'FM_LAG100', 'fwiChainThrough', 'wxLocalNow', 'browserLocalDate', 'wxNowIdx',
    'NFDRS_100_FACTOR', 'nfdrsBoundary', 'nfdrsDayInputs', 'fuelLevelTRH',
    'snowCoveredOn', 'estSnowPackIn', 'SNOW_COVER_IN', 'SNOW_MELT_IN_PER_F', 'FM_SOAKED',
    'fahrenheitToCelsius', 'mphToKmh', 'getNoonValues']);
  // 5 days of hourly data: temp = 50 + hour, RH 40, wind 10 mph, 0.1" rain at 18:00 on day 2
  const H = { time: [], temperature_2m: [], relative_humidity_2m: [], wind_speed_10m: [], precipitation: [] };
  const days = ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05'];
  for(const d of days) for(let h = 0; h < 24; h++){
    H.time.push(`${d}T${String(h).padStart(2, '0')}:00`);
    H.temperature_2m.push(50 + h); H.relative_humidity_2m.push(40); H.wind_speed_10m.push(10);
    H.precipitation.push(d === '2026-05-02' && h === 18 ? 0.1 : 0);
  }
  const wx = { hourly: H, utc_offset_seconds: -14400 };
  const o3 = B.fwiDailyInputs(wx, '2026-05-03');
  check('FWI observation uses 13:00 local', o3.tF === 63, o3.tF);
  check('rain is the 24 h total ending at 13:00 (rain at 18:00 the day before counts)', Math.abs(o3.precipMm - 2.54) < 1e-9, o3.precipMm);
  check('rain at 18:00 does not count toward that same day', B.fwiDailyInputs(wx, '2026-05-02').precipMm === 0);
  // Manual walk must equal fwiChainThrough
  let ffmc = 85, dmc = 6, dc = 15;
  for(const d of days.slice(0, 3)){
    const o = B.fwiDailyInputs(wx, d);
    ffmc = B.stepFFMC(ffmc, o.tC, o.rh, o.windKmh, o.precipMm);
    dmc = B.stepDMC(dmc, o.tC, o.rh, o.precipMm, 5);
    dc = B.stepDC(dc, o.tC, o.precipMm, 5);
  }
  const ch = B.fwiChainThrough(wx, '2026-05-04');
  check('chain through May 4 = exactly May 1–3 walked once each',
    ch.days === 3 && Math.abs(ch.ffmc - ffmc) < 0.051 && Math.abs(ch.dmc - dmc) < 0.051 && Math.abs(ch.dc - dc) < 0.051,
    JSON.stringify(ch));
  check('chain is stateless (same answer twice)', JSON.stringify(B.fwiChainThrough(wx, '2026-05-04')) === JSON.stringify(ch));
  B.__ctx.__now = Date.parse('2026-05-04T23:30:00Z'); // 7:30 PM EDT May 4 — UTC is already May 5
  const n = B.getNoonValues(wx);
  check('getNoonValues after 7 PM still reads today (May 4 13:00)', n.tF === 63 && n.precipMm === 0, JSON.stringify(n));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nVentilation Index (2026 Lower Michigan Fire Weather AOP, Appendix C)');
{
  const B = load(['computeVI']);
  const ft = f => f / 3.28084; // computeVI takes mixing height in metres
  check('AOP example: 14,000 ft × 15 mph → VI 2100', B.computeVI(ft(14000), 15).vi === 2100, B.computeVI(ft(14000), 15).vi);
  check('AOP example: 5,000 ft × 10 mph → VI 500', B.computeVI(ft(5000), 10).vi === 500, B.computeVI(ft(5000), 10).vi);
  const cat = (v) => B.computeVI(ft(v * 100), 1).label;
  check('categories: 129 Poor · 130 Fair · 299 Fair · 300 Good · 599 Good · 600 Excellent',
    cat(129) === 'Poor' && cat(130) === 'Fair' && cat(299) === 'Fair' && cat(300) === 'Good' && cat(599) === 'Good' && cat(600) === 'Excellent',
    [129, 130, 299, 300, 599, 600].map(cat).join(','));
  // NWS Grand Rapids FWF: mixing 2900-3400 ft, transport 10-15 mph → "330-580 (good)"
  const lo = B.computeVI(ft(2900), 10).vi, hi = B.computeVI(ft(3400), 15).vi;
  check('matches an NWS Grand Rapids forecast line (2900–3400 ft, 10–15 mph → good)',
    B.computeVI(ft(3150), 12.5).label === 'Good' && lo >= 280 && hi <= 520, `${lo}–${hi}`);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nWind direction grades (Preferred / Mitigated / Excluded) + sliding scale');
{
  const B = load(['DIRS', 'degToDir', 'WIND_NONE', 'windGrade', 'WIND_RIM_DEG', 'WIND_LIGHT_MPH', 'windGradeDeg',
    'smoothedDirAt', 'windDirCellText', 'windDirStatus', 'windDirThresh', 'windGradesToRx', 'evalHour']);
  // Upriver - North Forest, from the planning sheet: N P, NE P, E P, SE M, S E, SW M, W M, NW P
  const w = B.windGradesToRx({ N:'P', NE:'P', E:'P', SE:'M', S:'E', SW:'M', W:'M', NW:'P' });
  check('P/M/E grades → dirs (P+M) and dirsM (M)',
    w.dirs.join() === 'N,NE,E,SE,SW,W,NW' && w.dirsM.join() === 'SE,SW,W', JSON.stringify(w));
  check('no grades at all → null (inherit default)', B.windGradesToRx({ N:'', NE:'' }) === null);
  check('every direction excluded → nothing acceptable (not "any")',
    B.windGrade('S', B.windGradesToRx({ N:'E',NE:'E',E:'E',SE:'E',S:'E',SW:'E',W:'E',NW:'E' })) === 'E');
  const rx = { rhMin: 25, rhMax: 55, windMin: 5, windMax: 15, tempMin: 32, precipMax: 10, ...w };
  const ok = (deg, mph = 10) => B.evalHour(40, mph, null, deg, 60, 0, rx, null);
  check('preferred direction (N, 0°) → in', ok(0) === 'in', ok(0));
  check('mitigated direction (SW, 225°) → marginal', ok(225) === 'marginal', ok(225));
  check('excluded direction, dead centre (S, 180°) → out', ok(180) === 'out', ok(180));
  check(`excluded but within ${10}° of an acceptable sector (S at 200°) → marginal, not out`, ok(200) === 'marginal', ok(200));
  check('excluded direction in light wind (S at 180°, 3 mph) → marginal',
    B.windGradeDeg(180, 3, rx) === 'M', B.windGradeDeg(180, 3, rx));
  check('Dir cell status: excluded → bad, mitigated → warn, preferred → good',
    B.windDirStatus(180, 10, rx) === 'bad' && B.windDirStatus(225, 10, rx) === 'warn' && B.windDirStatus(0, 10, rx) === 'good');
  check('Dir cell label: preferred / mitigated / near edge / light wind / excluded',
    B.windDirCellText(0, 10, rx) === 'preferred' && B.windDirCellText(225, 10, rx) === 'mitigated' &&
    B.windDirCellText(200, 10, rx) === 'near edge' && B.windDirCellText(180, 3, rx) === 'light wind' &&
    B.windDirCellText(180, 10, rx) === 'excluded', [0, 225, 200, 180].map(d => B.windDirCellText(d, 10, rx)).join(','));
  check('threshold text lists preferred and mitigated', B.windDirThresh(rx) === 'N NE E NW ✓ · SE SW W M', B.windDirThresh(rx));
  check('old saved units without dirsM behave as before (listed → in, not listed → out)',
    B.evalHour(40, 10, null, 270, 60, 0, { ...rx, dirs: ['W'], dirsM: undefined }, null) === 'in' &&
    B.evalHour(40, 10, null, 90, 60, 0, { ...rx, dirs: ['W'], dirsM: undefined }, null) === 'out');
  // 3-hour smoothing: one jittery hour inside a steady SW flow
  const WD = [225, 225, 160, 225, 225], W = [10, 10, 4, 10, 10];
  const sm = B.smoothedDirAt(WD, W, 2);
  check('3-hour averaged direction smooths a one-hour blip (160° among 225° → ~215°)', sm > 205 && sm < 225, sm.toFixed(1));
  const across = B.smoothedDirAt([350, 10, 350], [10, 10, 10], 1);
  check('averaging works across north (350°/10°/350° → ~357°, not 237°)', across > 350 || across < 5, across.toFixed(1));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nPlanning-sheet converter (Burn Week workbook layout)');
{
  const B = load(['DIRS', 'WIND_NONE', 'windGradesToRx', 'parseCsvText', 'parseLatLon', 'planningRowsToUnits']);
  // Exported exactly as Sheets/Excel write the "Burn Unit Descriptions (NEW)" tab
  const csv = [
    'Burn Plan Submittied? (Y/N),PARTNER,BURN UNIT NAME,ACRES,ACRES BURNED,Complexity Rating,Crew Size,Equipment Needed,FUELS,TERRAIN,BURN BREAK TYPES,"WIND DIRECTION - Preferred (P), Mitigated (M), Excluded (E)",,,,,,,,ADDRESS,COORDINATES,COUNTY,TOWNSHIP ',
    ',,,,,,,,,,,N,NE,E,SE,S,SW,W,NW,,,,',
    'N,OCPR,Robinson Forest - East Units,26.5,,,8-12,"Hand tools, water backpacks, 2 ATV/UTV",Oak / Maple Leaf Litter,Flat,Roads + foot trails,,,,,,,,,,,,',
    'N,LCWM,Upriver - North Forest,17,,Moderate,8 - 12,"Hand tools, water backpacks, 2 ATV/UTV or engine",Oak leaf litter,Mostly flat,"wetland edge, mowed trails",P,P,P,M,E,M,M,P,"13113 N Walnut Ave, Bitely, MI","43.7998, -85.7683",Newaygo ,Home',
    'N,MNA,Dolan - Prairie/Savana Restoration,17,,Low,8-12,"Hand tools, water packs, 2 ATV/UTV","Primarily mxed grasses,\nsome leaf litter",Gently rolling in parts,Mowed and leaf blown,M,E,E,E,E,P,P,P,"10350 Baker Ave SE, Alto, MI 49302",,Kent,Bowne',
  ].join('\r\n');
  const rows = B.parseCsvText(csv);
  check('CSV parser keeps quoted commas and a line break inside a cell', rows.length === 5 && rows[4][8] === 'Primarily mxed grasses,\nsome leaf litter', rows.length);
  const u = B.planningRowsToUnits(rows);
  check('three units found under the two-row header', u && u.length === 3, u && u.length);
  const up = u[1];
  check('Upriver: "43.7998, -85.7683" split into lat/lon', up.lat === 43.7998 && up.lon === -85.7683 && up.status === 'ok', JSON.stringify([up.lat, up.lon, up.status]));
  check('Upriver: wind grades carried into the prescription',
    up.rx.dirs.join() === 'N,NE,E,SE,SW,W,NW' && up.rx.dirsM.join() === 'SE,SW,W', JSON.stringify(up.rx));
  check('Upriver: planning fields kept (partner, complexity, crew, fuels, terrain, county)',
    up.info.partner === 'LCWM' && up.info.complexity === 'Moderate' && up.info.crew === '8 - 12' && up.habitat === 'Oak leaf litter' && up.info.terrain === 'Mostly flat' && up.info.county === 'Newaygo', JSON.stringify(up.info));
  check('Robinson Forest: no coordinates or address → flagged "no location", no wind rule (inherits default)',
    u[0].status === 'err' && u[0].rx === null && u[0].acres === 26.5, JSON.stringify([u[0].status, u[0].rx]));
  check('Dolan: address only → queued for geocoding', u[2].status === 'warn' && u[2].addr.startsWith('10350 Baker'), u[2].status);
  // The live workbook: blank row between the header and the N…NW labels
  const real = B.planningRowsToUnits(B.parseCsvText([
    ',,BURN UNIT NAME,ACRES,WIND DIRECTION,,,,,,,,COORDINATES',
    ',,,,,,,,,,,,',
    ',,,,N,NE,E,SE,S,SW,W,NW,',
    ',,,,,,,,,,,,',
    'N,LCWM,McDuffee Creek - North Forest,10,M,M,M,P,P,P,P,P,"43.7616, -85.7597"',
  ].join('\n')));
  check('real workbook layout (blank row before the N…NW labels) still reads wind grades',
    real && real.length === 1 && real[0].rx?.dirsM?.join() === 'N,NE,E', JSON.stringify(real && real[0].rx));
  check('a normal BurnWindow CSV is not mistaken for the planning layout',
    B.planningRowsToUnits(B.parseCsvText('name,lat,lon\nA,43,-85')) === null);
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nDead fuel moisture: rain, fog/dew, sun and clouds');
{
  const B = load(['computeEMC', 'computeFuelMoisture', 'fuelLevelTRH', 'FM_SOAKED', 'FM_DEW_RH', 'fmHourly',
    'fuelMoistureAt', 'NFDRS_100_FACTOR', 'nfdrsBoundary', 'nfdrsDayInputs', 'FM_LAG10', 'FM_LAG100',
    'stepFFMC', 'stepDMC', 'stepDC', 'FWI_OBS_HOUR', 'fwiDailyInputs', 'fwiChainThrough',
    'snowCoveredOn', 'estSnowPackIn', 'SNOW_COVER_IN', 'SNOW_MELT_IN_PER_F']);
  const mk = (n, f) => { const H = { time: [], temperature_2m: [], relative_humidity_2m: [], precipitation: [], cloud_cover: [], is_day: [], wind_speed_10m: [] };
    for(let i = 0; i < n; i++){ const d = '2026-04-' + String(1 + Math.floor(i / 24)).padStart(2, '0'), h = i % 24;
      H.time.push(d + 'T' + String(h).padStart(2, '0') + ':00'); const v = f(i, h);
      H.temperature_2m.push(v.T); H.relative_humidity_2m.push(v.RH); H.precipitation.push(v.P || 0);
      H.cloud_cover.push(v.C ?? 100); H.is_day.push(h >= 7 && h <= 19 ? 1 : 0); H.wind_speed_10m.push(5); }
    return { hourly: H }; };
  check('NFDRS 100-hr factor = 1 − 0.87·e^−0.24', Math.abs(B.NFDRS_100_FACTOR - 0.3157) < 0.001);
  check('boundary with no rain = day EMC', B.nfdrsBoundary(12, 0) === 12);
  check('boundary after 8 h rain is wetter', B.nfdrsBoundary(12, 8) > 20);
  check('sun: clear sky heats fuel +25°F, RH ×0.75', JSON.stringify(B.fuelLevelTRH(60, 40, 0, 1)) === JSON.stringify({ T: 85, RH: 30 }));
  check('night: no sun correction', B.fuelLevelTRH(60, 40, 0, 0).T === 60);
  const dry = mk(24, () => ({ T: 60, RH: 40, C: 100 }));
  const raining = mk(24, (i) => ({ T: 60, RH: 40, C: 100, P: i >= 20 ? 0.05 : 0 }));
  const foggy = mk(24, (i) => ({ T: 40, RH: i >= 18 ? 99 : 60, C: 100 }));
  check('rain falling now soaks the 1-hr (≥ 30%)', B.fmHourly(raining, 23, 1, 12, true) >= 30, B.fmHourly(raining, 23, 1, 12, true));
  check('fog/dew (RH ≥ 97%) soaks the 1-hr', B.fmHourly(foggy, 23, 1, 12, true) >= 30);
  check('dry day 1-hr near EMC', Math.abs(B.fmHourly(dry, 23, 1, 12, true) - B.computeEMC(40, 60)) < 0.6);
  const sunny = mk(24, () => ({ T: 60, RH: 40, C: 0 }));
  check('full sun dries the 1-hr below the air EMC at midday', B.fmHourly(sunny, 13, 1, 12, true) < B.computeEMC(40, 60) - 1);
  // 100-hr: a wet week then a dry week, through the chain
  const wk = mk(24 * 14, (i, h) => ({ T: 55, RH: i < 24 * 7 ? 90 : 35, C: 100, P: i < 24 * 7 && h < 8 ? 0.05 : 0 }));
  const c7 = B.fwiChainThrough(wk, '2026-04-08'), c14 = B.fwiChainThrough(wk, '2026-04-15');
  check('a rainy week wets the 100-hr (> 25%)', c7.fm100_chain > 25, c7.fm100_chain);
  check('a dry week after brings it down', c14.fm100_chain < c7.fm100_chain - 5, c7.fm100_chain + ' → ' + c14.fm100_chain);
  // Same dry week, but with 2" of snow on the ground the whole time
  const days = [...Array(14)].map((_, d) => '2026-04-' + String(1 + d).padStart(2, '0'));
  const snowy = { ...wk, daily: { time: days, snowfall_sum: days.map((_, d) => d === 6 ? 2 / 0.3937 : 0),
    temperature_2m_max: days.map(() => 30), temperature_2m_min: days.map(() => 20) } };
  const s14 = B.fwiChainThrough(snowy, '2026-04-15');
  check('snow cover stops the 100-hr drying (stays ≥ the wet-week value)', s14.fm100_chain >= c7.fm100_chain, c7.fm100_chain + ' → ' + s14.fm100_chain);
}

console.log('\nSnow on the ground (snowfall pack minus degree-day melt)');
{
  const bw = load(['estSnowPackIn','SNOW_MELT_IN_PER_F','SNOW_COVER_IN']);
  const cm=inch=>inch/0.3937;
  const wx={daily:{time:['2026-12-15','2026-12-16','2026-12-17','2026-12-18'],
    snowfall_sum:[0,0,cm(2),0], temperature_2m_max:[40,30,30,31], temperature_2m_min:[20,20,22,20]}};
  check('2" yesterday, below freezing since → 2" today', bw.estSnowPackIn(wx,'2026-12-18')===2);
  const warm={daily:{...wx.daily, temperature_2m_max:[40,30,30,31], temperature_2m_min:[20,20,22,20]}};
  warm.daily.snowfall_sum=[0,cm(2),0,0]; warm.daily.temperature_2m_max=[40,30,50,31]; warm.daily.temperature_2m_min=[20,20,40,20];
  check('a 45°F-mean day melts it (2" − 13×0.5)', bw.estSnowPackIn(warm,'2026-12-18')===0);
  check('no daily snowfall data → 0', bw.estSnowPackIn({daily:{time:['2026-12-18']}},'2026-12-18')===0);
  check('cover threshold is half an inch', bw.SNOW_COVER_IN===0.5);
}

console.log('\nBurn Week sheet sync (sheet units merged with device extras)');
{
  const B = load(['mergeSheetUnits', 'LOCAL_UNIT_FIELDS']);
  const sheet = [
    { name: 'Upriver - North Forest', lat: 43.7998, lon: -85.7683, acres: 17, habitat: 'Oak leaf litter',
      rx: { dirs: ['N', 'SW'], dirsM: ['SW'] }, info: { partner: 'LCWM' } },
    { name: 'New Unit', lat: 43, lon: -85, acres: 5, rx: null, info: { partner: 'MNA' } },
  ];
  const local = [
    { name: 'upriver - north forest', lat: 1, lon: 1, lastBurn: '2027-05-03', fuelType: 'O-1b',
      rx: { rhMin: 30, dirs: ['E'] } },
    { name: 'Removed From Sheet', lat: 2, lon: 2 },
  ];
  const m = B.mergeSheetUnits(sheet, local);
  check('the sheet decides which units exist (removed unit dropped, new unit added)',
    m.length === 2 && m[1].name === 'New Unit', m.map(u => u.name).join(' | '));
  check('sheet wins on location and wind grades', m[0].lat === 43.7998 && m[0].rx.dirs.join() === 'N,SW' && m[0].rx.dirsM.join() === 'SW', JSON.stringify(m[0].rx));
  check('device keeps its burn log date, fuel type and Rx numbers', m[0].lastBurn === '2027-05-03' && m[0].fuelType === 'O-1b' && m[0].rx.rhMin === 30);
  check('no sheet data → no units (never the demo units)', B.mergeSheetUnits(undefined, local).length === 0);
  // A unit that drops out of one sheet copy keeps its device extras for when it returns
  B.__ctx.EVENT_ID = 'test';
  const gone = B.mergeSheetUnits([sheet[1]], m);
  const back = B.mergeSheetUnits(sheet, gone);
  check('unit missing from one sheet copy gets its burn date, fuel and Rx back when it returns',
    gone.length === 1 && back[0].lastBurn === '2027-05-03' && back[0].fuelType === 'O-1b' && back[0].rx.rhMin === 30, JSON.stringify(back[0]));
}

// ─────────────────────────────────────────────────────────────────────────
console.log('\nFBP fire behaviour vs cffdrs (flat ground; FMC 85, curing 80, PC 50)');
{
  const B = load(['FBP_FUELS', 'computeSFC', 'computeFBP', 'rosClass', 'hfiClass']);
  const isiOf = (ffmc, ws) => { const m = 147.2 * (101 - ffmc) / (59.5 + ffmc); return 0.208 * Math.exp(0.05039 * ws) * 91.9 * Math.exp(-0.1386 * m) * (1 + Math.pow(m, 5.31) / 49300000); };
  const ref = csv('fbp_cffdrs.csv').filter(r => r.GS === 0 && r.ROS != null && r.ROS > 0.5);
  const byFuel = {};
  for(const r of ref){
    const ft = r.FuelType.replace(/^([A-Z])/, '$1-');
    const c = B.computeFBP({ ffmc: r.FFMC, bui: r.BUI, isi: isiOf(r.FFMC, r.WS) }, ft, { curing: 80, pc: 50, fmc: 85, slope: 0 });
    const e = byFuel[ft] ??= { ros: [], hfi: [] };
    e.ros.push(c.ros / r.ROS); if(r.HFI > 50) e.hfi.push(c.hfi / r.HFI);
  }
  // Fuel types whose formulas are known to differ from cffdrs (FBP fixes not done yet)
  const KNOWN_FBP = { 'O-1a': 'grass curing factor', 'O-1b': 'grass curing factor', 'M-2': 'green-leaf 0.2 applied to wrong term',
    'M-3': 'no percent-dead-fir input', 'M-4': 'no percent-dead-fir input', 'S-1': 'SFC uses FFMC instead of BUI',
    'S-2': 'SFC uses FFMC instead of BUI', 'S-3': 'SFC uses FFMC instead of BUI', 'C-6': 'C-6 crown model not implemented',
    'M-1': 'HFI differs — not yet investigated' };
  for(const [ft, e] of Object.entries(byFuel)){
    const all = e.ros.concat(e.hfi);
    const lo = Math.min(...all), hi = Math.max(...all);
    const ok = lo > 0.85 && hi < 1.15;
    const rng = `ROS/HFI ratio to cffdrs ${lo.toFixed(2)}–${hi.toFixed(2)}`;
    if(KNOWN_FBP[ft] && !ok) known(`${ft}: ${KNOWN_FBP[ft]}`, rng);
    else check(`${ft} within 15% of cffdrs`, ok, rng);
  }
  known('slope adjustment (all fuels)', 'uses an ISI-combination shortcut, not the FBP slope-equivalent wind method; 0.2×–7× of cffdrs');
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
