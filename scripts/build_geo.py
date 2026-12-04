"""One-off build: turn world-atlas (Natural Earth 1:50m) TopoJSON into
pre-projected SVG paths (Equal Earth) + a FIPS->ISO country table.

Run:  python scripts/build_geo.py raw/countries-50m.json raw/fips.txt
Writes site/data/geo.json and scripts/countries.json
Needs: pycountry (build time only).
"""
import json, math, re, sys, unicodedata
from pathlib import Path

import pycountry

ROOT = Path(__file__).resolve().parent.parent
W = 1000.0  # viewBox width

# ---------- Equal Earth projection ----------
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
M = math.sqrt(3) / 2


def ee(lon, lat):
    l = math.radians(lon)
    p = math.radians(lat)
    th = math.asin(M * math.sin(p))
    t2 = th * th
    t6 = t2 * t2 * t2
    x = l * math.cos(th) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
    y = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return x, y


XMAX = ee(180, 0)[0]
YMAX = ee(0, 90)[1]
S = W / (2 * XMAX)
H = round(2 * YMAX * S, 1)


def proj(lon, lat):
    x, y = ee(lon, lat)
    return (x + XMAX) * S, (YMAX - y) * S


# ---------- TopoJSON decode ----------
def decode_arcs(topo):
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    out = []
    for arc in topo["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * sx + tx, y * sy + ty))
        out.append(pts)
    return out


def ring(arcs, idxs):
    pts = []
    for i in idxs:
        a = arcs[i] if i >= 0 else arcs[~i][::-1]
        pts.extend(a if not pts else a[1:])
    return pts


def polys(geom, arcs):
    if geom["type"] == "Polygon":
        return [[ring(arcs, r) for r in geom["arcs"]]]
    if geom["type"] == "MultiPolygon":
        return [[ring(arcs, r) for r in p] for p in geom["arcs"]]
    return []


def clip_half(pts, keep, x):
    """Sutherland-Hodgman clip of a closed lon/lat ring against a vertical line."""
    out = []
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        ia, ib = keep(a[0]), keep(b[0])
        if ia:
            out.append(a)
        if ia != ib:
            f = (x - a[0]) / (b[0] - a[0]) if b[0] != a[0] else 0.0
            out.append((x, a[1] + (b[1] - a[1]) * f))
    if out and out[0] != out[-1]:
        out.append(out[0])
    return out


def split_antimeridian(r):
    """Rings that cross +-180 are stored continuous by world-atlas (d3 cuts them
    at render time). Unwrap, clip at the antimeridian and shift the overflow."""
    if not any(abs(r[i + 1][0] - r[i][0]) > 180 for i in range(len(r) - 1)):
        return [r]
    off = 0.0
    u = [r[0]]
    for i in range(1, len(r)):
        d = r[i][0] - r[i - 1][0]
        if d > 180:
            off -= 360
        elif d < -180:
            off += 360
        u.append((r[i][0] + off, r[i][1]))
    lo, hi = min(p[0] for p in u), max(p[0] for p in u)
    pieces = []
    if hi > 180:
        a = clip_half(u, lambda x: x <= 180, 180.0)
        b = [(x - 360, y) for x, y in clip_half(u, lambda x: x >= 180, 180.0)]
    elif lo < -180:
        a = clip_half(u, lambda x: x >= -180, -180.0)
        b = [(x + 360, y) for x, y in clip_half(u, lambda x: x <= -180, -180.0)]
    else:
        return [r]
    for p in (a, b):
        if len(p) >= 4:
            pieces.append([(max(-180, min(180, x)), y) for x, y in p])
    return pieces


def simplify(pts, tol):
    """Radial distance + collinearity drop on projected points."""
    if len(pts) < 4:
        return pts
    out = [pts[0]]
    for p in pts[1:-1]:
        q = out[-1]
        if (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 >= tol * tol:
            out.append(p)
    out.append(pts[-1])
    return out


def ring_area(pts):
    s = 0.0
    for i in range(len(pts) - 1):
        s += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1]
    return s / 2


def fmt(v):
    s = f"{v:.1f}"
    return s[:-2] if s.endswith(".0") else s


# ---------- names ----------
def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)", "", s)
    s = s.replace("&", "and").replace("saint", "st").replace("st.", "st")
    s = re.sub(r"[^a-z]", "", s)
    return s


# world-atlas name -> FIPS 10-4 (where names don't auto-match)
FIPS_OVERRIDE = {
    "Bahamas": "BF", "Bosnia and Herz.": "BK", "Brunei": "BX", "Central African Rep.": "CT",
    "Côte d'Ivoire": "IV", "Dem. Rep. Congo": "CG", "Congo": "CF", "Czechia": "EZ",
    "Dominican Rep.": "DR", "Eq. Guinea": "EK", "eSwatini": "WZ", "Falkland Is.": "FK",
    "Fr. S. Antarctic Lands": "FS", "Gambia": "GA", "Myanmar": "BM", "North Korea": "KN",
    "South Korea": "KS", "Laos": "LA", "Macedonia": "MK", "North Macedonia": "MK",
    "Micronesia": "FM", "Palestine": "WE", "Russia": "RS", "S. Sudan": "OD",
    "Solomon Is.": "BP", "Syria": "SY", "Taiwan": "TW", "Tanzania": "TZ",
    "Timor-Leste": "TT", "United States of America": "US", "United Kingdom": "UK",
    "Vietnam": "VM", "W. Sahara": "WI", "Iran": "IR", "Bolivia": "BL", "Venezuela": "VE",
    "Moldova": "MD", "Vatican": "VT", "Cabo Verde": "CV", "Kosovo": "KV",
    "Somaliland": "SO", "N. Cyprus": "CY", "Turkey": "TU", "Türkiye": "TU",
    "Faeroe Is.": "FO", "Cayman Is.": "CJ", "Cook Is.": "CW", "Marshall Is.": "RM",
    "N. Mariana Is.": "CQ", "Pitcairn Is.": "PC", "S. Geo. and the Is.": "SX",
    "St-Barthélemy": "TB", "St-Martin": "RN", "St. Pierre and Miquelon": "SB",
    "St. Kitts and Nevis": "SC", "St. Vin. and Gren.": "VC", "U.S. Virgin Is.": "VQ",
    "British Virgin Is.": "VI", "Turks and Caicos Is.": "TK", "Wallis and Futuna Is.": "WF",
    "Heard I. and McDonald Is.": "HM", "Br. Indian Ocean Ter.": "IO", "Antigua and Barb.": "AC",
    "São Tomé and Principe": "TP", "Sint Maarten": "NN", "Curaçao": "UC", "Åland": "FI",
    "Fr. Polynesia": "FP", "Norfolk Island": "NF", "Macao": "MC", "Hong Kong": "HK",
    "Slovakia": "LO", "Guinea-Bissau": "PU", "Guinea": "GV", "Niger": "NG", "Nigeria": "NI",
    "Ashmore and Cartier Is.": "AT", "Indian Ocean Ter.": None, "Siachen Glacier": None,
    "Antarctica": None,
}
ISO_OVERRIDE = {"Åland": "FI", "Kosovo": "XK", "Somaliland": "SO", "N. Cyprus": "CY"}


def main(topo_path, fips_path):
    topo = json.load(open(topo_path, encoding="utf-8"))
    arcs = decode_arcs(topo)
    fips = {}
    for line in open(fips_path, encoding="utf-8", errors="replace"):
        if "\t" in line:
            c, n = line.rstrip("\n").split("\t", 1)
            fips[c.strip()] = n.strip()
    fips_by_norm = {norm(n): c for c, n in fips.items()}
    fips_by_norm.update({norm(n.split(",")[0]): c for c, n in fips.items()})

    feats = {}
    unmatched = []
    for g in topo["objects"]["countries"]["geometries"]:
        name = g["properties"]["name"]
        if name in FIPS_OVERRIDE and FIPS_OVERRIDE[name] is None:
            continue
        num = g.get("id")
        iso = ISO_OVERRIDE.get(name)
        if not iso and num:
            c = pycountry.countries.get(numeric=num)
            iso = c.alpha_2 if c else None
        if not iso:
            unmatched.append(("iso", name))
            continue
        f = FIPS_OVERRIDE.get(name)
        if not f:
            cands = [name]
            c = pycountry.countries.get(alpha_2=iso)
            if c:
                cands += [c.name, getattr(c, "common_name", ""), getattr(c, "official_name", "")]
            for cn in cands:
                if cn and norm(cn) in fips_by_norm:
                    f = fips_by_norm[norm(cn)]
                    break
        if not f:
            unmatched.append(("fips", name, iso))
        c = pycountry.countries.get(alpha_2=iso)
        disp = {"XK": "Kosovo"}.get(iso) or (getattr(c, "common_name", None) or c.name if c else name)
        disp = {"Korea, Republic of": "South Korea", "Korea, Democratic People's Republic of": "North Korea",
                "Iran, Islamic Republic of": "Iran", "Russian Federation": "Russia",
                "Syrian Arab Republic": "Syria", "Lao People's Democratic Republic": "Laos",
                "Venezuela, Bolivarian Republic of": "Venezuela", "Tanzania, United Republic of": "Tanzania",
                "Moldova, Republic of": "Moldova", "Viet Nam": "Vietnam", "Türkiye": "Turkey",
                "Palestine, State of": "Palestine", "Bolivia, Plurinational State of": "Bolivia",
                "Congo, The Democratic Republic of the": "DR Congo", "Micronesia, Federated States of": "Micronesia",
                "Brunei Darussalam": "Brunei", "Holy See (Vatican City State)": "Vatican City",
                "Cabo Verde": "Cape Verde", "Czechia": "Czechia", "United States": "United States",
                "Taiwan, Province of China": "Taiwan", "Macao": "Macau",
                "Falkland Islands (Malvinas)": "Falkland Islands", "Côte d'Ivoire": "Côte d’Ivoire",
                }.get(disp, disp)
        fe = feats.setdefault(iso, {"id": iso, "f": f, "n": disp, "rings": []})
        for poly in polys(g, arcs):
            for r in poly:
                for piece in split_antimeridian(r):
                    fe["rings"].append([proj(lon, lat) for lon, lat in piece])

    out = []
    for iso, fe in feats.items():
        parts = []
        total = 0.0
        cx = cy = 0.0
        big = (0, None)
        for r in fe["rings"]:
            a = abs(ring_area(r))
            total += a
            if a > big[0]:
                big = (a, r)
            rs = simplify(r, 0.55)
            # drop specks smaller than a pixel unless it's all the country has
            if a < 0.08 and len(fe["rings"]) > 1:
                continue
            if len(rs) < 3:
                continue
            seg = "M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in rs[:-1] if True) + "Z"
            parts.append(seg)
        if not parts and big[1]:
            rs = big[1]
            parts.append("M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in rs[:-1]) + "Z")
        # label/marker point: centroid of largest ring
        r = big[1]
        A = 0
        for i in range(len(r) - 1):
            cr = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]
            A += cr
            cx += (r[i][0] + r[i + 1][0]) * cr
            cy += (r[i][1] + r[i + 1][1]) * cr
        if abs(A) > 1e-9:
            cx /= 3 * A
            cy /= 3 * A
        else:
            cx, cy = r[0]
        out.append({"id": iso, "f": fe["f"], "n": fe["n"], "d": "".join(parts),
                    "c": [round(cx, 1), round(cy, 1)], "a": round(total, 2)})
    out.sort(key=lambda d: -d["a"])

    # outline of the globe (sphere) for the background
    sphere = []
    for lat in range(-90, 91, 2):
        sphere.append(proj(-180, lat))
    for lat in range(90, -91, -2):
        sphere.append(proj(180, lat))
    sph = "M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in sphere) + "Z"
    # graticule
    grat = []
    for lon in range(-150, 181, 30):
        grat.append("M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in (proj(lon, la) for la in range(-90, 91, 3))))
    for lat in range(-60, 61, 30):
        grat.append("M" + "L".join(f"{fmt(x)} {fmt(y)}" for x, y in (proj(lo, lat) for lo in range(-180, 181, 3))))

    ys = [y for fe in feats.values() for r in fe["rings"] for _, y in r]
    y0, y1 = max(0, min(ys) - 6), min(H, max(ys) + 8)
    geo = {"w": W, "h": H, "view": [0, round(y0, 1), W, round(y1 - y0, 1)],
           "sphere": sph, "grat": "".join(grat), "countries": out}
    (ROOT / "site" / "data").mkdir(parents=True, exist_ok=True)
    (ROOT / "site" / "data" / "geo.json").write_text(json.dumps(geo, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    table = {d["f"]: {"iso": d["id"], "name": d["n"]} for d in out if d["f"]}
    (ROOT / "scripts" / "countries.json").write_text(json.dumps(table, indent=1, ensure_ascii=False, sort_keys=True), encoding="utf-8")
    print("countries:", len(out), "with fips:", len(table), "H", H)
    print("unmatched:", unmatched)
    print("geo.json bytes:", (ROOT / "site" / "data" / "geo.json").stat().st_size)
    # report duplicate fips
    seen = {}
    for d in out:
        if d["f"] in seen:
            print("dup fips", d["f"], seen[d["f"]], d["id"])
        seen[d["f"]] = d["id"]


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
