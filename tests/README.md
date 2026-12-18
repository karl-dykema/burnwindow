# BurnWindow calculation tests

```
node tests/run.js
```

No install step. `load.js` pulls the named functions straight out of `burnwindow.html` and runs them in a sandbox, so the tests check the shipped code itself.

What is checked:

- **FWI System** (FFMC, DMC, DC, ISI, BUI, FWI): matched to the Canadian Forest Service's `cffdrs` R package on its 48-day `test_fwi` sequence, within 0.6 on every day.
- **Open-Meteo unit guard:** heights and snow arrive in feet and inches when imperial units are requested, and are converted. An unknown unit throws an error instead of passing a wrong number through.
- **Unit-local "today" and "now":** the evening UTC rollover, Pacific vs Eastern, and midnight.
- **KBDI:** rain in inches, net rainfall over a rain spell, and stateless results.
- **FWI chain:** the 13:00 observation, noon-to-noon rain, each day walked exactly once, and stateless results.
- **FBP fire behaviour vs `cffdrs`:** fuel types with known formula differences print as `KNOWN` (not fixed yet) and don't fail the run.

GitHub Actions runs this on every push (`.github/workflows/tests.yml`).

To regenerate the reference CSVs (needs R and `install.packages("cffdrs")`):

```
Rscript tests/ref/make_ref.R
```
