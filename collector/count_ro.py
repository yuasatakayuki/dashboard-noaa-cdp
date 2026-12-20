#!/usr/bin/env python3
"""Count publicly available commercial GNSS-RO profiles per day on UCAR CDAAC.

For each (UTC date, vendor) it streams the daily NRT level-2 tarball from
data.cosmic.ucar.edu and counts the profile files inside, without saving the
archive to disk. Results are upserted into a CSV keyed by (date, vendor, product).

Examples:
    python count_ro.py 2026-12-18                  # one day, all vendors
    python count_ro.py --days-back 3               # the last 3 complete UTC days
    python count_ro.py 2026-12-01 --end 2026-12-18 # backfill a range
    python count_ro.py --days-back 3 --csv data/daily_counts.csv

Standard library only, so it runs as is on GitHub Actions.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import logging
import os
import sys
import tarfile
import time
import urllib.error
import urllib.request

log = logging.getLogger("count_ro")

BASE_URL = os.environ.get("CDAAC_BASE_URL", "https://data.cosmic.ucar.edu").rstrip("/")

# Path name used on CDAAC for each vendor. Ethereal's name is a guess until
# its data appears (deliveries start 2027-01-05); a 404 is recorded as "missing".
VENDORS = {
    "spire": "spire",
    "planetiq": "planetiq",
    "ethereal": "ethereal",
}

CSV_FIELDS = ["date", "vendor", "product", "count", "status", "url", "checked_at"]
USER_AGENT = "noaa-cdp-dashboard/0.1 (+https://github.com/)"


def tarball_url(day: dt.date, vendor_path: str, product: str) -> str:
    yday = day.timetuple().tm_yday
    return (
        f"{BASE_URL}/gnss-ro/{vendor_path}/noaa/nrt/level2/"
        f"{day.year}/{yday:03d}/{product}_nrt_{day.year}_{yday:03d}.tar.gz"
    )


def count_profiles(url: str, product: str, retries: int = 3, timeout: int = 120) -> tuple[int | None, str]:
    """Return (count, status). status is "ok", "missing" (404) or "error"."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                names = set()
                # "r|gz" streams the archive; nothing is written to disk.
                with tarfile.open(fileobj=resp, mode="r|gz") as tar:
                    for member in tar:
                        if not member.isreg():
                            continue
                        base = os.path.basename(member.name)
                        if base.startswith(product + "_"):
                            names.add(base)  # dedupe by file name
                return len(names), "ok"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, "missing"
            log.warning("HTTP %s for %s (attempt %d/%d)", e.code, url, attempt, retries)
        except (urllib.error.URLError, tarfile.TarError, OSError) as e:
            log.warning("%s for %s (attempt %d/%d)", e, url, attempt, retries)
        time.sleep(5 * attempt)
    return None, "error"


def load_csv(path: str) -> dict[tuple[str, str, str], dict]:
    rows = {}
    if os.path.exists(path):
        with open(path, newline="") as f:
            for row in csv.DictReader(f):
                rows[(row["date"], row["vendor"], row["product"])] = row
    return rows


def save_csv(path: str, rows: dict[tuple[str, str, str], dict]) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=CSV_FIELDS)
        w.writeheader()
        for key in sorted(rows):
            w.writerow(rows[key])
    os.replace(tmp, path)


def date_range(args) -> list[dt.date]:
    if args.days_back:
        today = dt.datetime.now(dt.timezone.utc).date()
        return [today - dt.timedelta(days=n) for n in range(args.days_back, 0, -1)]
    if not args.date:
        sys.exit("give a DATE or --days-back N")
    start = dt.date.fromisoformat(args.date)
    end = dt.date.fromisoformat(args.end) if args.end else start
    return [start + dt.timedelta(days=n) for n in range((end - start).days + 1)]


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("date", nargs="?", help="UTC date YYYY-MM-DD (start of range)")
    p.add_argument("--end", help="last UTC date of the range (inclusive)")
    p.add_argument("--days-back", type=int, help="count the last N complete UTC days")
    p.add_argument("--vendors", default=",".join(VENDORS), help="comma-separated: " + ",".join(VENDORS))
    p.add_argument("--product", default="avnPrf", help="level-2 file type to count (avnPrf, atmPrf, wetPrf, ...)")
    p.add_argument("--csv", help="upsert results into this CSV")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(levelname)s %(message)s")

    vendors = [v.strip() for v in args.vendors.split(",") if v.strip()]
    unknown = set(vendors) - set(VENDORS)
    if unknown:
        sys.exit(f"unknown vendor(s): {', '.join(sorted(unknown))}")

    rows = load_csv(args.csv) if args.csv else {}
    had_error = False
    for day in date_range(args):
        for vendor in vendors:
            url = tarball_url(day, VENDORS[vendor], args.product)
            count, status = count_profiles(url, args.product)
            had_error |= status == "error"
            log.info("%s %-9s %-7s %s", day, vendor, status, "" if count is None else count)
            key = (day.isoformat(), vendor, args.product)
            # Don't overwrite a good count with a transient failure.
            if status == "error" and rows.get(key, {}).get("status") == "ok":
                continue
            rows[key] = {
                "date": day.isoformat(), "vendor": vendor, "product": args.product,
                "count": "" if count is None else count, "status": status, "url": url,
                "checked_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
    if args.csv:
        save_csv(args.csv, rows)
        log.info("wrote %s (%d rows)", args.csv, len(rows))
    return 1 if had_error else 0


if __name__ == "__main__":
    sys.exit(main())
