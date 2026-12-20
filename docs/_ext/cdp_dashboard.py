"""Sphinx extension for the NOAA CDP RO dashboard.

* Reads data/daily_counts.csv and data/contracts.json and writes
  _static/cdp/data.json into the HTML output at the end of the build.
* ``.. cdp-chart:: <kind>`` places a chart container that
  _static/cdp-dashboard.js fills in (kinds: summary, stacked, vendor, table).
* ``.. cdp-contracts::`` renders the contract table at build time.
"""

from __future__ import annotations

import csv
import datetime as dt
import html
import json
import os

from docutils import nodes
from docutils.parsers.rst import directives
from sphinx.util import logging
from sphinx.util.docutils import SphinxDirective

logger = logging.getLogger(__name__)

KINDS = ("summary", "stacked", "vendor", "satellites", "table")


def _paths(app):
    root = os.path.abspath(os.path.join(app.confdir, ".."))
    return (
        os.path.join(root, app.config.cdp_counts_csv),
        os.path.join(root, app.config.cdp_contracts_json),
    )


def load_contracts(app) -> dict:
    _, contracts_path = _paths(app)
    with open(contracts_path) as f:
        return json.load(f)


def quota_on(day: dt.date, vendor: str, periods: list[dict]) -> int | None:
    """Contracted profiles/day for a vendor on a day; overlapping orders add up."""
    total = None
    for p in periods:
        start = dt.date.fromisoformat(p["start"])
        end = dt.date.fromisoformat(p["end"])
        if start <= day < end and vendor in p["quota"]:
            total = (total or 0) + p["quota"][vendor]
    return total


def build_payload(app) -> dict:
    counts_path, _ = _paths(app)
    contracts = load_contracts(app)
    product = app.config.cdp_product
    vendor_ids = list(contracts["vendors"])

    rows: dict[tuple[str, str], dict] = {}
    if os.path.exists(counts_path):
        with open(counts_path, newline="") as f:
            for row in csv.DictReader(f):
                if row["product"] == product and row["vendor"] in contracts["vendors"]:
                    rows[(row["date"], row["vendor"])] = row

    dates = sorted({d for d, _ in rows})
    days: list[dt.date] = []
    if dates:
        first, last = dt.date.fromisoformat(dates[0]), dt.date.fromisoformat(dates[-1])
        days = [first + dt.timedelta(n) for n in range((last - first).days + 1)]

    vendors = []
    for vid in vendor_ids:
        meta = contracts["vendors"][vid]
        counts, sats, status, quota = [], [], [], []
        for day in days:
            row = rows.get((day.isoformat(), vid))
            if row is None:
                counts.append(None)
                sats.append(None)
                status.append("none")
            else:
                counts.append(int(row["count"]) if row["count"] not in ("", None) else None)
                sats.append(int(row["n_sat"]) if row.get("n_sat") not in ("", None) else None)
                status.append(row["status"])
            quota.append(quota_on(day, vid, contracts["periods"]))
        vendors.append({"id": vid, **meta, "counts": counts, "sats": sats, "status": status, "quota": quota})

    return {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "product": product,
        "days": [d.isoformat() for d in days],
        "vendors": vendors,
        "periods": contracts["periods"],
    }


def write_payload(app, exception):
    if exception or app.builder.format != "html":
        return
    payload = build_payload(app)
    out_dir = os.path.join(app.outdir, "_static", "cdp")
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "data.json"), "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    logger.info("cdp_dashboard: wrote %d days x %d vendors", len(payload["days"]), len(payload["vendors"]))


class CdpChart(SphinxDirective):
    required_arguments = 1
    option_spec = {
        "vendor": directives.unchanged,
        "days": directives.nonnegative_int,
        "height": directives.positive_int,
        "caption": directives.unchanged,
    }

    def run(self):
        kind = self.arguments[0]
        if kind not in KINDS:
            raise self.error(f"unknown chart kind {kind!r}; use one of {', '.join(KINDS)}")
        attrs = {
            "class": f"cdp-chart cdp-{kind}",
            "data-kind": kind,
            "data-days": str(self.options.get("days", 90)),
        }
        if "vendor" in self.options:
            attrs["data-vendor"] = self.options["vendor"]
        if "height" in self.options:
            attrs["style"] = f"--cdp-height:{self.options['height']}px"
        if "caption" in self.options:
            attrs["aria-label"] = self.options["caption"]
        attr_html = " ".join(f'{k}="{html.escape(v)}"' for k, v in attrs.items())
        markup = f'<div {attr_html}><p class="cdp-loading">Loading…</p></div>'
        return [nodes.raw("", markup, format="html")]


class CdpContracts(SphinxDirective):
    """Contract periods as a static HTML table."""

    def run(self):
        contracts = load_contracts(self.env.app)
        names = {k: v["short"] for k, v in contracts["vendors"].items()}
        out = ['<div class="cdp-table-wrap"><table class="cdp-contracts">',
               "<thead><tr><th>Order</th><th>Period</th><th>Profiles / day</th><th>Notes</th></tr></thead><tbody>"]
        for p in contracts["periods"]:
            end = dt.date.fromisoformat(p["end"]) - dt.timedelta(days=1)
            quota = "<br>".join(f"{html.escape(names[v])}: {n:,}" for v, n in p["quota"].items())
            note = html.escape(p.get("note", ""))
            if p.get("source"):
                note += f' <a href="{html.escape(p["source"])}">[source]</a>'
            out.append(
                f"<tr><td>{html.escape(p['id'])}</td><td>{p['start']} – {end.isoformat()}</td>"
                f'<td class="num">{quota}</td><td>{note}</td></tr>'
            )
        out.append("</tbody></table></div>")
        return [nodes.raw("", "".join(out), format="html")]


def setup(app):
    app.add_config_value("cdp_counts_csv", "data/daily_counts.csv", "env")
    app.add_config_value("cdp_contracts_json", "data/contracts.json", "env")
    app.add_config_value("cdp_product", "avnPrf", "env")
    app.add_directive("cdp-chart", CdpChart)
    app.add_directive("cdp-contracts", CdpContracts)
    app.connect("build-finished", write_payload)
    return {"version": "0.1", "parallel_read_safe": True, "parallel_write_safe": True}
