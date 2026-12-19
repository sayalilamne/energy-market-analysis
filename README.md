# Data Center Energy Mix & Infrastructure Strategy - Dashboard

**What should a data center build or contract to power itself, and what does that choice cost in money, carbon and time?**

[![Cover image showing the dashboard: site and criteria on the left; headline results for a 175 MW IT data center in CAISO on the right, including system cost, capital cost, annual and hourly carbon-free share, emissions and interconnection feasibility](docs/images/cover.png)](https://sayalilamne.com/energy-market-analysis/)

**[Open the live dashboard →](https://sayalilamne.com/energy-market-analysis/)**

A decision tool for the energy mix of a Bring-Your-Own-Generation (BYOG) data center. The default is 175 MW of IT load in CAISO, about 245 MW at the meter. That matches the 250 MW campus the [PPA Risk Engine](https://sayalilamne.com/ppa-risk-engine/) buys power for: that model's 250 MW is the hourly peak, while this one draws a flat load. You set the site and the criteria. A Python engine running in the browser then:

- removes the options that cannot work;
- scores the rest in a weighted decision matrix with visible weights;
- sizes the mix in megawatts and balances it hour by hour;
- prices it and compares it across goals, regions and sensitivities.

**The short answer:** for 175 MW of IT load in CAISO with balanced goals, the recommended mix is 30% geothermal, 23% solar, 17% wind, 16% hydro and 14% gas (by energy). It costs **$79.4/MWh** after tax credits and needs **$1.87B** of capital. It is **86% carbon-free over the year but 82% hour by hour**. The same criteria cost **$63/MWh in ERCOT or SPP**.

> A screening model built on public datasets and stated assumptions, for learning and portfolio use. It is not a site design or investment advice.

**Contents:** [Business problem](#1-business-problem) · [Use case](#2-use-case) · [Methodology](#3-methodology) · [Data sources](#4-data-sources) · [Technical architecture](#5-technical-architecture) · [Results](#6-results) · [Validation](#7-validation) · [Limitations](#8-limitations) · [Live demo](#9-live-demo) · [Roadmap](#10-future-roadmap)

## 1. Business problem

Large data centers increasingly bring their own generation instead of waiting for the grid. That means one early decision: which mix of solar, wind, firm clean power, gas, batteries and backup to build or contract. It locks in cost, emissions and the date the site can energize.

The trade-offs pull against each other:

- **Cost.** Gas and wind are cheap per MWh. Hydro, geothermal and nuclear are firm but expensive or slow.
- **Carbon.** A mix can be 100% clean over a year and still run on fossil power at night. Buyers and the GHG Protocol are moving toward hourly (24/7) matching.
- **Reliability.** Solar and wind need storage and backup to serve a flat load.
- **Time.** Interconnection queues and build times differ by region and technology.

The dashboard answers: given my goals and constraints, which mix should I start from, how big is it in MW, what does it cost, how clean is it hour by hour, and where else would it work better?

[![Overview cards: the problem (2.15 TWh a year to supply), the target (every hour, 24/7) and the solution ($79.4/MWh after tax credits, 86% clean over the year and 82% hour by hour)](docs/images/overview.png)](https://sayalilamne.com/energy-market-analysis/#overview)

## 2. Use case

| Who | What they use it for |
|---|---|
| Data center energy and site-selection teams | A first-pass mix and cost for a candidate site, and how it changes by region |
| Sustainability leads | The gap between annual and hourly carbon-free claims, and Scope 1 and 2 under each |
| Procurement teams | How much capacity to contract, and which drivers (financing, CapEx, gas price) move cost most |
| Program managers and executives | A one-page executive summary, and a decision memo with options, owners, timelines and dependencies |

## 3. Methodology

The engine runs in this order:

1. **Hard constraints (pass or fail).**
   - No new coal.
   - Geothermal only in CAISO; no new hydro in ERCOT or SPP.
   - Lead time must fit the speed-to-power window.
   - No fossil generation under a carbon goal.
   - On-site resources only when PPAs are ruled out.
2. **Soft preferences (weights).** The primary goal sets the weights on five criteria: cost, carbon, firm capacity, speed to power and regional resource. Preferences such as cost priority or a five-nines reliability target add weight to one criterion, and the weights are rescaled to 100%.
3. **Scores and shares.**
   - Each eligible technology scores 0 to 1 on each criterion. For example, its cost score is the cheapest regional LCOE ÷ its own LCOE.
   - Total score = Σ weight × score.
   - Energy share is proportional to score³. Shares under 5% are dropped.
4. **Sizing.** Nameplate MW = energy share × annual MWh ÷ (8,760 × capacity factor). Batteries (4-hour) and backup gensets are sized from the carbon goal, reliability target and resilience mode.
5. **Hourly balance.** One average day per month is simulated, hour by hour. This gives the annual and hourly carbon-free share, gas dispatch, grid top-up and exports.
6. **Cost and emissions.**
   - All-in system cost per MWh, before and after federal tax credits.
   - Scope 1.
   - Scope 2, location-based and market-based.
7. **Comparisons.** The engine re-runs itself for every primary goal, every RTO, each reliability and carbon target, each island-mode duration, and low and high values of six cost drivers.
8. **Delivery view.** The Recommendation & delivery page turns the run into a decision memo. Its four options are engine re-runs: recommended, lowest cost, cleanest (24/7) and the cheapest other region. Delivery time is the longer of the RTO's interconnection wait and the slowest build in the mix. Owners are typical roles; times are the model's illustrative screening values.

Every formula, both weight tables and a step-by-step worked example are in **[docs/METHODOLOGY.md](docs/METHODOLOGY.md)**.

## 4. Data sources

Every file in `data/` starts with a `_meta` block: source, URL, vintage, geography, units and status.

| Data | Source | Vintage | Status |
|---|---|---|---|
| Technology cost and performance | NREL Annual Technology Baseline, Moderate scenario | 2024 | Curated seed |
| Capacity factors by RTO | EIA Form 860 and Form 923 | 2023 | Curated seed |
| Grid emissions intensity by RTO | EPA eGRID (CO₂e output rates) | 2022 | Curated seed |
| Combustion emission factors | EPA GHG Emission Factors Hub | 2024 | Curated seed |
| Federal tax credits | IRA §45Y / §48E / §45U, as amended in July 2025 (P.L. 119-21) | 2025 | Policy summary |
| Hourly solar and wind shapes | NREL PVWatts and WIND Toolkit typical-year shapes | Typical year | Illustrative |
| Wholesale prices by RTO | RTO hub day-ahead averages | 2024 | Illustrative |
| Grid clean share by RTO | RTO fuel-mix feeds via gridstatus | Sample week | Curated seed |
| CapEx split by component | NREL ATB, LBNL | 2024 | Illustrative |
| Net-zero benchmark line | Derived from the IEA Net Zero Roadmap milestone | 2023 | Illustrative |
| Interconnection waits, lead times, firm-capacity values | Screening assumptions in `energy/assumptions.py`, informed by LBNL Queued Up and RTO capacity accreditation | | Illustrative |

Refresh scripts for the fetched datasets are in `scripts/`, with steps in [scripts/README.md](scripts/README.md).

## 5. Technical architecture

```
Browser (GitHub Pages, static files)
 ├─ index.html, css/            five pages: Overview, Dashboard, Executive summary, Recommendation & delivery, Methodology
 ├─ js/pyodide-runner.js        loads Python 3.12 (Pyodide) and mounts energy/ and data/
 ├─ js/main.js                  reads inputs, calls run_analysis(), writes text and tables
 ├─ js/charts.js                draws 14 Plotly charts from the engine's numbers
 └─ energy/  (Python, standard library only)
     ├─ assumptions.py          every modelling choice that is not a dataset
     ├─ data.py                 loads data/*.json and their _meta blocks
     ├─ calc/                   LCOE, sizing, hourly balance, emissions, costs
     ├─ decision/               hard constraints, weighted scoring, feasibility, recommendations
     └─ engine.py               run_analysis(): one run plus about 30 comparison re-runs
```

- **No analytical calculation happens in JavaScript.** The browser and the test suite run the same Python files.
- **There is no server.** A full run, including all comparisons, takes well under a second.
- **Data refresh** (`scripts/`, pandas) is separate from the site and runs only on a developer's machine.

## 6. Results

Dashboard defaults: 175 MW IT (245 MW facility load), PUE 1.40, CAISO, Sun-belt SW, balanced goal, standard reliability, no carbon mandate.

| Result | Value |
|---|---|
| Recommended mix (energy) | Geothermal 30%, solar 23%, wind 17%, hydro 16%, natural gas 14% |
| Capacity to build or contract | 208 MW solar, 152 MW wind, 101 MW hydro, 82 MW geothermal, 71 MW gas, 25 MW / 98 MWh battery, 282 MW backup |
| System cost | $90.9/MWh before credits, $79.4/MWh after |
| Capital cost | $1.87B |
| Carbon-free share | 86% annual, 82% hourly |
| Emissions | Scope 1: 133,000 t (on-site gas plus backup-generator testing). Scope 2: 412,700 t location-based, 10,400 t market-based (hourly) |
| Interconnection | Feasible, but CAISO's typical wait (about 4.5 years) uses almost all of the 5-year window |

[![Weighted decision matrix: each technology's 0 to 1 score on five weighted criteria, its total score and energy share, with excluded technologies and the reason](docs/images/decision.png)](https://sayalilamne.com/energy-market-analysis/#dashboard)

**What the model shows**

- **Energy share is not capacity.** A 23% solar share needs 208 MW of panels for a 245 MW load, because solar runs at about 27% of its rating in CAISO.
- **Annual and hourly matching diverge.** Midday is fully clean, while nights run on gas. Going to annual net-zero raises cost to $85/MWh; 24/7 raises it to $89/MWh and lifts hourly matching to 96%.
- **Location matters as much as technology.** ERCOT and SPP reach $63/MWh on strong wind and low prices. CAISO costs more ($79/MWh) but has the highest hourly match (82%), because firm geothermal is available there.
- **Financing dominates.** Moving the discount rate from 5% to 9% shifts annual cost by about $51M, as much as ±20% on technology CapEx. Gas price moves it by $6M.
- **Reliability is a backup cost.** Five nines (2N backup) adds about $11/MWh over standard reliability ($90.1 against $79.4).

[![Annual vs hourly carbon-free matching: share of each hour's load met by clean energy, by month and hour, fully clean at midday and about two-thirds clean at night](docs/images/matching.png)](https://sayalilamne.com/energy-market-analysis/#dashboard)

[![Regional comparison: system cost by RTO on a US map, and the energy mix the decision matrix picks in each RTO](docs/images/regions.png)](https://sayalilamne.com/energy-market-analysis/#dashboard)

**From result to delivery.** The Recommendation & delivery page compares four options, each a re-run of the engine. The recommended mix costs $79.4/MWh. The lowest-cost goal saves $4/MWh but adds 84,000 t a year. 24/7 carbon-free costs $9.3/MWh more and cuts emissions by 83%. Moving to ERCOT costs $62.8/MWh, but hourly matching falls to 72%. The critical path is CAISO's interconnection queue, about 4.5 years, so the plan files first and contracts the slow, firm clean supply next.

[![Recommendation & delivery: four options with cost, hourly clean share, emissions, time to deliver and main risk, and the recommendation to deliver option 1 longest-lead first](docs/images/delivery.png)](https://sayalilamne.com/energy-market-analysis/#delivery)

## 7. Validation

| Layer | What it checks |
|---|---|
| Known answers (worked example) | The README and methodology numbers are recomputed by hand from the raw datasets: LCOE, wind score, shares, solar MW, location-based Scope 2. The engine must match them |
| Energy balance | In every hour of 5 contrasting scenarios: clean + gas + grid = load, and clean + battery discharge = clean used + charge + export. Annual totals close, and hourly matching never exceeds annual |
| Hard constraints | Coal is never eligible; geothermal only in CAISO; carbon goals remove gas; short timelines remove slow builds; no PPA leaves only on-site resources; every exclusion has a reason |
| Scoring | Weights sum to 100%; preferences shift weight; scores stay in 0 to 1; the total equals the weighted sum; higher scores get larger shares; excluded technologies never appear |
| Emissions accounting | No double counting of gas between Scope 1 and 2; hourly market-based ≥ annual; magnitudes in range |
| End to end | Result shape, regional and sensitivity outputs, every dataset documents its source and units, and the browser loader lists every engine and data file |

**66 tests** run on every push (GitHub Actions), with a parse check of the JavaScript.

To confirm the tests have teeth, I planted six bugs one at a time. Each one failed tests:

| Planted bug | Tests failed |
|---|---|
| Size capacity without the capacity factor | 6 |
| Count on-site gas again in Scope 2 | 2 |
| Batteries with no round-trip losses | 3 |
| Let coal back into the mix | 48 |
| Ignore the speed-to-power constraint | 8 |
| Change the discount rate from 7% to 6% | 8 |

The known-answer test also caught a documentation error. An earlier write-up said all energy reaches the site over the grid; on-site gas does not, and it is counted in Scope 1 instead.

**What the tests cannot prove.** They confirm the code follows its stated method and stays physically consistent. They cannot confirm the screening assumptions, which is why every dataset and assumption is labelled with its source and status.

## 8. Limitations

- **One fixed capacity per run.** The site is modelled at full load in every hour. Phased build-out, load growth, partial utilization and demand flexibility are not modelled.
- **Representative days.** Hourly matching uses one average day per month. That smooths out multi-day calm or cloudy spells, so real 8,760-hour matching would be lower.
- **Scoring, not optimization.** The mix comes from a transparent weighted matrix, not a least-cost capacity-expansion model.
- **Screening estimates.** Lead times, interconnection waits, firm-capacity values, the diesel backup cost, island premiums, wholesale prices and hourly shapes are estimates. Each is marked *illustrative* in the data or in `energy/assumptions.py`.
- **Data refresh not yet run.** The committed datasets are curated seed values. The refresh scripts were rewritten in December 2026 and have not yet been run against the live sources.
- **Tax credits** follow the 2025 law as summarized in `data/ira_incentives.json`; confirm with tax counsel.
- **Market-based Scope 2** uses eGRID as a proxy for the residual mix.
- **Not modelled:** transmission upgrades, land, permitting and retail tariffs.

## 9. Live demo

**[sayalilamne.com/energy-market-analysis](https://sayalilamne.com/energy-market-analysis/)**

The page loads Python in the browser, which takes a few seconds the first time. A two-minute tour:

1. Start on the **Overview** for the problem, target and solution, then open **Dashboard**. Results for the 175 MW CAISO defaults appear once the pill says *Python engine ready*.
2. Read the **Weighted decision matrix**. The weights are in the header, and excluded technologies show the rule that removed them.
3. Switch **Energy mix** to **Capacity** to see the MW behind each share.
4. Change **Carbon goal** to **24/7 carbon-free** and select **Generate Recommended Mix**. Gas leaves the mix, and hourly matching rises.
5. Scroll to **Regional comparison** and **Sensitivity**, then open **Executive summary** for the one-page brief and **Recommendation & delivery** for the options, owners, timelines and dependencies.

To run it on your computer:

```bash
python3 -m http.server 8765      # then open http://localhost:8765
```

```bash
pip install pytest
pytest                           # 66 tests
```

## 10. Future roadmap

1. Full 8,760-hour simulation with regional weather years and RTO hourly grid carbon
2. A least-cost optimizer (linear program) alongside the weighted matrix, to compare the two
3. Phased load growth and partial utilization
4. Run the refresh scripts against the live NREL, EIA and EPA sources, and refresh the data yearly
5. Transmission, land and tariff costs, and a contract (PPA vs build) view linked to the [PPA Risk Engine](https://sayalilamne.com/ppa-risk-engine/)

---

© Sayali Lamne. Code is shared for review. Please ask before reusing the model.
