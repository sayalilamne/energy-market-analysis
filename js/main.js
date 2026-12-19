// Page shell (sections, section line, motion) + form handling: collect inputs, call Python,
// render headline tiles, charts, recommendations and the executive summary.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const S = { page: "overview", inputs: null, result: null, base: null, dirty: new Set() };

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
function tile(label, value, delta = "", tip = "", cls = "", ico = "") {
  const info = tip ? `<span class="info" tabindex="0" data-tip="${escapeAttr(tip)}">i</span>` : "";
  return `<div class="tile"><div class="label">${ico}${label}${info}</div><div class="value ${cls}">${value}</div><div class="delta">${delta}</div></div>`;
}

// ------------------------------------------------------------------ derived numbers
function mixEntries(mix) {
  return Object.entries(mix).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
}
const label = (t) => Charts.TECH_LABEL[t] || t;
const totalEmissions = (em) => em.scope1_tons + em.market_hourly_tons;
const fmtMw = (x) => `${Math.round(x).toLocaleString()} MW`;
function genMw(res) {
  return Object.values(res.sizing.nameplate_mw).reduce((a, b) => a + b, 0);
}
function listNames(names) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ icons
// Small grey line icons (24 grid, 1.7 strokes, round ends) that mark key sections, in the same style as the
// grid-battery-dispatch dashboard. Decorative: each sits beside a text label, so it is hidden from screen readers.
const ICON_PATHS = {
  problem: '<path d="M12 3.5 2.6 19.8h18.8z"/><path d="M12 9.5v4.8"/><path d="M12 17.2h.01"/>',
  target: '<circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
  answer: '<path d="M9.3 18h5.4M10.2 21h3.6"/><path d="M12 3a6 6 0 0 0-3.7 10.7c.7.6 1 1.3 1 2.1v.2h5.4v-.2c0-.8.3-1.5 1-2.1A6 6 0 0 0 12 3z"/>',
  memo: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 16.8h4"/>',
  recommend: '<circle cx="12" cy="12" r="9"/><path d="m8 12.4 2.7 2.7L16.2 9.6"/>',
  risk: '<path d="M2.2 12S5.7 5.5 12 5.5 21.8 12 21.8 12 18.3 18.5 12 18.5 2.2 12 2.2 12z"/><circle cx="12" cy="12" r="3"/>',
  owners: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20.5c0-3.4 2.8-6.1 6.2-6.1s6.2 2.7 6.2 6.1"/><path d="M16 4.7a3.4 3.4 0 0 1 0 6.6M21.2 20.5c0-2.8-1.8-5.1-4.4-5.9"/>',
  options: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  inputs: '<path d="M3.5 7h9.5M18.5 7h2M3.5 17h3M12 17h8.5"/><circle cx="15.7" cy="7" r="2.3"/><circle cx="9.3" cy="17" r="2.3"/>',
  summary: '<rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M8 16.5v-4M12 16.5v-8.5M16 16.5v-6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  scale: '<path d="M12 4v16M8 20h8M4.5 7.5h15"/><path d="M4.5 7.5 2 13.5a2.8 2.8 0 0 0 5 0z"/><path d="M19.5 7.5 17 13.5a2.8 2.8 0 0 0 5 0z"/>',
  pin: '<path d="M12 21s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.4"/>',
  cost: '<circle cx="12" cy="12" r="9"/><path d="M14.8 9c-.5-.9-1.5-1.5-2.8-1.5-1.6 0-2.7.9-2.7 2.1 0 2.9 5.6 1.5 5.6 4.5 0 1.3-1.2 2.3-2.9 2.3-1.3 0-2.4-.6-2.9-1.6M12 5.8v1.7M12 16.5v1.7"/>',
  capex: '<path d="M3 21h18"/><path d="M5 21V8.5l7-4.5 7 4.5V21"/><path d="M9.5 21v-5h5v5"/><path d="M9 11.5h.01M15 11.5h.01"/>',
  clean: '<path d="M5.5 19.5C4 11 9.5 4.5 20 4c.6 10-5.6 15.8-14.5 15.5z"/><path d="M5.5 19.5c2.6-4.3 5.6-7 9.5-8.8"/>',
  flame: '<path d="M12 21c-3.8 0-6.5-2.6-6.5-6.2 0-3.2 2.2-5.2 3.6-7.6.3 1.7 1.2 2.8 2.3 3.3.1-3.5 1.2-5.9 3.2-7.5.2 3.2 3.9 5.6 3.9 10.9 0 4.3-2.6 7.1-6.5 7.1z"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.3 2"/>',
};
function icon(name, badge = false) {
  const svg = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ""}</svg>`;
  return badge ? `<span class="ico-badge" aria-hidden="true">${svg}</span>` : svg;
}
$$("[data-icon]").forEach((el) => { el.outerHTML = icon(el.dataset.icon, el.hasAttribute("data-badge")); });

// ------------------------------------------------------------------ render: tiles + recs
// withIcons: the Executive summary marks each KPI with an icon; the Dashboard keeps its headline tiles plain.
function tilesHtml(res, withIcons = false) {
  const feasible = res.feasibility.flag === "Feasible";
  const c = res.costs, m = res.matching, em = res.emissions, tt = res.tooltips;
  const ic = (n) => (withIcons ? icon(n) : "");
  return [
    tile("System cost", `${usd(c.per_mwh_post)}/MWh`, `After tax credits · ${usd(c.per_mwh)} before · generation LCOE ${usd(res.generation_lcoe)}`, tipText(tt.system_cost), "", ic("cost")),
    tile("Capital cost", fmtMoney(c.capex_total), `${fmtMw(genMw(res))} generation, ${Math.round(res.sizing.bess_mwh)} MWh battery, ${fmtMw(res.sizing.backup_mw)} backup`, tipText(tt.capex), "", ic("capex")),
    tile("Carbon-free, annual / hourly", `${pct(Math.min(1, m.annual_cfe))} / ${pct(m.hourly_cfe)}`, m.has_target ? `24/7 target ${pct(m.target)} of hours' load` : "Clean MWh over the year / in the same hour", `${tipText(tt.annual_cfe)}\n\nHourly: ${tt.hourly_cfe.formula}`, "", ic("clean")),
    tile("Scope 1", fmtTons(em.scope1_tons), "t CO₂e a year: on-site gas and backup tests", tipText(tt.scope1), "", ic("flame")),
    tile("Scope 2, market (hourly)", fmtTons(em.market_hourly_tons), `Annual-matched ${fmtTons(em.market_annual_tons)} · location ${fmtTons(em.location_tons)}`, `${tipText(tt.scope2_market)}\n\nLocation-based: ${tt.scope2_location.formula}`, "", ic("plug")),
    tile("Feasibility", feasible ? "Feasible" : "Not feasible", res.feasibility.reason || "", tipText(tt.feasibility), feasible ? "good" : "", ic("clock")),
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
  $("#dm-how").innerHTML = `Weights in the header sum to 100%. Score = Σ weight × criterion score${d.table.some((r) => r.multiplier !== 1) ? " × grid-relationship multiplier" : ""}; energy share is proportional to score³. Darker cells score higher.`;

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
    <div class="eyebrow">${icon("recommend")}Recommendation</div>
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

  $("#sum-tiles").innerHTML = tilesHtml(res, true);
  $("#sum-recs").innerHTML = res.recommendations.map((r) => `<li>${r}</li>`).join("");

  // Watch-outs, all read from this run's results
  const risks = [];
  if (!feasible) risks.push(`<b>Interconnection.</b> ${res.feasibility.reason}`);
  const driver = res.sensitivity.tornado[0];
  if (driver) risks.push(`<b>${driver.variable}</b> moves cost the most: annual cost ranges from ${hi(fmtMoney(driver.low_usd))} to ${hi(fmtMoney(driver.high_usd))}.`);
  const gap = Math.min(1, m.annual_cfe) - m.hourly_cfe;
  if (gap >= 0.03) risks.push(`<b>Hourly matching.</b> The mix is ${hi(pct(Math.min(1, m.annual_cfe)))} clean over the year but ${hi(pct(m.hourly_cfe))} hour by hour; if buyers or rules move to 24/7 accounting, Scope 2 rises from ${hi(fmtTons(em.market_annual_tons))} to ${hi(fmtTons(em.market_hourly_tons))}.`);
  const credits = -c.components_per_mwh.credits;
  if (credits > 0.5) risks.push(`<b>Tax policy.</b> Credits are worth ${hi(`${usd(credits)}/MWh`)} (${pct(credits / c.per_mwh)} of the cost before credits) for eligible storage and firm clean resources.`);
  const cheaper = res.regions.filter((r) => r.feasible && r.rto !== inp.rto).sort((a, b) => a.cost_per_mwh - b.cost_per_mwh)[0];
  if (cheaper && cheaper.cost_per_mwh < c.per_mwh_post) risks.push(`<b>Location.</b> ${cheaper.rto} would cost ${hi(`${usd(cheaper.cost_per_mwh)}/MWh`)} for the same criteria (${pct(cheaper.hourly_cfe)} hourly clean).`);
  if (res.mix_pct.natural_gas) risks.push(`<b>Fuel.</b> Gas supplies ${hi(pct(res.mix_pct.natural_gas))} of the energy; on-site emissions (gas plus backup-generator testing) are ${hi(fmtTons(em.scope1_tons))} a year.`);
  risks.push(`<b>Screening estimates.</b> Lead times, queue waits, wholesale prices, the diesel backup cost and the hourly solar and wind shapes are estimates, not a site study.`);
  risks.push(`<b>Hourly matching is somewhat optimistic.</b> It uses one average day per month; real hour-by-hour matching would be lower, especially for wind and solar.`);
  $("#sum-risks").innerHTML = risks.map((r) => `<li>${r}</li>`).join("");
}

// ------------------------------------------------------------------ render: overview (problem, target, solution)
// Written once, from the default run, so the Overview always describes the default site.
function renderOverview() {
  const { res, inp } = S.base;
  const L = res.load, c = res.costs, m = res.matching, f = res.feasibility;
  const top = mixEntries(res.mix_pct).slice(0, 3).map(([t]) => label(t).toLowerCase());
  const speed = inp.speed_to_power.replace("-", " to ").replace("<", "under ");
  const cheaper = res.regions.filter((r) => r.feasible && r.rto !== inp.rto).sort((a, b) => a.cost_per_mwh - b.cost_per_mwh)[0];
  const pn = $("#ov-problem-num"), sn = $("#ov-solution-num");
  pn.innerHTML = `${(L.annual_mwh / 1e6).toFixed(2)} TWh<i>a year</i>`;
  sn.innerHTML = `${usd(c.per_mwh_post)}/MWh`;
  pn.classList.remove("blank");
  sn.classList.remove("blank");
  $("#ov-problem").innerHTML = `A ${inp.size_mw.toLocaleString()} MW AI data center draws about ${L.facility_mw.toFixed(0)} MW every hour. Solar and wind are cheap but variable, firm clean power is costly or slow to build, and a ${inp.rto} grid connection takes about ${f.queue_years} years. The choice locks in cost, carbon and the switch-on date.`;
  $("#ov-target").innerHTML = `Power every hour of load reliably, at the lowest all-in cost that meets the carbon goal, connected within ${speed}.`;
  $("#ov-solution").innerHTML = `The cost after tax credits of a mix led by ${listNames(top)}: ${hi(pct(Math.min(1, m.annual_cfe)))} clean over the year, ${hi(pct(m.hourly_cfe))} hour by hour, ${f.flag === "Feasible" ? "feasible" : "not feasible"} on the timeline.${cheaper && cheaper.cost_per_mwh < c.per_mwh_post ? ` The same criteria cost ${hi(`${usd(cheaper.cost_per_mwh)}/MWh`)} in ${cheaper.rto}.` : ""} Found by removing what cannot work, scoring the rest openly and checking every hour.`;
}

// ------------------------------------------------------------------ render: recommendation & delivery
// A decision memo for the latest run, then what implementing it would take. Every number is read from the
// engine's results (options are its own re-runs); owners are typical roles and times are its screening values.
function renderDelivery() {
  const res = S.result, inp = S.inputs;
  if (!res) return;
  $("#dl-empty").classList.add("hidden");
  $("#dl-body").classList.remove("hidden");

  const c = res.costs, m = res.matching, em = res.emissions, f = res.feasibility, L = res.load, sz = res.sizing;
  const lead = res.lead_time_years, q = f.queue_years;
  const feasible = f.flag === "Feasible";
  const speed = inp.speed_to_power.replace("-", " to ").replace("<", "under ");
  const num = (x) => (x % 1 ? x.toFixed(1) : `${x}`);
  const yrs = (x) => `${num(x)} year${x === 1 ? "" : "s"}`;
  const slowest = (mix) => Math.max(0, ...Object.keys(mix).filter((t) => mix[t] > 0).map((t) => lead[t] || 0));
  const deliverIn = (mix, queue) => {
    const build = slowest(mix);
    return build > queue ? `About ${yrs(build)}: longest build` : `About ${yrs(queue)}: interconnection queue`;
  };
  const emis = totalEmissions(em);
  const inMix = (ts) => ts.filter((t) => res.mix_pct[t] > 0);
  const mw = (t) => fmtMw(sz.nameplate_mw[t] || 0);
  const names = (ts) => listNames(ts.map((t) => label(t).toLowerCase()));
  const firm = inMix(["nuclear", "geothermal", "hydro"]);
  const vre = inMix(["solar", "wind"]);
  const gas = res.mix_pct.natural_gas > 0;
  const top = mixEntries(res.mix_pct).slice(0, 3).map(([t]) => label(t).toLowerCase());
  const plate = mixEntries(sz.nameplate_mw).map(([t, v]) => `${fmtMw(v)} ${label(t).toLowerCase()}`);

  $("#dl-title").textContent = `What it would take to deliver a ${inp.size_mw.toLocaleString()} MW site in ${inp.rto}`;

  // Decision memo
  $("#dl-memo").innerHTML = [
    ["Decision", `What should the ${inp.size_mw.toLocaleString()} MW ${inp.type.toLowerCase()} data center in ${inp.rto} build or contract to power itself, and in what order, to be running within ${speed}?`],
    ["Problem", `The site draws ${L.facility_mw.toFixed(0)} MW in every hour (${(L.annual_mwh / 1e6).toFixed(2)} TWh a year). Solar and wind are cheap but variable, firm clean supply costs more or takes longer to build, and the ${inp.rto} interconnection wait is about ${yrs(q)}; the site must be running within ${speed}.`],
    ["Goals", `${inp.primary_goal} weighting of cost, carbon, firm capacity, speed and resource. ${inp.reliability} reliability. Carbon goal: ${inp.carbon_goal.toLowerCase()}. Connected within ${speed}.`],
    ["Non-goals", `Site layout, transmission upgrades, land, permitting detail and contract terms. How to buy the power, and its price risk, is the subject of the <a href="https://sayalilamne.com/ppa-risk-engine/" target="_blank" rel="noopener">PPA Risk Engine</a>.`],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");

  // Options: each one is a re-run of the engine with one choice changed
  const opts = [{
    name: `1. Recommended: ${inp.primary_goal.toLowerCase()} mix`,
    effect: `${usd(c.per_mwh_post)}/MWh, ${pct(m.hourly_cfe)} clean hour by hour, ${fmtTons(emis)} a year`,
    time: deliverIn(res.mix_pct, q),
    risk: !feasible ? `The ${inp.rto} queue (about ${yrs(q)}) is longer than the speed-to-power window`
      : q >= f.horizon_years - 0.5 ? `Little slack: the ${inp.rto} queue (about ${yrs(q)}) nearly fills the speed-to-power window`
      : "Several contracts and builds to run in parallel",
  }];
  const cheapest = res.alternatives.filter((a) => a.goal !== inp.primary_goal).sort((a, b) => a.cost_per_mwh - b.cost_per_mwh)[0];
  if (cheapest && cheapest.cost_per_mwh < c.per_mwh_post) {
    const g = cheapest.mix.natural_gas || 0;
    opts.push({
      name: `${opts.length + 1}. Lowest cost: ${cheapest.goal.toLowerCase()} goal`,
      effect: `${usd(cheapest.cost_per_mwh)}/MWh, ${pct(cheapest.hourly_cfe)} clean hour by hour, ${fmtTons(cheapest.emissions_t)} a year`,
      time: deliverIn(cheapest.mix, q),
      risk: g > (res.mix_pct.natural_gas || 0) ? `More gas (${pct(g)} of energy): fuel-price and Scope 1 exposure` : "Lower hourly matching",
    });
  }
  const cleanLabel = inp.carbon_goal === "24/7 Carbon-free" ? "Annual Net-Zero" : "24/7 Carbon-free";
  const clean = res.sensitivity.targets.carbon.find((x) => x.label === cleanLabel);
  if (clean) {
    const d = clean.cost_per_mwh - c.per_mwh_post;
    opts.push({
      name: `${opts.length + 1}. ${cleanLabel === "24/7 Carbon-free" ? "Cleanest: 24/7 carbon-free" : "Relaxed: annual net-zero"}`,
      effect: `${usd(clean.cost_per_mwh)}/MWh, ${pct(clean.hourly_cfe)} clean hour by hour, ${fmtTons(clean.emissions_t)} a year`,
      time: deliverIn(clean.mix, q),
      risk: d >= 0 ? `Costs ${usd(d)}/MWh more; firm clean supply takes ${yrs(slowest(clean.mix))} to build` : `Saves ${usd(-d)}/MWh but emits ${fmtTons(clean.emissions_t - emis)} more a year`,
    });
  }
  const region = res.regions.filter((r) => r.feasible && r.rto !== inp.rto).sort((a, b) => a.cost_per_mwh - b.cost_per_mwh)[0];
  if (region && region.cost_per_mwh < c.per_mwh_post) {
    opts.push({
      name: `${opts.length + 1}. Move the site to ${region.rto}`,
      effect: `${usd(region.cost_per_mwh)}/MWh, ${pct(region.hourly_cfe)} clean hour by hour, ${fmtTons(region.emissions_t)} a year`,
      time: deliverIn(region.mix, region.queue_years),
      risk: `A new site: land, power and permitting studies start again${region.hourly_cfe < m.hourly_cfe ? `, and hourly matching falls to ${pct(region.hourly_cfe)}` : ""}`,
    });
  }
  $("#dl-options").innerHTML = `<thead><tr><th>Option</th><th>Result in the model</th><th>Time to deliver</th><th>Main risk</th></tr></thead><tbody>`
    + opts.map((o) => `<tr><th scope="row">${o.name}</th><td>${o.effect}</td><td>${o.time}</td><td>${o.risk}</td></tr>`).join("") + "</tbody>";

  // Recommendation: option 1, delivered longest-lead first
  const order = [`file the ${inp.rto} interconnection request now (about ${yrs(q)})`];
  if (firm.length) order.push(`contract the firm clean supply, ${names(firm)} (about ${yrs(slowest(Object.fromEntries(firm.map((t) => [t, 1]))))} to build)`);
  if (vre.length) order.push(inp.ppa === "none" ? `build the ${names(vre)} on site` : `sign the ${names(vre)} PPAs`);
  order.push(`install ${gas ? "on-site gas, " : ""}the battery and the backup gensets with the site`);
  const take = `a mix led by ${listNames(top)}, sized as ${listNames(plate)}, a ${Math.round(sz.bess_mwh)} MWh battery and ${fmtMw(sz.backup_mw)} of backup`;
  let rec = feasible
    ? `${hi(`Take option 1: ${take}.`)} Start with what takes longest: ${order.join("; then ")}.`
    : `${hi("The timeline does not work as set.")} ${f.reason} Once it does, take option 1: ${take}. Start with what takes longest: ${order.join("; then ")}.`;
  if (region && region.cost_per_mwh < 0.85 * c.per_mwh_post) rec += ` If the site is not yet fixed, test ${region.rto} first: the same criteria cost ${usd(region.cost_per_mwh)}/MWh there.`;
  if (clean && cleanLabel === "24/7 Carbon-free" && Math.min(1, m.annual_cfe) - m.hourly_cfe >= 0.03) rec += ` Keep option ${opts.findIndex((o) => o.name.includes("24/7")) + 1} ready in case buyers or the revised GHG Protocol require hourly matching.`;
  $("#dl-rec").innerHTML = rec;

  // What to watch: signals that would change the plan
  const watch = [];
  const fastest = res.regions.slice().sort((a, b) => a.queue_years - b.queue_years)[0];
  watch.push(`<b>Interconnection.</b> Queue position and study results in ${inp.rto}. If it runs past the speed-to-power window (${speed}), move toward on-site supply or ${fastest.rto} (about ${yrs(fastest.queue_years)}).`);
  const driver = res.sensitivity.tornado[0];
  if (driver) watch.push(`<b>${driver.variable}.</b> The biggest cost driver: it moves annual cost by about ${fmtMoney(driver.swing / 2)} either way. Lock in financing early.`);
  const credits = -c.components_per_mwh.credits;
  if (credits > 0.5) watch.push(`<b>Tax credits.</b> Worth ${hi(`${usd(credits)}/MWh`)} here, for eligible storage and firm clean supply; new wind and solar get none under the 2025 law. Recheck eligibility before signing.`);
  if (Math.min(1, m.annual_cfe) - m.hourly_cfe >= 0.03) watch.push(`<b>Carbon accounting rules.</b> The GHG Protocol is revising Scope 2 toward hourly matching. Hourly, market-based Scope 2 is ${hi(fmtTons(em.market_hourly_tons))} a year against ${hi(fmtTons(em.market_annual_tons))} annually matched.`);
  if (gas) watch.push(`<b>Gas.</b> Fuel supply and air permits for ${mw("natural_gas")} of on-site gas. On-site emissions, gas plus backup-generator testing, are ${hi(fmtTons(em.scope1_tons))} a year.`);
  $("#dl-watch").innerHTML = watch.map((w) => `<li>${w}</li>`).join("");

  // What it would take: owners, mechanism, time, dependencies
  const rows = [[
    "Interconnection and site power",
    `Data-center developer, with the utility and ${inp.rto}`,
    "Large-load and generator interconnection requests; fund the studies and any network upgrades",
    `About ${yrs(q)} (typical wait, illustrative)`,
    "Queue position, transmission upgrades, the utility's large-load tariff",
  ]];
  if (firm.length) rows.push([
    "Firm clean supply",
    "Energy procurement team; plant developers",
    `Long-term contracts or equity in new ${names(firm)}: ${listNames(firm.map((t) => `${mw(t)} ${label(t).toLowerCase()}`))}`,
    `About ${yrs(slowest(Object.fromEntries(firm.map((t) => [t, 1]))))} to build`,
    `Resource and site availability in ${inp.rto}, tax-credit eligibility, permitting`,
  ]);
  if (vre.length) rows.push([
    `${cap1(names(vre))} supply`,
    "Energy procurement team",
    `${inp.ppa === "none" ? "On-site build" : `${cap1(inp.ppa)} PPAs`} for ${listNames(vre.map((t) => `${mw(t)} ${label(t).toLowerCase()}`))}`,
    (() => { const a = Math.min(...vre.map((t) => lead[t])), b = Math.max(...vre.map((t) => lead[t])); return a === b ? `About ${yrs(a)} to build` : `About ${num(a)} to ${num(b)} years to build`; })(),
    `Priced without federal credits; price and shape risk (see the PPA Risk Engine)${inp.ppa === "none" ? "; land on site" : ""}`,
  ]);
  rows.push([
    gas ? "On-site gas, battery and backup" : "Battery and backup",
    "Data-center engineering and operations",
    `${gas ? `${mw("natural_gas")} of gas generation, ` : ""}a ${fmtMw(sz.bess_mw)} / ${Math.round(sz.bess_mwh)} MWh battery and ${fmtMw(sz.backup_mw)} of backup gensets (${Math.round((sz.backup_mw / L.facility_mw) * 100)}% of load)`,
    gas ? `About ${yrs(lead.natural_gas)} for gas; battery and gensets with the site build` : "With the site build",
    "Air permits, fuel supply contracts, microgrid controls",
  ]);
  rows.push([
    "Carbon accounting and reporting",
    "Sustainability team",
    `Track clean energy ${m.has_target ? "hour by hour" : "annually and hourly"}; report Scope 1 and Scope 2 (location and market based)`,
    "From first power; reported every year",
    "Hourly certificate tracking; the GHG Protocol Scope 2 revision",
  ]);
  $("#dl-owners").innerHTML = `<thead><tr><th>Workstream</th><th>Owner</th><th>How</th><th>Time</th><th>Dependencies</th></tr></thead><tbody>`
    + rows.map(([w, o, h, t, d]) => `<tr><th scope="row">${w}</th><td>${o}</td><td>${h}</td><td>${t}</td><td>${d}</td></tr>`).join("") + "</tbody>";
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
    + `<tr><td>Interconnection</td><td>Typical waits by RTO, informed by LBNL Queued Up</td><td>2024</td><td>7 RTOs / ISOs</td><td>years</td><td>illustrative</td></tr>`;
}

// ------------------------------------------------------------------ run
function run() {
  S.inputs = gatherInputs();
  S.result = window.runAnalysis(S.inputs);
  $("#empty-state").classList.add("hidden");
  $("#results-pane").classList.remove("hidden");
  renderDashboardText();
  if (!S.base) { S.base = { res: S.result, inp: S.inputs }; renderOverview(); }
  renderSummary();
  renderDelivery();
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
  { id: "overview", label: "Overview (Problem, target & solution)", short: "Overview", tiny: "Overview" },
  { id: "dashboard", label: "Dashboard (Inputs & results)", short: "Dashboard", tiny: "Inputs" },
  { id: "summary", label: "Executive summary", short: "Summary", tiny: "Summary" },
  { id: "delivery", label: "Recommendation & delivery", short: "Delivery", tiny: "Delivery" },
  { id: "method", label: "Methodology & sources", short: "Methodology", tiny: "Method" },
];

function route() {
  // #instructions is the old name of the Overview page: keep old links working
  const page = (location.hash || "#overview").slice(1).replace(/^instructions$/, "overview");
  S.page = $(`#page-${page}`) ? page : "overview";
  document.body.classList.toggle("full", S.page !== "overview");
  $("#lift").inert = S.page !== "overview";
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
  if (S.page === "overview") { nav.innerHTML = ""; return; }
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
