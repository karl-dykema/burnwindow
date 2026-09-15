Side project I've been working on — **BurnWindow** is a browser-based go/no-go decision support tool for prescribed fire managers. It's a single HTML file you download and open in any browser.

It pulls in real-time weather from Open-Meteo, computes the full **Canadian FWI system** (FFMC, DMC, DC, ISI, BUI, FWI) from a 60-day historical chain, and evaluates a burn prescription hour by hour. You set your RH, wind, temp, gust, and FWI limits per unit — it shows green/yellow/red for every hour of the day.

It also shows:

- Dead fuel moisture (1/10/100-hr NFDRS)
- KBDI drought index
- Ventilation index
- AQI (with a free AirNow key)
- Nearby active wildfires and prescribed burns from NIFC
- Current conditions from the nearest weather station — automatically uses the closest airport (ASOS) via NWS with no setup; add a free Synoptic Data token to upgrade to actual fire-weather RAWS stations instead

**No setup required to get started.** Just open it and add your burn units. Your unit locations and data never leave your device — no account, no server, no telemetry on your units.

- Try it: https://karl-dykema.github.io/burnwindow/burnwindow.html
- GitHub: https://github.com/karl-dykema/burnwindow

*Designed for US use — weather and FWI work globally, but AQI, nearby fire detection, and weather alerts are US-only. Fuel types follow the Canadian FBP classification.*

Would love feedback from anyone in the field on whether the prescription parameters and FWI thresholds feel right, or if there are features you'd find useful.
