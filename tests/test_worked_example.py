"""Known answers: the README's worked example (175 MW IT in CAISO, dashboard defaults).

Each number is first recomputed by hand from the raw datasets, independently of
the engine's own functions, then compared with the engine. If the engine or the
data change, this test fails and the README must be updated with it.
"""

import pytest

from energy.engine import evaluate, run_analysis

DEFAULTS = {
    "primary_goal": "Balanced", "reliability": "Standard (99.9%)", "carbon_goal": "No mandate",
    "geography": "Sun-belt SW", "primary_workload": "AI Training", "speed_to_power": "2-5 years",
    "cost_priority": "Balanced", "rto": "CAISO", "size_mw": 175, "type": "Hyperscale", "ppa": "virtual",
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
    assert ex["load"]["facility_mw"] == pytest.approx(245)
    assert ex["load"]["annual_mwh"] == pytest.approx(2_146_200)


def test_eligible_technologies(ex):
    assert {x["tech"] for x in ex["decision"]["excluded"]} == {"nuclear"}
    assert set(ex["mix_pct"]) == {"geothermal", "wind", "solar", "natural_gas", "hydro"}


def test_lcoe_by_hand(ex, datasets):
    atb, eia = datasets["nrel_atb_2024"], datasets["eia_capacity_factors"]
    techs = ("geothermal", "wind", "solar", "natural_gas", "hydro")
    by_hand = {t: lcoe_by_hand(atb[t], eia[t]["CAISO"]) for t in techs}
    assert by_hand["geothermal"] == pytest.approx(77.6, abs=0.05)
    assert by_hand["wind"] == pytest.approx(60.7, abs=0.05)
    assert by_hand["solar"] == pytest.approx(48.5, abs=0.05)
    assert by_hand["natural_gas"] == pytest.approx(55.1, abs=0.05)
    assert by_hand["hydro"] == pytest.approx(134.2, abs=0.05)
    for row in ex["decision"]["table"]:
        assert row["lcoe"] == pytest.approx(by_hand[row["tech"]], abs=0.05)


def test_wind_score_by_hand(ex, datasets):
    eia = datasets["eia_capacity_factors"]
    cost = 48.5 / 60.7                                   # cheapest LCOE (solar) / wind LCOE
    resource = eia["wind"]["CAISO"] / max(eia["wind"].values())
    score = 0.25 * cost + 0.25 * 1.0 + 0.25 * 0.30 + 0.10 * (1 - 2.5 / 10) + 0.15 * resource
    wind = next(r for r in ex["decision"]["table"] if r["tech"] == "wind")
    assert score == pytest.approx(0.700, abs=0.001)
    assert wind["total"] == pytest.approx(score, abs=0.001)


def test_shares_follow_score_cubed(ex):
    totals = {r["tech"]: r["total"] for r in ex["decision"]["table"]}
    cubed = {t: v ** 3 for t, v in totals.items()}
    for t, v in cubed.items():
        assert ex["mix_pct"][t] == pytest.approx(v / sum(cubed.values()), abs=0.002)
    assert ex["mix_pct"] == {"geothermal": 0.301, "solar": 0.229, "wind": 0.174, "hydro": 0.157, "natural_gas": 0.139}


def test_solar_nameplate_by_hand(ex):
    assert 0.229 * 2_146_200 / (8760 * 0.27) == pytest.approx(207.8, abs=0.1)
    assert ex["sizing"]["nameplate_mw"]["solar"] == pytest.approx(207.8, abs=0.1)
    assert ex["sizing"]["bess_mw"] == pytest.approx(24.5)      # 10% of 245 MW
    assert ex["sizing"]["backup_mw"] == pytest.approx(281.7)   # 115% of 245 MW, rounded


def test_readme_headline_numbers(ex):
    assert ex["matching"]["annual_cfe"] == pytest.approx(0.861, abs=0.001)
    assert ex["matching"]["hourly_cfe"] == pytest.approx(0.818, abs=0.001)
    assert ex["costs"]["per_mwh"] == pytest.approx(90.93, abs=0.01)
    assert ex["costs"]["per_mwh_post"] == pytest.approx(79.43, abs=0.01)
    assert ex["costs"]["capex_total"] == pytest.approx(1.8653e9, rel=1e-3)
    assert ex["emissions"]["scope1_tons"] == pytest.approx(132_957, abs=5)
    assert ex["emissions"]["location_tons"] == pytest.approx(412_719, abs=5)
    assert ex["emissions"]["market_hourly_tons"] == pytest.approx(10_431, abs=5)
    assert ex["feasibility"]["flag"] == "Feasible"


def test_location_based_by_hand(ex):
    # Everything except on-site gas arrives over the grid (a virtual PPA is a financial contract):
    # (2,146,200 − gas MWh) × 505 lb/MWh ÷ 2,204.62. Gas is counted in Scope 1 instead.
    gas = ex["balance"]["annual"]["gas"]
    assert gas == pytest.approx(344_442, abs=5)
    assert ex["emissions"]["location_tons"] == pytest.approx((2_146_200 - gas) * 505 / 2204.62, abs=1)


def test_regional_and_sensitivity_claims():
    res = run_analysis(dict(DEFAULTS))
    cost = {r["rto"]: r["cost_per_mwh"] for r in res["regions"]}
    assert cost["ERCOT"] == pytest.approx(62.81, abs=0.01)
    assert cost["SPP"] == pytest.approx(63.09, abs=0.01)
    top = res["sensitivity"]["tornado"][0]
    assert top["variable"].startswith("Discount rate")
