"""Small self-checks for the pipeline. Run: python scripts/test_pipeline.py
Exits non-zero on failure so the GitHub Action stops before touching data."""
import io, sys, zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import update as u  # noqa: E402


def row_v1(tone, arts, quad, geo, url):
    r = [""] * 58
    r[0], r[29], r[33], r[34], r[51], r[57] = "1", str(quad), str(arts), str(tone), geo, url
    return "\t".join(r)


def zipped(lines):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("x.CSV", "\n".join(lines))
    return b.getvalue()


def check(cond, msg):
    if not cond:
        print("FAIL:", msg)
        sys.exit(1)
    print("ok  ", msg)


def main():
    # slug titles
    check(u.slug_title("https://x.com/news/2026/12/03/five-killed-in-kyiv-strikes-on-mall/") == "Five killed in kyiv strikes on mall", "plain slug")
    check(u.slug_title("https://x.co.uk/news/26787598.five-killed-kyiv-third-day/") == "Five killed kyiv third day", "numeric prefix stripped")
    check(u.slug_title("https://x.com/story/12345678") is None, "numeric-only path rejected")
    check(u.slug_title("https://x.com/tag/u_s_japan_alliance") is None, "tag page rejected")
    check(u.slug_title("https://x.com/a/eu-and-us-agree-on-new-steel-deal") == "EU and US agree on new steel deal", "acronyms")
    check(u.domain("https://www.bbc.co.uk/news/x") == "bbc.co.uk", "domain")

    # aggregation: article-weighted mean per country (NL = FIPS NL, Germany = GM)
    lines = [
        row_v1(-4.0, 3, 4, "NL", "https://a.nl/one-two-three-four-five"),
        row_v1(2.0, 2, 1, "NL", "https://b.nl/six-seven-eight-nine-ten"),
        row_v1(1.0, 10, 1, "GM", "https://c.de/eins-zwei-drei-vier-funf"),
        row_v1(5.0, 2, 1, "", "https://d.com/no-country-here-at-all"),
        "garbage line",
    ]
    d = u.aggregate([(zipped(lines), u.COLS_V1)])
    nl = d["countries"]["NL"]
    check(abs(nl["t"] - (-4 * 3 + 2 * 2) / 5) < 1e-3, "weighted tone NL = -1.6")
    check(nl["n"] == 5 and nl["e"] == 2, "mentions and events counted")
    check(abs(nl["c"] - 0.6) < 1e-9, "conflict share (QuadClass >= 3)")
    check(d["countries"]["DE"]["t"] == 1.0, "FIPS GM maps to ISO DE")
    check(abs(d["global"]["t"] - (-12 + 4 + 10 + 10) / 17) < 1e-3, "global includes rows without a country")
    check(nl["b"][3] == 2.0 and nl["d"][3] == -4.0, "brightest/darkest story per country")
    check(d["v"] == u.SCHEMA, "schema version stamped")

    # palestine aliases
    d = u.aggregate([(zipped([row_v1(-1, 1, 1, "GZ", "x"), row_v1(-3, 1, 1, "WE", "x")]), u.COLS_V1)])
    check(d["countries"]["PS"]["n"] == 2, "Gaza + West Bank -> PS")
    print("all good")


if __name__ == "__main__":
    main()
