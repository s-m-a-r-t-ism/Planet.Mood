"""Render share images (Open Graph) and static permalink stubs.

  site/og/latest.png, site/og/YYYY-MM-DD.png   1200x630 map cards
  site/d/YYYY-MM-DD/index.html                 per-date share page
  site/c/<iso>/index.html                      per-country share page
  site/sitemap.xml

Needs Pillow. Run after update.py.
"""
import json, math, re, sys, html
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
DATA = SITE / "data"
FONTS = ROOT / "scripts" / "fonts"
URL = "https://s-m-a-r-t-ism.github.io/Planet.Mood/"
MIN_N = 40
THE = set("NL US GB PH BS GM CZ CD CF DO AE MV MH SB KY FK FO VA CK TC VG VI KM SC".split())
SPAN = 2.5

# ---- colour ramp: identical to app.js (OKLab between stops) ----
STOPS = ["#f0673a", "#c9784f", "#8a7f70", "#5b8fa0", "#4fcfe6"]


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _delin(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def to_lab(h):
    r, g, b = (_lin(int(h[i:i + 2], 16) / 255) for i in (1, 3, 5))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)


def from_lab(L, a, b):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    rgb = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
           -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
           -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
    return tuple(round(min(1, max(0, _delin(v))) * 255) for v in rgb)


LABS = [to_lab(h) for h in STOPS]
RAMP = []
for i in range(101):
    x = i / 100 * (len(LABS) - 1)
    j = min(len(LABS) - 2, int(x))
    f = x - j
    RAMP.append(from_lab(*(LABS[j][k] + (LABS[j + 1][k] - LABS[j][k]) * f for k in range(3))))


def color(tone, norm):
    x = max(-1, min(1, (tone - norm) / SPAN))
    return RAMP[round((x + 1) * 50)]


MOODS = ["grim", "gloomy", "uneasy", "steady", "hopeful", "bright"]


def mood_index(z):
    for i, th in enumerate([-1.6, -0.75, -0.2, 0.35, 1.1]):
        if z < th:
            return i
    return 5


def gstats(hist):
    ts = hist["global"]["t"]
    mean = sum(ts) / len(ts)
    sd = math.sqrt(sum((v - mean) ** 2 for v in ts) / max(1, len(ts) - 1)) or 0.2
    return mean, sd


# ---- geometry ----
def parse_rings(d):
    rings = []
    for part in d.split("M")[1:]:
        part = part.rstrip("Z")
        pts = []
        for xy in part.split("L"):
            x, y = xy.split(" ")
            pts.append((float(x), float(y)))
        if len(pts) >= 3:
            rings.append(pts)
    return rings


def font(name, size):
    f = ImageFont.truetype(str(FONTS / name), size)
    if name == "InstrumentSans.ttf":
        try:
            f.set_variation_by_axes([100, 500])
        except Exception:
            pass
    return f


BG = (11, 14, 19)
INK = (237, 232, 222)
MUTED = (143, 138, 128)
NODATA = (26, 32, 41)


def render(geo, hist, idx, out):
    SS = 2
    W, H = 1200 * SS, 630 * SS
    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)
    mean, sd = gstats(hist)
    norm = mean
    gt = hist["global"]["t"][idx]
    z = (gt - mean) / sd
    word = MOODS[mood_index(z)]
    mood_col = color(norm + (gt - mean) * (SPAN / max(sd * 2.2, 0.3)), norm)

    # map
    vw, vh = geo["w"], geo["view"][3]
    mw = 960 * SS
    s = mw / vw
    ox, oy = (W - mw) / 2, H - vh * s - 10 * SS
    sph = parse_rings(geo["sphere"])[0]
    dr.polygon([(ox + x * s, oy + y * s) for x, y in sph], fill=(17, 23, 31))
    for c in sorted(geo["countries"], key=lambda c: -c["a"]):
        h = hist["countries"].get(c["id"])
        t = None
        if h and h["n"][idx] >= MIN_N and h["t"][idx] is not None:
            t = h["t"][idx]
        fill = color(t, norm) if t is not None else NODATA
        for r in parse_rings(c["d"]):
            dr.polygon([(ox + x * s, oy + y * s) for x, y in r], fill=fill, outline=BG, width=1)
    # text
    serif = font("InstrumentSerif-Regular.ttf", 78 * SS)
    italic = font("InstrumentSerif-Italic.ttf", 78 * SS)
    small = font("InstrumentSans.ttf", 22 * SS)
    brand = font("InstrumentSerif-Regular.ttf", 30 * SS)
    x0, y0 = 64 * SS, 46 * SS
    dr.text((x0, y0), "The Planet’s Mood", font=brand, fill=INK)
    import datetime as dt
    d = dt.date.fromisoformat(hist["dates"][idx])
    ds = f"{d.strftime('%A')} {d.day} {d.strftime('%B %Y')}  ·  the tone of the world’s news"
    dr.text((W - 64 * SS, y0 + 10 * SS), ds, font=small, fill=MUTED, anchor="ra")
    latest = idx == len(hist["dates"]) - 1
    pre = "Today the planet feels " if latest else "That day the planet felt "
    y1 = 100 * SS
    dr.text((x0, y1), pre, font=serif, fill=INK)
    wpre = dr.textlength(pre, font=serif)
    dr.text((x0 + wpre, y1), word, font=italic, fill=mood_col)
    dr.text((x0 + wpre + dr.textlength(word, font=italic), y1), ".", font=serif, fill=INK)

    # legend bottom-left
    lx, ly, lw = 64 * SS, H - 58 * SS, 220 * SS
    for i in range(lw):
        c = RAMP[round(i / (lw - 1) * 100)]
        dr.line([(lx + i, ly), (lx + i, ly + 8 * SS)], fill=c)
    tiny = font("InstrumentSans.ttf", 17 * SS)
    dr.text((lx, ly + 16 * SS), "darker", font=tiny, fill=MUTED)
    dr.text((lx + lw, ly + 16 * SS), "brighter", font=tiny, fill=MUTED, anchor="ra")
    tone_s = f"{gt:+.2f}".replace("-", "−")
    dr.text((W - 64 * SS, H - 50 * SS), f"world tone {tone_s}  ·  s-m-a-r-t-ism.github.io/Planet.Mood",
            font=tiny, fill=MUTED, anchor="ra")

    img = img.resize((1200, 630), Image.LANCZOS)
    img = img.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    img.save(out, optimize=True)
    return word


STUB = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Planet's Mood">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{img}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{img}">
<meta name="theme-color" content="#0b0e13">
<link rel="icon" href="../../favicon.svg" type="image/svg+xml">
<style>body{{background:#0b0e13;color:#ede8de;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh}}a{{color:inherit}}</style>
<script>(function(){{var q=new URLSearchParams(location.search);{set}location.replace("../../?"+q.toString());}})();</script>
</head><body><p><a href="../../?{qs}">{title}</a></p></body></html>
"""


def stub(path, title, desc, url, img, params):
    sets = "".join(f'if(!q.has("{k}"))q.set("{k}","{v}");' for k, v in params.items())
    qs = "&amp;".join(f"{k}={v}" for k, v in params.items())
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(STUB.format(title=html.escape(title), desc=html.escape(desc), url=url, img=img, set=sets, qs=qs),
                    encoding="utf-8")


def main():
    geo = json.loads((DATA / "geo.json").read_text(encoding="utf-8"))
    hist = json.loads((DATA / "history.json").read_text(encoding="utf-8"))
    names = {c["id"]: c["n"] for c in geo["countries"]}
    og = SITE / "og"
    og.mkdir(exist_ok=True)
    dates = hist["dates"]
    last = len(dates) - 1
    mean, sd = gstats(hist)
    words = {}
    for i, d in enumerate(dates):
        p = og / f"{d}.png"
        if not p.exists() or i >= last - 1:
            words[d] = render(geo, hist, i, p)
            print("og", d, words[d])
        else:
            words[d] = MOODS[mood_index((hist["global"]["t"][i] - mean) / sd)]
    # latest card is a copy of the newest date card
    (og / "latest.png").write_bytes((og / f"{dates[last]}.png").read_bytes())
    for p in og.glob("*.png"):
        if p.stem != "latest" and p.stem not in dates:
            p.unlink()

    # date stubs
    keep = set()
    for i, d in enumerate(dates):
        tone = hist["global"]["t"][i]
        title = f"{d}: the planet felt {words[d]} · The Planet's Mood"
        desc = f"On {d} the world's news had an average tone of {tone:+.2f}. See how the news felt, country by country."
        stub(SITE / "d" / d / "index.html", title, desc, f"{URL}d/{d}/", f"{URL}og/{d}.png", {"date": d})
        keep.add(d)
    for p in (SITE / "d").iterdir():
        if p.name not in keep:
            for f in p.iterdir():
                f.unlink()
            p.rmdir()

    # country stubs (latest values in the description)
    for iso, h in hist["countries"].items():
        if iso not in names:
            continue
        n = h["n"][last]
        t = h["t"][last]
        nm = names[iso]
        if iso in THE:
            nm = "the " + nm
        if t is not None and n >= MIN_N:
            rel = t - hist["global"]["t"][last]
            desc = (f"News about {nm} today has a tone of {t:+.2f}, "
                    f"{abs(rel):.2f} {'brighter' if rel >= 0 else 'darker'} than the world. See the stories behind it.")
        else:
            desc = f"How the world's news talks about {nm}, day by day."
        stub(SITE / "c" / iso.lower() / "index.html", f"{names[iso]} in the news · The Planet's Mood", desc,
             f"{URL}c/{iso.lower()}/", f"{URL}og/latest.png", {"country": iso.lower()})

    # sitemap
    urls = [URL] + [f"{URL}d/{d}/" for d in dates[-30:]] + [f"{URL}c/{i.lower()}/" for i in sorted(hist["countries"]) if i in names]
    (SITE / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"<url><loc>{u}</loc></url>\n" for u in urls) + "</urlset>\n", encoding="utf-8")
    print("pages done:", len(dates), "dates,", len(hist["countries"]), "countries")


if __name__ == "__main__":
    main()
