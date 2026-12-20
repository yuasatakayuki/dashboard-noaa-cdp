.PHONY: html serve count clean

html:
	sphinx-build -b html docs _build/html

serve: html
	python -m http.server -d _build/html 8000

# Recount the last 3 UTC days into the CSV
count:
	python collector/count_ro.py --days-back 3 --csv data/daily_counts.csv

clean:
	rm -rf _build
