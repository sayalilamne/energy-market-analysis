// Plotly.js renderers for the dashboard. Python returns every number; these functions only
// draw them, styled from the CSS tokens (same palette and chart style as the PPA Risk Engine).

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Technology colors come from the CSS tokens (PPA Risk Engine palette: crimson, peach, blues, navy, warm grays).
const TECH_COLOR = {};
const PAL = {};
function loadPalette() {
  Object.assign(TECH_COLOR, {
    solar: css("--t-solar"), wind: css("--t-wind"), geothermal: css("--t-geothermal"),
    nuclear: css("--t-nuclear"), hydro: css("--t-hydro"), natural_gas: css("--t-gas"),
    coal: css("--t-coal"), diesel: css("--t-diesel"), bess: css("--t-bess"),
  });
  Object.assign(PAL, {
    text: css("--text"), text2: css("--text-2"), grid: css("--hairline"), base: css("--baseline"),
    font: css("--font"), yours: css("--t-yours"), blue: "#2166ac", midBlue: "#4393c3", paleBlue: "#d1e5f0",
    navy: "#053061", peach: "#f4a582", lightPeach: "#fddbc7", heat: "#d6604d", crimson: "#b2182b",
    gray: "#8b857d", sand: "#f4f0ec",
  });
}
loadPalette();

const TECH_LABEL = {
  solar: "Solar", wind: "Wind", geothermal: "Geothermal", nuclear: "Nuclear",
  hydro: "Hydro", natural_gas: "Natural gas", coal: "Coal", diesel: "Diesel", bess: "Battery",
  backup: "Backup gensets", microgrid: "Microgrid premium",
};
const CRITERIA = ["cost", "carbon", "firmness", "speed", "resource"];
const CRITERIA_LABEL = { cost: "Cost", carbon: "Carbon", firmness: "Firm capacity", speed: "Speed to power", resource: "Regional resource" };

// Batteries store energy and are not counted as carbon-free generation.
const CARBON_FREE = new Set(["solar", "wind", "geothermal", "hydro", "nuclear"]);
const RTOS = ["CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const M = (x) => x / 1e6;

function hexA(hex, a) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function deepMerge(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" ? deepMerge(a[k], v) : v;
  }
  return out;
}

// Editorial chart style: hairline grid, Inter labels, transparent background, no chart junk.
function layout(extra = {}) {
  const axis = {
    gridcolor: PAL.grid, linecolor: PAL.base, zerolinecolor: PAL.base, tickcolor: PAL.base,
    tickfont: { color: PAL.text2, size: 12 }, title: { font: { color: PAL.text2, size: 12 } },
    automargin: true, ticks: "", showline: false,
  };
  const base = {
    font: { family: PAL.font, color: PAL.text, size: 12 },
    paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    margin: { l: 8, r: 8, t: 8, b: 8 },
    xaxis: { ...axis }, yaxis: { ...axis },
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: PAL.text2, size: 12 }, bgcolor: "rgba(0,0,0,0)" },
    hoverlabel: { bgcolor: "#111", bordercolor: "#111", font: { color: "#fff", family: PAL.font, size: 12 } },
    bargap: 0.35,
  };
  // Axis titles given as strings become {text}
  for (const k of Object.keys(extra)) {
    if (/^[xy]axis\d*$/.test(k) && typeof extra[k].title === "string") extra[k] = { ...extra[k], title: { text: extra[k].title } };
  }
  return deepMerge(base, extra);
}

const CONFIG = { displayModeBar: false, responsive: true };
const plot = (id, data, lay) => Plotly.react(id, data, layout(lay), CONFIG);

const RTO_STATES = {
  CAISO:  ["CA"],
  ERCOT:  ["TX"],
  SPP:    ["KS","OK","NE","ND","SD"],
  MISO:   ["IL","IN","MI","WI","MN","IA","MO","AR","LA"],
  PJM:    ["PA","NJ","DE","MD","VA","WV","OH","KY","DC"],
  NYISO:  ["NY"],
  "ISO-NE": ["ME","NH","VT","MA","RI","CT"],
};
const ALL_STATES = ["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND",
  "OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"];


// ────────────────────── Decision

function renderWeights(id, w) {
  const ys = CRITERIA.map((c) => CRITERIA_LABEL[c]).reverse();
  const val = (o) => CRITERIA.map((c) => +(o[c] * 100).toFixed(1)).reverse();
  plot(id, [
    { type: "bar", orientation: "h", y: ys, x: val(w.base), name: "Goal baseline", marker: { color: PAL.paleBlue },
      hovertemplate: "%{y}: %{x:.0f}%<extra>Goal baseline</extra>" },
    { type: "bar", orientation: "h", y: ys, x: val(w.final), name: "With your preferences", marker: { color: PAL.blue },
      text: val(w.final).map((v) => `${v.toFixed(0)}%`), textposition: "outside", cliponaxis: false,
      textfont: { color: PAL.text, size: 12 }, hovertemplate: "%{y}: %{x:.0f}%<extra>With your preferences</extra>" },
  ], { barmode: "group", bargap: 0.3, xaxis: { title: "Weight (%)", rangemode: "tozero" } });
}

// ────────────────────── Mix & matching

function renderMixEnergy(id, mixPct) {
  const techs = Object.keys(mixPct);
  const cf = techs.filter((t) => CARBON_FREE.has(t)).reduce((s, t) => s + mixPct[t], 0);
  plot(id, [
    { type: "pie", hole: 0.45, labels: techs.map((t) => TECH_LABEL[t] || t), values: techs.map((t) => mixPct[t]),
      marker: { colors: techs.map((t) => TECH_COLOR[t] || "#999"), line: { color: "#fff", width: 2 } },
      textinfo: "label+percent", textposition: "outside", textfont: { color: PAL.text, size: 12 },
      hovertemplate: "%{label}: %{percent} of annual energy<extra></extra>", sort: false },
    { type: "pie", hole: 0.75, labels: ["Carbon-free", "Fossil"], values: [cf, Math.max(0, 1 - cf)],
      marker: { colors: [PAL.blue, PAL.gray], line: { color: "#fff", width: 2 } }, textinfo: "none",
      domain: { x: [0.18, 0.82], y: [0.18, 0.82] }, hovertemplate: "%{label}: %{percent}<extra></extra>", sort: false },
  ], { showlegend: false, margin: { l: 40, r: 40, t: 30, b: 30 } });
}

function renderMixCapacity(id, sizing, load) {
  const rows = Object.entries(sizing.nameplate_mw).map(([t, mw]) => [t, mw])
    .concat([["bess", sizing.bess_mw], ["backup", sizing.backup_mw]]).filter(([, mw]) => mw > 0).reverse();
  const color = (t) => (t === "backup" ? TECH_COLOR.diesel : TECH_COLOR[t]);
  plot(id, [{
    type: "bar", orientation: "h", y: rows.map(([t]) => TECH_LABEL[t]), x: rows.map(([, mw]) => mw),
    marker: { color: rows.map(([t]) => color(t)) },
    text: rows.map(([t, mw]) => (t === "bess" ? `${mw.toFixed(0)} MW · ${sizing.bess_mwh.toFixed(0)} MWh` : `${mw.toFixed(0)} MW`)),
    textposition: "outside", cliponaxis: false, textfont: { color: PAL.text, size: 12 },
    hovertemplate: "%{y}: %{x:.1f} MW<extra></extra>",
  }], {
    showlegend: false, xaxis: { title: "Installed capacity (MW)", rangemode: "tozero" },
    shapes: [{ type: "line", x0: load.facility_mw, x1: load.facility_mw, y0: -0.5, y1: rows.length - 0.5, line: { color: PAL.text, width: 1, dash: "dot" } }],
    annotations: [{ x: load.facility_mw, y: rows.length - 0.5, yanchor: "bottom", text: `Load ${load.facility_mw.toFixed(0)} MW`, showarrow: false, font: { size: 11, color: PAL.text2 } }],
  });
}

function renderDay(id, day) {
  const h = [...Array(24).keys()];
  const area = (name, y, color) => ({ x: h, y, name, type: "scatter", mode: "lines", stackgroup: "s",
    line: { width: 0.5, color }, fillcolor: hexA(color, 0.75), hovertemplate: `${name}: %{y:.0f} MW<extra></extra>` });
  const traces = [
    area("Firm clean", day.firm, PAL.navy),
    area("Wind", day.wind, TECH_COLOR.wind),
    area("Solar", day.solar, TECH_COLOR.solar),
    area("Battery discharge", day.bess_discharge, PAL.paleBlue),
    area("Natural gas", day.gas, TECH_COLOR.natural_gas),
    area("Grid", day.grid, "#d9d4ce"),
  ].filter((t) => t.y.some((v) => v > 0.05));
  traces.push({ x: h, y: day.load, name: "Load", type: "scatter", mode: "lines", line: { color: PAL.text, width: 2, dash: "dot" },
    hovertemplate: "Load: %{y:.0f} MW<extra></extra>" });
  plot(id, traces, { xaxis: { title: "Hour of day", dtick: 3 }, yaxis: { title: "MW", rangemode: "tozero" }, hovermode: "x unified" });
}

function renderMatch(id, matrix) {
  plot(id, [{
    type: "heatmap", z: matrix.map((r) => r.map((v) => +(v * 100).toFixed(1))), x: [...Array(24).keys()], y: MONTHS,
    zmin: 0, zmax: 100,
    colorscale: [[0, PAL.crimson], [0.5, PAL.lightPeach], [0.8, PAL.paleBlue], [1, PAL.navy]],
    colorbar: { title: { text: "% clean", font: { size: 12, color: PAL.text2 } }, thickness: 10, outlinewidth: 0, tickfont: { size: 11, color: PAL.text2 } },
    xgap: 1, ygap: 1, hovertemplate: "%{y}, %{x}:00 · %{z:.0f}% of load met by clean energy<extra></extra>",
  }], { xaxis: { title: "Hour of day", dtick: 3 }, yaxis: { autorange: "reversed" } });
}

function renderTrajectory(id, t) {
  plot(id, [
    { x: t.years, y: t.hourly, name: "Hourly accounting (24/7)", type: "scatter", mode: "lines+markers",
      line: { color: PAL.yours, width: 2.5 }, marker: { size: 5 } },
    { x: t.years, y: t.annual, name: "Annual accounting", type: "scatter", mode: "lines",
      line: { color: PAL.blue, width: 2 } },
    { x: t.years, y: t.iea, name: "Illustrative net-zero path", type: "scatter", mode: "lines",
      line: { color: PAL.gray, width: 2, dash: "dash" } },
  ], { yaxis: { title: "lb CO₂e / MWh", rangemode: "tozero" }, xaxis: { dtick: 2 }, hovermode: "x unified" });
}

// ────────────────────── Regional comparison

function renderRegionMap(id, regions, selected) {
  const byRto = Object.fromEntries(regions.map((r) => [r.rto, r]));
  const locs = [], z = [], text = [], lw = [], lc = [];
  for (const s of ALL_STATES) {
    const rto = Object.keys(RTO_STATES).find((k) => RTO_STATES[k].includes(s));
    locs.push(s);
    if (rto && byRto[rto]) {
      const r = byRto[rto];
      z.push(r.cost_per_mwh);
      text.push(`${rto}: $${r.cost_per_mwh.toFixed(0)}/MWh · ${Math.round(r.hourly_cfe * 100)}% hourly clean`);
      lw.push(rto === selected ? 1.6 : 0.5); lc.push(rto === selected ? PAL.text : "#fff");
    } else { z.push(null); text.push(`${s}: not modelled`); lw.push(0.5); lc.push("#fff"); }
  }
  plot(id, [
    { type: "choropleth", locationmode: "USA-states", locations: ALL_STATES, z: ALL_STATES.map(() => 0), showscale: false,
      colorscale: [[0, PAL.sand], [1, PAL.sand]], marker: { line: { color: "#fff", width: 0.5 } }, hoverinfo: "skip" },
    { type: "choropleth", locationmode: "USA-states", locations: locs, z, text, hovertemplate: "%{text}<extra></extra>",
      colorscale: [[0, PAL.paleBlue], [0.5, PAL.midBlue], [1, PAL.navy]],
      colorbar: { title: { text: "$/MWh", font: { size: 12, color: PAL.text2 } }, thickness: 10, outlinewidth: 0, len: 0.7, tickfont: { size: 11, color: PAL.text2 } },
      marker: { line: { color: lc, width: lw } } },
  ], { geo: { scope: "usa", projection: { type: "albers usa" }, bgcolor: "rgba(0,0,0,0)", showlakes: false } });
}

function renderRegionMix(id, regions, selected) {
  const techs = ["nuclear", "geothermal", "hydro", "wind", "solar", "natural_gas"];
  const x = regions.map((r) => (r.rto === selected ? `<b>${r.rto}</b>` : r.rto));
  const traces = techs.filter((t) => regions.some((r) => r.mix[t])).map((t) => ({
    type: "bar", name: TECH_LABEL[t], x, y: regions.map((r) => +((r.mix[t] || 0) * 100).toFixed(1)),
    marker: { color: TECH_COLOR[t] }, hovertemplate: `%{x}: ${TECH_LABEL[t]} %{y:.0f}%<extra></extra>`,
  }));
  plot(id, traces, { barmode: "stack", bargap: 0.3, yaxis: { title: "Share of annual energy (%)", range: [0, 100] } });
}

// ────────────────────── Cost & trade-offs

const COST_PARTS = [
  ["capital", "Capital"], ["fixed_om", "Fixed O&M"], ["variable_om", "Variable O&M"], ["fuel", "Fuel"],
  ["storage", "Battery"], ["backup", "Backup"], ["resilience", "Microgrid"], ["grid", "Grid top-up"], ["exports", "Exports"],
];

function renderWaterfall(id, costs, mode) {
  const c = costs.components_per_mwh;
  const parts = COST_PARTS.filter(([k]) => Math.abs(c[k]) >= 0.05);
  const x = parts.map(([, l]) => l), y = parts.map(([k]) => c[k]), measure = parts.map(() => "relative");
  if (mode === "post") { x.push("Tax credits"); y.push(c.credits); measure.push("relative"); }
  x.push(mode === "post" ? "After credits" : "System cost"); y.push(0); measure.push("total");
  const total = mode === "post" ? costs.per_mwh_post : costs.per_mwh;
  plot(id, [{
    type: "waterfall", x, y, measure,
    text: y.map((v, i) => (measure[i] === "total" ? `$${total.toFixed(1)}` : `${v < 0 ? "−" : ""}$${Math.abs(v).toFixed(1)}`)),
    textposition: "outside", cliponaxis: false, textfont: { color: PAL.text, size: 12 },
    increasing: { marker: { color: PAL.peach } }, decreasing: { marker: { color: PAL.blue } }, totals: { marker: { color: PAL.navy } },
    connector: { line: { color: PAL.base, width: 1, dash: "dot" } },
    hovertemplate: "%{x}: $%{y:.2f}/MWh<extra></extra>",
  }], { yaxis: { title: "$/MWh", range: [0, Math.max(costs.per_mwh, costs.per_mwh_post) * 1.18] }, xaxis: { tickangle: -30 } });
}

function renderPareto(id, alts, goal) {
  const others = alts.filter((a) => a.goal !== goal), me = alts.find((a) => a.goal === goal);
  const pt = (a) => ({ x: a.cost_per_mwh, y: +(a.hourly_cfe * 100).toFixed(1) });
  plot(id, [
    { type: "scatter", mode: "markers+text", name: "Other goals", x: others.map((a) => pt(a).x), y: others.map((a) => pt(a).y),
      text: others.map((a) => a.goal), textposition: "top center", cliponaxis: false, marker: { size: 11, color: PAL.gray },
      textfont: { color: PAL.text2, size: 12 },
      customdata: others.map((a) => Math.round(a.emissions_t / 1000)),
      hovertemplate: "%{text}: $%{x:.1f}/MWh · %{y:.0f}% hourly clean · %{customdata}k t CO₂e<extra></extra>" },
    { type: "scatter", mode: "markers+text", name: "Your goal", x: [pt(me).x], y: [pt(me).y], text: [me.goal], textposition: "bottom center",
      cliponaxis: false, marker: { size: 18, color: PAL.yours, symbol: "star", line: { color: "#fff", width: 2 } },
      textfont: { color: PAL.text, size: 12 },
      customdata: [Math.round(me.emissions_t / 1000)],
      hovertemplate: "%{text}: $%{x:.1f}/MWh · %{y:.0f}% hourly clean · %{customdata}k t CO₂e<extra></extra>" },
  ], {
    xaxis: { title: "System cost after credits ($/MWh)", range: padRange(alts.map((a) => a.cost_per_mwh), 6) },
    yaxis: { title: "Hourly carbon-free (%)", range: padRange(alts.map((a) => a.hourly_cfe * 100), 8) },
  });
}

function padRange(vals, pad) {
  return [Math.min(...vals) - pad, Math.max(...vals) + pad];
}

function renderCapexStack(id, breakdown) {
  const buckets = ["land", "equipment", "epc", "interconnection", "financing"];
  const colors = { land: PAL.lightPeach, equipment: PAL.blue, epc: PAL.midBlue, interconnection: PAL.peach, financing: PAL.navy };
  const names = { land: "Land", equipment: "Equipment", epc: "EPC", interconnection: "Interconnection", financing: "Financing" };
  const x = breakdown.map((r) => TECH_LABEL[r.tech] || r.tech);
  plot(id, buckets.map((b) => ({
    type: "bar", name: names[b], x, y: breakdown.map((r) => M(r[b])), marker: { color: colors[b] },
    hovertemplate: `%{x}<br>${names[b]}: $%{y:.1f}M<extra></extra>`,
  })), { barmode: "stack", yaxis: { title: "$M" }, xaxis: { tickangle: -20 } });
}

function renderIsland(id, options, current) {
  plot(id, [
    { type: "bar", x: options.map((o) => o.label), y: options.map((o) => M(o.resilience_capex)), name: "Resilience CapEx ($M)",
      marker: { color: options.map((o) => (o.label === current ? PAL.yours : PAL.peach)) },
      hovertemplate: "%{x}: $%{y:.0f}M battery, backup and microgrid<extra></extra>" },
    { type: "scatter", mode: "lines+markers", x: options.map((o) => o.label), y: options.map((o) => o.cost_per_mwh), yaxis: "y2",
      name: "System cost ($/MWh)", line: { color: PAL.blue, width: 2.5 }, marker: { size: 7 },
      hovertemplate: "%{x}: $%{y:.1f}/MWh<extra></extra>" },
  ], {
    yaxis: { title: "Resilience CapEx ($M)", rangemode: "tozero" },
    yaxis2: { title: { text: "$/MWh" }, overlaying: "y", side: "right", rangemode: "tozero", showgrid: false,
              tickfont: { color: PAL.text2, size: 12 }, automargin: true },
  });
}

// ────────────────────── Sensitivity

function renderTornado(id, rows) {
  const sorted = rows.slice().sort((a, b) => a.swing - b.swing);
  const y = sorted.map((r) => r.variable);
  plot(id, [
    { type: "bar", orientation: "h", y, x: sorted.map((r) => M(r.low_delta)), name: "Lower cost case", marker: { color: PAL.blue },
      hovertemplate: "%{y}<br>%{x:+.1f} $M a year<extra></extra>" },
    { type: "bar", orientation: "h", y, x: sorted.map((r) => M(r.high_delta)), name: "Higher cost case", marker: { color: PAL.heat },
      hovertemplate: "%{y}<br>%{x:+.1f} $M a year<extra></extra>" },
  ], { barmode: "overlay", xaxis: { title: "Change in annual cost ($M a year)", zeroline: true, zerolinecolor: PAL.text, zerolinewidth: 1 } });
}

const SHORT = { "No mandate": "No mandate", "Annual Net-Zero": "Annual net-zero", "24/7 Carbon-free": "24/7 CFE" };
function renderTarget(id, rows, current) {
  const x = rows.map((r) => SHORT[r.label] || r.label);
  plot(id, [
    { type: "bar", x, y: rows.map((r) => r.cost_per_mwh), name: "System cost ($/MWh)",
      marker: { color: rows.map((r) => (r.label === current ? PAL.yours : PAL.lightPeach)) },
      text: rows.map((r) => `$${r.cost_per_mwh.toFixed(0)}`), textposition: "inside", insidetextanchor: "start",
      textfont: { color: rows.map((r) => (r.label === current ? "#fff" : PAL.text)), size: 12 },
      hovertemplate: "%{x}: $%{y:.1f}/MWh<extra></extra>" },
    { type: "scatter", mode: "lines+markers", x, y: rows.map((r) => r.emissions_t / 1000), yaxis: "y2",
      name: "Emissions (k t CO₂e)", line: { color: PAL.blue, width: 2.5 }, marker: { size: 7 },
      hovertemplate: "%{x}: %{y:.0f}k t CO₂e a year<extra></extra>" },
  ], {
    yaxis: { title: "$/MWh", rangemode: "tozero" },
    yaxis2: { title: { text: "k t CO₂e" }, overlaying: "y", side: "right", rangemode: "tozero", showgrid: false,
              tickfont: { color: PAL.text2, size: 12 }, automargin: true },
  });
}

window.Charts = {
  renderWeights, renderMixEnergy, renderMixCapacity, renderDay, renderMatch, renderTrajectory,
  renderRegionMap, renderRegionMix, renderWaterfall, renderPareto, renderCapexStack, renderIsland,
  renderTornado, renderTarget,
  TECH_COLOR, TECH_LABEL, CARBON_FREE, CRITERIA, CRITERIA_LABEL,
};
