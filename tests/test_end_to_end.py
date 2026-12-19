"""End-to-end: the result the dashboard reads."""

import pytest

from energy import assumptions as A
from energy.engine import run_analysis

REQUIRED_KEYS = {
    "load", "mix_pct", "sizing", "balance", "matching", "emissions", "costs",
    "generation_lcoe", "feasibility", "decision", "capex_breakdown", "trajectory",
    "alternatives", "regions", "sensitivity", "resilience_options", "data_meta",
    "recommendations", "tooltips",
}


@pytest.fixture(scope="module")
def result():
    from conftest import BASE
    return run_analysis(dict(BASE))


def test_default_is_175_mw():
    assert A.DEFAULT_IT_MW == 175


def test_full_result_shape(result):
    assert REQUIRED_KEYS <= result.keys()
    assert result["load"]["it_mw"] == 100
    assert result["costs"]["per_mwh"] > 0
    assert result["costs"]["capex_total"] > 0
    assert 1 <= len(result["recommendations"]) <= 5
    assert len(set(result["recommendations"])) == len(result["recommendations"])


def test_capex_scale_for_100_mw(result):
    # Roughly $0.5–3B for 100 MW IT of dedicated clean supply plus backup
    assert 0.5e9 < result["costs"]["capex_total"] < 3e9


def test_regions_cover_all_rtos(result):
    assert [r["rto"] for r in result["regions"]] == ["CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"]
    pjm = next(r for r in result["regions"] if r["rto"] == "PJM")
    assert pjm["cost_per_mwh"] == pytest.approx(result["costs"]["per_mwh_post"])


def test_delivery_plan_inputs(result):
    # The Recommendation & delivery page reads build times and each region's queue wait
    from energy.decision.feasibility import TYPICAL_QUEUE_YEARS
    assert all(t in result["lead_time_years"] for t in result["mix_pct"])
    for r in result["regions"]:
        assert r["queue_years"] == TYPICAL_QUEUE_YEARS[r["rto"]]


def test_tornado_brackets_the_base(result):
    base = result["sensitivity"]["base_annual_usd"]
    for row in result["sensitivity"]["tornado"]:
        assert row["low_usd"] <= base + 1 <= row["high_usd"] + 2
    swings = [r["swing"] for r in result["sensitivity"]["tornado"]]
    assert swings == sorted(swings, reverse=True)


def test_target_sensitivity(result):
    rel = result["sensitivity"]["targets"]["reliability"]
    assert rel[0]["cost_per_mwh"] < rel[-1]["cost_per_mwh"]       # five nines costs more
    carbon = result["sensitivity"]["targets"]["carbon"]
    assert carbon[0]["emissions_t"] > carbon[-1]["emissions_t"]     # stricter goal, fewer emissions


def test_every_dataset_documents_itself(result):
    for name, meta in result["data_meta"].items():
        for field in ("source", "vintage", "geography", "units"):
            assert meta.get(field), f"{name} is missing {field}"


def test_cost_priority_is_used():
    from conftest import BASE
    a = run_analysis({**BASE, "cost_priority": "Minimize Cost"})
    b = run_analysis({**BASE, "cost_priority": "Performance First"})
    assert a["decision"]["weights"]["final"] != b["decision"]["weights"]["final"]
