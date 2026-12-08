# The Planet's Mood

**Live: https://mood.smartism.art/**

A daily world map of the *tone of the news*. For every country, the average tone of all news articles
about events taking place there, from the [GDELT Project](https://www.gdeltproject.org/) Event Database.
It measures how coverage is written, not how people feel.

## How it works

```
GDELT 1.0 daily event export (zip, ~1M article mentions/day)
  └─ scripts/update.py        aggregate article-weighted AvgTone per ActionGeo country (FIPS → ISO)
       ├─ site/data/days/YYYY-MM-DD.json   per-day detail: tone, mentions, conflict share, stories
       ├─ site/data/history.json           ~120 days of tone + mentions per country, for the slider
       └─ site/data/latest.json
  └─ scripts/build_pages.py   at deploy time only, not committed: Open Graph images (site/og/),
                              share stubs (site/d/<date>/, site/c/<iso>/), sitemap
site/                          static front end, no build step, no dependencies
```

A GitHub Action (`.github/workflows/update.yml`) runs four times a day and on every push: it fetches any
missing days, commits only `site/data`, builds the share images and deploys `site/` to GitHub Pages.
Before that it runs `scripts/test_pipeline.py` (synthetic GDELT files, checks the aggregation).
Failed downloads are retried and never remove existing data. If a daily file is missing for two days
or more, the day is rebuilt from GDELT 2.0's 15-minute files instead. The run turns red (and GitHub
emails the owner) when the newest data is more than three days old.

`scripts/build_geo.py` is a one-off: it turns Natural Earth 1:50m (via world-atlas) into pre-projected
Equal Earth SVG paths (`site/data/geo.json`) and the FIPS→ISO table (`scripts/countries.json`).

## Local

```
python -m venv .venv && .venv/Scripts/pip install pillow
.venv/Scripts/python scripts/update.py --days 14
.venv/Scripts/python scripts/build_pages.py
cd site && ../.venv/Scripts/python -m http.server 8000
```

URL parameters: `?date=YYYY-MM-DD`, `?country=nl` (ISO alpha-2). Share links: `/c/<iso>/` and `/d/<date>/`.
All paths are relative, so the site works both at the domain root and under `/Planet.Mood/`.

## Credits and licenses

- News data: The GDELT Project, used under its open terms of use (attribution).
- Country shapes: Natural Earth (public domain) via [world-atlas](https://github.com/topojson/world-atlas).
- Fonts: Source Serif 4 (Adobe) and Libre Franklin, SIL Open Font License 1.1 (`scripts/fonts/OFL.txt`).
