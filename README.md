# 🔥 BurnWindow
**Prescribed Fire Decision Dashboard** · v1.0.22

BurnWindow is an open-source, browser-based go/no-go decision support tool for prescribed fire managers. It integrates real-time weather forecasts, the Canadian Fire Weather Index (FWI) system, CFFDRS Fire Behavior Prediction (FBP), drought indices, air quality, and nearby active fire detection into a single field-ready dashboard — with no server, no login, and no installation required.

> ⚠ **Disclaimer:** BurnWindow is experimental decision-support software. It does not replace a certified burn plan, NWS spot weather forecast, trained burn boss judgment, or compliance with applicable laws and permits. Always follow your written burn plan and maintain adequate holding resources.

---

## Features

- **Multi-unit management** — track multiple burn units with name, coordinates, acreage, and last burn date
- **Per-unit burn prescriptions** — RH, wind speed, temperature, precip probability, gust limits, FWI component maxima
- **Graded wind directions** — each of the 8 directions is Preferred, Mitigated (reads MARGINAL) or Excluded; tap a direction chip to cycle. A sliding scale keeps compass-point granularity from forcing a hard OUT: wind within 10° of an acceptable direction, or under 5 mph, reads MARGINAL, and the hourly bar uses a 3-hour averaged direction
- **Hourly 24-cell burn window** — in / marginal / out status for every hour of the day
- **Canadian FWI System** — FFMC, DMC, DC, ISI, BUI, FWI computed from a 92-day historical weather chain (Van Wagner 1987) using each day's 1 PM (noon standard time) observation and noon-to-noon rainfall; checked against the Canadian Forest Service's `cffdrs` reference package by automated tests (`tests/`)
- **CFFDRS FBP System** — fuel-type-based fire behavior prediction: Rate of Spread displayed in m/min, ft/s, and ch/hr with pace context (Walking pace → Jogging → Running → ⚠ Evacuate); Head Fire Intensity in kW/m and BTU/ft/s with suppression context (Manual attack → Direct attack → Indirect attack → Aerial only → ⚠ Uncontrollable); Crown Fraction Burned; fire type (surface / intermittent / active crown)
- **KBDI** — Keetch-Byram Drought Index stepped daily from forecast precipitation and temperature
- **Dead fuel moisture (NFDRS)** — 1-hr, 10-hr, 100-hr equilibrium moisture content
- **Ventilation Index** — Michigan / NWS Lower Michigan scale (mixing height ft × transport wind mph ÷ 100; Poor < 130, Fair 130–299, Good 300–599, Excellent ≥ 600, per the 2026 Lower Michigan Fire Weather Area Operating Plan). Uses model boundary-layer height and 80 m wind as proxies, so it tends to read low; the NWS fire weather planning forecast is authoritative
- **AQI** — Air quality via AirNow API (requires free key)
- **Nearby active fires** — NIFC incident detection, supplemented by local dispatch-center logs from [WildWeb](https://www.wildwebe.net) (small fires and recent RX burns NIFC omits), with distance and acreage; wildfires and nearby prescribed burns (RX) shown separately; each incident links directly to its location in [Watch Duty](https://app.watchduty.org)
- **Station observations** — current weather from the nearest station, fetched in priority order: (1) Synoptic Data RAWS (free token optional — provides actual fire-weather stations); (2) NWS weather.gov ASOS airport observations (no key required, automatic fallback); (3) Open-Meteo forecast model as last resort. Observations outside the 10 AM–4 PM window revert to model values to maintain FWI accuracy.
- **5-day forecast** — clickable forecast strip updates all FWI and FBP outputs for each forecast day
- **5-day all-units window** — collapsible panel showing simultaneous prescription windows across all units for the full week; day-selector strip with colored status dots and hour counts; click any day to view hourly stacked bars and the intersection row
- **Go/No-Go modal** — structured decision checklist with burn log
- **Event mode** — `burnwindow.html?event=burnweek2027` (short link: `/burnweek/`) shows West Michigan Burn Week 2027: title banner, Legends Ranch home base, map markers ringed by partner org. Units sync automatically from the organisers' planning workbook: a GitHub Actions job (`.github/workflows/burnweek-sync.yml`, every ~10 min) pulls only its burn-unit tab, converts it, fills missing locations (`data/burnweek2027_locations.json`) and publishes `data/burnweek2027_units.json`; the page re-checks every 5 min and keeps a saved copy for offline use. Personal units are untouched. The same job keeps a shared data copy (forecasts ~30 min, RAWS ~10 min via the `SYNOPTIC_TOKEN` secret, AQI ~30 min via `AIRNOW_KEY`) on the `wxcache` branch, so phones on one wifi don't each call the weather services.
- **Smart refresh** — mark a unit "Burning today" and its forecast refreshes every 15 min until midnight (others every 2 h); each card shows a freshness badge (tap to refresh live)
- **CSV import/export** — bulk unit management. Import also reads a planning-sheet layout as-is ("BURN UNIT NAME", "COORDINATES" as `lat, lon`, wind directions graded P/M/E under a two-row header), keeping partner, complexity, crew, fuels, terrain and burn breaks on the card
- **State resource links** — quick access to state forestry, DNR, and fire permitting contacts
- **Field view** — mobile-optimized layout for use on-site
- **Dark/daylight themes** — readable in full sun or at night
- **Print report** — formatted single-page output for documentation

---

## Get Your API Keys (5 minutes)

BurnWindow works out of the box with no keys. Without any setup, it automatically uses NWS weather.gov airport observations for current conditions. Two free optional keys unlock better data.

**1. Synoptic Data — fire-weather RAWS station observations (optional, recommended)**
1. Go to [developers.synopticdata.com/signup](https://developers.synopticdata.com/signup) → **Sign Up** (free)
2. After confirming your email, generate a **token** from your API key (in your account's token section). The token is a 32-character string of digits and the letters a–f. Don't paste the API key itself: Synoptic will reply "Invalid token".
3. In BurnWindow, open the **🛰 Synoptic Data Token** panel at the bottom of the page and paste your token

Without a token, BurnWindow falls back to the nearest airport (ASOS) via NWS weather.gov — this works fine for most users. A Synoptic token upgrades to actual fire-weather RAWS stations, which report conditions more relevant to prescribed burn decision-making (forest/rangeland sites rather than airports).

**2. AirNow — air quality index (AQI)**
1. Go to [docs.airnowapi.org](https://docs.airnowapi.org) → **Register**
2. Check your email for your API key (arrives immediately)
3. In BurnWindow, open the **AQI Settings** panel and paste your key

This adds current AQI to each unit card — important for smoke management and public health compliance on burn days.

---

## Quick Start

1. Download `burnwindow.html`
2. Open it in any modern browser (Chrome, Firefox, Safari, Edge)
3. Click **+ Add Unit** to add your first burn unit
4. Enter coordinates (or address — it geocodes automatically), acreage, and prescription parameters
5. The dashboard fetches weather and computes FWI/FBP automatically

No build step. No server. No dependencies to install. All state is stored in `localStorage`.

---

## Supported Fuel Types (CFFDRS FBP System)

| Code | Type |
|---|---|
| C-1 through C-7 | Conifer (spruce-lichen woodland → ponderosa pine/Douglas fir) |
| D-1, D-2 | Deciduous (leafless / green aspen) |
| M-1, M-2 | Boreal mixedwood (leafless / green) |
| M-3, M-4 | Dead balsam fir mixedwood |
| S-1, S-2, S-3 | Slash (jack pine / white spruce / coastal) |
| O-1a, O-1b | Grass (matted / standing) |

Set the fuel type per unit in the unit editor. Optionally add slope (%) and grass curing (%) for more accurate spread predictions.

---

## Fire Science References

- Van Wagner, C.E. (1987). *Development and structure of the Canadian Forest Fire Weather Index System.* Forestry Technical Report 35. Canadian Forestry Service, Ottawa.
- Forestry Canada Fire Danger Group (1992). *Development and structure of the Canadian Forest Fire Behavior Prediction System.* Information Report ST-X-3. Forestry Canada, Ottawa.
- Keetch, J.J. & Byram, G.M. (1968). *A Drought Index for Forest Fire Control.* Research Paper SE-38. USDA Forest Service.
- Taylor, S.W., Pike, R.G., & Alexander, M.E. (1997). *Field Guide to the Canadian Forest Fire Behaviour Prediction (FBP) System.* Special Report 11. Canadian Forest Service.

---

## Data Sources

| Data | Provider | License |
|---|---|---|
| Weather forecast + archive | [Open-Meteo](https://open-meteo.com) | Free non-commercial / paid commercial |
| Station obs (airport ASOS) | [NWS weather.gov](https://www.weather.gov) | Public domain, no key required |
| Station obs (fire-weather RAWS) | [Synoptic Data](https://synopticdata.com) | Free tier / paid commercial |
| Air quality (AQI) | [AirNow / EPA](https://www.airnow.gov) | Public (non-commercial) |
| Active fire incidents | [NIFC](https://www.nifc.gov) | Public domain |
| Dispatch-center incident logs | [WildWeb](https://www.wildwebe.net) (WildCAD) — unofficial JSON feed | Public |
| Weather alerts | [NWS / weather.gov](https://www.weather.gov) | Public domain |
| Maps | [Leaflet](https://leafletjs.com) + OpenStreetMap | BSD / ODbL |

---

## Privacy & Anonymous Usage Stats

BurnWindow collects anonymous usage data to help improve the app. No personal information, burn unit data, or location coordinates are ever transmitted.

| Service | Purpose | Data collected |
|---|---|---|
| [GoatCounter](https://www.goatcounter.com) | Usage counts | Page hit, approximate country (from IP), browser, OS — no cookies, no cross-site tracking |
| [Sentry](https://sentry.io) | Error reporting | JavaScript error message and stack trace, browser, OS — no user content |

### Opting out

To disable all tracking, open `burnwindow.html` in a text editor and remove these two lines from the `<head>`:

```html
<script>window.goatcounter = ...</script>
<script async src="https://gc.zgo.at/count.js" ...></script>
```

And clear the `SENTRY_DSN` value in the `ERROR TRACKING` section near the bottom of the `<script>` block.

---

## Contributing

Pull requests are welcome. This is a single-file app — all HTML, CSS, and JS lives in `burnwindow.html`. Open an issue to discuss significant changes before submitting a PR.

---

## License

BurnWindow is free software, released under the **GNU General Public License v3.0** — see [LICENSE](LICENSE).

You are free to use, study, modify, and distribute BurnWindow. Any derivative work must also be released under the GPL v3 and remain open source. BurnWindow may not be used as the basis for proprietary or closed-source software.
