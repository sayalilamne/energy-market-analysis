// Plotly.js renderers: 12 charts grouped Mix & emissions / Cost & trade-offs / Timing & policy.
// Python returns numbers; JS turns them into Plotly figures styled from the CSS tokens
// (same palette and editorial chart style as the PPA Risk Engine).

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
  hydro: "Hydro", natural_gas: "Natural gas", coal: "Coal", diesel: "Diesel", bess: "BESS",
};

const FIRM_TECHS     = new Set(["nuclear", "natural_gas", "coal", "diesel", "geothermal", "hydro", "bess"]);
const CARBON_FREE    = new Set(["solar", "wind", "geothermal", "hydro", "nuclear", "bess"]);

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

// ────────────────────── ESSENTIALS ──────────────────────

function renderMap(id, rto) {
  const highlight = new Set(RTO_STATES[rto] || []);
  const fig = [{
    type: "choropleth",
    locationmode: "USA-states",
    locations: ALL_STATES,
    z: ALL_STATES.map((s) => (highlight.has(s) ? 1 : 0)),
    colorscale: [[0, PAL.sand], [1, PAL.blue]],
    showscale: false,
    marker: { line: { color: "#fff", width: 0.5 } },
    hovertemplate: "%{location}<extra></extra>",
  }];
  plot(id, fig, {
    geo: { scope: "usa", projection: { type: "albers usa" }, bgcolor: "rgba(0,0,0,0)", showlakes: false },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderDonut(id, mixPct) {
  // Outer ring: by tech. Inner ring: carbon-free vs fossil grouping.
  const techs = Object.keys(mixPct);
  const outerLabels = techs.map((t) => TECH_LABEL[t] || t);
  const outerColors = techs.map((t) => TECH_COLOR[t] || "#999");
  const outerVals   = techs.map((t) => mixPct[t]);

  const cfShare = techs.filter((t) => CARBON_FREE.has(t)).reduce((s, t) => s + mixPct[t], 0);
  const fossilShare = 1 - cfShare;

  const fig = [
    {
      type: "pie", hole: 0.45,
      labels: outerLabels, values: outerVals,
      marker: { colors: outerColors, line: { color: "#fff", width: 2 } },
      textinfo: "label+percent", textposition: "outside", textfont: { color: PAL.text, size: 12 },
      hovertemplate: "%{label}: %{percent}<extra></extra>",
      domain: { x: [0, 1], y: [0, 1] },
      sort: false,
    },
    {
      type: "pie", hole: 0.75,
      labels: ["Carbon-free", "Fossil"],
      values: [cfShare, fossilShare],
      marker: { colors: [PAL.blue, PAL.gray], line: { color: "#fff", width: 2 } },
      textinfo: "none",
      domain: { x: [0.18, 0.82], y: [0.18, 0.82] },
      hovertemplate: "%{label}: %{percent}<extra></extra>",
      sort: false,
    },
  ];
  plot(id, fig, { showlegend: false, margin: { l: 40, r: 40, t: 30, b: 30 } });
}

function renderSankey(id, mixPct, sizeMw, pue) {
  const techs = Object.keys(mixPct);
  const itLoad = sizeMw;
  const totalLoad = sizeMw * pue;
  const overhead = totalLoad - itLoad;

  const labels  = [...techs.map((t) => TECH_LABEL[t] || t), "Total Site Load", "IT Load", "Cooling + Overhead"];
  const colors  = [...techs.map((t) => TECH_COLOR[t] || "#999"), PAL.navy, PAL.blue, PAL.gray];

  const siteIdx     = techs.length;
  const itIdx       = techs.length + 1;
  const overheadIdx = techs.length + 2;

  const source = [];
  const target = [];
  const value  = [];
  techs.forEach((t, i) => {
    source.push(i); target.push(siteIdx);
    value.push(+(mixPct[t] * totalLoad).toFixed(1));
  });
  source.push(siteIdx); target.push(itIdx);       value.push(+itLoad.toFixed(1));
  source.push(siteIdx); target.push(overheadIdx); value.push(+overhead.toFixed(1));

  const fig = [{
    type: "sankey",
    arrangement: "snap",
    node: { label: labels, color: colors, pad: 14, thickness: 16,
            line: { color: "#fff", width: 1 } },
    link: { source, target, value,
            color: [...techs.map((t) => hexA(TECH_COLOR[t] || "#999999", 0.45)), hexA(PAL.blue, 0.45), hexA(PAL.gray, 0.45)] },
  }];
  plot(id, fig, { margin: { l: 10, r: 10, t: 10, b: 10 } });
}

function renderTrajectory(id, marketTons, ieaCurve, sizeMw, pue) {
  const years = Array.from({ length: 25 }, (_, i) => 2026 + i);
  // Project market emissions improving 3%/yr from grid decarbonization.
  const proj = years.map((_, i) => +(marketTons * Math.pow(0.97, i)).toFixed(0));

  // IEA NZE intensity (lb/MWh) → tons/yr at this site.
  const annualMwh = sizeMw * pue * 8760;
  const iea = years.map((y) => {
    const lb = ieaCurve[String(y)];
    if (lb === undefined) return null;
    return +(lb * annualMwh / 2204.62).toFixed(0);
  });

  const fig = [
    { x: years, y: proj, name: "Projected Scope 2 (market)",
      type: "scatter", mode: "lines+markers",
      line: { color: PAL.yours, width: 2.5 }, marker: { size: 5 } },
    { x: years, y: iea, name: "IEA NZE benchmark",
      type: "scatter", mode: "lines",
      line: { color: PAL.blue, width: 2, dash: "dash" },
      connectgaps: true },
  ];
  plot(id, fig, {
    margin: { l: 8, r: 8, t: 8, b: 8 },
    yaxis:  { title: "tCO₂e / yr", rangemode: "tozero" },
    xaxis:  { dtick: 2 }
  });
}

// ────────────────────── ADVANCED ──────────────────────

function renderWaterfall(id, components, postIra, mode) {
  // components: {capex_amort, fixed_om, variable_om, fuel}
  const labels = ["CapEx amort.", "Fixed O&M", "Variable O&M", "Fuel", "Blended"];
  const measure = ["relative","relative","relative","relative","total"];
  const vals = [components.capex_amort, components.fixed_om,
                components.variable_om, components.fuel, 0];
  const total = components.capex_amort + components.fixed_om + components.variable_om + components.fuel;
  const ira = mode === "post" ? +(postIra - total).toFixed(2) : 0;
  const lbl2 = mode === "post" ? [...labels.slice(0,4), "IRA credit", "Post-IRA"] : labels;
  const m2   = mode === "post" ? [...measure.slice(0,4), "relative", "total"] : measure;
  const v2   = mode === "post" ? [...vals.slice(0,4), ira, 0] : vals;

  const fig = [{
    type: "waterfall",
    x: lbl2,
    measure: m2,
    y: v2,
    text: v2.map((v) => v ? `$${v.toFixed(1)}` : ""),
    textposition: "outside", cliponaxis: false,
    increasing: { marker: { color: PAL.peach } },
    decreasing: { marker: { color: PAL.blue } },
    totals:     { marker: { color: PAL.navy } },
    connector:  { line: { color: PAL.base, width: 1, dash: "dot" } },
    textfont: { color: PAL.text, size: 12 },
  }];
  plot(id, fig, {
    yaxis: { title: "$/MWh" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderPareto(id, lcoe, cfeScore) {
  // Plot known archetype mixes vs the user's chosen point.
  const archetypes = [
    { name: "All-gas",            lcoe: 60,  reliability: 95 },
    { name: "Gas + BESS",         lcoe: 75,  reliability: 92 },
    { name: "Solar + BESS",       lcoe: 95,  reliability: 70 },
    { name: "Wind + Solar + BESS",lcoe: 90,  reliability: 65 },
    { name: "Nuclear-anchored",   lcoe: 100, reliability: 99 },
    { name: "Geothermal + Solar", lcoe: 110, reliability: 88 },
    { name: "Hydro-rich",         lcoe: 85,  reliability: 90 },
  ];
  // Simple Pareto frontier — points where no other has lower LCOE & higher reliability.
  const frontier = archetypes.filter((p) => !archetypes.some((q) =>
    q !== p && q.lcoe <= p.lcoe && q.reliability >= p.reliability &&
    (q.lcoe < p.lcoe || q.reliability > p.reliability)
  )).sort((a, b) => a.lcoe - b.lcoe);

  const userReliability = Math.min(99, 60 + cfeScore * 0.4);
  const fig = [
    { x: archetypes.map((p) => p.lcoe), y: archetypes.map((p) => p.reliability),
      mode: "markers+text", type: "scatter",
      text: archetypes.map((p) => p.name), textposition: "top center", cliponaxis: false,
      marker: { size: 9, color: PAL.gray }, textfont: { color: PAL.text2, size: 11 }, name: "Archetypes" },
    { x: frontier.map((p) => p.lcoe), y: frontier.map((p) => p.reliability),
      mode: "lines", type: "scatter",
      line: { color: PAL.blue, width: 2, dash: "dot" },
      name: "Pareto frontier" },
    { x: [lcoe], y: [userReliability],
      mode: "markers", type: "scatter",
      marker: { size: 18, color: PAL.yours, symbol: "star",
                line: { color: "#fff", width: 2 } },
      name: "Your mix" },
  ];
  plot(id, fig, {
    xaxis: { title: "Blended LCOE ($/MWh)", range: [Math.min(50, lcoe - 10), Math.max(125, lcoe + 10)] },
    yaxis: { title: "Reliability score" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderCapexStack(id, breakdown) {
  const buckets = ["land", "equipment", "epc", "interconnection", "financing"];
  const colors  = { land: PAL.lightPeach, equipment: PAL.blue, epc: PAL.midBlue,
                    interconnection: PAL.peach, financing: PAL.navy };
  const techs = breakdown.map((r) => TECH_LABEL[r.tech] || r.tech);

  const traces = buckets.map((b) => ({
    type: "bar",
    name: b.charAt(0).toUpperCase() + b.slice(1),
    x: techs,
    y: breakdown.map((r) => r[b] / 1e6),
    marker: { color: colors[b] },
    hovertemplate: "%{x}<br>" + b + ": $%{y:.1f}M<extra></extra>",
  }));

  plot(id, traces, {
    barmode: "stack",
    yaxis: { title: "$M" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderCfHeatmap(id, hourlyProfiles, dominantRenewable) {
  // dominantRenewable = "solar" | "wind" — pick whichever has higher share in mix.
  const matrix = hourlyProfiles[dominantRenewable] || hourlyProfiles.solar;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const hours  = Array.from({ length: 24 }, (_, i) => i);

  const fig = [{
    type: "heatmap",
    z: matrix,
    x: hours,
    y: months,
    colorscale: [
      [0, "#f7f7f7"], [0.25, PAL.paleBlue], [0.5, "#92c5de"],
      [0.75, PAL.midBlue], [1, PAL.navy],
    ],
    colorbar: { title: { text: "CF", font: { size: 12, color: PAL.text2 } }, thickness: 10, outlinewidth: 0, tickfont: { size: 11, color: PAL.text2 } },
    xgap: 1, ygap: 1,
    hovertemplate: "%{y} h%{x}: CF %{z:.2f}<extra></extra>",
  }];
  plot(id, fig, {
    xaxis: { title: "Hour", dtick: 3 },
    yaxis: { title: "Month", autorange: "reversed" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderIslandMatrix(id) {
  const modes     = ["Non-island", "Partial island", "Partial island", "Partial island"];
  const durations = ["n/a",        "4 hr",            "24 hr",          "72 hr+"];
  const premium   = [0,            10,                22,               40];
  const storage   = [0.05,         0.20,              0.40,             0.65];

  const fig = [
    { type: "bar", x: durations, y: premium, name: "CapEx premium (%)",
      marker: { color: PAL.peach }, yaxis: "y1" },
    { type: "scatter", x: durations, y: storage.map((s) => s * 100),
      mode: "lines+markers", name: "BESS as % of site MW",
      line: { color: PAL.blue, width: 2.5 }, marker: { size: 7 }, yaxis: "y2" },
  ];
  plot(id, fig, {
    xaxis: { title: "Backup duration" },
    yaxis:  { title: "CapEx premium (%)", side: "left", rangemode: "tozero" },
    yaxis2: { title: "BESS share (%)",    side: "right", overlaying: "y", rangemode: "tozero" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

// ────────────────────── SIGNATURE ──────────────────────

function renderDuck(id, duckCurve, mixPct, hourlyProfiles) {
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const solarShare = mixPct.solar || 0;
  const windShare  = mixPct.wind  || 0;
  // Use July profiles as representative day.
  const solar = (hourlyProfiles.solar || hourlyProfiles.solar)[6];
  const wind  = (hourlyProfiles.wind  || hourlyProfiles.wind)[6];

  const onSite = hours.map((h) => solarShare * solar[h] + windShare * wind[h]);
  const net    = duckCurve.map((d, h) => +(d - onSite[h]).toFixed(3));

  const fig = [
    { x: hours, y: duckCurve, name: "Grid demand (RTO)",
      type: "scatter", mode: "lines",
      line: { color: PAL.gray, width: 2 }, fill: "tozeroy",
      fillcolor: hexA(PAL.gray, 0.14) },
    { x: hours, y: onSite, name: "On-site renewables",
      type: "scatter", mode: "lines",
      line: { color: PAL.midBlue, width: 2 }, fill: "tozeroy",
      fillcolor: hexA(PAL.midBlue, 0.2) },
    { x: hours, y: net, name: "Net residual",
      type: "scatter", mode: "lines",
      line: { color: PAL.yours, width: 2.5, dash: "dot" } },
  ];
  plot(id, fig, {
    xaxis: { title: "Hour of day", dtick: 2 },
    yaxis: { title: "Load (norm.)", rangemode: "tozero" },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderTornado(id, rows, baseLcoe) {
  const sorted = rows.slice().sort((a, b) => a.swing - b.swing);
  const labels = sorted.map((r) => r.variable);
  const lows  = sorted.map((r) => r.low_lcoe  - baseLcoe);
  const highs = sorted.map((r) => r.high_lcoe - baseLcoe);

  const fig = [
    { type: "bar", orientation: "h", y: labels, x: lows,
      name: "−1σ", marker: { color: PAL.blue },
      hovertemplate: "%{y}<br>%{x:+.1f} $/MWh<extra></extra>" },
    { type: "bar", orientation: "h", y: labels, x: highs,
      name: "+1σ", marker: { color: PAL.heat },
      hovertemplate: "%{y}<br>%{x:+.1f} $/MWh<extra></extra>" },
  ];
  plot(id, fig, {
    barmode: "overlay",
    xaxis: { title: `Δ from baseline ($${baseLcoe}/MWh)`, zeroline: true,
             zerolinecolor: PAL.text, zerolinewidth: 1 },
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

function renderIraDelta(id, mixPct, lcoePre, lcoePost) {
  // Bar chart of pre vs post LCOE plus delta.
  const fig = [
    { type: "bar", x: ["Pre-IRA", "Post-IRA"], y: [lcoePre, lcoePost],
      marker: { color: [PAL.gray, PAL.blue] },
      textfont: { color: PAL.text, size: 13 },
      text: [`$${lcoePre.toFixed(1)}`, `$${lcoePost.toFixed(1)}`],
      textposition: "outside", cliponaxis: false,
      hovertemplate: "%{x}: $%{y:.2f}/MWh<extra></extra>" },
  ];
  const delta = (lcoePre - lcoePost).toFixed(2);
  plot(id, fig, {
    yaxis: { title: "$/MWh", rangemode: "tozero" },
    annotations: [{
      x: 0.5, y: Math.max(lcoePre, lcoePost) * 1.05, xref: "x", yref: "y",
      text: `IRA savings: $${delta}/MWh`, showarrow: false,
      font: { size: 13, color: PAL.blue, family: PAL.font },
    }],
    margin: { l: 8, r: 8, t: 8, b: 8 },
  });
}

window.Charts = {
  renderMap, renderDonut, renderSankey, renderTrajectory,
  renderWaterfall, renderPareto, renderCapexStack, renderCfHeatmap, renderIslandMatrix,
  renderDuck, renderTornado, renderIraDelta,
  TECH_COLOR, TECH_LABEL, CARBON_FREE,
};
