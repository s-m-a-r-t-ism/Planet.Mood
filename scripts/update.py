"""Daily data pipeline for The Planet's Mood.

Downloads GDELT event exports, aggregates the article-weighted average tone per
country (ActionGeo country, i.e. where the reported event takes place) and writes
compact JSON into site/data.

Source, in order of preference:
  1. GDELT 1.0 daily export   http://data.gdeltproject.org/events/YYYYMMDD.export.CSV.zip
  2. GDELT 2.0 15-minute exports for that day (fallback if the daily file is
     missing once it should exist)

Stdlib only. Safe to re-run: finished days are skipped, failed downloads never
remove existing data.

  python scripts/update.py              # fill the last WINDOW days
  python scripts/update.py --days 30    # limit the backfill
"""
import argparse, collections, datetime as dt, io, json, math, re, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
DAYS = DATA / "days"
WINDOW = 120
SCHEMA = 2
URL_V1 = "http://data.gdeltproject.org/events/{d}.export.CSV.zip"
URL_V2 = "http://data.gdeltproject.org/gdeltv2/{d}{hm}00.export.CSV.zip"
UA = "PlanetMood/1.0 (+https://github.com/s-m-a-r-t-ism/Planet.Mood)"

# GDELT uses FIPS 10-4 country codes. Map to ISO alpha-2 (built by build_geo.py) + aliases.
TABLE = json.loads((ROOT / "scripts" / "countries.json").read_text(encoding="utf-8"))
FIPS2ISO = {f: v["iso"] for f, v in TABLE.items()}
FIPS2ISO.update({"GZ": "PS", "WE": "PS", "RB": "RS", "RI": "RS", "LO": "SK", "GV": "GN"})

# column positions: (min columns, QuadClass, NumArticles, AvgTone, ActionGeo_CountryCode, SOURCEURL)
COLS_V1 = (58, 29, 33, 34, 51, 57)
COLS_V2 = (61, 29, 33, 34, 53, 60)

STORY_MIN_GLOBAL = 10   # coverage needed for a story to be a worldwide brightest/darkest pick


def log(*a):
    print(*a, flush=True)


def fetch(url, tries=4, quiet404=True):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            log(f"  HTTP {e.code} on {url} (try {i + 1})")
        except Exception as e:  # network hiccup
            log(f"  {type(e).__name__}: {e} (try {i + 1})")
        time.sleep(4 * (i + 1) ** 2)
    raise RuntimeError(f"giving up on {url}")


# ---------- headline from URL slug ----------
ACRO = {w.lower(): w for w in "US UK EU UN NATO AI CEO GOP FBI CIA COP30 COP31 IMF UAE NHS BBC ICC ICJ AFC NFL NBA FIFA UEFA MP MPs PM LGBTQ DRC".split()}
STOP_SEG = re.compile(r"^(index|article|story|news|amp|default|content|detail|read|view|post|html?|php|aspx?|\d+)$", re.I)
JUNK_END = re.compile(r"[0-9a-f]{6,}|\d+|[a-z]?\d+[a-z0-9]*|\w*\d{4,}\w*|id|ar|arid|amp|html?|nv|story|article", re.I)


def slug_title(url):
    """Rebuild a readable headline from an article URL, or None."""
    try:
        p = urllib.parse.urlparse(url)
    except ValueError:
        return None
    path = urllib.parse.unquote(p.path)
    if re.search(r"/(tag|tags|topic|topics|author|search|category)/[^/]*/?$", path, re.I):
        return None
    segs = [s for s in path.split("/") if s]
    best = None
    for s in reversed(segs):
        s = re.sub(r"\.(s?html?|php|aspx?|cms|ece)$", "", s, flags=re.I)
        s = re.sub(r"^\d+[.\-_]", "", s)
        s = re.sub(r"[_+,]", "-", s)
        words = [w for w in s.split("-") if w]
        while words and JUNK_END.fullmatch(words[-1]):
            words.pop()
        while words and re.fullmatch(r"\d+", words[0]):
            words.pop(0)
        alpha = [w for w in words if re.search(r"[a-zA-Z]", w)]
        if len(alpha) >= 4 and not STOP_SEG.match(s) and not re.search(r"[^\x00-\x7f]{3,}", s):
            best = words
            break
    if not best:
        return None
    t = " ".join(best)
    t = re.sub(r"\b(\w+) s\b", r"\1's", t)
    t = re.sub(r"\bu s\b", "US", t, flags=re.I)
    t = re.sub(r"\bu k\b", "UK", t, flags=re.I)
    t = " ".join(ACRO.get(w.lower(), w) for w in t.split(" "))
    if len(t) > 110:
        t = t[:108].rsplit(" ", 1)[0] + "…"
    return t[0].upper() + t[1:]


def domain(url):
    try:
        h = urllib.parse.urlparse(url).hostname or ""
    except ValueError:
        return ""
    return re.sub(r"^(www\d?|m|amp|mobile)\.", "", h)


# ---------- aggregation ----------
def rows(raw_zip, cols):
    z = zipfile.ZipFile(io.BytesIO(raw_zip))
    text = z.read(z.namelist()[0]).decode("utf-8", "replace")
    ncol, cq, cn, ct, cg, cu = cols
    for line in text.splitlines():
        r = line.split("\t")
        if len(r) < ncol:
            continue
        try:
            tone = float(r[ct])
            w = int(r[cn])
            quad = int(r[cq])
        except ValueError:
            continue
        if w <= 0 or not math.isfinite(tone):
            continue
        yield tone, w, quad, r[cg], r[cu].strip()


def story(title, url, tone, n, iso=None):
    s = [title, url, domain(url), round(tone, 1), n]
    if iso:
        s.append(iso)
    return s


def aggregate(sources):
    """sources: list of (zip bytes, column spec). Returns the day dict."""
    acc = collections.defaultdict(lambda: [0.0, 0, 0, 0])  # tone*w, w, events, conflict-w
    stories = collections.defaultdict(dict)  # iso -> url -> [coverage, tone*coverage]
    g = [0.0, 0, 0]
    for raw, cols in sources:
        for tone, w, quad, geo, url in rows(raw, cols):
            g[0] += tone * w
            g[1] += w
            g[2] += 1
            iso = FIPS2ISO.get(geo)
            if not iso:
                continue
            a = acc[iso]
            a[0] += tone * w
            a[1] += w
            a[2] += 1
            if quad >= 3:
                a[3] += w
            if url.startswith("http"):
                s = stories[iso].get(url)
                if s is None:
                    s = stories[iso][url] = [0, 0.0]
                s[0] += w
                s[1] += tone * w
    if not g[1]:
        raise ValueError("no usable rows")
    countries = {}
    world = []  # (coverage, tone, url, title, iso)
    titles = {}
    for iso, (tw, w, ev, cw) in acc.items():
        entry = {"t": round(tw / w, 3), "n": w, "e": ev, "c": round(cw / w, 3)}
        cand = []
        for url, (n, tw2) in stories[iso].items():
            title = titles.get(url)
            if title is None:
                title = titles[url] = slug_title(url) or ""
            if title:
                cand.append((n, tw2 / n, url, title))
        cand.sort(key=lambda x: -x[0])
        picked, seen_dom, seen_t = [], set(), set()
        for n, t, url, title in cand:
            d = domain(url)
            key = title.lower()[:40]
            if d in seen_dom or key in seen_t:
                continue
            picked.append(story(title, url, t, n))
            seen_dom.add(d)
            seen_t.add(key)
            if len(picked) == 3:
                break
        entry["h"] = picked
        if cand:
            pool = [c for c in cand if c[0] >= 2] or cand
            hi = max(pool, key=lambda x: x[1])
            lo = min(pool, key=lambda x: x[1])
            entry["b"] = story(hi[3], hi[2], hi[1], hi[0])
            entry["d"] = story(lo[3], lo[2], lo[1], lo[0])
        countries[iso] = entry
        world.extend((n, t, url, title, iso) for n, t, url, title in cand[:60])

    # worldwide picks: most covered, brightest and darkest well-covered stories
    glob = {"t": round(g[0] / g[1], 3), "n": g[1], "e": g[2]}
    top, seen = [], set()
    for n, t, url, title, iso in sorted(world, key=lambda x: -x[0]):
        key = title.lower()[:40]
        if key in seen:
            continue
        seen.add(key)
        top.append(story(title, url, t, n, iso))
        if len(top) == 5:
            break
    glob["top"] = top
    pool = [x for x in world if x[0] >= STORY_MIN_GLOBAL and len(x[3].split()) >= 5]
    if pool:
        hi = max(pool, key=lambda x: x[1])
        lo = min(pool, key=lambda x: x[1])
        glob["b"] = story(hi[3], hi[2], hi[1], hi[0], hi[4])
        glob["d"] = story(lo[3], lo[2], lo[1], lo[0], lo[4])
    return {"v": SCHEMA, "global": glob, "countries": countries}


def load_day_sources(d, today):
    """Return (sources, label) for date d, or (None, reason)."""
    ymd = d.replace("-", "")
    raw = fetch(URL_V1.format(d=ymd))
    if raw is not None:
        return [(raw, COLS_V1)], "v1 daily"
    age = (today - dt.date.fromisoformat(d)).days
    if age < 2:
        return None, "not published (yet)"
    # the daily file should exist by now: rebuild the day from 15-minute files
    log(f"{d}: daily file missing, falling back to 15-minute files")
    sources = []
    for h in range(24):
        for m in (0, 15, 30, 45):
            try:
                r = fetch(URL_V2.format(d=ymd, hm=f"{h:02d}{m:02d}"), tries=3)
            except RuntimeError:
                r = None
            if r:
                sources.append((r, COLS_V2))
    if len(sources) < 72:  # need at least three quarters of the day
        return None, f"only {len(sources)}/96 fifteen-minute files"
    return sources, f"v2 x{len(sources)}"


# ---------- history ----------
def rebuild_history(dates):
    """History is rebuilt from the per-day files so it is always consistent."""
    hist = {"dates": [], "global": {"t": [], "n": []}, "countries": {}}
    days = []
    for d in dates:
        f = DAYS / f"{d}.json"
        if f.exists():
            days.append((d, json.loads(f.read_text(encoding="utf-8"))))
    isos = sorted({iso for _, day in days for iso in day["countries"]})
    for iso in isos:
        hist["countries"][iso] = {"t": [], "n": []}
    for d, day in days:
        hist["dates"].append(d)
        hist["global"]["t"].append(day["global"]["t"])
        hist["global"]["n"].append(day["global"]["n"])
        for iso in isos:
            c = day["countries"].get(iso)
            hist["countries"][iso]["t"].append(round(c["t"], 2) if c else None)
            hist["countries"][iso]["n"].append(c["n"] if c else 0)
    return hist


def is_current(f):
    try:
        return json.loads(f.read_text(encoding="utf-8")).get("v") == SCHEMA
    except (OSError, ValueError):
        return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=WINDOW)
    ap.add_argument("--max-new", type=int, default=999, help="cap downloads per run")
    args = ap.parse_args()

    DAYS.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(dt.timezone.utc).date()
    wanted = [(today - dt.timedelta(days=i)).isoformat() for i in range(args.days, -1, -1)]
    new = failed = 0
    for d in wanted:
        f = DAYS / f"{d}.json"
        if f.exists() and is_current(f):
            continue
        if new >= args.max_new:
            break
        try:
            sources, label = load_day_sources(d, today)
        except RuntimeError as e:
            log(f"{d}: skip, {e}")
            failed += 1
            continue
        if sources is None:
            log(f"{d}: {label}")
            continue
        try:
            day = aggregate(sources)
        except (zipfile.BadZipFile, KeyError, ValueError, ZeroDivisionError) as e:
            log(f"{d}: bad data ({e}), keeping what we had")
            failed += 1
            continue
        day["date"] = d
        day["src"] = label
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(day, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        tmp.replace(f)
        new += 1
        log(f"{d}: {len(day['countries'])} countries, {day['global']['n']} mentions, tone {day['global']['t']} [{label}]")

    keep = set(wanted)
    pruned = 0
    for f in DAYS.glob("*.json"):
        if f.stem not in keep:
            f.unlink()
            pruned += 1
    if new == 0 and pruned == 0 and (DATA / "latest.json").exists() and (DATA / "history.json").exists():
        log("nothing new; data left as is")
        return 0

    hist = rebuild_history(wanted)
    if not hist["dates"]:
        log("no data at all; leaving existing files untouched")
        return 1
    (DATA / "history.json").write_text(json.dumps(hist, separators=(",", ":")), encoding="utf-8")
    latest = {
        "date": hist["dates"][-1],
        "first": hist["dates"][0],
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "days": len(hist["dates"]),
    }
    (DATA / "latest.json").write_text(json.dumps(latest), encoding="utf-8")
    log(f"history: {len(hist['dates'])} days ({hist['dates'][0]} .. {hist['dates'][-1]}), {new} new, {failed} failed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
