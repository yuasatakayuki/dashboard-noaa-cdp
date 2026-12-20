#!/usr/bin/env python3
"""Count publicly available commercial GNSS-RO profiles per day on UCAR CDAAC.

For each (UTC date, vendor) it streams the daily NRT level-2 tarball from
data.cosmic.ucar.edu and counts the profile files inside, without saving the
archive to disk. It also counts how many different LEO satellites the profiles
came from, using the receiver ID in each file name:

    avnPrf_IIII.YYYY.DDD.HH.MM.GGG_SSSS.VVVV_nc    (IIII = receiver / satellite ID)

Results are upserted into a CSV keyed by (date, vendor, product).

Examples:
    python count_ro.py 2026-12-18                  # one day, all vendors
    python count_ro.py --days-back 3               # the last 3 complete UTC days
    python count_ro.py 2026-12-01 --end 2026-12-18 # backfill a range
    python count_ro.py --days-back 3 --csv data/daily_counts.csv
    python count_ro.py 2026-12-18 --vendors spire --sample 10   # show file names

Standard library only, so it runs as is on GitHub Actions.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import datetime as dt
import logging
import os
import re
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

CSV_FIELDS = ["date", "vendor", "product", "count", "n_sat", "sats", "status", "url", "checked_at"]
USER_AGENT = "noaa-cdp-dashboard/0.2 (+https://yuasatakayuki.github.io/dashboard-noaa-cdp/)"

# <type>_<receiver>.<YYYY>.<DDD>.<HH>.<MM>.<rest>
NAME_RE = re.compile(r"^(?P<type>[A-Za-z0-9]+)_(?P<rx>[^.]+)\.(?P<y>\d{4})\.(?P<d>\d{3})\.(?P<h>\d{2})\.(?P<m>\d{2})\.(?P<rest>.+)$")


def tarball_url(day: dt.date, vendor_path: str, product: str) -> str:
    yday = day.timetuple().tm_yday
    return (
        f"{BASE_URL}/gnss-ro/{vendor_path}/noaa/nrt/level2/"
        f"{day.year}/{yday:03d}/{product}_nrt_{day.year}_{yday:03d}.tar.gz"
    )


def satellite_id(name: str) -> str | None:
    m = NAME_RE.match(name)
    return m.group("rx") if m else None


def count_profiles(url: str, product: str, sample: int = 0, retries: int = 3, timeout: int = 180):
    """Return (count, satellite ids, status). status is "ok", "missing" (404) or "error"."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                names: set[str] = set()
                # "r|gz" streams the archive; nothing is written to disk.
                with tarfile.open(fileobj=resp, mode="r|gz") as tar:
                    for member in tar:
                        if not member.isreg():
                            continue
                        base = os.path.basename(member.name)
                        if base.startswith(product + "_"):
                            names.add(base)  # dedupe by file name
                if sample:
                    for n in sorted(names)[:sample]:
                        log.info("  sample %s", n)
                sats = {s for s in map(satellite_id, names) if s}
                if names and len(sats) < 1:
                    log.warning("no satellite id parsed from names like %s", next(iter(names)))
                return len(names), sorted(sats), "ok"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, [], "missing"
            log.warning("HTTP %s for %s (attempt %d/%d)", e.code, url, attempt, retries)
        except (urllib.error.URLError, tarfile.TarError, OSError, EOFError) as e:
            log.warning("%s for %s (attempt %d/%d)", e, url, attempt, retries)
        time.sleep(5 * attempt)
    return None, [], "error"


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
        w = csv.DictWriter(f, fieldnames=CSV_FIELDS, restval="", extrasaction="ignore")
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
    p.add_argument("--workers", type=int, default=4, help="parallel downloads (default 4)")
    p.add_argument("--sample", type=int, default=0, help="log the first N file names of each tarball")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(levelname)s %(message)s")

    vendors = [v.strip() for v in args.vendors.split(",") if v.strip()]
    unknown = set(vendors) - set(VENDORS)
    if unknown:
        sys.exit(f"unknown vendor(s): {', '.join(sorted(unknown))}")

    rows = load_csv(args.csv) if args.csv else {}
    jobs = [(day, vendor) for day in date_range(args) for vendor in vendors]

    def run(job):
        day, vendor = job
        url = tarball_url(day, VENDORS[vendor], args.product)
        return day, vendor, url, count_profiles(url, args.product, sample=args.sample)

    had_error = False
    with cf.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for day, vendor, url, (count, sats, status) in pool.map(run, jobs):
            had_error |= status == "error"
            log.info("%s %-9s %-7s %6s profiles %3s sats", day, vendor, status,
                     "" if count is None else count, len(sats) if status == "ok" else "")
            key = (day.isoformat(), vendor, args.product)
            # Don't overwrite a good count with a transient failure.
            if status == "error" and rows.get(key, {}).get("status") == "ok":
                continue
            rows[key] = {
                "date": day.isoformat(), "vendor": vendor, "product": args.product,
                "count": "" if count is None else count,
                "n_sat": len(sats) if status == "ok" else "",
                "sats": " ".join(sats),
                "status": status, "url": url,
                "checked_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
    if args.csv:
        save_csv(args.csv, rows)
        log.info("wrote %s (%d rows)", args.csv, len(rows))
    return 1 if had_error else 0


if __name__ == "__main__":
    sys.exit(main())
