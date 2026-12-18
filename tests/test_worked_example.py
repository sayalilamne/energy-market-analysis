"""Known answers: the README's worked example (100 MW in PJM, dashboard defaults).

Each number is first recomputed by hand from the raw datasets, independently of
the engine's own functions, then compared with the engine. If the engine or the
data change, this test fails and the README must be updated with it.
"""

import pytest

from energy.engine import evaluate, run_analysis

DEFAULTS = {
    "primary_goal": "Balanced", "reliability": "Standard (99.9%)", "carbon_goal": "No mandate",
    "geography": "Mid-Atlantic", "primary_workload": "AI Training", "speed_to_power": "2-5 years",
    "cost_priority": "Balanced", "rto": "PJM", "size_mw": 100, "type": "Hyperscale", "ppa": "virtual",
    "grid_relationship": "Grid-tied, mixed fleet", "resilience": "Non-island", "duration": "n/a", "pue": 1.4,
}


def crf(r, n):
    return r * (1 + r) ** n / ((1 + r) ** n - 1)


def lcoe_by_hand(row, cf):
    return (crf(0.07, row["lifetime"]) * row["capex_per_kw"] + row["fixed_om"]) / (8.76 * cf) \
        + row["variable_om"] + row["fuel_cost"]


@pytest.fixture(scope="module")
def ex(datasets):
    return evaluate(dict(DEFAULTS), datasets)


def test_load(ex):
    assert ex["load"]["facility_mw"] == pytest.approx(140)
    assert ex["load"]["annual_mwh"] == pytest.approx(1_226_400)


def test_eligible_technologies(ex):
    assert {x["tech"] for x in ex["decision"]["excluded"]} == {"geothermal", "nuclear"}
    assert set(ex["mix_pct"]) == {"wind", "solar", "natural_gas", "hydro"}


def test_lcoe_by_hand(ex, datasets):
    atb, eia = datasets["nrel_atb_2024"], datasets["eia_capacity_factors"]
    by_hand = {t: lcoe_by_hand(atb[t], eia[t]["PJM"]) for t in ("wind", "solar", "natural_gas", "hydro")}
    assert by_hand["wind"] == pytest.approx(53.1, abs=0.05)
    assert by_hand["solar"] == pytest.approx(59.5, abs=0.05)
    assert by_hand["natural_gas"] == pytest.approx(52.0, abs=0.05)
    assert by_hand["hydro"] == pytest.approx(141.5, abs=0.05)
    for row in ex["decision"]["table"]:
        assert row["lcoe"] == pytest.approx(by_hand[row["tech"]], abs=0.05)


def test_wind_score_by_hand(ex, datasets):
    eia = datasets["eia_capacity_factors"]
    cost = 52.0 / 53.1                                   # cheapest LCOE (gas) / wind LCOE
    resource = eia["wind"]["PJM"] / max(eia["wind"].values())
    score = 0.25 * cost + 0.25 * 1.0 + 0.25 * 0.30 + 0.10 * (1 - 2.5 / 10) + 0.15 * resource
    wind = next(r for r in ex["decision"]["table"] if r["tech"] == "wind")
    assert score == pytest.approx(0.759, abs=0.001)
    assert wind["total"] == pytest.approx(score, abs=0.001)


def test_shares_follow_score_cubed(ex):
    totals = {r["tech"]: r["total"] for r in ex["decision"]["table"]}
    cubed = {t: v ** 3 for t, v in totals.items()}
    for t, v in cubed.items():
        assert ex["mix_pct"][t] == pytest.approx(v / sum(cubed.values()), abs=0.002)
    assert ex["mix_pct"] == {"wind": 0.309, "solar": 0.252, "natural_gas": 0.224, "hydro": 0.215}


def test_solar_nameplate_by_hand(ex):
    assert 0.252 * 1_226_400 / (8760 * 0.22) == pytest.approx(160.4, abs=0.1)
    assert ex["sizing"]["nameplate_mw"]["solar"] == pytest.approx(160.4, abs=0.1)
    assert ex["sizing"]["bess_mw"] == pytest.approx(14.0)      # 10% of 140 MW
    assert ex["sizing"]["backup_mw"] == pytest.approx(161.0)   # 115% of 140 MW


def test_readme_headline_numbers(ex):
    assert ex["matching"]["annual_cfe"] == pytest.approx(0.776, abs=0.001)
    assert ex["matching"]["hourly_cfe"] == pytest.approx(0.753, abs=0.001)
    assert ex["costs"]["per_mwh"] == pytest.approx(90.35, abs=0.01)
    assert ex["costs"]["per_mwh_post"] == pytest.approx(81.74, abs=0.01)
    assert ex["costs"]["capex_total"] == pytest.approx(1.0716e9, rel=1e-3)
    assert ex["emissions"]["scope1_tons"] == pytest.approx(108_485, abs=5)
    assert ex["emissions"]["location_tons"] == pytest.approx(352_107, abs=5)
    assert ex["emissions"]["market_hourly_tons"] == pytest.approx(6_736, abs=5)
    assert ex["feasibility"]["flag"] == "Feasible"


def test_location_based_by_hand(ex):
    # Everything except on-site gas arrives over the grid (a virtual PPA is a financial contract):
    # (1,226,400 − gas MWh) × 824 lb/MWh ÷ 2,204.62. Gas is counted in Scope 1 instead.
    gas = ex["balance"]["annual"]["gas"]
    assert gas == pytest.approx(284_334, abs=5)
    assert ex["emissions"]["location_tons"] == pytest.approx((1_226_400 - gas) * 824 / 2204.62, abs=1)


def test_regional_and_sensitivity_claims():
    res = run_analysis(dict(DEFAULTS))
    cost = {r["rto"]: r["cost_per_mwh"] for r in res["regions"]}
    assert cost["ERCOT"] == pytest.approx(62.81, abs=0.01)
    assert cost["SPP"] == pytest.approx(63.09, abs=0.01)
    top = res["sensitivity"]["tornado"][0]
    assert top["variable"].startswith("Discount rate")
