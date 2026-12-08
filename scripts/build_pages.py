"""Build-time share assets (not committed; regenerated on every deploy).

  site/og/latest.png, site/og/YYYY-MM-DD.png   1200x630 world cards
  site/og/c/<iso>.png                          1200x630 country cards (latest day)
  site/d/YYYY-MM-DD/index.html                 per-date share page
  site/c/<iso>/index.html                      per-country share page
  site/sitemap.xml

Needs Pillow. Run after update.py.
"""
import datetime as dt, html, json, math, shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
DATA = SITE / "data"
FONTS = ROOT / "scripts" / "fonts"
URL = "https://mood.smartism.art/"
HOST = "mood.smartism.art"
MIN_N = 40
RANK_N = 500
SPAN = 2.5
THE = set("NL US GB PH BS GM CZ CD CF DO AE MV MH SB KY FK FO VA CK TC VG VI KM SC".split())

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


def mix(c, bg, f):
    return tuple(round(a * f + b * (1 - f)) for a, b in zip(c, bg))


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


def fmt_tone(v):
    return f"{v:+.2f}".replace("-", "−")


# ---- geometry ----
def parse_rings(d):
    rings = []
    for part in d.split("M")[1:]:
        pts = []
        for xy in part.rstrip("Z").split("L"):
            x, y = xy.split(" ")
            pts.append((float(x), float(y)))
        if len(pts) >= 3:
            rings.append(pts)
    return rings


_fonts = {}


def font(name, size):
    key = (name, size)
    if key not in _fonts:
        f = ImageFont.truetype(str(FONTS / name), size)
        if name == "LibreFranklin.ttf":
            try:
                f.set_variation_by_axes([450])
            except Exception:
                pass
        _fonts[key] = f
    return _fonts[key]


BG = (11, 14, 19)
OCEAN = (18, 24, 33)
INK = (237, 232, 222)
INK2 = (201, 195, 182)
MUTED = (143, 138, 128)
NODATA = (26, 32, 41)
SS = 2


def tone_at(hist, iso, i):
    h = hist["countries"].get(iso)
    if h and h["n"][i] >= MIN_N and h["t"][i] is not None:
        return h["t"][i]
    return None


def ranked(hist, i, names):
    out = [(iso, h["t"][i]) for iso, h in hist["countries"].items()
           if iso in names and h["n"][i] >= RANK_N and h["t"][i] is not None]
    return sorted(out, key=lambda x: -x[1])


def legend(dr, lx, ly, lw):
    for i in range(lw):
        dr.line([(lx + i, ly), (lx + i, ly + 8 * SS)], fill=RAMP[round(i / (lw - 1) * 100)])
    tiny = font("LibreFranklin.ttf", 17 * SS)
    dr.text((lx, ly + 16 * SS), "darker", font=tiny, fill=MUTED)
    dr.text((lx + lw, ly + 16 * SS), "brighter", font=tiny, fill=MUTED, anchor="ra")


def finish(img, out):
    img = img.resize((img.width // SS, img.height // SS), Image.LANCZOS)
    img = img.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    img.save(out, optimize=True)


def long_date(d):
    d = dt.date.fromisoformat(d)
    return f"{d.strftime('%A')} {d.day} {d.strftime('%B %Y')}"


def short_date(d):
    d = dt.date.fromisoformat(d)
    return f"{d.day} {d.strftime('%b')}"


def render_world(geo, shapes, hist, idx, names, out):
    W, H = 1200 * SS, 630 * SS
    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)
    mean, sd = gstats(hist)
    gt = hist["global"]["t"][idx]
    word = MOODS[mood_index((gt - mean) / sd)]
    mood_col = color(mean + (gt - mean) * (SPAN / max(sd * 2.2, 0.3)), mean)

    vw, vh = geo["w"], geo["view"][3]
    mw = 960 * SS
    s = mw / vw
    ox, oy = (W - mw) / 2, H - vh * s - 10 * SS
    dr.polygon([(ox + x * s, oy + y * s) for x, y in parse_rings(geo["sphere"])[0]], fill=OCEAN)
    for iso, rings, _ in shapes:
        t = tone_at(hist, iso, idx)
        fill = color(t, mean) if t is not None else NODATA
        for r in rings:
            dr.polygon([(ox + x * s, oy + y * s) for x, y in r], fill=fill, outline=BG, width=1)

    serif = font("SourceSerif4Display-Regular.ttf", 78 * SS)
    italic = font("SourceSerif4Display-Italic.ttf", 78 * SS)
    small = font("LibreFranklin.ttf", 22 * SS)
    brand = font("SourceSerif4Display-Regular.ttf", 30 * SS)
    tiny = font("LibreFranklin.ttf", 17 * SS)
    x0, y0 = 64 * SS, 46 * SS
    dr.text((x0, y0), "The Planet’s Mood", font=brand, fill=INK)
    dr.text((W - 64 * SS, y0 + 10 * SS), f"{long_date(hist['dates'][idx])}  ·  the tone of the world’s news",
            font=small, fill=MUTED, anchor="ra")
    latest = idx == len(hist["dates"]) - 1
    d = dt.date.fromisoformat(hist["dates"][idx])
    fresh = latest and d >= dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)
    pre = ("Today the planet feels " if fresh else
           f"On {d.strftime('%A')} the planet felt " if latest else "That day the planet felt ")
    size = 78
    while size > 48 and dr.textlength(pre + word + ".", font=font("SourceSerif4Display-Regular.ttf", size * SS)) > W - 128 * SS:
        size -= 2
    serif = font("SourceSerif4Display-Regular.ttf", size * SS)
    italic = font("SourceSerif4Display-Italic.ttf", size * SS)
    y1 = 100 * SS + (78 - size) * SS // 2
    dr.text((x0, y1), pre, font=serif, fill=INK)
    wp = dr.textlength(pre, font=serif)
    dr.text((x0 + wp, y1), word, font=italic, fill=mood_col)
    dr.text((x0 + wp + dr.textlength(word, font=italic), y1), ".", font=serif, fill=INK)

    legend(dr, 64 * SS, H - 58 * SS, 220 * SS)
    rk = ranked(hist, idx, names)
    if len(rk) >= 2:
        line = f"Brightest: {names[rk[0][0]]}   ·   Darkest: {names[rk[-1][0]]}"
        dr.text((W - 64 * SS, H - 74 * SS), line, font=tiny, fill=INK2, anchor="ra")
    dr.text((W - 64 * SS, H - 46 * SS), f"world tone {fmt_tone(gt)}  ·  {HOST}", font=tiny, fill=MUTED, anchor="ra")
    finish(img, out)
    return word


def fit_text(dr, text, name, start, maxw):
    size = start
    while size > 30:
        f = font(name, size * SS)
        if dr.textlength(text, font=f) <= maxw:
            return f
        size -= 4
    return font(name, 30 * SS)


def render_country(geo, shapes, hist, iso, names, out):
    W, H = 1200 * SS, 630 * SS
    idx = len(hist["dates"]) - 1
    mean, _ = gstats(hist)
    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)
    c = next(c for c in geo["countries"] if c["id"] == iso)
    t = tone_at(hist, iso, idx)

    # map crop on the right
    cx0, cw, ch = 600 * SS, 600 * SS, H
    dr.rectangle([cx0, 0, W, H], fill=OCEAN)
    s = math.sqrt(0.05 * cw * ch / max(c["a"], 0.4))
    s = max(cw / 520, min(cw / 70, s))
    mx, my = c["c"]
    ox, oy = cx0 + cw / 2 - mx * s, ch / 2 - my * s
    sel_rings = None
    for code, rings, (x0, y0, x1, y1) in shapes:
        if ox + x1 * s < cx0 or ox + x0 * s > W or oy + y1 * s < 0 or oy + y0 * s > H:
            continue
        tt = tone_at(hist, code, idx)
        fill = color(tt, mean) if tt is not None else NODATA
        if code != iso:
            fill = mix(fill, OCEAN, 0.5)
        else:
            sel_rings = rings
        for r in rings:
            dr.polygon([(ox + x * s, oy + y * s) for x, y in r], fill=fill, outline=BG, width=SS)
    if sel_rings:
        for r in sel_rings:
            pts = [(ox + x * s, oy + y * s) for x, y in r]
            dr.line(pts + [pts[0]], fill=INK, width=3 * SS, joint="curve")
    if c["a"] < 6:  # tiny country: mark it
        px, py = ox + mx * s, oy + my * s
        dr.ellipse([px - 14 * SS, py - 14 * SS, px + 14 * SS, py + 14 * SS], outline=INK, width=3 * SS)
    dr.rectangle([0, 0, cx0 - 1, H], fill=BG)  # keep the text side clean

    x0 = 64 * SS
    dr.text((x0, 46 * SS), "The Planet’s Mood", font=font("SourceSerif4Display-Regular.ttf", 30 * SS), fill=INK)
    dr.text((x0, 120 * SS), "How the world’s news talks about", font=font("LibreFranklin.ttf", 24 * SS), fill=MUTED)
    nm = ("the " + names[iso]) if iso in THE else names[iso]
    f = fit_text(dr, nm, "SourceSerif4Display-Regular.ttf", 92, 480 * SS)
    dr.text((x0, 150 * SS), nm, font=f, fill=INK)
    big = font("LibreFranklin.ttf", 64 * SS)
    small = font("LibreFranklin.ttf", 22 * SS)
    y = 290 * SS
    if t is not None:
        dr.rounded_rectangle([x0, y + 10 * SS, x0 + 52 * SS, y + 62 * SS], radius=12 * SS, fill=color(t, mean))
        dr.text((x0 + 72 * SS, y), fmt_tone(t), font=big, fill=INK)
        rel = t - hist["global"]["t"][idx]
        dr.text((x0 + 72 * SS, y + 78 * SS),
                f"{abs(rel):.2f} {'brighter' if rel >= 0 else 'darker'} than the world, {short_date(hist['dates'][idx])}",
                font=small, fill=INK2)
        rk = [c for c, _ in ranked(hist, idx, names)]
        if iso in rk and len(rk) >= 20:
            k = rk.index(iso) + 1
            j = len(rk) - k + 1
            pos = ("The brightest" if k == 1 else f"#{k} brightest" if k <= 10 else
                   "The darkest" if j == 1 else f"#{j} darkest" if j <= 10 else None)
            if pos:  # only the top and bottom ten: the middle of the pack says little
                dr.text((x0 + 72 * SS, y + 110 * SS), f"{pos} of {len(rk)} countries that day",
                        font=small, fill=MUTED)
    else:
        dr.text((x0, y + 20 * SS), f"Too little coverage on {short_date(hist['dates'][idx])}", font=small, fill=INK2)
    # sparkline, last 60 days
    h = hist["countries"][iso]
    vals = [(v if n >= MIN_N else None) for v, n in zip(h["t"][-60:], h["n"][-60:])]
    nums = [v for v in vals if v is not None]
    if len(nums) >= 5:
        sx, sy, sw, sh = x0, 452 * SS, 470 * SS, 64 * SS
        lo, hi = min(nums + [mean]), max(nums + [mean])
        if hi - lo < 0.5:
            lo, hi = (lo + hi) / 2 - 0.25, (lo + hi) / 2 + 0.25
        X = lambda i: sx + i / max(1, len(vals) - 1) * sw
        Y = lambda v: sy + sh - (v - lo) / (hi - lo) * sh
        by = Y(mean)
        for xx in range(int(sx), int(sx + sw), 10 * SS):
            dr.line([(xx, by), (xx + 4 * SS, by)], fill=(47, 55, 67), width=SS)
        seg = []
        for i, v in enumerate(vals):
            if v is None:
                if len(seg) > 1:
                    dr.line(seg, fill=INK2, width=2 * SS, joint="curve")
                seg = []
            else:
                seg.append((X(i), Y(v)))
        if len(seg) > 1:
            dr.line(seg, fill=INK2, width=2 * SS, joint="curve")
        if vals[-1] is not None:
            px, py = X(len(vals) - 1), Y(vals[-1])
            dr.ellipse([px - 5 * SS, py - 5 * SS, px + 5 * SS, py + 5 * SS], fill=INK)
        dr.text((sx, sy + sh + 12 * SS), "last 60 days  ·  dashed line: world norm",
                font=font("LibreFranklin.ttf", 16 * SS), fill=MUTED)
    dr.text((x0, H - 50 * SS), HOST, font=font("LibreFranklin.ttf", 17 * SS), fill=MUTED)
    finish(img, out)


STUB = """<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="robots" content="noindex, follow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="The Planet's Mood">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{img}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{title}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{img}">
<meta name="theme-color" content="#0b0e13">
<link rel="icon" href="../../favicon.svg" type="image/svg+xml">
<style>body{{background:#0b0e13;color:#ede8de;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0}}a{{color:inherit}}</style>
<script>(function(){{var q=new URLSearchParams(location.search);{set}location.replace("../../?"+q.toString()+location.hash);}})();</script>
</head><body><p><a href="../../?{qs}">{title}</a></p></body></html>
"""


def stub(path, title, desc, url, img, alt, params):
    sets = "".join(f'if(!q.has("{k}"))q.set("{k}","{v}");' for k, v in params.items())
    qs = "&amp;".join(f"{k}={v}" for k, v in params.items())
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(STUB.format(title=html.escape(title), desc=html.escape(desc), url=url, img=img,
                                alt=html.escape(alt), set=sets, qs=qs), encoding="utf-8")


def main():
    geo = json.loads((DATA / "geo.json").read_text(encoding="utf-8"))
    hist = json.loads((DATA / "history.json").read_text(encoding="utf-8"))
    names = {c["id"]: c["n"] for c in geo["countries"]}
    shapes = []
    for c in sorted(geo["countries"], key=lambda c: -c["a"]):
        rings = parse_rings(c["d"])
        xs = [x for r in rings for x, _ in r] or [c["c"][0]]
        ys = [y for r in rings for _, y in r] or [c["c"][1]]
        shapes.append((c["id"], rings, (min(xs), min(ys), max(xs), max(ys))))

    for d in ("og", "d", "c"):
        shutil.rmtree(SITE / d, ignore_errors=True)
    og = SITE / "og"
    (og / "c").mkdir(parents=True)
    dates = hist["dates"]
    last = len(dates) - 1
    words = {}
    for i, d in enumerate(dates):
        words[d] = render_world(geo, shapes, hist, i, names, og / f"{d}.png")
    shutil.copy(og / f"{dates[last]}.png", og / "latest.png")
    print("world cards:", len(dates), "latest:", words[dates[last]])

    for i, d in enumerate(dates):
        tone = hist["global"]["t"][i]
        nice = long_date(d)
        stub(SITE / "d" / d / "index.html", f"On {nice} the planet felt {words[d]}",
             f"The world's news had an average tone of {fmt_tone(tone)} that day. See how it felt, country by country.",
             f"{URL}d/{d}/", f"{URL}og/{d}.png", f"World map of news tone on {nice}", {"date": d})

    n_c = 0
    for iso in hist["countries"]:
        if iso not in names:
            continue
        nm = names[iso]
        the = ("the " + nm) if iso in THE else nm
        t = tone_at(hist, iso, last)
        if t is not None:
            rel = t - hist["global"]["t"][last]
            rk = [c for c, _ in ranked(hist, last, names)]
            extra = ""
            if iso in rk and len(rk) >= 20:
                k = rk.index(iso) + 1
                j = len(rk) - k + 1
                if k <= 10 or j <= 10:
                    extra = (f" {'The' if min(k, j) == 1 else '#' + str(min(k, j))} "
                             f"{'brightest' if k <= 10 else 'darkest'} of {len(rk)} countries that day.")
            desc = (f"News about {the} had a tone of {fmt_tone(t)} on {short_date(hist['dates'][last])}, "
                    f"{abs(rel):.2f} {'brighter' if rel >= 0 else 'darker'} than the world.{extra} See the stories behind it.")
        else:
            desc = f"How the world's news talks about {the}, day by day."
        render_country(geo, shapes, hist, iso, names, og / "c" / f"{iso.lower()}.png")
        stub(SITE / "c" / iso.lower() / "index.html", f"How the world’s news talks about {the}", desc,
             f"{URL}c/{iso.lower()}/", f"{URL}og/c/{iso.lower()}.png", f"News tone card for {nm}",
             {"country": iso.lower()})
        n_c += 1
    print("country cards:", n_c)

    urls = [URL] + [f"{URL}?date={d}" for d in dates[-30:]] + \
           [f"{URL}?country={i.lower()}" for i in sorted(hist["countries"]) if i in names]
    (SITE / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"<url><loc>{html.escape(u)}</loc></url>\n" for u in urls) + "</urlset>\n", encoding="utf-8")


if __name__ == "__main__":
    main()
