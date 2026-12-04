"""Daily data pipeline for The Planet's Mood.

Downloads GDELT 1.0 daily event exports (http://data.gdeltproject.org/events/),
aggregates the article-weighted average tone per country (ActionGeo country,
i.e. where the reported event takes place) and writes compact JSON into site/data.

Stdlib only. Safe to re-run: dates already in history are skipped, failed
downloads keep the last good data.

  python scripts/update.py              # fill the last WINDOW days
  python scripts/update.py --days 30    # limit the backfill
"""
import argparse, collections, datetime as dt, io, json, math, re, sys, time, urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "site" / "data"
DAYS = DATA / "days"
WINDOW = 120
URL = "http://data.gdeltproject.org/events/{d}.export.CSV.zip"
UA = "PlanetMood/1.0 (+https://github.com/s-m-a-r-t-ism/Planet.Mood)"

# GDELT uses FIPS 10-4 country codes. Map to ISO alpha-2 (built by build_geo.py) + aliases.
TABLE = json.loads((ROOT / "scripts" / "countries.json").read_text(encoding="utf-8"))
FIPS2ISO = {f: v["iso"] for f, v in TABLE.items()}
FIPS2ISO.update({"GZ": "PS", "WE": "PS", "RB": "RS", "RI": "RS", "LO": "SK", "GV": "GN"})

# columns of the GDELT 1.0 event export (58 cols)
C_ROOT, C_QUAD, C_GOLD, C_NMEN, C_NSRC, C_NART, C_TONE = 25, 29, 30, 31, 32, 33, 34
C_GEO, C_URL = 51, 57


def log(*a):
    print(*a, flush=True)


def fetch(url, tries=4):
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
        time.sleep(5 * (i + 1) ** 2)
    raise RuntimeError(f"giving up on {url}")


# ---------- headline from URL slug ----------
ACRO = {w.lower(): w for w in "US UK EU UN NATO AI CEO GOP FBI CIA COP30 COP31 IMF UAE NHS BBC ICC ICJ AFC NFL NBA FIFA UEFA MP MPs PM LGBTQ DRC".split()}
STOP_SEG =re.compile(r"^(index|article|story|news|amp|default|content|detail|read|view|post|html?|php|aspx?|\d+)$", re.I)


def slug_title(url):
    try:
        p = urllib.parse.urlparse(url)
    except ValueError:
        return None
    path = urllib.parse.unquote(p.path)
    if re.search(r"/(tag|tags|topic|topics|author|search)/", path, re.I):
        return None
    segs = [s for s in path.split("/") if s]
    best = None
    junk_end = re.compile(r"[0-9a-f]{6,}|\d+|[a-z]?\d+[a-z0-9]*|\w*\d{4,}\w*|id|ar|arid|amp|html?|nv|story|article", re.I)
    for s in reversed(segs):
        s = re.sub(r"\.(s?html?|php|aspx?|cms|ece)$", "", s, flags=re.I)
        s = re.sub(r"^\d+[.\-_]", "", s)
        s = re.sub(r"[_+,]", "-", s)
        words = [w for w in s.split("-") if w]
        # strip ids / dates / hashes at the ends
        while words and junk_end.fullmatch(words[-1]):
            words.pop()
        while words and re.fullmatch(r"\d+", words[0]):
            words.pop(0)
        alpha = [w for w in words if re.search(r"[a-zA-Z]", w)]
        if len(alpha) >= 4 and not STOP_SEG.match(s):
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
    t = t[0].upper() + t[1:]
    return t


def domain(url):
    try:
        h = urllib.parse.urlparse(url).hostname or ""
    except ValueError:
        return ""
    return re.sub(r"^(www\d?|m|amp|mobile)\.", "", h)


# ---------- aggregation ----------
def aggregate(raw_zip):
    z = zipfile.ZipFile(io.BytesIO(raw_zip))
    text = z.read(z.namelist()[0]).decode("utf-8", "replace")
    acc = collections.defaultdict(lambda: [0.0, 0, 0, 0])  # tone*w, w, events, conflict-w
    stories = collections.defaultdict(dict)  # iso -> url -> [articles, tone*art, title]
    g = [0.0, 0, 0]
    for line in text.splitlines():
        r = line.split("\t")
        if len(r) < 58:
            continue
        try:
            tone = float(r[C_TONE])
            w = int(r[C_NART])
            quad = int(r[C_QUAD])
        except ValueError:
            continue
        if w <= 0 or not math.isfinite(tone):
            continue
        g[0] += tone * w
        g[1] += w
        g[2] += 1
        iso = FIPS2ISO.get(r[C_GEO])
        if not iso:
            continue
        a = acc[iso]
        a[0] += tone * w
        a[1] += w
        a[2] += 1
        if quad >= 3:
            a[3] += w
        url = r[C_URL].strip()
        if url.startswith("http"):
            s = stories[iso].get(url)
            if s is None:
                s = stories[iso][url] = [0, 0.0]
            s[0] += w
            s[1] += tone * w
    countries = {}
    for iso, (tw, w, ev, cw) in acc.items():
        entry = {"t": round(tw / w, 3), "n": w, "e": ev, "c": round(cw / w, 3)}
        # pick stories
        cand = []
        for url, (n, tw2) in stories[iso].items():
            title = slug_title(url)
            if title:
                cand.append((n, tw2 / n, url, title))
        cand.sort(key=lambda x: -x[0])
        picked, seen_dom, seen_t = [], set(), set()
        for n, t, url, title in cand:
            d = domain(url)
            key = title.lower()[:40]
            if d in seen_dom or key in seen_t:
                continue
            picked.append([title, url, d, round(t, 1)])
            seen_dom.add(d)
            seen_t.add(key)
            if len(picked) == 3:
                break
        entry["h"] = picked
        if cand:
            pool = [c for c in cand if c[0] >= 2] or cand
            hi = max(pool, key=lambda x: x[1])
            lo = min(pool, key=lambda x: x[1])
            entry["b"] = [hi[3], hi[2], domain(hi[2]), round(hi[1], 1)]
            entry["d"] = [lo[3], lo[2], domain(lo[2]), round(lo[1], 1)]
        countries[iso] = entry
    return {"global": {"t": round(g[0] / g[1], 3), "n": g[1], "e": g[2]}, "countries": countries}


# ---------- history ----------
def load_history():
    p = DATA / "history.json"
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    return {"dates": [], "global": {"t": [], "n": []}, "countries": {}}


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=WINDOW)
    ap.add_argument("--max-new", type=int, default=999, help="cap downloads per run")
    args = ap.parse_args()

    DAYS.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(dt.timezone.utc).date()
    wanted = [(today - dt.timedelta(days=i)).isoformat() for i in range(args.days, -1, -1)]
    new = 0
    for d in wanted:
        f = DAYS / f"{d}.json"
        if f.exists():
            continue
        if new >= args.max_new:
            break
        url = URL.format(d=d.replace("-", ""))
        try:
            raw = fetch(url)
        except RuntimeError as e:
            log("  skip:", e)
            continue
        if raw is None:
            log(f"{d}: not published (yet)")
            continue
        try:
            day = aggregate(raw)
        except (zipfile.BadZipFile, KeyError, ZeroDivisionError) as e:
            log(f"{d}: bad file ({e}), skipping")
            continue
        day["date"] = d
        f.write_text(json.dumps(day, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        new += 1
        log(f"{d}: {len(day['countries'])} countries, {day['global']['n']} articles, tone {day['global']['t']}")

    # prune per-day files outside the window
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
    names = {v["iso"]: v["name"] for v in TABLE.values()}
    latest = {
        "date": hist["dates"][-1],
        "first": hist["dates"][0],
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "days": len(hist["dates"]),
    }
    (DATA / "latest.json").write_text(json.dumps(latest), encoding="utf-8")
    log(f"history: {len(hist['dates'])} days ({hist['dates'][0]} .. {hist['dates'][-1]}), {new} new")
    return 0


if __name__ == "__main__":
    sys.exit(main())
