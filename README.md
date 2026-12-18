# Data Center Energy Mix & Infrastructure Strategy - Dashboard

A decision tool for an energy team choosing what generation a data center should build or contract when it brings its own power (BYOG). It covers a **100 MW data center by default**. Set the site and criteria, and a Python engine running in the browser does four things:

- removes the options that cannot work;
- scores the rest in a weighted decision matrix;
- sizes the chosen mix in MW and balances it hour by hour;
- prices it and compares it across goals, regions and sensitivities.

Live: <https://sayalilamne.com/energy-market-analysis/>

> **Fixed capacity.** Each run analyses one data-center size (IT MW × PUE) drawn as a flat load in every hour of the year. Phased build-out, load growth, partial utilization and demand flexibility are not modelled. To compare sizes, change the slider and run again.

---

## Repository layout

| Folder | What it holds |
|---|---|
| `energy/assumptions.py` | Every modelling choice that is not a dataset: load model, eligibility rules, lead times, firm-capacity values, criterion weights, battery and backup sizing. Illustrative values are marked. |
| `energy/data.py` | Loads `data/*.json` and separates each file's `_meta` block from its values. |
| `energy/calc/` | Energy calculations only: `lcoe.py` (capacity factors, CRF, LCOE), `sizing.py` (load, energy share → MW, battery, backup), `balance.py` (hourly energy balance, annual and hourly matching), `emissions.py` (Scope 1 and 2), `costs.py` (annual cost of supply and CapEx). |
| `energy/decision/` | Decision logic: `constraints.py` (hard pass/fail rules), `scoring.py` (weights, scores and shares), `feasibility.py` (interconnection timeline), `recommendations.py` (rules that turn results into next steps). |
| `energy/optimizer.py` | Orchestration. It exposes `run_analysis(inputs)`, which runs everything above and re-runs it for the goal, region and sensitivity comparisons. |
| `data/` | Public datasets. Each file starts with `_meta`: source, URL, vintage, geography, units, status and refresh date. |
| `js/` | UI only. `pyodide-runner.js` loads the engine, `main.js` reads inputs and writes text, `charts.js` draws Plotly charts. No analytical calculation happens in JavaScript. |
| `scripts/` | Repeatable data refresh. See [scripts/README.md](scripts/README.md). |
| `tests/` | pytest suite: feasibility rules, hard constraints, scoring, energy balance, emissions, LCOE and the end-to-end result. |

Run the tests:

```bash
pip install -r requirements-dev.txt
pytest
```

Run the site locally (any static server):

```bash
python3 -m http.server 8765
```

---

## Decision methodology

### 1. Hard constraints (pass or fail)

These rules are applied before any scoring. A technology that fails one can never enter the mix, however well it would score.

| Rule | Removes |
|---|---|
| No new coal | Coal, always |
| Resource availability | Geothermal outside CAISO. New hydro in ERCOT and SPP. |
| Speed to power | Any technology whose lead time exceeds the window. Lead times: solar 1.5, gas 2, wind 2.5, hydro and geothermal 4, nuclear 6 years. Nuclear assumes contracting an existing plant or a restart. |
| Carbon goal | Natural gas, under annual net-zero or 24/7 carbon-free |
| No PPA | Everything except on-site solar and gas |
| Interconnection | Nothing is removed, but the run is flagged *Not feasible* if the RTO's typical queue wait (LBNL Queued Up) exceeds the window |

A geography that does not match the RTO is a warning, not an exclusion.

### 2. Soft preferences (weights)

Five criteria are weighted. The primary goal sets the baseline:

| Goal | Cost | Carbon | Firm capacity | Speed | Regional resource |
|---|---|---|---|---|---|
| Cost | 50% | 10% | 20% | 10% | 10% |
| Carbon | 15% | 50% | 15% | 10% | 10% |
| Reliability | 15% | 10% | 50% | 10% | 15% |
| Balanced | 25% | 25% | 25% | 10% | 15% |

Each soft preference then adds weight to one criterion, and the weights are rescaled to 100%:

| Preference | Criterion | Weight added |
|---|---|---|
| Cost priority: Minimize cost | Cost | +10 pts |
| Cost priority: Performance first | Firm capacity | +10 pts |
| Reliability: High | Firm capacity | +5 pts |
| Reliability: Five nines | Firm capacity | +10 pts |
| Speed to power under 2 years | Speed | +10 pts |
| Carbon goal: annual net-zero | Carbon | +10 pts |
| Carbon goal: 24/7 | Firm capacity | +10 pts |

The grid relationship multiplies scores. RE + storage multiplies solar, wind and hydro by 1.3. Gas bridge multiplies gas by 1.3.

### 3. Scores (0 to 1)

| Criterion | Score |
|---|---|
| Cost | Cheapest regional LCOE ÷ this technology's LCOE |
| Carbon | 1 for carbon-free. For gas, 1 − gas intensity ÷ regional grid intensity. |
| Firm capacity | Share of nameplate counted on at peak, ELCC-style. Nuclear 0.95, geothermal 0.90, gas 0.80, hydro 0.60, wind 0.30, solar 0.15. |
| Speed | 1 − lead time ÷ 10 years |
| Regional resource | Regional capacity factor ÷ best RTO for that technology (1 for fuel-based) |

Total score = Σ weight × score (× multiplier).

Energy share ∝ score³. Shares under 5% are dropped, and the rest are rescaled to 100%.

### 4. Energy calculations

```
Load        = IT MW × PUE, flat for 8,760 hours
CRF         = r(1+r)^n / ((1+r)^n − 1), r = 7% real
LCOE        = (CRF × CapEx + Fixed O&M) / (8.76 × CF) + Variable O&M + Fuel
Nameplate   = energy share × annual MWh / (8,760 × CF)
Battery     = 4-hour, sized 10% / 25% / 50% of load by carbon goal
              (+15% for RE + storage; 100% of load for island mode)
Backup      = 115% / 130% / 200% of load (N+1 / N+2 / 2N)
```

The hourly balance runs one representative day per month, weighted by days in the month:

- **Solar and wind** follow NREL typical-year shapes, rescaled to the RTO's capacity factor.
- **Hydro, geothermal and nuclear** run flat at their capacity factor.
- **The battery** charges from clean surplus and discharges into shortfalls (85% round trip).
- **Gas** fills the remaining gap up to its nameplate.
- **The grid** covers whatever is left.
- **Clean surplus** the battery cannot store is exported.

### 5. Annual vs hourly (24/7) carbon-free matching

| Measure | Formula | Meaning |
|---|---|---|
| Annual CFE | Σ clean MWh ÷ Σ load MWh | Clean energy over the year, in any hour. This is today's GHG Protocol market-based approach. |
| Hourly CFE | Σ min(clean + battery, load) ÷ Σ load | Clean energy used in the same hour. 24/7 targets 90%. |

Hourly matching can never beat annual matching. A midday solar surplus cannot serve the night unless a battery moves it.

### 6. Cost and emissions

- **System cost ($/MWh consumed)** = (annualized CapEx + fixed and variable O&M + fuel + battery + backup + island premium + grid imports × wholesale price − exports × 50% of wholesale) ÷ annual MWh. It is shown before and after federal tax credits.
- **Tax credits.** Under the 2025 law, new wind and solar get no credit. Storage, hydro, geothermal and nuclear keep theirs. PTCs are paid for 10 years and levelized over the asset life.
- **Scope 1** = gas MWh × 819 + backup MW × 24 test hours × 1,630 (lb CO₂e), ÷ 2,204.62.
- **Scope 2, location-based** = grid-drawn MWh × eGRID intensity. Power bought through a PPA still arrives over the grid, so only on-site supply lowers it.
- **Scope 2, market-based** = unmatched MWh × eGRID intensity. It is shown with hourly matching and with annual matching.

On-site gas is counted only in Scope 1, never again in Scope 2.

### 7. Comparisons and sensitivity

The engine re-runs itself for:

- each primary goal (goal trade-offs);
- each of the 7 RTOs (regional comparison of mix, cost, matching and emissions);
- each reliability level and carbon goal (target sensitivity);
- each island-mode duration;
- low and high values of gas price, technology CapEx, discount rate, grid price, wind and solar output, and PUE. For these, the built portfolio is held fixed (tornado).

---

## Worked example: 100 MW in PJM, dashboard defaults

**Inputs:**

- Balanced goal, standard reliability, no carbon mandate.
- Mid-Atlantic, PJM, 2 to 5 years to power.
- Balanced cost priority, virtual PPA, mixed-fleet grid relationship.
- Non-island resilience, PUE 1.40.

1. **Load.** 100 MW IT × 1.40 = **140 MW** facility load, which is 140 × 8,760 = **1,226,400 MWh** a year.
2. **Hard constraints.**
   - Coal is never eligible.
   - Geothermal is removed: there is no developable resource in PJM.
   - Nuclear is removed: about 6 years of lead time exceeds the 5-year window.
   - Eligible: wind, solar, natural gas and hydro.
3. **Weights.** Balanced baseline (25 / 25 / 25 / 10 / 15). No preference adds weight.
4. **Scores and shares.**

   | Technology | Cost | Carbon | Firm | Speed | Resource | Score | Share |
   |---|---|---|---|---|---|---|---|
   | Wind (LCOE $53.1) | 0.98 | 1.00 | 0.30 | 0.75 | 0.76 | 0.759 | 31% |
   | Solar (LCOE $59.5) | 0.87 | 1.00 | 0.15 | 0.85 | 0.79 | 0.709 | 25% |
   | Natural gas (LCOE $52.0) | 1.00 | 0.01 | 0.80 | 0.80 | 1.00 | 0.682 | 22% |
   | Hydro (LCOE $141.5) | 0.37 | 1.00 | 0.60 | 0.60 | 0.80 | 0.672 | 22% |

   - Wind: 0.25×0.98 + 0.25×1.00 + 0.25×0.30 + 0.10×0.75 + 0.15×0.76 = **0.759**.
   - Gas scores almost 0 on carbon. PJM's grid (824 lb/MWh) is about as carbon-intensive as a gas plant (819 lb/MWh), so gas on site does not cut emissions there.
5. **Capacity.**
   - Solar needs 0.252 × 1,226,400 ÷ (8,760 × 0.22) = **160 MW** for a quarter of the energy.
   - Wind needs **135 MW**, hydro **84 MW** and gas **57 MW**.
   - The battery is 14 MW / 56 MWh, and backup gensets are 161 MW (N+1).
6. **Hourly balance.**
   - Clean generation is **78%** of annual consumption (annual CFE).
   - Clean energy used in the same hour is **75%** (hourly CFE).
   - Gas runs at a 57% capacity factor to fill nights and calm hours.
   - 2% of consumption comes from the grid; 2% is exported.
7. **Cost.**
   - System cost is **$90.3/MWh** before credits and **$81.7/MWh** after (hydro's ITC and the battery ITC).
   - Generation-only LCOE is $73.5/MWh. Backup gensets add $14.1/MWh.
   - Capital across the portfolio is **$1.07B**.
8. **Emissions.**
   - Scope 1 is **108,500 t** a year (gas plus genset testing).
   - Location-based Scope 2 is **352,100 t**. All energy arrives over the grid under a virtual PPA.
   - Market-based Scope 2 is **6,700 t** with hourly matching, and 0 t with annual matching.
9. **Feasibility.** PJM's typical wait of about 5 years fits the 2-to-5-year window, so the run is **Feasible**. The timing is tight, and the first recommendation says so.
10. **Comparisons.**
    - The same criteria cost $62.8/MWh in ERCOT and $63.1/MWh in SPP, against $81.7 in PJM.
    - The discount rate is the biggest cost driver: −$15.1M / +$16.1M a year for 5% / 9%.

---

## Inputs

| # | Input | Type | Used as |
|---|---|---|---|
| 1 | Primary goal | Cost / Carbon / Reliability / Balanced | Baseline weights |
| 2 | Energy reliability | 99.9% / 99.99% / 99.999% | Soft preference + backup sizing |
| 3 | Carbon goal | No mandate / Annual net-zero / 24/7 | Hard constraint + soft preference + battery sizing |
| 4 | Geography | 4 regions | Consistency check with the RTO |
| 5 | Primary workload | AI training / inference / mixed cloud / HFT | Recorded only (load is flat) |
| 6 | Speed to power | < 2 / 2–5 / 5+ years | Hard constraint + feasibility |
| 7 | Cost priority | Minimize cost / Balanced / Performance first | Soft preference |
| 8 | RTO / ISO | 7 markets | All regional data |
| 9 | Data center size | 50–1,000 MW IT, default 100 | Load |
| 10 | Type | Enterprise / Colocation / Hyperscale | Recorded only |
| 11 | PPA willingness | Virtual / Physical / None | Hard constraint (None = on-site only) |
| 12 | Grid relationship | RE + storage / Mixed fleet / Gas bridge | Score multiplier + battery sizing |
| 13 | Resilience mode | Non-island / Partial island (4, 24, 72+ h) | Battery sizing + microgrid premium |
| 14 | PUE | 1.05–2.0 | Load |

## Data

| Dataset | Source | Vintage | Geography | Used for |
|---|---|---|---|---|
| `nrel_atb_2024.json` | NREL Annual Technology Baseline | 2024 | U.S. | CapEx, O&M, fuel, lifetime |
| `eia_capacity_factors.json` | EIA-860 / EIA-923 | 2023 | 7 RTOs | Regional capacity factors |
| `egrid_2022.json` | EPA eGRID | 2022 | 7 RTOs | Scope 2 intensity |
| `scope1_factors.json` | EPA GHG Emission Factors Hub | 2024 | U.S. | Scope 1 factors |
| `iea_nze_benchmark.json` | IEA Net Zero Roadmap | 2023 | Advanced economies | Intensity benchmark |
| `ira_incentives.json` | IRA as amended in 2025 (P.L. 119-21) | 2025 | U.S. | Tax credits |
| `capex_components.json` | NREL ATB, LBNL | 2024 | U.S. | CapEx split (chart only) |
| `hourly_profiles.json` | NREL PVWatts / WIND Toolkit shapes | Typical year | U.S. average | Hourly balance |
| `rto_hourly_sample.json` | RTO fuel mix via gridstatus | Sample week | 7 RTOs | Grid clean share (context) |
| `grid_prices.json` | RTO hub day-ahead averages | 2024 | 7 RTOs | Grid imports and exports |

Each file's `_meta` block marks its status (`seed`, `fetched`, `illustrative`). Read the status before using a number outside screening.

## Limitations

- **One fixed capacity** per run, at full load all year.
- **Representative days.** Hourly matching uses 12 average days. This smooths out multi-day weather and overstates true 8,760-hour matching.
- **Data refresh not yet run.** The datasets are curated seed values. The refresh scripts were rewritten in December 2026 and have not yet been run against the live sources; see [scripts/README.md](scripts/README.md).
- **Scoring, not optimization.** The mix comes from a transparent weighted matrix, not a least-cost capacity-expansion model.
- **Screening estimates.** Lead times, firm-capacity values, diesel genset cost, island premiums, wholesale prices and hourly solar and wind shapes are estimates, not sourced figures. Each is marked `illustrative` in its data file.
- **Residual mix.** Market-based Scope 2 uses eGRID as a proxy for the residual mix.
- **Not modelled:** transmission upgrades, land, permitting and retail tariffs.

## Technologies

- Python 3 (standard library only in the browser, via Pyodide 0.26)
- Plotly.js
- pytest
- pandas, requests and gridstatus, for the refresh scripts only
- GitHub Pages

## UX

- Four sections on an animated section line: Instructions, Dashboard (inputs and results), Executive summary, Methodology and sources.
- On the Dashboard, the inputs stay fixed on the left while result sections scroll, snap under the header and fade once passed.
- Page instructions sit in the info button next to each title, and every result has a source and formula tooltip.
- Style and palette are shared with the [PPA Risk Engine](https://sayalilamne.com/ppa-risk-engine/).
