// Loads Pyodide, pulls our Python modules + data JSONs into its virtual FS,
// then exposes window.runAnalysis(inputs) for main.js to call.

const PYODIDE_VERSION = "0.26.4";
// The engine package, mounted at /energy (folders first). Keep in step with energy/.
const PY_DIRS = ["calc", "decision"];
const PY_FILES = [
  "__init__.py",
  "assumptions.py",
  "data.py",
  "calc/__init__.py",
  "calc/lcoe.py",
  "calc/sizing.py",
  "calc/balance.py",
  "calc/emissions.py",
  "calc/costs.py",
  "decision/__init__.py",
  "decision/constraints.py",
  "decision/scoring.py",
  "decision/feasibility.py",
  "decision/recommendations.py",
  "optimizer.py",
];
const DATA_FILES = [
  "nrel_atb_2024.json",
  "egrid_2022.json",
  "eia_capacity_factors.json",
  "rto_hourly_sample.json",
  "scope1_factors.json",
  "iea_nze_benchmark.json",
  "ira_incentives.json",
  "capex_components.json",
  "hourly_profiles.json",
  "grid_prices.json",
  "_meta.json",
];

let pyodide = null;

// Engine status shows in the pill on the context bar (no full-screen overlay).
function setStatus(msg, kind = "") {
  const text = document.getElementById("engine-text");
  const chip = document.getElementById("engine-chip");
  if (text) text.textContent = msg;
  if (chip) { chip.classList.toggle("ready", kind === "ready"); chip.classList.toggle("error", kind === "error"); }
}

async function writeIntoFS(path, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed: ${url}`);
  const text = await res.text();
  pyodide.FS.writeFile(path, text);
}

async function boot() {
  setStatus("Loading Python runtime");
  // eslint-disable-next-line no-undef
  pyodide = await loadPyodide({
    indexURL: `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`,
  });

  setStatus("Loading Python engine");
  pyodide.FS.mkdir("/energy");
  for (const dir of PY_DIRS) pyodide.FS.mkdir(`/energy/${dir}`);
  await Promise.all(PY_FILES.map((name) => fetch(`energy/${name}`).then((r) => {
    if (!r.ok) throw new Error(`Fetch failed: energy/${name}`);
    return r.text();
  }).then((text) => pyodide.FS.writeFile(`/energy/${name}`, text))));

  setStatus("Loading datasets");
  pyodide.FS.mkdir("/data");
  await Promise.all(DATA_FILES.map((name) => writeIntoFS(`/data/${name}`, `data/${name}`)));

  // Make the `energy` package importable.
  pyodide.runPython(`
import sys
if "/" not in sys.path:
    sys.path.insert(0, "/")
from energy.optimizer import run_analysis
  `);

  // Expose meta for UI badge.
  const meta = JSON.parse(pyodide.FS.readFile("/data/_meta.json", { encoding: "utf8" }));
  window.__DATASET_META__ = meta;

  setStatus("Python engine ready", "ready");
  document.getElementById("generate-btn").disabled = false;
  if (window.__onPyodideReady) window.__onPyodideReady(meta);
}

window.runAnalysis = function (inputs) {
  if (!pyodide) throw new Error("Pyodide not ready yet.");
  const pyInputs = pyodide.toPy(inputs);
  const result = pyodide.runPython("run_analysis")(pyInputs);
  return result.toJs({ dict_converter: Object.fromEntries });
};

boot().catch((err) => {
  console.error(err);
  setStatus(`Engine failed to load: ${err.message}`, "error");
});
