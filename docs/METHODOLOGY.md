# Methodology

How the engine turns 14 inputs into a recommended energy mix, with every formula and a worked example. The code lives in `energy/`; the numbers below are pinned by `tests/test_worked_example.py`, so this page fails a test if it drifts from the code.

**Contents:** [How the decision is made](#how-the-decision-is-made) · [Worked example](#worked-example-100-mw-in-pjm-dashboard-defaults) · [Inputs](#inputs)

## How the decision is made

### 1. Hard constraints (pass or fail)

These rules are applied before any scoring. A technology that fails one can never enter the mix, however well it would score.

| Rule | Removes |
|---|---|
| No new coal | Coal, always |
| Resource availability | Geothermal outside CAISO. New hydro in ERCOT and SPP. |
| Speed to power | Any technology whose lead time exceeds the window. Lead times: solar 1.5, gas 2, wind 2.5, hydro and geothermal 4, nuclear 6 years. Nuclear assumes contracting an existing plant or a restart. |
| Carbon goal | Natural gas, under annual net-zero or 24/7 carbon-free |
| No PPA | Everything except on-site solar and gas |
| Interconnection | Nothing is removed, but the run is flagged *Not feasible* if the RTO's typical queue wait exceeds the window (illustrative waits informed by LBNL Queued Up: ERCOT 2, ISO-NE 3, NYISO 3.5, SPP 4, CAISO and MISO 4.5, PJM 5 years) |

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

Energy share is proportional to score³. Shares under 5% are dropped, and the rest are rescaled to 100%.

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
   - Location-based Scope 2 is **352,100 t**: (1,226,400 − 284,334 MWh of on-site gas) × 824 ÷ 2,204.62. A virtual PPA is a financial contract, so the clean energy still arrives over the grid; only on-site gas does not, and it is counted in Scope 1 instead.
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
