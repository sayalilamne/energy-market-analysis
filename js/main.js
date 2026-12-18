// Page shell (sections, section line, motion) + form handling: collect inputs, call Python,
// render headline tiles, charts, recommendations and the executive summary.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const S = { page: "instructions", inputs: null, result: null, dirty: new Set() };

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
const label = (t) => Charts.TECH_LABEL[t] || t;
const kt = (t) => fmtTons(t);
const totalEmissions = (em) => em.scope1_tons + em.market_hourly_tons;
const fmtMw = (x) => `${Math.round(x).toLocaleString()} MW`;
function genMw(res) {
  return Object.values(res.sizing.nameplate_mw).reduce((a, b) => a + b, 0);
}
function listNames(names) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ render: tiles + recs
function tilesHtml(res) {
  const feasible = res.feasibility.flag === "Feasible";
  const c = res.costs, m = res.matching, em = res.emissions, tt = res.tooltips;
  return [
    tile("System cost", `${usd(c.per_mwh_post)}/MWh`, `After tax credits · ${usd(c.per_mwh)} before · generation LCOE ${usd(res.generation_lcoe)}`, tipText(tt.system_cost)),
    tile("Capital cost", fmtMoney(c.capex_total), `${fmtMw(genMw(res))} generation, ${Math.round(res.sizing.bess_mwh)} MWh battery, ${fmtMw(res.sizing.backup_mw)} backup`, tipText(tt.capex)),
    tile("Carbon-free, annual / hourly", `${pct(Math.min(1, m.annual_cfe))} / ${pct(m.hourly_cfe)}`, m.has_target ? `24/7 target ${pct(m.target)} of hours' load` : "Clean MWh over the year / in the same hour", `${tipText(tt.annual_cfe)}\n\nHourly: ${tt.hourly_cfe.formula}`),
    tile("Scope 1", fmtTons(em.scope1_tons), "t CO₂e a year: on-site gas and backup tests", tipText(tt.scope1)),
    tile("Scope 2, market (hourly)", fmtTons(em.market_hourly_tons), `Annual-matched ${fmtTons(em.market_annual_tons)} · location ${fmtTons(em.location_tons)}`, `${tipText(tt.scope2_market)}\n\nLocation-based: ${tt.scope2_location.formula}`),
    tile("Feasibility", feasible ? "Feasible" : "Not feasible", res.feasibility.reason || "", tipText(tt.feasibility), feasible ? "good" : ""),
  ].join("");
}

function fixedNote(res, inp) {
  const L = res.load;
  return `<b>Fixed capacity.</b> These results are for one ${hi(`${inp.size_mw.toLocaleString()} MW`)} IT site: ${hi(`${L.facility_mw.toFixed(0)} MW`)} facility load at PUE ${inp.pue.toFixed(2)}, drawn flat for all 8,760 hours (${hi(`${(L.annual_mwh / 1e6).toFixed(2)} TWh`)} a year). Phased build-out and load growth are not modelled; change the size and run again to compare. Some inputs are screening estimates; see <a href="#method">Limitations</a>.`;
}

function renderDecision(res) {
  const d = res.decision, w = d.weights.final;
  const head = `<thead><tr><th>Technology</th>${Charts.CRITERIA.map((c) => `<th class="num">${Charts.CRITERIA_LABEL[c]}<br><span class="w">${pct(w[c])}</span></th>`).join("")}<th class="num">Score</th><th class="num">Share</th></tr></thead>`;
  const cell = (v) => `<td class="num sc" style="--s:${v.toFixed(3)}">${v.toFixed(2)}</td>`;
  const rows = d.table.map((r) => `<tr class="${r.share > 0 ? "" : "dim"}"><td><i class="key" style="background:${Charts.TECH_COLOR[r.tech]}"></i>${label(r.tech)}</td>${Charts.CRITERIA.map((c) => cell(r[c])).join("")}<td class="num">${r.total.toFixed(2)}${r.multiplier !== 1 ? ` <span class="mult">×${r.multiplier}</span>` : ""}</td><td class="num">${r.share > 0 ? hi(pct(r.share)) : "under 5%"}</td></tr>`).join("");
  const out = d.excluded.map((x) => `<tr class="out"><td><i class="key" style="background:${Charts.TECH_COLOR[x.tech]}"></i>${label(x.tech)}</td><td colspan="${Charts.CRITERIA.length + 2}">Excluded · ${x.rule}: ${x.reason}</td></tr>`).join("");
  $("#dm-table").innerHTML = `${head}<tbody>${rows}${out}</tbody>`;
  $("#dm-how").innerHTML = `Weights in the header sum to 100%. Score = Σ weight × criterion score${d.table.some((r) => r.multiplier !== 1) ? " × grid-relationship multiplier" : ""}; energy share ∝ score³. Darker cells score higher.`;

  const hard = d.rules.map((r) => `<li>${r}</li>`);
  hard.push(...d.excluded.map((x) => `<li class="x"><b>${label(x.tech)} excluded.</b> ${x.reason}.</li>`));
  hard.push(`<li class="${res.feasibility.flag === "Feasible" ? "" : "x"}"><b>Interconnection: ${res.feasibility.flag.toLowerCase()}.</b> ${res.feasibility.reason}</li>`);
  $("#hard-list").innerHTML = hard.join("");
  const ap = d.weights.applied;
  $("#soft-list").innerHTML = ap.length
    ? `Your preferences added weight: ${ap.map((a) => `${a.value.replace(/\s*\(.*\)/, "")} → ${Charts.CRITERIA_LABEL[a.criterion].toLowerCase()} +${Math.round(a.added * 100)} pts`).join("; ")}. Weights are then rescaled to 100%.`
    : "No preference changes the goal's baseline weights.";
}

function renderRegionTable(res, inp) {
  const head = `<thead><tr><th>RTO / ISO</th><th class="num">System cost<br>$/MWh</th><th class="num">Annual<br>CFE</th><th class="num">Hourly<br>CFE</th><th class="num">Emissions<br>t CO₂e/yr</th><th class="num">Grid intensity<br>lb/MWh</th><th class="num">Grid clean<br>share</th><th class="num">Wholesale<br>$/MWh</th><th>Timeline</th></tr></thead>`;
  const rows = res.regions.map((r) => `<tr class="${r.rto === inp.rto ? "me" : ""}"><td>${r.rto}${r.rto === inp.rto ? " (selected)" : ""}</td><td class="num">${usd(r.cost_per_mwh)}</td><td class="num">${pct(Math.min(1, r.annual_cfe))}</td><td class="num">${pct(r.hourly_cfe)}</td><td class="num">${fmtTons(r.emissions_t).replace(" t", "")}</td><td class="num">${Math.round(r.grid_intensity)}</td><td class="num">${r.grid_cf_share != null ? pct(r.grid_cf_share) : "–"}</td><td class="num">$${r.grid_price}</td><td>${r.feasible ? "Fits" : "Too slow"}</td></tr>`).join("");
  $("#region-table").innerHTML = `${head}<tbody>${rows}</tbody>`;
}

function renderDashboardText() {
  const res = S.result, inp = S.inputs;
  $("#summary-cards").innerHTML = tilesHtml(res);
  $("#fixed-note").innerHTML = fixedNote(res, inp);
  $("#headline-sub").innerHTML = `${inp.size_mw.toLocaleString()} MW ${inp.type.toLowerCase()} data center in ${inp.rto}, ${inp.primary_goal.toLowerCase()} goal`;
  $("#rec-list").innerHTML = res.recommendations.map((r) => `<li>${r}</li>`).join("");
  renderDecision(res);
  renderRegionTable(res, inp);
  const m = res.matching;
  $("#match-sub").innerHTML = `Annual matching ${hi(pct(Math.min(1, m.annual_cfe)))} counts clean MWh over the year; hourly matching ${hi(pct(m.hourly_cfe))} counts only clean energy used in the same hour. Each cell is one hour of an average day.`;
  $("#match-info").dataset.tip = `${tipText(res.tooltips.hourly_cfe)}\n\nAnnual: ${res.tooltips.annual_cfe.formula}`;
  const top = res.sensitivity.tornado[0];
  $("#tornado-sub").innerHTML = `Change in annual cost after credits (base ${hi(fmtMoney(res.sensitivity.base_annual_usd))} a year) when one driver moves, with the built portfolio held fixed. ${top ? `${top.variable} moves it most.` : ""}`;
}

// ------------------------------------------------------------------ render: charts (only when the dashboard is visible)
let mixMode = "energy", costMode = "pre", dayMonth = 6;

function renderMixChart() {
  if (!S.result) return;
  if (mixMode === "energy") Charts.renderMixEnergy("chart-mix", S.result.mix_pct);
  else Charts.renderMixCapacity("chart-mix", S.result.sizing, S.result.load);
  $("#mix-sub").textContent = mixMode === "energy" ? "Share of annual energy by technology; inner ring is carbon-free vs fossil" : "Installed MW needed to deliver those shares, plus battery and backup";
}
const renderCost = () => S.result && Charts.renderWaterfall("chart-waterfall", S.result.costs, costMode);
const renderDayChart = () => S.result && Charts.renderDay("chart-day", S.result.balance.days[dayMonth]);
function bindSeg(id, onPick) {
  $(id).addEventListener("click", (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    $$(`${id} button`).forEach((b) => b.classList.toggle("active", b === btn));
    onPick(btn.dataset.mode);
  });
}
bindSeg("#mix-toggle", (m) => { mixMode = m; renderMixChart(); });
bindSeg("#cost-toggle", (m) => { costMode = m; renderCost(); });
bindSeg("#day-toggle", (m) => { dayMonth = +m; renderDayChart(); });

function renderCharts() {
  const res = S.result, inp = S.inputs;
  const islandLabel = inp.resilience === "Partial island" ? `Island ${inp.duration}` : "Grid-tied";
  Charts.renderWeights("chart-weights", res.decision.weights);
  renderMixChart();
  renderDayChart();
  Charts.renderMatch("chart-match", res.balance.match_matrix);
  Charts.renderTrajectory("chart-trajectory", res.trajectory);
  Charts.renderRegionMap("chart-map", res.regions, inp.rto);
  Charts.renderRegionMix("chart-regions", res.regions, inp.rto);
  renderCost();
  Charts.renderPareto("chart-pareto", res.alternatives, inp.primary_goal);
  Charts.renderCapexStack("chart-capex", res.capex_breakdown);
  Charts.renderIsland("chart-island", res.resilience_options, islandLabel);
  Charts.renderTornado("chart-tornado", res.sensitivity.tornado);
  Charts.renderTarget("chart-sens-rel", res.sensitivity.targets.reliability, inp.reliability.split(" (")[0]);
  Charts.renderTarget("chart-sens-carbon", res.sensitivity.targets.carbon, inp.carbon_goal);
}

// ------------------------------------------------------------------ render: executive summary
function mixBar(mix) {
  const parts = mixEntries(mix);
  return `<div class="mix" aria-hidden="true">${parts.map(([t, v]) => `<span style="flex:${v} 1 0;background:${Charts.TECH_COLOR[t]}" title="${label(t)} ${pct(v)}"></span>`).join("")}</div>
    <div class="mix-legend">${parts.map(([t, v]) => `<span><i class="key" style="background:${Charts.TECH_COLOR[t]}"></i>${label(t)} ${pct(v)}</span>`).join("")}</div>`;
}

function renderSummary() {
  const res = S.result, inp = S.inputs;
  if (!res) return;
  $("#sum-empty").classList.add("hidden");
  $("#sum-body").classList.remove("hidden");

  const c = res.costs, m = res.matching, em = res.emissions;
  const top = mixEntries(res.mix_pct).slice(0, 3).map(([t]) => label(t).toLowerCase());
  const feasible = res.feasibility.flag === "Feasible";
  const hourly = pct(m.hourly_cfe);
  $("#sum-title").textContent = `A ${inp.size_mw.toLocaleString()} MW site at $${Math.round(c.per_mwh_post)}/MWh, ${hourly} carbon-free hour by hour`;

  const plate = mixEntries(res.sizing.nameplate_mw).map(([t, mw]) => `${fmtMw(mw)} ${label(t).toLowerCase()}`);
  $("#reco").innerHTML = `
    <div class="eyebrow">Recommendation</div>
    <h2>Anchor the site on ${listNames(top)}</h2>
    <ul class="reco-points">
    <li>For a ${hi(`${inp.size_mw.toLocaleString()} MW`)} ${inp.type.toLowerCase()} data center in <b>${inp.rto}</b> (${hi(`${res.load.facility_mw.toFixed(0)} MW`)} facility load at PUE ${inp.pue.toFixed(2)}), build or contract ${listNames(plate)}, a ${hi(`${Math.round(res.sizing.bess_mwh)} MWh`)} battery and ${hi(fmtMw(res.sizing.backup_mw))} of backup.</li>
    <li>All-in supply costs ${hi(`${usd(c.per_mwh_post)}/MWh`)} after tax credits (${usd(c.per_mwh)} before), with ${hi(fmtMoney(c.capex_total))} of capital across the portfolio.</li>
    <li>Clean energy covers ${hi(pct(Math.min(1, m.annual_cfe)))} of consumption over the year and ${hi(pct(m.hourly_cfe))} hour by hour. Market-based Scope 2 is ${hi(fmtTons(em.market_hourly_tons))} a year on an hourly basis, against ${hi(fmtTons(em.location_tons))} location-based.</li>
    <li>Interconnection: ${feasible ? `<span class="hi-good">feasible</span>` : hi("not feasible")} on the chosen timeline. ${res.feasibility.reason}</li>
    <li>The analysis covers one fixed ${inp.size_mw.toLocaleString()} MW capacity at full load; phased growth is not modelled.</li>
    </ul>
    ${mixBar(res.mix_pct)}`;

  const rows = [
    ["Primary goal", inp.primary_goal], ["Cost priority", inp.cost_priority], ["Reliability", inp.reliability], ["Carbon goal", inp.carbon_goal],
    ["Market", `${inp.rto}, ${inp.geography}`], ["Site", `${inp.size_mw.toLocaleString()} MW ${inp.type.toLowerCase()}, PUE ${inp.pue.toFixed(2)}`],
    ["Workload", inp.primary_workload], ["Speed to power", inp.speed_to_power.replace("-", " to ")],
    ["PPA", inp.ppa === "none" ? "None" : cap1(inp.ppa)],
    ["Grid relationship", cap1(inp.grid_relationship.replace("Grid-tied, ", ""))],
    ["Resilience", inp.resilience === "Partial island" ? `Partial island, ${inp.duration}` : inp.resilience],
  ];
  $("#sum-inputs").innerHTML = `<tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</tbody>`;

  $("#sum-tiles").innerHTML = tilesHtml(res);
  $("#sum-recs").innerHTML = res.recommendations.map((r) => `<li>${r}</li>`).join("");

  // Watch-outs, all read from this run's results
  const risks = [];
  if (!feasible) risks.push(`<b>Interconnection.</b> ${res.feasibility.reason}`);
  const driver = res.sensitivity.tornado[0];
  if (driver) risks.push(`<b>${driver.variable}</b> moves cost the most: annual cost ranges from ${hi(fmtMoney(driver.low_usd))} to ${hi(fmtMoney(driver.high_usd))}.`);
  const gap = Math.min(1, m.annual_cfe) - m.hourly_cfe;
  if (gap >= 0.03) risks.push(`<b>Hourly matching.</b> The mix is ${hi(pct(Math.min(1, m.annual_cfe)))} clean over the year but ${hi(pct(m.hourly_cfe))} hour by hour; if buyers or rules move to 24/7 accounting, Scope 2 rises from ${hi(fmtTons(em.market_annual_tons))} to ${hi(fmtTons(em.market_hourly_tons))}.`);
  const credits = -c.components_per_mwh.credits;
  if (credits > 0.5) risks.push(`<b>Tax policy.</b> Credits are worth ${hi(`${usd(credits)}/MWh`)} (${pct(credits / c.per_mwh)} of system cost) for eligible storage and firm clean resources.`);
  const cheaper = res.regions.filter((r) => r.feasible && r.rto !== inp.rto).sort((a, b) => a.cost_per_mwh - b.cost_per_mwh)[0];
  if (cheaper && cheaper.cost_per_mwh < c.per_mwh_post) risks.push(`<b>Location.</b> ${cheaper.rto} would cost ${hi(`${usd(cheaper.cost_per_mwh)}/MWh`)} for the same criteria (${pct(cheaper.hourly_cfe)} hourly clean).`);
  if (res.mix_pct.natural_gas) risks.push(`<b>Fuel.</b> Gas supplies ${hi(pct(res.mix_pct.natural_gas))} of the energy and emits ${hi(fmtTons(em.scope1_tons))} a year on site.`);
  risks.push(`<b>Screening estimates.</b> Lead times, queue waits, wholesale prices, the diesel backup cost and the hourly solar and wind shapes are estimates, not a site study.`);
  risks.push(`<b>Hourly matching is somewhat optimistic.</b> It uses one average day per month; real hour-by-hour matching would be lower, especially for wind and solar.`);
  $("#sum-risks").innerHTML = risks.map((r) => `<li>${r}</li>`).join("");
}

// ------------------------------------------------------------------ render: methodology data table
function renderDataTable(res) {
  const names = {
    nrel_atb_2024: "Technology costs", eia_capacity_factors: "Capacity factors", egrid_2022: "Grid emissions",
    scope1_factors: "Combustion factors", iea_nze_benchmark: "Net-zero path", ira_incentives: "Tax credits",
    capex_components: "CapEx split", hourly_profiles: "Hourly shapes", rto_hourly_sample: "Grid clean share", grid_prices: "Wholesale prices",
  };
  const units = (u) => (typeof u === "string" ? u : Object.entries(u || {}).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join("; "));
  $("#data-table tbody").innerHTML = Object.entries(res.data_meta).map(([k, m]) =>
    `<tr><td>${names[k] || k}</td><td>${m.source || ""}</td><td>${m.vintage || ""}</td><td>${m.geography || ""}</td><td>${units(m.units)}</td><td>${m.status || ""}</td></tr>`).join("")
    + `<tr><td>Interconnection</td><td>LBNL Queued Up: typical request-to-operation times by RTO</td><td>2024</td><td>7 RTOs / ISOs</td><td>years</td><td>summarized in the engine</td></tr>`;
}

// ------------------------------------------------------------------ run
function run() {
  S.inputs = gatherInputs();
  S.result = window.runAnalysis(S.inputs);
  $("#empty-state").classList.add("hidden");
  $("#results-pane").classList.remove("hidden");
  renderDashboardText();
  renderSummary();
  renderDataTable(S.result);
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
  const dates = Object.values(meta).map((m) => m.refreshed).filter(Boolean).sort();
  const asof = dates[dates.length - 1];
  $("#bar-ctx").textContent = `NREL ATB 2024 · EPA eGRID 2022 · EIA 860/923 · 7 RTOs / ISOs · data as of ${asof}`;
  $("#data-asof").textContent = `Datasets last refreshed ${asof}. Each file's _meta block records its source, vintage, geography and units. The values are curated seeds: the refresh scripts have not yet been run against the live sources.`;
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
