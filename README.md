# NOAA CDP Radio Occultation Dashboard

Daily counts of publicly available commercial GNSS-RO profiles (Spire, PlanetiQ,
Ethereal) bought by NOAA's Commercial Data Program, counted from UCAR CDAAC's
near-real-time archive.

Site: https://yuasatakayuki.github.io/dashboard-noaa-cdp/

## Layout

```
collector/count_ro.py     # stream CDAAC daily tarballs, count avnPrf files, upsert CSV
data/daily_counts.csv     # date, vendor, product, count, status, url, checked_at
data/contracts.json       # contracted profiles/day per order and vendor
docs/                     # Sphinx site (Shibuya theme)
  _ext/cdp_dashboard.py   # builds _static/cdp/data.json, `cdp-chart` / `cdp-contracts` directives
  _static/cdp-dashboard.js  # ECharts rendering, follows the theme's dark mode
.github/workflows/update.yml  # daily count -> commit CSV -> build -> GitHub Pages
```

## Local use

```sh
pip install -r requirements.txt
python collector/count_ro.py 2026-12-18 --csv data/daily_counts.csv   # one day
python collector/count_ro.py --days-back 3 --csv data/daily_counts.csv # last 3 days
make serve   # build and open http://localhost:8000
```

## Backfill

Actions → "Update counts and deploy" → Run workflow, with a start (and end) date.
Each run upserts into `data/daily_counts.csv`, so ranges can be filled in pieces.

## Data

GNSS-RO data are processed and distributed by the UCAR COSMIC Program (CDAAC) and
purchased by NOAA/NESDIS through the Commercial Data Program. This project is
independent and not affiliated with NOAA, UCAR or the vendors.
