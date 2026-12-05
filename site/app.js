/* The Planet's Mood: client. No dependencies. */
(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const SVGNS = "http://www.w3.org/2000/svg";
  const SHARE_BASE = "https://mood.smartism.art/";
  const MIN_N = 40;        // below this many article mentions a country is "too little coverage"
  const RANK_N = 500;      // minimum for the top/bottom lists
  const SPAN = 2.5;        // tone points from the norm to the end of the colour scale
  const DOT_AREA = 6;      // countries smaller than this (svg units^2) also get a tappable dot
  const THE = new Set("NL US GB PH BS GM CZ CD CF DO AE MV MH SB KY FK FO VA CK TC VG VI KM SC".split(" "));
  // works at the domain root and under /Planet.Mood/
  const BASE = new URL("./", location.href).href.replace(/(d|c)\/[^/]+\/$/, "");
  const MOODS = ["grim", "gloomy", "uneasy", "steady", "hopeful", "bright"];

  const S = {
    geo: null, hist: null, latest: null, idx: 0, sel: null,
    norm: -2, dayCache: new Map(), byId: new Map(), els: new Map(), playing: false, timer: null,
  };

  // ---------------- formatting ----------------
  const NF = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat("en-GB");
  const fmtTone = v => (v > 0 ? "+" : v < 0 ? "−" : "") + NF.format(Math.abs(v));
  const fmtAbs = v => NF.format(Math.abs(v));
  const fmtN = v => v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v >= 1e4 ? Math.round(v / 1e3) + "k" : nf0.format(v);
  const dateObj = s => new Date(s + "T12:00:00Z");
  const fmtDate = (s, o) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(dateObj(s));
  // "today" only while the newest day is at most yesterday (GDELT's normal lag), so a late update never lies
  const isFresh = i => i === S.hist.dates.length - 1 && S.hist.dates[i] >= new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const name = iso => (S.byId.get(iso) || { n: iso }).n;
  const theName = iso => (THE.has(iso) ? "the " : "") + name(iso);

  // ---------------- colour ----------------
  // diverging, colour-blind safe (orange <-> cyan), interpolated in OKLab. Mirrors scripts/build_pages.py
  const STOPS = ["#f0673a", "#c9784f", "#8a7f70", "#5b8fa0", "#4fcfe6"];
  const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const delin = c => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  const toLab = ([r, g, b]) => {
    r = lin(r); g = lin(g); b = lin(b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const fromLab = ([L, a, b]) => {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
      .map(v => Math.round(Math.min(1, Math.max(0, delin(v))) * 255));
  };
  const LABS = STOPS.map(h => toLab(hex2rgb(h)));
  const RAMP = Array.from({ length: 101 }, (_, i) => {
    const x = (i / 100) * (LABS.length - 1), j = Math.min(LABS.length - 2, Math.floor(x)), f = x - j;
    const c = fromLab(LABS[j].map((v, k) => v + (LABS[j + 1][k] - v) * f));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  });
  const colorOf = tone => RAMP[Math.round((Math.max(-1, Math.min(1, (tone - S.norm) / SPAN)) + 1) * 50)];

  // ---------------- data ----------------
  const getJSON = async (url) => {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url);
        if (r.ok) return r.json();
      } catch (e) { /* retry */ }
      await new Promise(res => setTimeout(res, 600 * (i + 1)));
    }
    throw new Error("failed " + url);
  };
  const dayFile = date => {
    if (!S.dayCache.has(date)) S.dayCache.set(date, getJSON(`data/days/${date}.json?v=${encodeURIComponent(S.latest.updated)}`).catch(() => null));
    return S.dayCache.get(date);
  };
  const tone = (iso, i = S.idx) => {
    const c = S.hist.countries[iso];
    if (!c || c.n[i] < MIN_N || c.t[i] == null) return null;
    return c.t[i];
  };
  const nOf = (iso, i = S.idx) => (S.hist.countries[iso] ? S.hist.countries[iso].n[i] : 0);
  const avgTone = (iso, from, to) => {
    let s = 0, w = 0;
    const c = S.hist.countries[iso];
    if (!c) return null;
    for (let j = Math.max(0, from); j <= to; j++) if (c.t[j] != null && c.n[j] >= MIN_N) { s += c.t[j] * c.n[j]; w += c.n[j]; }
    return w ? { t: s / w, n: w } : null;
  };

  // ---------------- map ----------------
  const vp = { k: 1, x: 0, y: 0 };
  function buildMap() {
    const g = S.geo, svg = $("#mapSvg");
    if (g.view) g.h = g.view[3];
    svg.setAttribute("viewBox", `0 0 ${g.w} ${g.h}`);
    $("#map").style.aspectRatio = `${g.w} / ${g.h}`;
    $("#sphere").setAttribute("d", g.sphere);
    $("#grat").setAttribute("d", g.grat);
    const fragC = document.createDocumentFragment(), fragD = document.createDocumentFragment();
    for (const c of g.countries) {
      S.byId.set(c.id, c);
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("d", c.d);
      p.dataset.id = c.id;
      fragC.appendChild(p);
      const els = [p];
      if (c.a < DOT_AREA) {
        const ci = document.createElementNS(SVGNS, "circle");
        ci.setAttribute("cx", c.c[0]); ci.setAttribute("cy", c.c[1]); ci.setAttribute("r", 2.4);
        ci.dataset.id = c.id;
        fragD.appendChild(ci);
        els.push(ci);
      }
      S.els.set(c.id, els);
    }
    $("#countries").appendChild(fragC);
    $("#dots").appendChild(fragD);
  }

  function fillSearch() {
    const opts = [...S.byId.keys()].filter(id => S.hist.countries[id]).map(name).sort((a, b) => a.localeCompare(b));
    $("#countryList").innerHTML = opts.map(n => `<option value="${esc(n)}">`).join("");
  }

  function paint() {
    for (const [id, els] of S.els) {
      const v = tone(id);
      for (const el of els) {
        if (v == null) { el.classList.add("nodata"); el.style.fill = el.tagName === "circle" ? "var(--nodata-line)" : ""; }
        else { el.classList.remove("nodata"); el.style.fill = colorOf(v); }
      }
    }
  }

  function applyVP() {
    $("#viewport").setAttribute("transform", `translate(${vp.x} ${vp.y}) scale(${vp.k})`);
    $("#map").classList.toggle("zoomed", vp.k > 1.01);
    $("#zoomReset").hidden = vp.k <= 1.01;
    const r = 2.4 / Math.sqrt(vp.k);
    for (const c of $("#dots").children) c.setAttribute("r", r);
    $("#dots").style.opacity = vp.k > 3.5 ? 0 : 1;
  }
  function clampVP() {
    const g = S.geo;
    vp.k = Math.max(1, Math.min(12, vp.k));
    vp.x = Math.min(0, Math.max(g.w - g.w * vp.k, vp.x));
    vp.y = Math.min(0, Math.max(g.h - g.h * vp.k, vp.y));
  }
  function zoomAt(f, px, py) {
    const k0 = vp.k, k1 = Math.max(1, Math.min(12, k0 * f));
    animateVP({ k: k1, x: px - (px - vp.x) * (k1 / k0), y: py - (py - vp.y) * (k1 / k0) });
  }
  let vpAnim = null;
  function animateVP(target) {
    const from = { ...vp };
    Object.assign(vp, target); clampVP(); Object.assign(target, vp); Object.assign(vp, from);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { Object.assign(vp, target); applyVP(); return; }
    cancelAnimationFrame(vpAnim);
    const t0 = performance.now(), dur = 420;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - (1 - p) ** 3;
      vp.k = from.k + (target.k - from.k) * e; vp.x = from.x + (target.x - from.x) * e; vp.y = from.y + (target.y - from.y) * e;
      applyVP();
      if (p < 1) vpAnim = requestAnimationFrame(step);
    };
    vpAnim = requestAnimationFrame(step);
  }
  function svgPoint(evt) {
    const r = $("#mapSvg").getBoundingClientRect(), g = S.geo;
    const s = Math.min(r.width / g.w, r.height / g.h);
    return [(evt.clientX - r.left - (r.width - g.w * s) / 2) / s, (evt.clientY - r.top - (r.height - g.h * s) / 2) / s];
  }
  function zoomToCountry(id) {
    const c = S.byId.get(id);
    if (!c) return;
    const g = S.geo;
    // main landmass fills ~6% of the map; big countries stay at full view
    const k = Math.min(5, Math.sqrt((0.06 * g.w * g.h) / Math.max(c.a, 0.5)));
    if (k < 1.6) { animateVP({ k: 1, x: 0, y: 0 }); return; }
    const r = $("#mapSvg").getBoundingClientRect();
    const panelW = innerWidth >= 1100 && S.sel ? (380 / r.width) * g.w : 0;
    animateVP({ k, x: (g.w - panelW) / 2 - c.c[0] * k, y: g.h / 2 - c.c[1] * k });
  }

  function setupInteractions() {
    const svg = $("#mapSvg"), map = $("#map"), tip = $("#tip");
    const pointers = new Map();
    let drag = null, moved = false, pinch = null;
    const idFrom = el => (el && el.dataset ? el.dataset.id : null);

    svg.addEventListener("pointerdown", e => {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      moved = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: vp.k, x: vp.x, y: vp.y, mid: svgPoint({ clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }) };
        drag = null;
      } else if (vp.k > 1.01) {
        drag = { x: e.clientX, y: e.clientY, vx: vp.x, vy: vp.y };
        svg.setPointerCapture(e.pointerId);
      }
    });
    svg.addEventListener("pointermove", e => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const k1 = Math.max(1, Math.min(12, pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
        vp.k = k1;
        vp.x = pinch.mid[0] - (pinch.mid[0] - pinch.x) * (k1 / pinch.k);
        vp.y = pinch.mid[1] - (pinch.mid[1] - pinch.y) * (k1 / pinch.k);
        clampVP(); applyVP(); moved = true;
        return;
      }
      if (drag) {
        const s = S.geo.w / svg.getBoundingClientRect().width;
        const dx = (e.clientX - drag.x) * s, dy = (e.clientY - drag.y) * s;
        if (Math.abs(dx) + Math.abs(dy) > 3 * s) { moved = true; map.classList.add("dragging"); }
        vp.x = drag.vx + dx; vp.y = drag.vy + dy; clampVP(); applyVP();
        tip.hidden = true;
        return;
      }
      if (e.pointerType === "mouse") showTip(idFrom(e.target), e);
    });
    const end = e => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag) { drag = null; map.classList.remove("dragging"); }
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") tip.hidden = true; });
    svg.addEventListener("click", e => {
      if (moved) { moved = false; return; }
      const id = idFrom(e.target);
      if (id) select(id === S.sel ? null : id, { from: "map" });
      else if (S.sel) select(null);
    });
    svg.addEventListener("dblclick", e => { e.preventDefault(); const [x, y] = svgPoint(e); zoomAt(e.shiftKey ? 0.5 : 2, x, y); });
    $("#zoomIn").onclick = () => zoomAt(1.8, S.geo.w / 2, S.geo.h / 2);
    $("#zoomOut").onclick = () => zoomAt(1 / 1.8, S.geo.w / 2, S.geo.h / 2);
    $("#zoomReset").onclick = () => animateVP({ k: 1, x: 0, y: 0 });

    function showTip(id, e) {
      if (!id) { tip.hidden = true; return; }
      const v = tone(id);
      const r = map.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(name(id))}</b>` + (v == null ? `<span>too little coverage</span>`
        : `<span><i style="background:${colorOf(v)}"></i>tone ${fmtTone(v)} · ${fmtN(nOf(id))} mentions</span>`);
      tip.hidden = false;
      tip.style.left = Math.max(100, Math.min(r.width - 100, e.clientX - r.left)) + "px";
      tip.style.top = Math.max(60, e.clientY - r.top) + "px";
    }
  }

  // ---------------- hero ----------------
  const moodIndex = z => (z < -1.6 ? 0 : z < -0.75 ? 1 : z < -0.2 ? 2 : z < 0.35 ? 3 : z < 1.1 ? 4 : 5);
  function globalStats() {
    const ts = S.hist.global.t;
    const mean = ts.reduce((a, b) => a + b, 0) / ts.length;
    const sd = Math.sqrt(ts.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, ts.length - 1)) || 0.2;
    return { mean, sd };
  }
  let lastWord = "";
  function renderHero() {
    const i = S.idx, d = S.hist.dates[i], gt = S.hist.global.t[i], gn = S.hist.global.n[i];
    const { mean, sd } = globalStats();
    const word = MOODS[moodIndex((gt - mean) / sd)];
    const isLatest = i === S.hist.dates.length - 1;
    $("#dateLong").textContent = fmtDate(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    $("#hl-pre").textContent = isFresh(i) ? "Today the planet feels" : isLatest ? `On ${fmtDate(d, { weekday: "long" })} the planet felt` : "That day the planet felt";
    const w = $("#moodWord");
    if (word !== lastWord) {
      w.textContent = word;
      w.classList.remove("swap"); void w.offsetWidth; w.classList.add("swap");
      lastWord = word;
    }
    document.documentElement.style.setProperty("--mood", colorOf(S.norm + (gt - mean) * (SPAN / Math.max(sd * 2.2, 0.3))));
    $("#globalTone").textContent = fmtTone(gt);
    $("#globalN").textContent = fmtN(gn);
    const diff = Math.round((gt - mean) * 100) / 100;
    $("#globalCompare").textContent = diff === 0 ? `Right on its ${S.hist.dates.length}-day norm`
      : `${fmtAbs(diff)} ${diff > 0 ? "brighter" : "darker"} than its ${S.hist.dates.length}-day norm`;
    spark($("#globalSpark"), S.hist.global.t, i, mean, 200, 44);
    document.title = `${isFresh(i) ? "Today the planet feels" : fmtDate(d, { day: "numeric", month: "short" }) + ": the planet felt"} ${word} · The Planet’s Mood`;
  }

  function spark(svg, vals, idx, base, W, H) {
    const nums = vals.filter(v => v != null);
    if (!nums.length) { svg.innerHTML = ""; return; }
    let lo = Math.min(...nums, base), hi = Math.max(...nums, base);
    if (hi - lo < 0.4) { const m = (hi + lo) / 2; lo = m - 0.2; hi = m + 0.2; }
    const X = i => (i / Math.max(1, vals.length - 1)) * W;
    const Y = v => H - 3 - ((v - lo) / (hi - lo)) * (H - 6);
    let dLine = "", started = false, segs = 0;
    vals.forEach((v, i) => {
      if (v == null) { started = false; return; }
      if (!started) segs++;
      dLine += (started ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1);
      started = true;
    });
    const firstI = vals.findIndex(v => v != null);
    let lastI = vals.length - 1; while (vals[lastI] == null) lastI--;
    const area = `${dLine}L${X(lastI).toFixed(1)} ${H}L${X(firstI).toFixed(1)} ${H}Z`;
    const cur = vals[idx];
    const sx = (svg.clientWidth || W) / W, sy = (svg.clientHeight || H) / H;
    svg.innerHTML = `<line class="base" x1="0" x2="${W}" y1="${Y(base).toFixed(1)}" y2="${Y(base).toFixed(1)}"/>` +
      (segs === 1 ? `<path class="area" d="${area}"/>` : "") +
      `<path class="ln" d="${dLine}"/>` +
      `<line class="cursor" x1="${X(idx).toFixed(1)}" x2="${X(idx).toFixed(1)}" y1="0" y2="${H}"/>` +
      (cur != null ? `<ellipse class="now" cx="${X(idx).toFixed(1)}" cy="${Y(cur).toFixed(1)}" rx="${(3.2 / sx).toFixed(2)}" ry="${(3.2 / sy).toFixed(2)}"/>` : "");
  }

  // ---------------- ranks ----------------
  function ranked(i = S.idx) {
    const out = [];
    for (const iso in S.hist.countries) {
      const c = S.hist.countries[iso];
      if (c.n[i] >= RANK_N && c.t[i] != null && S.byId.has(iso)) out.push([iso, c.t[i]]);
    }
    return out.sort((a, b) => b[1] - a[1]);
  }
  function shifts(i = S.idx) {
    // this week vs the week before, both article-weighted, for well-covered countries
    if (i < 13) return [];
    const out = [];
    for (const iso in S.hist.countries) {
      if (!S.byId.has(iso)) continue;
      const a = avgTone(iso, i - 6, i), b = avgTone(iso, i - 13, i - 7);
      if (a && b && a.n >= RANK_N * 7 && b.n >= RANK_N * 7) out.push([iso, a.t - b.t, a.t]);
    }
    return out.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
  }
  const bar = (v, x) => `<span class="rk-bar" aria-hidden="true"><i style="width:${(Math.max(0.04, Math.min(1, x)) * 100).toFixed(0)}%;background:${colorOf(v)}"></i></span>`;
  function renderRanks() {
    const r = ranked();
    const row = ([iso, v]) => `<li><button type="button" data-id="${iso}"><span class="rk-name">${esc(name(iso))}</span><span class="rk-val">${fmtTone(v)}${bar(v, Math.abs(v - S.norm) / (SPAN * 2.6))}</span></button></li>`;
    $("#topList").innerHTML = r.slice(0, 5).map(row).join("");
    $("#bottomList").innerHTML = r.slice(-5).reverse().map(row).join("");
    const sh = shifts().slice(0, 5);
    $("#shiftCol").hidden = !sh.length;
    $("#shiftList").innerHTML = sh.map(([iso, d]) =>
      `<li><button type="button" data-id="${iso}"><span class="rk-name">${esc(name(iso))}</span><span class="rk-val"><span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${fmtAbs(d)}</span>${bar(S.norm + Math.sign(d) * SPAN, Math.abs(d) / 5)}</span></button></li>`).join("");
  }

  // ---------------- stories of the day ----------------
  async function renderDayStories() {
    const date = S.hist.dates[S.idx];
    const box = $("#dayStories");
    const day = await dayFile(date);
    if (S.hist.dates[S.idx] !== date) return;
    const g = day && day.global;
    if (!g || !g.b || !g.d) { box.hidden = true; return; }
    box.hidden = false;
    const card = (s, kind) => {
      const [title, url, dom, tn, , iso] = s;
      return `<article class="ds-card ds-${kind}">
        <p class="ds-kicker"><span class="rk-dot rk-${kind}" aria-hidden="true"></span>${kind === "bright" ? "The brightest story" : "The darkest story"}</p>
        <a class="ds-title" href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(title)}</a>
        <p class="ds-meta"><i style="background:${colorOf(tn)}"></i>tone ${fmtTone(tn)} · ${esc(dom)}${iso && S.byId.has(iso) ? ` · <button type="button" class="ds-country" data-id="${iso}">${esc(name(iso))}</button>` : ""}</p>
      </article>`;
    };
    $("#dsCards").innerHTML = card(g.b, "bright") + card(g.d, "dark");
    $("#dsDate").textContent = isFresh(S.idx) ? "today" : fmtDate(date, { day: "numeric", month: "long" });
  }

  // ---------------- panel ----------------
  function placePanel() {
    if (innerWidth < 1100) return;
    const m = $("#map");
    document.documentElement.style.setProperty("--panel-top", (m.offsetTop + 12) + "px");
    document.documentElement.style.setProperty("--panel-max", (m.offsetHeight - 24) + "px");
  }
  async function renderPanel() {
    const p = $("#panel");
    for (const [k, els] of S.els) for (const el of els) el.classList.toggle("sel", k === S.sel);
    if (!S.sel) { p.hidden = true; $("#map").classList.remove("has-sel"); $("#selOutline").setAttribute("d", ""); return; }
    const id = S.sel, i = S.idx, c = S.hist.countries[id];
    p.hidden = false;
    $("#map").classList.add("has-sel");
    const els = S.els.get(id);
    $("#selOutline").setAttribute("d", (els && els[0].getAttribute("d")) || "");
    placePanel();

    $("#pName").textContent = name(id);
    const v = tone(id), gt = S.hist.global.t[i];
    $("#pSwatch").style.background = v == null ? "repeating-linear-gradient(45deg,var(--nodata) 0 4px,#2a333f 4px 6px)" : colorOf(v);
    $("#pTone").textContent = v == null ? "–" : fmtTone(v);
    const rel = v == null ? 0 : Math.round((v - gt) * 100) / 100;
    $("#pVsWorld").textContent = v == null ? "Too little coverage that day to say much"
      : `${fmtAbs(rel)} ${rel >= 0 ? "brighter" : "darker"} than the world that day`;
    const prev = avgTone(id, i - 7, i - 1);
    const tr = $("#pTrend");
    if (v != null && prev) {
      const d = v - prev.t;
      tr.innerHTML = `<span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${fmtAbs(d)}</span>`;
    } else tr.textContent = "–";
    $("#pN").textContent = c ? nf0.format(c.n[i]) : "0";
    const rk = ranked(), pos = rk.findIndex(x => x[0] === id);
    $("#pRank").textContent = pos >= 0 ? `${pos + 1} of ${rk.length}` : "not ranked";
    if (c) {
      const series = c.t.map((x, j) => (c.n[j] >= MIN_N ? x : null));
      spark($("#pSpark"), series, i, S.norm, 300, 60);
      $("#pSparkLabel").textContent = `Tone over ${series.length} days · dashed line: world norm`;
    }
    $("#pConf").textContent = "…";
    $("#pStories").innerHTML = "";
    const date = S.hist.dates[i];
    const day = await dayFile(date);
    if (S.sel !== id || S.hist.dates[S.idx] !== date) return;
    const dc = day && day.countries[id];
    $("#pConf").textContent = dc ? Math.round(dc.c * 100) + "%" : "–";
    $("#pStories").innerHTML = storiesHTML(dc);
  }
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const safeUrl = u => (/^https?:\/\//i.test(u) ? esc(u) : "#");
  function storyLi(s) {
    const [title, url, dom, tn] = s;
    return `<li><a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer nofollow"><span class="st-t">${esc(title)}</span><span class="st-meta"><i style="background:${colorOf(tn)}"></i>${esc(dom)} · tone ${fmtTone(tn)}</span></a></li>`;
  }
  function storiesHTML(dc) {
    if (!dc || (!(dc.h && dc.h.length) && !dc.b)) return `<p class="st-note">No stories available for this day.</p>`;
    let h = `<div class="stories">`;
    if (dc.h && dc.h.length) h += `<h3>Most covered</h3><ul>${dc.h.map(storyLi).join("")}</ul>`;
    // brightest and darkest, unless that story is already listed above
    const seen = new Set((dc.h || []).map(x => x[1]));
    if (dc.b && dc.d && dc.b[1] !== dc.d[1]) {
      if (!seen.has(dc.b[1])) h += `<h3>Brightest</h3><ul>${storyLi(dc.b)}</ul>`;
      if (!seen.has(dc.d[1])) h += `<h3>Darkest</h3><ul>${storyLi(dc.d)}</ul>`;
    }
    return h + `<p class="st-note">Headlines are rebuilt from each article’s web address and link to the original publisher.</p></div>`;
  }

  // ---------------- state <-> url ----------------
  function syncURL() {
    const u = new URL(BASE);
    if (S.idx !== S.hist.dates.length - 1) u.searchParams.set("date", S.hist.dates[S.idx]);
    if (S.sel) u.searchParams.set("country", S.sel.toLowerCase());
    history.replaceState(null, "", u.pathname + u.search + location.hash);
  }
  function shareURL(withCountry) {
    const d = S.hist.dates[S.idx], isLatest = S.idx === S.hist.dates.length - 1;
    if (withCountry && S.sel) return `${SHARE_BASE}c/${S.sel.toLowerCase()}/` + (isLatest ? "" : `?date=${d}`);
    return isLatest ? SHARE_BASE : `${SHARE_BASE}d/${d}/`;
  }
  // " The darkest of 109 countries." for the top and bottom ten only
  function rankLine(iso) {
    const rk = ranked(), k = rk.findIndex(x => x[0] === iso) + 1, j = rk.length - k + 1;
    if (!k || rk.length < 20 || (k > 10 && j > 10)) return "";
    const m = Math.min(k, j);
    return ` ${m === 1 ? "The" : "#" + m} ${k <= 10 ? "brightest" : "darkest"} of ${rk.length} countries.`;
  }
  async function share(withCountry) {
    const url = shareURL(withCountry);
    const v = S.sel ? tone(S.sel) : null;
    const text = withCountry && S.sel
      ? `How the world’s news talks about ${theName(S.sel)}${isFresh(S.idx) ? " today" : ""}: ${v == null ? "too little coverage" : "tone " + fmtTone(v)}.${rankLine(S.sel)}`
      : `${isFresh(S.idx) ? "Today the planet feels" : "On " + fmtDate(S.hist.dates[S.idx], { day: "numeric", month: "long" }) + " the planet felt"} ${$("#moodWord").textContent}. The tone of the world’s news, country by country:`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: "The Planet’s Mood", text, url }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast("Link copied"); }
    catch (e) { prompt("Copy this link", url); }
  }
  let toastT;
  function toast(msg) {
    const el = $("#toast"); el.textContent = msg; el.classList.add("on");
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 2200);
  }

  // ---------------- actions ----------------
  function setDate(i, { fromPlay = false } = {}) {
    S.idx = Math.max(0, Math.min(S.hist.dates.length - 1, i));
    const sl = $("#dateSlider");
    sl.value = S.idx;
    sl.style.setProperty("--p", (S.idx / Math.max(1, S.hist.dates.length - 1)) * 100 + "%");
    sl.setAttribute("aria-valuetext", fmtDate(S.hist.dates[S.idx], { day: "numeric", month: "long", year: "numeric" }));
    $("#dateShort").textContent = fmtDate(S.hist.dates[S.idx], { day: "numeric", month: "short" });
    paint(); renderHero(); renderRanks();
    if (!fromPlay) { renderPanel(); renderDayStories(); syncURL(); }
    else if (S.sel) {
      const v = tone(S.sel);
      $("#pSwatch").style.background = v == null ? "var(--nodata)" : colorOf(v);
      $("#pTone").textContent = v == null ? "–" : fmtTone(v);
    }
    const d = S.hist.dates[S.idx];
    $("#ogLink").href = S.idx === S.hist.dates.length - 1 ? "og/latest.png" : `og/${d}.png`;
  }
  function select(id, { from } = {}) {
    S.sel = id;
    if (id && from === "list") zoomToCountry(id);
    renderPanel(); syncURL();
    if (id && from !== "map" && innerWidth < 1100) $("#panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  function play() {
    if (S.playing) { stop(); return; }
    S.playing = true;
    const b = $("#play"); b.setAttribute("aria-pressed", "true"); b.setAttribute("aria-label", "Pause");
    let i = S.idx >= S.hist.dates.length - 1 ? Math.max(0, S.hist.dates.length - 30) : S.idx;
    setDate(i, { fromPlay: true });
    S.timer = setInterval(() => {
      i++;
      if (i >= S.hist.dates.length) { stop(); setDate(S.hist.dates.length - 1); return; }
      setDate(i, { fromPlay: true });
    }, 380);
  }
  function stop() {
    S.playing = false; clearInterval(S.timer);
    const b = $("#play"); b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "Play the last 30 days");
    renderPanel(); renderDayStories(); syncURL();
  }

  function staleNotice() {
    const days = Math.floor((Date.now() - dateObj(S.latest.date)) / 864e5);
    if (days >= 3) {
      const el = $("#stale");
      el.hidden = false;
      el.textContent = `GDELT hasn’t published new data since ${fmtDate(S.latest.date, { day: "numeric", month: "long" })}. The map shows the latest day available.`;
    }
  }

  function legend() {
    const stops = [];
    for (let i = 0; i <= 10; i++) stops.push(RAMP[i * 10]);
    $(".legend-bar").style.background = `linear-gradient(90deg, ${stops.join(",")})`;
  }

  // ---------------- boot ----------------
  async function boot() {
    const q = new URLSearchParams(location.search);
    try {
      const geoP = getJSON("data/geo.json?v=2");
      S.latest = await getJSON(`data/latest.json?t=${Math.floor(Date.now() / 6e5)}`);
      [S.geo, S.hist] = await Promise.all([geoP, getJSON(`data/history.json?v=${encodeURIComponent(S.latest.updated)}`)]);
    } catch (e) {
      $("#loading").lastElementChild.textContent = "Could not load the data. Please try again in a minute.";
      $("#loading").firstElementChild.style.display = "none";
      return;
    }
    S.norm = globalStats().mean;
    buildMap();
    setupInteractions();
    legend();
    fillSearch();

    const sl = $("#dateSlider");
    sl.max = S.hist.dates.length - 1;
    const qd = q.get("date");
    S.idx = qd && S.hist.dates.includes(qd) ? S.hist.dates.indexOf(qd) : S.hist.dates.length - 1;
    const qc = (q.get("country") || "").toUpperCase();
    if (qc && S.byId.has(qc)) S.sel = qc;
    $("#dateFirst").textContent = fmtDate(S.hist.dates[0], { day: "numeric", month: "short" });
    $("#dateLast").textContent = fmtDate(S.hist.dates.at(-1), { day: "numeric", month: "short" });
    $("#updated").textContent = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(S.latest.updated.replace("Z", ":00Z"))) + " UTC";
    document.querySelectorAll(".norm-val").forEach(el => { el.textContent = fmtTone(S.norm); });
    document.querySelectorAll(".ndays").forEach(el => { el.textContent = S.hist.dates.length; });
    staleNotice();
    setDate(S.idx);
    requestAnimationFrame(() => $("#loading").classList.add("done"));
    if (S.sel) setTimeout(() => zoomToCountry(S.sel), 250);

    sl.addEventListener("input", () => { if (S.playing) stop(); setDate(+sl.value); });
    $("#play").onclick = play;
    $("#panelClose").onclick = () => select(null);
    $("#shareBtn").onclick = () => share(false);
    $("#pShare").onclick = () => share(true);
    document.addEventListener("click", e => {
      const b = e.target.closest("button[data-id]");
      if (b && b.closest(".rank-list, .ds-card")) select(b.dataset.id, { from: "list" });
    });
    const search = $("#search");
    const trySearch = () => {
      const v = search.value.trim().toLowerCase();
      if (!v) return;
      const ids = [...S.byId.keys()].filter(id => S.hist.countries[id]);
      const hit = ids.find(id => name(id).toLowerCase() === v || id.toLowerCase() === v) || ids.find(id => name(id).toLowerCase().startsWith(v));
      if (hit) { select(hit, { from: "list" }); search.value = name(hit); search.blur(); }
    };
    search.addEventListener("change", trySearch);
    search.addEventListener("keydown", e => { if (e.key === "Enter") trySearch(); });
    document.addEventListener("keydown", e => {
      if (e.target.matches("input, textarea")) return;
      if (e.key === "Escape" && S.sel) select(null);
      if (e.target.matches("button, a")) return;
      if (e.key === "ArrowLeft") setDate(S.idx - 1);
      if (e.key === "ArrowRight") setDate(S.idx + 1);
    });
    addEventListener("resize", placePanel);
  }

  boot();
})();
