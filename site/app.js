/* The Planet's Mood: client. No dependencies. */
(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const SVGNS = "http://www.w3.org/2000/svg";
  const MIN_N = 40;        // below this many article mentions a country is "too little coverage"
  const RANK_N = 500;      // minimum for the top/bottom lists
  const SPAN = 2.5;        // tone points from the norm to the end of the colour scale
  const DOT_AREA = 6;      // countries smaller than this (svg units^2) also get a tappable dot
  const BASE = new URL("./", location.href).href.replace(/(d|c)\/[^/]+\/$/, "");

  // ---------------- i18n ----------------
  const T = {
    en: {
      skip: "Skip to country list", how_short: "How it works", kicker: "the tone of the world’s news",
      pre: "Today the planet feels", pre_past: "That day the planet felt", post: ".",
      avg_tone: "average tone", mentions: "article mentions read", loading: "Reading the news…",
      darker: "darker", world_avg: "world norm", brighter: "brighter", nodata: "too little coverage",
      coverage_of: "News coverage of", vs_week: "vs. previous week", mentions_short: "article mentions",
      conflict: "about conflict", rank: "rank that day", find: "Find a country",
      brightest: "Brightest coverage", darkest: "Darkest coverage",
      rank_note: "Among countries with at least 500 article mentions that day. Tap one to see why.",
      share: "Share today’s mood", share_country: "Share this country", download: "Download the map image",
      updated: "Data updated", copied: "Link copied", play: "Play the last weeks", pause: "Pause",
      moods: ["grim", "gloomy", "uneasy", "steady", "hopeful", "bright"],
      vsNorm: (d, days) => d === 0 ? `right on its ${days}-day norm` : `${fmtAbs(d)} ${d > 0 ? "brighter" : "darker"} than its ${days}-day norm`,
      vsWorld: d => `${fmtAbs(d)} ${d >= 0 ? "brighter" : "darker"} than the world that day`,
      rankOf: (r, n) => `${r} of ${n}`, noRank: "not ranked",
      spark: n => `Tone over the last ${n} days`,
      mostCovered: "Most covered stories", brightStory: "Brightest story", darkStory: "Darkest story",
      storyNote: "Headlines are reconstructed from the article’s web address and link to the original publisher.",
      noStories: "No stories available for this day.",
      nodataPanel: "Too little coverage that day to say much.",
      tipNo: "too little coverage",
      shareText: (w) => `Today the planet feels ${w}. The tone of the world’s news, country by country:`,
      shareCountry: (c, t) => `How the world’s news talks about ${c} today: ${t}.`,
      tone: "tone",
      footer: `Data: <a href="https://www.gdeltproject.org/">The GDELT Project</a> (Event Database, used under its open terms). Map: <a href="https://www.naturalearthdata.com/">Natural Earth</a> via <a href="https://github.com/topojson/world-atlas">world-atlas</a> (public domain). Type: Instrument Serif &amp; Instrument Sans (SIL OFL). This site measures the tone of news coverage, not how people feel.`,
      how: `
<h2>How it works</h2>
<p class="lede">Every day, news outlets around the world publish hundreds of thousands of stories. This map reads their tone and paints it onto the countries they are about.</p>
<h3>Where the data comes from</h3>
<p>The <a href="https://www.gdeltproject.org/">GDELT Project</a> continuously monitors online news worldwide, in many languages. It pulls out the events being reported (who did what, where) and scores the <strong>tone</strong> of every article: the share of positive words minus the share of negative words. Scores usually fall between −10 and +10.</p>
<h3>What we calculate</h3>
<p>Once a day we take GDELT’s list of events from the previous day, group them by the <strong>country where the event takes place</strong>, and average the tone of all articles covering them, weighted by how many articles there were. Roughly a million article mentions go into each day.</p>
<h3>Reading the colours</h3>
<p>News is negative on average, so the world’s “neutral” sits below zero, currently <span class="norm-val">around −2</span>. Colours are therefore relative to the <strong>world norm</strong>: the average global tone across all the days on the slider. <span class="up">Blue</span> means coverage brighter than the norm, <span class="down">orange</span> darker. Hatched countries had fewer than ${MIN_N} article mentions that day, too few to say anything.</p>
<p>The big word at the top compares the world’s tone that day with the same norm: from <em>grim</em> through <em>uneasy</em> and <em>steady</em> to <em>bright</em>.</p>
<h3>What this is not</h3>
<ul>
<li>It is <strong>not how people in a country feel</strong>. It is how news coverage about events there is written, by outlets anywhere in the world.</li>
<li>Coverage is uneven. Some countries and languages are much better represented in GDELT than others, and big stories crowd out small ones.</li>
<li>Tone is measured by word lists, which miss sarcasm, context and nuance. A story about a cancelled war can score negative.</li>
<li>Headlines shown are rebuilt from article web addresses, so they can be clipped or lower-case. They always link to the original source.</li>
</ul>
<h3>Updates</h3>
<p>GDELT publishes each day’s file the following morning (US time). A small robot on GitHub fetches it a few times a day and redraws the map, keeping roughly the last four months of history.</p>
<h3>Credits</h3>
<p>News data: The GDELT Project. Country shapes: Natural Earth (public domain) via world-atlas. Typefaces: Instrument Serif and Instrument Sans, SIL Open Font License. Made by <a href="https://github.com/s-m-a-r-t-ism">Smartism</a>. Code on <a href="https://github.com/s-m-a-r-t-ism/Planet.Mood">GitHub</a>.</p>`,
    },
    nl: {
      skip: "Naar de landenlijst", how_short: "Hoe werkt het", kicker: "de toon van het wereldnieuws",
      pre: "Vandaag voelt de planeet zich", pre_past: "Die dag voelde de planeet zich", post: ".",
      avg_tone: "gemiddelde toon", mentions: "artikelvermeldingen gelezen", loading: "Het nieuws wordt gelezen…",
      darker: "somberder", world_avg: "wereldnorm", brighter: "zonniger", nodata: "te weinig berichtgeving",
      coverage_of: "Nieuws over", vs_week: "t.o.v. vorige week", mentions_short: "artikelvermeldingen",
      conflict: "over conflict", rank: "plek die dag", find: "Zoek een land",
      brightest: "Zonnigste berichtgeving", darkest: "Somberste berichtgeving",
      rank_note: "Van landen met minstens 500 artikelvermeldingen die dag. Tik er een aan om te zien waarom.",
      share: "Deel de stemming van vandaag", share_country: "Deel dit land", download: "Download de kaart als afbeelding",
      updated: "Data bijgewerkt", copied: "Link gekopieerd", play: "Speel de afgelopen weken af", pause: "Pauze",
      moods: ["grimmig", "somber", "onrustig", "kalm", "hoopvol", "zonnig"],
      vsNorm: (d, days) => d === 0 ? `precies op de norm van ${days} dagen` : `${fmtAbs(d)} ${d > 0 ? "zonniger" : "somberder"} dan de norm van ${days} dagen`,
      vsWorld: d => `${fmtAbs(d)} ${d >= 0 ? "zonniger" : "somberder"} dan de wereld die dag`,
      rankOf: (r, n) => `${r} van ${n}`, noRank: "niet gerangschikt",
      spark: n => `Toon over de laatste ${n} dagen`,
      mostCovered: "Meest beschreven verhalen", brightStory: "Zonnigste verhaal", darkStory: "Somberste verhaal",
      storyNote: "Koppen zijn afgeleid van het webadres van het artikel en linken naar de oorspronkelijke bron (meestal Engelstalig).",
      noStories: "Geen verhalen beschikbaar voor deze dag.",
      nodataPanel: "Te weinig berichtgeving die dag om iets te zeggen.",
      tipNo: "te weinig berichtgeving",
      shareText: (w) => `Vandaag voelt de planeet zich ${w}. De toon van het wereldnieuws, land voor land:`,
      shareCountry: (c, t) => `Hoe het wereldnieuws vandaag over ${c} praat: ${t}.`,
      tone: "toon",
      footer: `Data: <a href="https://www.gdeltproject.org/">The GDELT Project</a> (Event Database, gebruikt onder de open voorwaarden). Kaart: <a href="https://www.naturalearthdata.com/">Natural Earth</a> via <a href="https://github.com/topojson/world-atlas">world-atlas</a> (publiek domein). Letters: Instrument Serif &amp; Instrument Sans (SIL OFL). Deze site meet de toon van nieuwsberichten, niet hoe mensen zich voelen.`,
      how: `
<h2>Hoe werkt het</h2>
<p class="lede">Elke dag publiceren nieuwsmedia over de hele wereld honderdduizenden berichten. Deze kaart leest hun toon en schildert die op de landen waar ze over gaan.</p>
<h3>Waar de data vandaan komt</h3>
<p>Het <a href="https://www.gdeltproject.org/">GDELT Project</a> volgt doorlopend online nieuws wereldwijd, in veel talen. Het haalt de gebeurtenissen eruit (wie deed wat, waar) en geeft elk artikel een <strong>toonscore</strong>: het aandeel positieve woorden min het aandeel negatieve woorden. Scores liggen meestal tussen −10 en +10.</p>
<h3>Wat we berekenen</h3>
<p>Eén keer per dag nemen we GDELT’s lijst met gebeurtenissen van de vorige dag, groeperen die per <strong>land waar de gebeurtenis plaatsvindt</strong>, en middelen de toon van alle artikelen erover, gewogen naar het aantal artikelen. Per dag gaat het om ongeveer een miljoen artikelvermeldingen.</p>
<h3>De kleuren lezen</h3>
<p>Nieuws is gemiddeld negatief, dus het “neutrale” punt van de wereld ligt onder nul, nu <span class="norm-val">rond −2</span>. De kleuren zijn daarom relatief ten opzichte van de <strong>wereldnorm</strong>: de gemiddelde wereldwijde toon over alle dagen op de schuifbalk. <span class="up">Blauw</span> betekent zonniger dan de norm, <span class="down">oranje</span> somberder. Gearceerde landen hadden die dag minder dan ${MIN_N} artikelvermeldingen, te weinig om iets over te zeggen.</p>
<p>Het grote woord bovenaan vergelijkt de toon van de wereld die dag met dezelfde norm: van <em>grimmig</em> via <em>onrustig</em> en <em>kalm</em> tot <em>zonnig</em>.</p>
<h3>Wat dit níet is</h3>
<ul>
<li>Het is <strong>niet hoe mensen in een land zich voelen</strong>. Het is hoe berichtgeving over gebeurtenissen dáár geschreven wordt, door media waar dan ook ter wereld.</li>
<li>De dekking is ongelijk. Sommige landen en talen zijn veel beter vertegenwoordigd in GDELT dan andere, en grote verhalen verdringen kleine.</li>
<li>Toon wordt gemeten met woordenlijsten, die sarcasme, context en nuance missen. Een bericht over een afgeblazen oorlog kan negatief scoren.</li>
<li>De getoonde koppen zijn afgeleid van webadressen, dus soms afgekapt of zonder hoofdletters. Ze linken altijd naar de oorspronkelijke bron.</li>
</ul>
<h3>Verversen</h3>
<p>GDELT publiceert het bestand van een dag de ochtend erna (Amerikaanse tijd). Een kleine robot op GitHub haalt het een paar keer per dag op en tekent de kaart opnieuw, met ongeveer de laatste vier maanden historie.</p>
<h3>Bronnen</h3>
<p>Nieuwsdata: The GDELT Project. Landsgrenzen: Natural Earth (publiek domein) via world-atlas. Letters: Instrument Serif en Instrument Sans, SIL Open Font License. Gemaakt door <a href="https://github.com/s-m-a-r-t-ism">Smartism</a>. Code op <a href="https://github.com/s-m-a-r-t-ism/Planet.Mood">GitHub</a>.</p>`,
    },
  };
  const NL_NAMES = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["nl"], { type: "region" }) : null;

  // ---------------- state ----------------
  const S = {
    lang: "en", geo: null, hist: null, latest: null, idx: 0, sel: null,
    norm: -1.8, dayCache: new Map(), byId: new Map(), els: new Map(), playing: false, timer: null,
  };
  const t = k => T[S.lang][k];

  // ---------------- formatting ----------------
  const minus = s => s.replace("-", "−");
  const nf = (d, o) => new Intl.NumberFormat(S.lang === "nl" ? "nl-NL" : "en-GB", o).format(d);
  const fmtTone = v => minus((v > 0 ? "+" : "") + nf(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const fmtAbs = v => nf(Math.abs(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtN = v => v >= 1e6 ? nf(v / 1e6, { maximumFractionDigits: 2 }) + (S.lang === "nl" ? " mln" : "M")
    : v >= 1e4 ? nf(Math.round(v / 1e3)) + "k" : nf(v);
  const dateObj = s => new Date(s + "T12:00:00Z");
  const fmtDate = (s, o) => new Intl.DateTimeFormat(S.lang === "nl" ? "nl-NL" : "en-GB", { timeZone: "UTC", ...o }).format(dateObj(s));
  const name = iso => {
    const c = S.byId.get(iso);
    if (S.lang === "nl" && NL_NAMES && iso !== "XK") { try { return NL_NAMES.of(iso) || c.n; } catch (e) { /* fallthrough */ } }
    return c ? c.n : iso;
  };

  // ---------------- colour ----------------
  // diverging, colour-blind safe (orange <-> cyan), interpolated in OKLab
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
  const colorOf = tone => {
    const x = Math.max(-1, Math.min(1, (tone - S.norm) / SPAN));
    return RAMP[Math.round((x + 1) * 50)];
  };

  // ---------------- data ----------------
  const getJSON = async (url) => {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, { cache: "no-cache" });
        if (r.ok) return r.json();
      } catch (e) { /* retry */ }
      await new Promise(res => setTimeout(res, 600 * (i + 1)));
    }
    throw new Error("failed " + url);
  };
  const dayFile = date => {
    if (!S.dayCache.has(date)) S.dayCache.set(date, getJSON(`data/days/${date}.json?v=${S.latest.updated}`).catch(() => null));
    return S.dayCache.get(date);
  };
  const tone = (iso, i = S.idx) => {
    const c = S.hist.countries[iso];
    if (!c || c.n[i] < MIN_N || c.t[i] == null) return null;
    return c.t[i];
  };
  const nOf = (iso, i = S.idx) => (S.hist.countries[iso] ? S.hist.countries[iso].n[i] : 0);

  // ---------------- map ----------------
  const vp = { k: 1, x: 0, y: 0 };
  function buildMap() {
    const g = S.geo, svg = $("#mapSvg");
    if (g.view) g.h = g.view[3];
    svg.setAttribute("viewBox", `0 0 ${g.w} ${g.h}`);
    $("#map").style.aspectRatio = `${g.w} / ${g.h}`;
    $("#sphere").setAttribute("d", g.sphere);
    $("#grat").setAttribute("d", g.grat);
    const cg = $("#countries"), dg = $("#dots");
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
    cg.appendChild(fragC);
    dg.appendChild(fragD);
    const list = $("#countryList");
    list.innerHTML = "";
  }

  function fillSearch() {
    const opts = [...S.byId.keys()].filter(id => S.hist.countries[id]).map(id => name(id)).sort((a, b) => a.localeCompare(b));
    $("#countryList").innerHTML = opts.map(n => `<option value="${n}">`).join("");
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
    // keep dots a constant on-screen size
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
  function zoomAt(f, px, py, animate = true) {
    const k0 = vp.k, k1 = Math.max(1, Math.min(12, k0 * f));
    const target = { k: k1, x: px - (px - vp.x) * (k1 / k0), y: py - (py - vp.y) * (k1 / k0) };
    animateVP(target, animate);
  }
  let vpAnim = null;
  function animateVP(target, animate = true) {
    const from = { ...vp };
    const tmp = { ...vp };
    Object.assign(vp, target); clampVP(); Object.assign(target, vp); Object.assign(vp, tmp);
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) { Object.assign(vp, target); applyVP(); return; }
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
    const svg = $("#mapSvg"), r = svg.getBoundingClientRect(), g = S.geo;
    const s = Math.min(r.width / g.w, r.height / g.h);
    const ox = (r.width - g.w * s) / 2, oy = (r.height - g.h * s) / 2;
    return [(evt.clientX - r.left - ox) / s, (evt.clientY - r.top - oy) / s];
  }
  function zoomToCountry(id) {
    const c = S.byId.get(id);
    if (!c) return;
    const g = S.geo;
    // aim for the country's main landmass to fill ~3% of the map; big countries stay at full view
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

    const idFrom = el => el && el.dataset ? el.dataset.id : null;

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
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const k1 = Math.max(1, Math.min(12, pinch.k * d / pinch.d));
        vp.k = k1;
        vp.x = pinch.mid[0] - (pinch.mid[0] - pinch.x) * (k1 / pinch.k);
        vp.y = pinch.mid[1] - (pinch.mid[1] - pinch.y) * (k1 / pinch.k);
        clampVP(); applyVP(); moved = true;
        return;
      }
      if (drag) {
        const r = svg.getBoundingClientRect(), s = S.geo.w / r.width;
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
      tip.innerHTML = `<b>${name(id)}</b>` + (v == null ? `<span>${t("tipNo")}</span>`
        : `<span><i style="background:${colorOf(v)}"></i>${t("tone")} ${fmtTone(v)} · ${fmtN(nOf(id))}</span>`);
      tip.hidden = false;
      const x = Math.max(90, Math.min(r.width - 90, e.clientX - r.left));
      tip.style.left = x + "px";
      tip.style.top = Math.max(60, e.clientY - r.top) + "px";
    }
  }

  // ---------------- hero ----------------
  function moodIndex(z) {
    return z < -1.6 ? 0 : z < -0.75 ? 1 : z < -0.2 ? 2 : z < 0.35 ? 3 : z < 1.1 ? 4 : 5;
  }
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
    const z = (gt - mean) / sd;
    const word = t("moods")[moodIndex(z)];
    const isLatest = i === S.hist.dates.length - 1;
    $("#dateLong").textContent = fmtDate(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    $("#hl-pre").textContent = isLatest ? t("pre") : t("pre_past");
    const w = $("#moodWord");
    if (word !== lastWord) {
      w.textContent = word;
      w.classList.remove("swap"); void w.offsetWidth; w.classList.add("swap");
      lastWord = word;
    }
    const col = colorOf(S.norm + (gt - mean) * (SPAN / Math.max(sd * 2.2, 0.3)));
    document.documentElement.style.setProperty("--mood", col);
    $("#globalTone").textContent = fmtTone(gt);
    $("#globalN").textContent = fmtN(gn);
    const diff = Math.round((gt - mean) * 100) / 100;
    $("#globalCompare").textContent = t("vsNorm")(diff, S.hist.dates.length);
    spark($("#globalSpark"), S.hist.global.t, i, mean, 200, 44);
    document.title = `${isLatest ? (S.lang === "nl" ? "Vandaag" : "Today") : fmtDate(d, { day: "numeric", month: "short" })}: ${word} · The Planet’s Mood`;
  }

  function spark(svg, arr, idx, base, W, H) {
    const vals = arr.map(v => (v == null ? null : v));
    const nums = vals.filter(v => v != null);
    if (!nums.length) { svg.innerHTML = ""; return; }
    let lo = Math.min(...nums, base), hi = Math.max(...nums, base);
    if (hi - lo < 0.4) { const m = (hi + lo) / 2; lo = m - 0.2; hi = m + 0.2; }
    const X = i => (i / Math.max(1, vals.length - 1)) * W;
    const Y = v => H - 3 - ((v - lo) / (hi - lo)) * (H - 6);
    let dLine = "", started = false;
    vals.forEach((v, i) => {
      if (v == null) { started = false; return; }
      dLine += (started ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1);
      started = true;
    });
    const firstI = vals.findIndex(v => v != null);
    let lastI = vals.length - 1; while (vals[lastI] == null) lastI--;
    const area = `${dLine}L${X(lastI).toFixed(1)} ${H}L${X(firstI).toFixed(1)} ${H}Z`;
    const cur = vals[idx];
    svg.innerHTML = `<line class="base" x1="0" x2="${W}" y1="${Y(base).toFixed(1)}" y2="${Y(base).toFixed(1)}"/>` +
      (dLine.split("M").length === 2 ? `<path class="area" d="${area}"/>` : "") +
      `<path class="ln" d="${dLine}"/>` +
      (cur != null ? `<ellipse class="now" cx="${X(idx).toFixed(1)}" cy="${Y(cur).toFixed(1)}" rx="${(3 * W / svg.clientWidth || 3).toFixed(2)}" ry="3"/>` : "");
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
  function renderRanks() {
    const r = ranked();
    const row = ([iso, v]) => {
      const x = Math.max(0.04, Math.min(1, Math.abs(v - S.norm) / (SPAN * 2.6)));
      return `<li><button type="button" data-id="${iso}"><span class="rk-name">${name(iso)}</span><span class="rk-val">${fmtTone(v)}<span class="rk-bar" aria-hidden="true"><i style="width:${(x * 100).toFixed(0)}%;background:${colorOf(v)}"></i></span></span></button></li>`;
    };
    $("#topList").innerHTML = r.slice(0, 5).map(row).join("");
    $("#bottomList").innerHTML = r.slice(-5).reverse().map(row).join("");
  }

  // ---------------- panel ----------------
  async function renderPanel() {
    const p = $("#panel");
    if (!S.sel) { p.hidden = true; $("#map").classList.remove("has-sel"); $("#selOutline").setAttribute("d", ""); return; }
    const id = S.sel, i = S.idx, c = S.hist.countries[id];
    p.hidden = false;
    $("#map").classList.add("has-sel");
    for (const [k, els] of S.els) for (const el of els) el.classList.toggle("sel", k === id);
    const els = S.els.get(id);
    $("#selOutline").setAttribute("d", els && els[0].getAttribute("d") || "");
    placePanel();

    $("#pName").textContent = name(id);
    const v = tone(id);
    const gt = S.hist.global.t[i];
    $("#pSwatch").style.background = v == null ? "repeating-linear-gradient(45deg,var(--nodata) 0 4px,#2a333f 4px 6px)" : colorOf(v);
    $("#pTone").textContent = v == null ? "–" : fmtTone(v);
    $("#pVsWorld").textContent = v == null ? t("nodataPanel") : t("vsWorld")(Math.round((v - gt) * 100) / 100);
    // trend vs previous 7 days
    let prev = [];
    for (let j = Math.max(0, i - 7); j < i; j++) { const tv = tone(id, j); if (tv != null) prev.push(tv); }
    const tr = $("#pTrend");
    if (v != null && prev.length >= 3) {
      const d = v - prev.reduce((a, b) => a + b, 0) / prev.length;
      tr.innerHTML = `<span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${fmtAbs(d)}</span>`;
    } else tr.textContent = "–";
    $("#pN").textContent = c ? nf(c.n[i]) : "0";
    const rk = ranked(), pos = rk.findIndex(x => x[0] === id);
    $("#pRank").textContent = pos >= 0 ? t("rankOf")(pos + 1, rk.length) : t("noRank");
    if (c) {
      const series = c.t.map((x, j) => (c.n[j] >= MIN_N ? x : null));
      spark($("#pSpark"), series, i, S.norm, 300, 60);
      $("#pSparkLabel").textContent = t("spark")(series.length);
    }
    $("#pConf").textContent = "…";
    $("#pStories").innerHTML = "";
    const date = S.hist.dates[i];
    const day = await dayFile(date);
    if (S.sel !== id || S.hist.dates[S.idx] !== date) return;
    const dc = day && day.countries[id];
    $("#pConf").textContent = dc ? nf(dc.c * 100, { maximumFractionDigits: 0 }) + "%" : "–";
    $("#pStories").innerHTML = storiesHTML(dc);
  }
  function placePanel() {
    if (innerWidth < 1100) return;
    const m = $("#map");
    document.documentElement.style.setProperty("--panel-top", (m.offsetTop + 10) + "px");
    document.documentElement.style.setProperty("--panel-max", (m.offsetHeight - 20) + "px");
  }
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const safeUrl = u => /^https?:\/\//i.test(u) ? esc(u) : "#";
  function storyLi(s) {
    const [title, url, dom, tn] = s;
    return `<li><a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer nofollow"><span class="st-t">${esc(title)}</span><span class="st-meta"><i style="background:${colorOf(tn)}"></i>${esc(dom)} · ${t("tone")} ${fmtTone(tn)}</span></a></li>`;
  }
  function storiesHTML(dc) {
    if (!dc || (!dc.h?.length && !dc.b)) return `<p class="st-note">${t("noStories")}</p>`;
    let h = `<div class="stories">`;
    if (dc.h?.length) h += `<h3>${t("mostCovered")}</h3><ul>${dc.h.map(storyLi).join("")}</ul>`;
    if (dc.b && dc.d && dc.b[1] !== dc.d[1]) {
      h += `<h3>${t("brightStory")}</h3><ul>${storyLi(dc.b)}</ul><h3>${t("darkStory")}</h3><ul>${storyLi(dc.d)}</ul>`;
    }
    return h + `<p class="st-note">${t("storyNote")}</p></div>`;
  }

  // ---------------- state <-> url ----------------
  function syncURL() {
    const u = new URL(location.href);
    u.pathname = new URL(BASE).pathname;
    const isLatest = S.idx === S.hist.dates.length - 1;
    u.searchParams.delete("date"); u.searchParams.delete("country"); u.searchParams.delete("lang");
    if (!isLatest) u.searchParams.set("date", S.hist.dates[S.idx]);
    if (S.sel) u.searchParams.set("country", S.sel.toLowerCase());
    if (S.lang !== "en") u.searchParams.set("lang", S.lang);
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  }
  function shareURL(withCountry) {
    const d = S.hist.dates[S.idx];
    const isLatest = S.idx === S.hist.dates.length - 1;
    let u;
    if (withCountry && S.sel) u = `${BASE}c/${S.sel.toLowerCase()}/` + (isLatest ? "" : `?date=${d}`);
    else u = isLatest ? BASE : `${BASE}d/${d}/`;
    if (S.lang !== "en") u += (u.includes("?") ? "&" : "?") + "lang=" + S.lang;
    return u;
  }
  async function share(withCountry) {
    const url = shareURL(withCountry);
    const text = withCountry && S.sel
      ? t("shareCountry")(name(S.sel), tone(S.sel) == null ? "–" : `${t("tone")} ${fmtTone(tone(S.sel))}`)
      : t("shareText")($("#moodWord").textContent);
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: "The Planet’s Mood", text, url }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t("copied")); }
    catch (e) { prompt("", url); }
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
    $("#dateShort").textContent = fmtDate(S.hist.dates[S.idx], { day: "numeric", month: "short" });
    paint(); renderHero(); renderRanks();
    if (!fromPlay) { renderPanel(); syncURL(); } else if (S.sel) renderPanelLite();
    const d = S.hist.dates[S.idx];
    $("#ogLink").href = S.idx === S.hist.dates.length - 1 ? "og/latest.png" : `og/${d}.png`;
  }
  function renderPanelLite() {
    // during playback: update numbers, skip story fetches
    const id = S.sel, v = tone(id);
    $("#pSwatch").style.background = v == null ? "var(--nodata)" : colorOf(v);
    $("#pTone").textContent = v == null ? "–" : fmtTone(v);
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
    const b = $("#play"); b.setAttribute("aria-pressed", "true"); b.setAttribute("aria-label", t("pause"));
    let i = S.idx >= S.hist.dates.length - 1 ? Math.max(0, S.hist.dates.length - 30) : S.idx;
    setDate(i, { fromPlay: true });
    S.timer = setInterval(() => {
      i++;
      if (i >= S.hist.dates.length) { stop(); setDate(S.hist.dates.length - 1); return; }
      setDate(i, { fromPlay: true });
    }, 420);
  }
  function stop() {
    S.playing = false; clearInterval(S.timer);
    const b = $("#play"); b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", t("play"));
    renderPanel(); syncURL();
  }

  function setLang(l) {
    S.lang = T[l] ? l : "en";
    document.documentElement.lang = S.lang;
    try { localStorage.setItem("pm-lang", S.lang); } catch (e) { /* private mode */ }
    document.querySelectorAll("[data-i18n]").forEach(el => { const v = T[S.lang][el.dataset.i18n]; if (typeof v === "string") el.textContent = v; });
    document.querySelectorAll(".lang button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === S.lang)));
    $("#howText").innerHTML = t("how");
    if (S.hist) $("#howText .norm-val").textContent = fmtTone(S.norm);
    $("#footText").innerHTML = t("footer");
    $("#play").setAttribute("aria-label", S.playing ? t("pause") : t("play"));
    if (S.hist) {
      lastWord = "";
      fillSearch();
      setDate(S.idx);
      $("#dateFirst").textContent = fmtDate(S.hist.dates[0], { day: "numeric", month: "short" });
      $("#dateLast").textContent = fmtDate(S.hist.dates.at(-1), { day: "numeric", month: "short" });
      $("#updated").textContent = new Intl.DateTimeFormat(S.lang === "nl" ? "nl-NL" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(S.latest.updated.replace("Z", ":00Z"))) + " UTC";
    }
  }

  function legend() {
    const stops = [];
    for (let i = 0; i <= 10; i++) stops.push(RAMP[i * 10]);
    document.documentElement.style.setProperty("--grad", stops.join(","));
    $(".legend-bar").style.background = `linear-gradient(90deg, ${stops.join(",")})`;
  }

  // ---------------- boot ----------------
  async function boot() {
    const q = new URLSearchParams(location.search);
    let lang = q.get("lang");
    if (!lang) { try { lang = localStorage.getItem("pm-lang"); } catch (e) { /* ignore */ } }
    if (!lang) lang = (navigator.language || "").toLowerCase().startsWith("nl") ? "nl" : "en";
    setLang(lang);
    legend();

    try {
      const geoP = getJSON("data/geo.json?v=2");
      S.latest = await getJSON("data/latest.json");
      const v = encodeURIComponent(S.latest.updated);
      [S.geo, S.hist] = await Promise.all([geoP, getJSON(`data/history.json?v=${v}`)]);
    } catch (e) {
      $("#loading").lastElementChild.textContent = S.lang === "nl" ? "Kon de data niet laden. Probeer het later opnieuw." : "Could not load the data. Please try again later.";
      $("#loading").firstElementChild.style.display = "none";
      return;
    }
    S.norm = globalStats().mean;
    buildMap();
    setupInteractions();

    const sl = $("#dateSlider");
    sl.max = S.hist.dates.length - 1;
    let idx = S.hist.dates.length - 1;
    const qd = q.get("date");
    if (qd && S.hist.dates.includes(qd)) idx = S.hist.dates.indexOf(qd);
    S.idx = idx;
    const qc = (q.get("country") || "").toUpperCase();
    if (qc && S.byId.has(qc)) S.sel = qc;

    setLang(S.lang);
    requestAnimationFrame(() => $("#loading").classList.add("done"));
    if (S.sel) { setTimeout(() => zoomToCountry(S.sel), 300); }

    sl.addEventListener("input", () => { if (S.playing) stop(); setDate(+sl.value); });
    $("#play").onclick = play;
    $("#panelClose").onclick = () => select(null);
    $("#shareBtn").onclick = () => share(false);
    $("#pShare").onclick = () => share(true);
    document.querySelectorAll(".lang button").forEach(b => b.onclick = () => { setLang(b.dataset.lang); syncURL(); });
    for (const id of ["topList", "bottomList"]) {
      $("#" + id).addEventListener("click", e => {
        const b = e.target.closest("button[data-id]");
        if (b) { select(b.dataset.id, { from: "list" }); }
      });
    }
    const search = $("#search");
    const trySearch = () => {
      const v = search.value.trim().toLowerCase();
      if (!v) return;
      const hit = [...S.byId.keys()].find(id => name(id).toLowerCase() === v || S.byId.get(id).n.toLowerCase() === v || id.toLowerCase() === v);
      if (hit) { select(hit, { from: "list" }); search.blur(); }
    };
    search.addEventListener("change", trySearch);
    search.addEventListener("keydown", e => { if (e.key === "Enter") trySearch(); });
    document.addEventListener("keydown", e => {
      if (e.target.matches("input")) return;
      if (e.key === "Escape" && S.sel) select(null);
      if (e.key === "ArrowLeft" && !e.target.matches("input,button")) setDate(S.idx - 1);
      if (e.key === "ArrowRight" && !e.target.matches("input,button")) setDate(S.idx + 1);
    });
    addEventListener("resize", placePanel);
    // warm the cache for the current day so the panel opens instantly
    dayFile(S.hist.dates[S.idx]);
  }
  boot();
})();
