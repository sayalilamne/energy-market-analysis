// Page shell (sections, section line, motion) + form handling: collect inputs, call Python,
// render headline tiles, charts, recommendations and the executive summary.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const S = { page: "instructions", inputs: null, result: null, dirty: new Set(), hourly: null };

const form = $("#decision-form");
const sizeSlider = $("#size-slider");
const pueSlider = $("#pue-slider");

// ------------------------------------------------------------------ inputs
function setFill(input) {
  const min = +input.min, max = +input.max;
  input.style.setProperty("--fill", `${((+input.value - min) / (max - min)) * 100}%`);
}
function syncSize() {
  $("#size-readout").textContent = `${sizeSlider.value} MW`;
  $$("[data-size]").forEach((el) => (el.textContent = Number(sizeSlider.value).toLocaleString()));
  setFill(sizeSlider);
}
function syncPue() {
  $("#pue-readout").textContent = Number(pueSlider.value).toFixed(2);
  setFill(pueSlider);
}
sizeSlider.addEventListener("input", syncSize);
pueSlider.addEventListener("input", syncPue);
syncSize();
syncPue();

// Show the backup-duration choice only for partial island mode.
$$('input[name="resilience"]').forEach((r) => r.addEventListener("change", (e) => {
  $("#duration-wrap").classList.toggle("hidden", e.target.value !== "Partial island");
}));

function gatherInputs() {
  const fd = new FormData(form);
  const resilience = fd.get("resilience");
  const duration = resilience === "Partial island" ? (fd.get("duration") || "4 hr") : "n/a";
  return {
    primary_goal:      fd.get("primary_goal"),
    reliability:       fd.get("reliability"),
    carbon_goal:       fd.get("carbon_goal"),
    geography:         fd.get("geography"),
    primary_workload:  fd.get("primary_workload"),
    speed_to_power:    fd.get("speed_to_power"),
    cost_priority:     fd.get("cost_priority"),
    rto:               fd.get("rto"),
    size_mw:           Number(fd.get("size_mw")),
    type:              fd.get("type"),
    ppa:               fd.get("ppa"),
    grid_relationship: fd.get("grid_relationship"),
    resilience,
    duration,
    pue:               Number(fd.get("pue")),
  };
}

// ------------------------------------------------------------------ formatting
function fmtMoney(n) {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${Math.round(n).toLocaleString()}`;
}
function fmtTons(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M t`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k t`;
  return `${Math.round(n)} t`;
}
const pct = (x) => `${Math.round(x * 100)}%`;
const usd = (x, d = 1) => `$${Number(x).toFixed(d)}`;
// The engine pads to five items with a repeated generic line; show each recommendation once.
const uniqueRecs = (list) => [...new Set(list)];
const hi = (s) => `<span class="hi">${s}</span>`;
const escapeAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function tipText(t) {
  if (!t) return "";
  return [`Source: ${t.source}`, `Assumptions: ${t.assumptions}`, `Formula: ${t.formula}`, `Method: ${t.method}`].join("\n\n");
}
function tile(label, value, delta = "", tip = "", cls = "") {
  const info = tip ? `<span class="info" tabindex="0" data-tip="${escapeAttr(tip)}">i</span>` : "";
  return `<div class="tile"><div class="label">${label}${info}</div><div class="value ${cls}">${value}</div><div class="delta">${delta}</div></div>`;
}

// ------------------------------------------------------------------ derived numbers
function mixEntries(mix) {
  return Object.entries(mix).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
}
function carbonFreeShare(mix) {
  return Object.entries(mix).reduce((s, [t, v]) => s + (Charts.CARBON_FREE.has(t) ? v : 0), 0);
}
const label = (t) => Charts.TECH_LABEL[t] || t;

// ------------------------------------------------------------------ render: tiles + recs
function tilesHtml(res) {
  const feasible = res.feasibility.flag === "Feasible";
  return [
    tile("Blended LCOE", `${usd(res.blended_lcoe_per_mwh)}/MWh`, `Post-IRA ${usd(res.lcoe_post_ira)}/MWh`, tipText(res.tooltips.lcoe)),
    tile("Estimated CapEx", fmtMoney(res.total_capex_usd), `PUE ${res.pue.toFixed(2)} · ${res.effective_mw.toFixed(0)} MW site load`, tipText(res.tooltips.capex)),
    tile("Scope 1", fmtTons(res.emissions.scope1_tons), "tCO₂e a year, on-site", tipText(res.tooltips.scope1)),
    tile("Scope 2, location", fmtTons(res.emissions.location_tons), "tCO₂e a year, grid average", tipText(res.tooltips.scope2)),
    tile("Scope 2, market", fmtTons(res.emissions.market_tons), "tCO₂e a year, after carbon-free supply", tipText(res.tooltips.scope2)),
    tile("Feasibility", feasible ? "Feasible" : "Not feasible", res.feasibility.reason || "", tipText(res.tooltips.feasibility), feasible ? "good" : ""),
  ].join("");
}

function renderDashboardText() {
  const res = S.result, inp = S.inputs;
  $("#summary-cards").innerHTML = tilesHtml(res);
  $("#headline-sub").innerHTML = `${inp.size_mw.toLocaleString()} MW ${inp.type.toLowerCase()} data center in ${inp.rto}, ${inp.primary_goal.toLowerCase()} goal`;
  $("#rec-list").innerHTML = uniqueRecs(res.recommendations).map((r) => `<li>${r}</li>`).join("");
  const dom = (res.mix_pct.solar || 0) >= (res.mix_pct.wind || 0) ? "Solar" : "Wind";
  $("#heatmap-sub").textContent = `Typical-year ${dom.toLowerCase()} capacity factor, the mix's larger variable renewable`;
}

// ------------------------------------------------------------------ render: charts (only when the dashboard is visible)
let mixMode = "donut";
let lcoeMode = "pre";

function renderMixChart() {
  if (!S.result) return;
  if (mixMode === "donut") Charts.renderDonut("chart-mix", S.result.mix_pct);
  else Charts.renderSankey("chart-mix", S.result.mix_pct, S.inputs.size_mw, S.inputs.pue);
}
function renderWaterfall() {
  if (!S.result) return;
  Charts.renderWaterfall("chart-waterfall", S.result.lcoe_components, S.result.lcoe_post_ira, lcoeMode);
}
function bindSeg(id, onPick) {
  $(id).addEventListener("click", (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    $$(`${id} button`).forEach((b) => b.classList.toggle("active", b === btn));
    onPick(btn.dataset.mode);
  });
}
bindSeg("#mix-toggle", (m) => { mixMode = m; renderMixChart(); });
bindSeg("#lcoe-toggle", (m) => { lcoeMode = m; renderWaterfall(); });

function dominantRenewable(mixPct) {
  return (mixPct.solar || 0) >= (mixPct.wind || 0) ? "solar" : "wind";
}

function renderCharts() {
  const res = S.result, inp = S.inputs;
  // Mix & emissions
  Charts.renderMap("chart-map", inp.rto);
  renderMixChart();
  Charts.renderTrajectory("chart-trajectory", res.emissions.market_tons, res.iea_nze, inp.size_mw, inp.pue);
  // Cost & trade-offs
  renderWaterfall();
  Charts.renderPareto("chart-pareto", res.blended_lcoe_per_mwh, res.cfe_internal);
  Charts.renderCapexStack("chart-capex", res.capex_breakdown);
  if (S.hourly) Charts.renderCfHeatmap("chart-heatmap", S.hourly, dominantRenewable(res.mix_pct));
  Charts.renderIslandMatrix("chart-island");
  // Timing & policy
  if (S.hourly) Charts.renderDuck("chart-duck", res.duck_curve, res.mix_pct, S.hourly);
  Charts.renderTornado("chart-tornado", res.sensitivity, res.blended_lcoe_per_mwh);
  Charts.renderIraDelta("chart-ira", res.mix_pct, res.blended_lcoe_per_mwh, res.lcoe_post_ira);
}

// ------------------------------------------------------------------ render: executive summary
function mixBar(mix) {
  const parts = mixEntries(mix);
  return `<div class="mix" aria-hidden="true">${parts.map(([t, v]) => `<span style="flex:${v} 1 0;background:${Charts.TECH_COLOR[t]}" title="${label(t)} ${pct(v)}"></span>`).join("")}</div>
    <div class="mix-legend">${parts.map(([t, v]) => `<span><i class="key" style="background:${Charts.TECH_COLOR[t]}"></i>${label(t)} ${pct(v)}</span>`).join("")}</div>`;
}

function listNames(names) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function renderSummary() {
  const res = S.result, inp = S.inputs;
  if (!res) return;
  $("#sum-empty").classList.add("hidden");
  $("#sum-body").classList.remove("hidden");

  const cf = carbonFreeShare(res.mix_pct);
  const top = mixEntries(res.mix_pct).slice(0, 3).map(([t]) => label(t).toLowerCase());
  const feasible = res.feasibility.flag === "Feasible";
  const iraSave = res.blended_lcoe_per_mwh - res.lcoe_post_ira;

  const cfPct = pct(cf), article = /^(8|11|18)/.test(cfPct) ? "an" : "a";
  $("#sum-title").textContent = `A ${inp.size_mw.toLocaleString()} MW site at $${Math.round(res.lcoe_post_ira)}/MWh with ${article} ${cfPct} carbon-free mix`;

  $("#reco").innerHTML = `
    <div class="eyebrow">Recommendation</div>
    <h2>Anchor the site on ${listNames(top)}</h2>
    <ul class="reco-points">
    <li>For a ${hi(`${inp.size_mw.toLocaleString()} MW`)} ${inp.type.toLowerCase()} data center in <b>${inp.rto}</b> with a PUE of ${hi(inp.pue.toFixed(2))} (${hi(`${res.effective_mw.toFixed(0)} MW`)} total site load), the engine recommends the mix below.</li>
    <li>It costs ${hi(`${usd(res.blended_lcoe_per_mwh)}/MWh`)} before IRA credits and ${hi(`${usd(res.lcoe_post_ira)}/MWh`)} after, with ${hi(fmtMoney(res.total_capex_usd))} of capital cost.</li>
    <li>${hi(pct(cf))} of supply is carbon-free, so market-based Scope 2 falls to ${hi(fmtTons(res.emissions.market_tons))} a year from ${hi(fmtTons(res.emissions.location_tons))} on a grid-average basis.</li>
    <li>Interconnection: ${feasible ? `<span class="hi-good">feasible</span>` : hi("not feasible")} on the chosen timeline. ${res.feasibility.reason}</li>
    </ul>
    ${mixBar(res.mix_pct)}`;

  const rows = [
    ["Primary goal", inp.primary_goal], ["Reliability", inp.reliability], ["Carbon goal", inp.carbon_goal],
    ["Market", `${inp.rto}, ${inp.geography}`], ["Site", `${inp.size_mw.toLocaleString()} MW ${inp.type.toLowerCase()}, PUE ${inp.pue.toFixed(2)}`],
    ["Workload", inp.primary_workload.replace("-", " ")], ["Speed to power", inp.speed_to_power.replace("-", " to ")],
    ["PPA", inp.ppa === "none" ? "None" : inp.ppa[0].toUpperCase() + inp.ppa.slice(1)],
    ["Grid relationship", inp.grid_relationship.replace("Grid-tied, ", "").replace(/^./, (c) => c.toUpperCase())],
    ["Resilience", inp.resilience === "Partial island" ? `Partial island, ${inp.duration}` : inp.resilience],
  ];
  $("#sum-inputs").innerHTML = `<tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</tbody>`;

  $("#sum-tiles").innerHTML = tilesHtml(res);
  $("#sum-recs").innerHTML = uniqueRecs(res.recommendations).map((r) => `<li>${r}</li>`).join("");

  // Watch-outs, all read from this run's results
  const risks = [];
  if (!feasible) risks.push(`<b>Interconnection.</b> ${res.feasibility.reason}`);
  const driver = res.sensitivity.slice().sort((a, b) => b.swing - a.swing)[0];
  if (driver) risks.push(`<b>${driver.variable}</b> moves cost the most: LCOE ranges from ${hi(`${usd(driver.low_lcoe)}`)} to ${hi(`${usd(driver.high_lcoe)}/MWh`)} across a one-standard-deviation swing.`);
  if (iraSave > 0) risks.push(`<b>Tax policy.</b> IRA credits are worth ${hi(`${usd(iraSave)}/MWh`)} (${pct(iraSave / res.blended_lcoe_per_mwh)} of LCOE); losing them would raise cost by that much.`);
  const fossil = 1 - cf;
  if (fossil > 0.005) risks.push(`<b>Carbon.</b> Fossil generation is ${hi(pct(fossil))} of the mix and emits ${hi(fmtTons(res.emissions.scope1_tons))} a year on site; a stricter carbon goal would remove it.`);
  else risks.push(`<b>Firm supply.</b> With no fossil generation, round-the-clock reliability rests on nuclear, geothermal, hydro and storage.`);
  if (res.premium > 1) risks.push(`<b>Island mode</b> adds a ${hi(pct(res.premium - 1))} CapEx premium for ${inp.duration} of backup.`);
  if (feasible) risks.push(`<b>Interconnection.</b> ${res.feasibility.reason} Queue times are typical values, not a site study.`);
  $("#sum-risks").innerHTML = risks.map((r) => `<li>${r}</li>`).join("");
}

// ------------------------------------------------------------------ run
function run() {
  S.inputs = gatherInputs();
  S.result = window.runAnalysis(S.inputs);
  $("#empty-state").classList.add("hidden");
  $("#results-pane").classList.remove("hidden");
  renderDashboardText();
  renderSummary();
  S.dirty.add("dashboard");
  renderPage();
  revealCards();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  run();
  // Bring the headline results into view after a manual run
  if (S.page === "dashboard" && window.scrollY > 200) $("#results-pane").scrollIntoView({ behavior: "smooth" });
});

window.__onPyodideReady = async (meta) => {
  const dates = Object.values(meta).map((m) => m.refreshed).sort();
  const asof = dates[dates.length - 1];
  $("#bar-ctx").textContent = `NREL ATB 2024 · EPA eGRID 2022 · EIA 860/923 · 7 RTOs / ISOs · data as of ${asof}`;
  $("#data-asof").textContent = `Datasets last refreshed ${asof}.`;
  try {
    const res = await fetch("data/hourly_profiles.json");
    S.hourly = await res.json();
  } catch (e) {
    console.warn("Could not load hourly profiles:", e);
  }
  // Open with results for the default criteria so every page has something to read.
  run();
};

// ------------------------------------------------------------------ sections
const STOPS = [
  { id: "instructions", label: "Instructions (How to use)", short: "How to use", tiny: "How to" },
  { id: "dashboard", label: "Dashboard (Inputs & results)", short: "Dashboard", tiny: "Inputs" },
  { id: "summary", label: "Executive summary", short: "Summary", tiny: "Summary" },
  { id: "method", label: "Methodology & sources", short: "Methodology", tiny: "Method" },
];

function route() {
  const page = (location.hash || "#instructions").slice(1);
  S.page = $(`#page-${page}`) ? page : "instructions";
  document.body.classList.toggle("full", S.page !== "instructions");
  $("#lift").inert = S.page !== "instructions";
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${S.page}`));
  drawSteps();
  pageNav();
  window.scrollTo({ top: 0, behavior: "instant" });
  renderPage();
  revealCards();
}

function renderPage() {
  if (S.page !== "dashboard" || !S.result || !S.dirty.has("dashboard")) return;
  if (!window.Plotly) { setTimeout(renderPage, 100); return; }
  renderCharts();
  S.dirty.delete("dashboard");
}

function pageNav() {
  const i = STOPS.findIndex((s) => s.id === S.page);
  const prev = STOPS[i - 1], next = STOPS[i + 1];
  const nav = $("#page-nav");
  if (S.page === "instructions") { nav.innerHTML = ""; return; }
  nav.innerHTML = (prev ? `<button class="btn" data-go="${prev.id}" aria-label="Back to ${prev.label}"><span class="arr back" aria-hidden="true">←</span> ${prev.short}</button>` : "<span></span>")
    + (next ? `<button class="btn primary" data-go="${next.id}" aria-label="Next: ${next.label}">${next.label} <span class="arr" aria-hidden="true">→</span></button>` : "");
}

document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) location.hash = `#${go.dataset.go}`;
});
window.addEventListener("hashchange", route);

// ------------------------------------------------------------------ motion: glide in, snap, fade past
const revealer = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); revealer.unobserve(e.target); }
    }), { rootMargin: "0px 0px -6% 0px", threshold: 0.04 })
  : null;

// Height of the sticky header (section line, plus the context bar on inner pages).
function headerHeight() {
  const bar = $("#bar");
  return $("#steps").offsetHeight + (bar && getComputedStyle(bar).display !== "none" ? bar.offsetHeight : 0);
}

// Sections snap to sit just under the header; a section that has mostly slid behind it fades back.
let pastRaf = 0;
function markPast() {
  cancelAnimationFrame(pastRaf);
  pastRaf = requestAnimationFrame(() => {
    const H = headerHeight();
    document.documentElement.style.scrollPaddingTop = `${H + 16}px`;
    $$(".page.active .card").forEach((c) => {
      if (c.parentElement.closest(".card")) return;
      // The inputs panel never fades: it stays fully readable while in use.
      if (c.classList.contains("sticky")) { c.classList.remove("past"); return; }
      const r = c.getBoundingClientRect();
      c.classList.toggle("past", H - r.top > Math.min(r.height * 0.4, 220));
    });
  });
}
window.addEventListener("scroll", markPast, { passive: true });
window.addEventListener("resize", () => { markPast(); drawSteps(); });

function revealCards() {
  markPast();
  if (!revealer) return;
  $$(".page.active .card").forEach((c) => {
    if (c.parentElement.closest(".card") || c.classList.contains("reveal") || c.offsetParent === null) return;
    c.classList.add("reveal");
    revealer.observe(c);
  });
}

// ------------------------------------------------------------------ section line
// A thin rule with one dot per section and an arrow between each pair. On load the rule
// draws in from the left, the dots pop in and the arrows follow in sequence. A half circle
// lifts over the current section and glides to whichever section is hovered or opened.
const DOT = 9.5, ARC = 16, LY = 22, EASE = 4;
const steps = { x: null, w: 0, over: null, raf: 0, drawn: false };
const linePath = (x, h, w) => {
  const r = ARC, y = LY - EASE * (h / r);
  return `M0,${LY}L${Math.max(0, x - r - EASE)},${LY}Q${x - r},${LY} ${x - r},${y}A${r},${h} 0 0 1 ${x + r},${y}Q${x + r},${LY} ${Math.min(w, x + r + EASE)},${LY}L${w},${LY}`;
};

function drawSteps() {
  const box = $("#steps-in");
  const w = box.clientWidth;
  if (!w) return;
  const n = STOPS.length;
  const at = (i) => (w * (i + 0.5)) / n;
  if (w !== steps.w) {
    steps.w = w;
    const narrow = w < 760;
    const first = !steps.drawn;
    const delay = (s) => (first ? ` style="animation-delay:${s}s"` : ` style="animation:none"`);
    $("#steps").classList.toggle("narrow", narrow);
    const x0 = at(Math.max(0, STOPS.findIndex((s) => s.id === S.page)));
    box.innerHTML = `<svg width="${w}" height="${LY + DOT + 3}" aria-hidden="true"><path class="rule" pathLength="1" d="${linePath(x0, ARC, w)}"${first ? "" : ' style="animation:none"'}></path>`
      + STOPS.slice(1).map((_, i) => `<path class="arrow" data-i="${i}" d="M${(at(i) + at(i + 1)) / 2 - 4},${LY - 6}l6,6l-6,6"${delay(0.75 + i * 0.22)}></path>`).join("")
      + STOPS.map((_, i) => `<circle cx="${at(i)}" cy="${LY}" r="${narrow ? 7.5 : DOT}"${delay(0.35 + i * 0.22)}></circle>`).join("")
      + "</svg>"
      + STOPS.map((s, i) => `<button style="left:${at(i)}px;max-width:${Math.floor(w / n) - 6}px;${first ? `animation-delay:${0.45 + i * 0.22}s` : "animation:none"}" data-i="${i}" aria-label="${s.label}">${w / n < 64 ? s.tiny : w / n < 120 ? s.short : s.label}</button>`).join("");
    $$("button", box).forEach((b) => {
      const i = +b.dataset.i;
      b.addEventListener("click", () => { steps.over = null; location.hash = `#${STOPS[i].id}`; });
      b.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") { steps.over = i; glide(); } });
      b.addEventListener("focus", (e) => { if (e.target.matches(":focus-visible")) { steps.over = i; glide(); } });
      b.addEventListener("blur", () => { steps.over = null; glide(); });
    });
    box.onpointerleave = () => { steps.over = null; glide(); };
    steps.x = x0;
    steps.drawn = true;
  }
  const cur = STOPS.findIndex((s) => s.id === S.page);
  $$("button", box).forEach((b, i) => (i === cur ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  glide();
}

function glide() {
  const box = $("#steps-in"), w = steps.w, n = STOPS.length;
  const path = $("path.rule", box);
  if (!path) return;
  const cur = STOPS.findIndex((s) => s.id === S.page);
  const target = steps.over ?? cur;
  $$("circle", box).forEach((c, i) => c.classList.toggle("on", i === cur || i === steps.over));
  const to = (w * (target + 0.5)) / n;
  const from = steps.x ?? to;
  const put = (x, h) => { steps.x = x; path.setAttribute("d", linePath(x, h, w)); };
  cancelAnimationFrame(steps.raf);
  if (Math.abs(to - from) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return put(to, ARC);
  const t0 = performance.now(), ms = Math.min(620, 340 + Math.abs(to - from) * 0.35);
  const tick = (now) => {
    const t = Math.max(0, Math.min(1, (now - t0) / ms));
    const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    put(from + (to - from) * e, ARC * (1 - 0.6 * Math.sin(Math.PI * e)));
    if (t < 1) steps.raf = requestAnimationFrame(tick);
  };
  steps.raf = requestAnimationFrame(tick);
}

route();
