import os
import sys

sys.path.insert(0, os.path.abspath("_ext"))

project = "NOAA CDP Radio Occultation Dashboard"
author = "Takayuki Yuasa"
copyright = "2026, Takayuki Yuasa. Data: UCAR COSMIC CDAAC / NOAA"

extensions = ["cdp_dashboard"]

html_theme = "shibuya"
html_title = "NOAA CDP RO Dashboard"
html_static_path = ["_static"]
html_css_files = ["cdp-dashboard.css"]
html_js_files = [
    ("https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js", {"defer": "defer"}),
    ("cdp-dashboard.js", {"defer": "defer"}),
]
html_baseurl = "https://yuasatakayuki.github.io/dashboard-noaa-cdp/"
html_last_updated_fmt = "%Y-%m-%d %H:%M UTC"

html_theme_options = {
    "accent_color": "blue",
    "github_url": "https://github.com/yuasatakayuki/dashboard-noaa-cdp",
    "nav_links": [
        {"title": "Dashboard", "url": "index"},
        {"title": "Vendors", "url": "vendors/index"},
        {"title": "Contracts", "url": "contracts"},
        {"title": "Methods", "url": "methods"},
    ],
    "show_ai_links": False,
}

html_context = {
    "source_type": "github",
    "source_user": "yuasatakayuki",
    "source_repo": "dashboard-noaa-cdp",
    "source_version": "main",
    "source_docs_path": "/docs/",
}

# Data feeding the charts (paths relative to the repository root)
cdp_counts_csv = "data/daily_counts.csv"
cdp_contracts_json = "data/contracts.json"
cdp_product = "avnPrf"
