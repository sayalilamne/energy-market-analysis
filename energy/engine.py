"""Orchestrator: the single entry point called from JavaScript via Pyodide.

run_analysis(inputs) runs the decision, sizes the portfolio, balances it hour by
hour, prices it, measures emissions, and then re-runs the engine for comparisons:
other primary goals, every RTO, and sensitivity to costs and targets.

Inputs (strings unless noted): primary_goal, reliability, carbon_goal, geography,
primary_workload, speed_to_power, cost_priority, rto, size_mw (number), type,
ppa, grid_relationship, resilience, duration, pue (number).
"""

from . import assumptions as A
from . import data as D
from .calc.lcoe import params_with, capacity_factor, blended_lcoe
from .calc.sizing import site_load, nameplate_mw, battery, backup_mw
from .calc.balance import hourly_balance
from .calc.emissions import emissions, trajectory
from .calc.costs import annual_costs, capex_breakdown
from .decision import constraints, scoring
from .decision.feasibility import feasibility_flag
from .decision.recommendations import top_five



def evaluate(inputs: dict, data: dict, overrides=None, fixed=None) -> dict:
    """One full run. `fixed` holds a built portfolio constant (used by sensitivity)."""
    params = params_with(overrides)
    rto = inputs["rto"]
    load = site_load(float(inputs["size_mw"]), float(inputs.get("pue", 1.4)))
    cfs = {t: capacity_factor(t, rto, data["eia_capacity_factors"], params) for t in A.GENERATION_TECHS}

    cons = constraints.apply(inputs)
    w = scoring.weights(inputs)
    if fixed:
        mix, table = fixed["mix"], fixed["table"]
        plate, bess, bkp = fixed["nameplate"], fixed["bess"], fixed["backup_mw"]
    else:
        sc = scoring.scores(cons["eligible"], rto, cfs, data, params)
        alloc = scoring.allocate(sc, w["final"], inputs)
        mix, table = alloc["mix"], alloc["table"]
        plate = nameplate_mw(mix, cfs, load["annual_mwh"])
        bess = battery(load["facility_mw"], inputs)
        bkp = backup_mw(load["facility_mw"], inputs.get("reliability"))

    bal = hourly_balance(load, plate, cfs, data["hourly_profiles"], bess)
    grid_i = data["egrid_2022"][rto]
    em = emissions(load, bal, bkp, grid_i, data["scope1_factors"]["natural_gas"], inputs.get("ppa"))
    premium = A.ISLAND_PREMIUM.get(inputs.get("duration"), 0.0) if inputs.get("resilience") == "Partial island" else 0.0
    costs = annual_costs(load, plate, cfs, bal, bess, bkp, premium,
                         data["nrel_atb_2024"], data["ira_incentives"], data["grid_prices"][rto], params)
    target = A.HOURLY_CFE_TARGET if inputs.get("carbon_goal") == "24/7 Carbon-free" else None
    return {
        "inputs": inputs, "load": load, "cfs": cfs, "params": params,
        "decision": {"weights": w, "table": table, "excluded": cons["excluded"],
                     "rules": cons["rules"], "warnings": cons["warnings"]},
        "mix_pct": mix,
        "sizing": {"nameplate_mw": {t: round(v, 1) for t, v in plate.items()},
                   "bess_mw": round(bess["mw"], 1), "bess_mwh": round(bess["mwh"], 1),
                   "backup_mw": round(bkp, 1)},
        "_built": {"mix": mix, "table": table, "nameplate": plate, "bess": bess, "backup_mw": bkp},
        "balance": bal,
        "matching": {"annual_cfe": round(bal["annual_cfe"], 3), "hourly_cfe": round(bal["hourly_cfe"], 3),
                     "target": target or A.HOURLY_CFE_TARGET, "has_target": bool(target)},
        "emissions": em,
        "costs": costs,
        "generation_lcoe": round(blended_lcoe(mix, cfs, data["nrel_atb_2024"], params), 2),
        "premium": premium,
        "feasibility": feasibility_flag(inputs),
    }


def _summary(r: dict) -> dict:
    em = r["emissions"]
    return {
        "cost_per_mwh": r["costs"]["per_mwh_post"],
        "annual_cfe": r["matching"]["annual_cfe"],
        "hourly_cfe": r["matching"]["hourly_cfe"],
        "emissions_t": em["scope1_tons"] + em["market_hourly_tons"],
        "mix": r["mix_pct"],
    }


def _alternatives(inputs, data):
    return [{"goal": g, **_summary(evaluate({**inputs, "primary_goal": g}, data))}
            for g in ("Cost", "Carbon", "Reliability", "Balanced")]


def _regions(inputs, data):
    rows = []
    for rto in ["CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"]:
        r = evaluate({**inputs, "rto": rto}, data)
        rows.append({"rto": rto, **_summary(r),
                     "location_tons": r["emissions"]["location_tons"],
                     "grid_intensity": data["egrid_2022"][rto],
                     "grid_cf_share": data["rto_hourly_sample"].get(rto, {}).get("avg_cf_share"),
                     "grid_price": data["grid_prices"][rto],
                     "feasible": r["feasibility"]["flag"] == "Feasible",
                     "queue_years": r["feasibility"]["queue_years"]})
    return rows


def _tornado(inputs, data, base):
    """Annual cost after credits when one driver moves, with the built portfolio held fixed."""
    fixed = base["_built"]
    ref = base["costs"]["annual_usd_post"]
    pue = float(inputs.get("pue", 1.4))
    cases = [
        ("Gas price ±30%", {"fuel_mult": 0.7}, {"fuel_mult": 1.3}, None),
        ("Technology CapEx ±20%", {"capex_mult": 0.8}, {"capex_mult": 1.2}, None),
        ("Discount rate 5% / 9%", {"discount_rate": 0.05}, {"discount_rate": 0.09}, None),
        ("Grid electricity price ±30%", {"grid_price_mult": 0.7}, {"grid_price_mult": 1.3}, None),
        ("Wind & solar output ±10%", {"vre_cf_mult": 1.1}, {"vre_cf_mult": 0.9}, None),
        (f"PUE {max(1.05, pue - 0.1):.2f} / {pue + 0.2:.2f}", None, None, (max(1.05, pue - 0.1), pue + 0.2)),
    ]
    rows = []
    for label, lo, hi, pues in cases:
        if pues:
            a = evaluate({**inputs, "pue": pues[0]}, data, fixed=fixed)["costs"]["annual_usd_post"]
            b = evaluate({**inputs, "pue": pues[1]}, data, fixed=fixed)["costs"]["annual_usd_post"]
        else:
            a = evaluate(inputs, data, lo, fixed)["costs"]["annual_usd_post"]
            b = evaluate(inputs, data, hi, fixed)["costs"]["annual_usd_post"]
        low, high = min(a, b), max(a, b)
        rows.append({"variable": label, "low_usd": low, "high_usd": high,
                     "low_delta": low - ref, "high_delta": high - ref, "swing": high - low})
    rows.sort(key=lambda r: r["swing"], reverse=True)
    return rows


def _targets(inputs, data):
    def run(over, label):
        return {"label": label, **_summary(evaluate({**inputs, **over}, data))}
    return {
        "reliability": [run({"reliability": v}, v.split(" (")[0])
                        for v in ("Standard (99.9%)", "High (99.99%)", "Five Nines (99.999%)")],
        "carbon": [run({"carbon_goal": v}, v)
                   for v in ("No mandate", "Annual Net-Zero", "24/7 Carbon-free")],
    }


def _resilience_options(inputs, data):
    out = []
    for mode, dur, label in [("Non-island", "n/a", "Grid-tied"), ("Partial island", "4 hr", "Island 4 hr"),
                             ("Partial island", "24 hr", "Island 24 hr"), ("Partial island", "72 hr+", "Island 72 hr+")]:
        r = evaluate({**inputs, "resilience": mode, "duration": dur}, data)
        rows = {x["tech"]: x["capex"] for x in r["costs"]["capex_rows"]}
        out.append({"label": label, "bess_mwh": r["sizing"]["bess_mwh"],
                    "resilience_capex": round(rows.get("bess", 0) + rows.get("backup", 0) + rows.get("microgrid", 0)),
                    "cost_per_mwh": r["costs"]["per_mwh_post"]})
    return out


def run_analysis(inputs: dict) -> dict:
    data = D.load_all()
    base = evaluate(inputs, data)
    rto = inputs["rto"]
    gas_factor = data["scope1_factors"]["natural_gas"]

    tornado = _tornado(inputs, data, base)
    fuel = next((r for r in tornado if r["variable"].startswith("Gas price")), None)

    res = {k: v for k, v in base.items() if not k.startswith("_") and k not in ("params", "cfs")}
    res["capacity_factors"] = {t: round(v, 3) for t, v in base["cfs"].items()}
    res["capex_breakdown"] = capex_breakdown(base["costs"]["capex_rows"], data["capex_components"])
    res["trajectory"] = trajectory(base["load"], base["balance"], base["sizing"]["backup_mw"],
                                   data["egrid_2022"][rto], gas_factor, data["iea_nze_benchmark"]["trajectory"])
    res["alternatives"] = _alternatives(inputs, data)
    res["regions"] = _regions(inputs, data)
    res["sensitivity"] = {"tornado": tornado, "targets": _targets(inputs, data),
                          "base_annual_usd": base["costs"]["annual_usd_post"],
                          "fuel_swing_usd": (fuel["high_usd"] - base["costs"]["annual_usd_post"]) if fuel else 0}
    res["resilience_options"] = _resilience_options(inputs, data)
    res["credits"] = {t: v for t, v in data["ira_incentives"].items()}
    res["data_meta"] = {name: D.meta(name) for name in D.DATASETS}
    # Build times for the delivery plan (illustrative screening values from assumptions.py)
    res["lead_time_years"] = dict(A.LEAD_TIME_YEARS)
    res["recommendations"] = top_five(inputs, res)
    res["tooltips"] = TOOLTIPS
    return res


TOOLTIPS = {
    "system_cost": {
        "source": "NREL ATB 2024 costs, EIA capacity factors, RTO wholesale prices.",
        "assumptions": "7% real discount rate; flat load at IT × PUE; exports valued at half the average price.",
        "formula": "(annualized CapEx + O&M + fuel + storage + backup + grid imports − exports) ÷ annual MWh.",
        "method": "Hourly dispatch over 12 representative days; after-credit view subtracts eligible tax credits.",
    },
    "generation_lcoe": {
        "source": "NREL ATB 2024 (Moderate) by technology; EIA 860/923 regional capacity factors.",
        "assumptions": "7% real discount rate; ATB asset lifetimes.",
        "formula": "(CRF·CapEx + Fixed O&M) ÷ (8,760·CF/1,000) + Variable O&M + Fuel; weighted by energy share.",
        "method": "Generation only; excludes storage, backup and grid purchases.",
    },
    "capex": {
        "source": "NREL ATB 2024 $/kW; diesel genset cost illustrative.",
        "assumptions": "Nameplate MW = energy share × annual MWh ÷ (8,760 × CF); 4-hour battery; backup by redundancy.",
        "formula": "Σ MW × 1,000 × $/kW + battery + backup + island premium.",
        "method": "Capital for the whole portfolio, whether owned or funded by a PPA developer.",
    },
    "annual_cfe": {
        "source": "Hourly energy balance from NREL typical-year profiles.",
        "assumptions": "Clean MWh in any hour count toward the year.",
        "formula": "Σ clean generation ÷ Σ load.",
        "method": "Annual matching, today's GHG Protocol market-based approach.",
    },
    "hourly_cfe": {
        "source": "Hourly energy balance, 12 representative days.",
        "assumptions": "Clean energy only counts in the hour it is used; batteries shift surplus at 85% round trip.",
        "formula": "Σ min(clean supply + battery, load) ÷ Σ load.",
        "method": "24/7 carbon-free energy (CFE) matching.",
    },
    "scope1": {
        "source": "EPA GHG Emission Factors Hub: gas 819, diesel 1,630 lb CO₂e/MWh.",
        "assumptions": "Gas runs only to fill hourly gaps; backup tested 24 full-load hours a year.",
        "formula": "(gas MWh × 819 + backup MW × 24 × 1,630) ÷ 2,204.62.",
        "method": "On-site combustion only; no upstream methane.",
    },
    "scope2_location": {
        "source": "EPA eGRID 2022 grid intensity by RTO region.",
        "assumptions": "PPA power arrives over the grid, so only on-site supply reduces it.",
        "formula": "(annual MWh − on-site supply) × grid intensity ÷ 2,204.62.",
        "method": "GHG Protocol Scope 2, location-based.",
    },
    "scope2_market": {
        "source": "EPA eGRID 2022 (proxy for the residual mix).",
        "assumptions": "Hourly: contracts cover only the same hour. Annual: contracts cover any hour.",
        "formula": "Unmatched grid MWh × grid intensity ÷ 2,204.62.",
        "method": "GHG Protocol Scope 2, market-based, shown hourly and annual.",
    },
    "feasibility": {
        "source": "Illustrative typical waits by RTO, informed by LBNL Queued Up.",
        "assumptions": "Applies to new grid-connected supply and large new loads.",
        "formula": "Feasible if typical wait ≤ speed-to-power horizon.",
        "method": "Hard pass/fail check, separate from the scoring.",
    },
}
