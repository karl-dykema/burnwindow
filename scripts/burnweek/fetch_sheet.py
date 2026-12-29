#!/usr/bin/env python3
"""Download the Burn Week planning workbook and write ONLY its burn-unit tab
as JSON rows (list of lists of strings).

The workbook also holds contact lists; nothing but the burn-unit tab is
written out. The Drive file id comes from the BURNWEEK_SHEET_ID environment
variable (a repository secret), never from the repo, because the workbook's
link would expose those contact tabs.

Usage: BURNWEEK_SHEET_ID=... python3 fetch_sheet.py OUT.json
"""
import io, json, os, re, sys, urllib.request
import openpyxl

fid = os.environ.get("BURNWEEK_SHEET_ID", "").strip()
if not fid:
    sys.exit("BURNWEEK_SHEET_ID is not set")
url = "https://drive.google.com/uc?export=download&id=" + fid
req = urllib.request.Request(url, headers={"User-Agent": "BurnWindow-sync/1.0"})
data = urllib.request.urlopen(req, timeout=60).read()
if data[:2] != b"PK":
    sys.exit("download is not an .xlsx (is the file still link-shared?)")
wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)

import datetime

def as_displayed(v, fmt):
    """A date cell as the sheet shows it. Excel turns typed text like "8-12"
    (a crew size) into a date formatted "d-m"; rebuild that text from the
    cell's number format instead of printing the date."""
    f = (fmt or "").split(";")[0].lower()
    f = re.sub(r"\[[^\]]*\]|\\|\"", "", f)
    if not re.search(r"[dmy]", f):
        return v.date().isoformat() if isinstance(v, datetime.datetime) else str(v)
    if re.search(r"h|s|am/pm|a/p", f):   # has a time part: plain date + time, not rebuilt text
        return v.strftime("%Y-%m-%d %H:%M") if isinstance(v, datetime.datetime) else v.isoformat()
    parts = {"yyyy": f"{v.year:04d}", "yy": f"{v.year % 100:02d}", "mmmm": v.strftime("%B"),
             "mmm": v.strftime("%b"), "mm": f"{v.month:02d}", "m": str(v.month),
             "dd": f"{v.day:02d}", "d": str(v.day)}
    return re.sub(r"yyyy|yy|mmmm|mmm|mm|m|dd|d", lambda m: parts[m.group(0)], f)

def cell(c):
    v = c.value
    if v is None:
        return ""
    if isinstance(v, (datetime.datetime, datetime.date)):
        return as_displayed(v, getattr(c, "number_format", ""))
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)

# The unit tab: has a "BURN UNIT NAME" header. Prefer one named "(NEW)",
# never one named "(OLD)".
cands = []
for name in wb.sheetnames:
    if re.search(r"\(old\)", name, re.I):
        continue
    rows = [[cell(c) for c in r] for r in wb[name].iter_rows()]
    if any(re.search(r"burn\s*unit\s*name", c, re.I) for r in rows[:10] for c in r):
        cands.append((0 if re.search(r"new", name, re.I) else 1, name, rows))
if not cands:
    sys.exit("no tab with a BURN UNIT NAME header found")
cands.sort(key=lambda c: c[0])
_, tab, rows = cands[0]
while rows and not any(rows[-1]):
    rows.pop()
json.dump({"tab": tab, "rows": rows}, open(sys.argv[1], "w"))
print(f"{tab}: {len(rows)} rows")
