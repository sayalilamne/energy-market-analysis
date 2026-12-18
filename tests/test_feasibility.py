"""Hard constraints: interconnection feasibility and technology eligibility."""

from energy.decision.constraints import apply
from energy.decision.feasibility import feasibility_flag

ALL_RTOS = ["CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"]


def test_pjm_under_2_years_infeasible():
    res = feasibility_flag({"rto": "PJM", "speed_to_power": "<2 years"})
    assert res["flag"] == "Not Feasible"
    assert "PJM" in res["reason"]


def test_ercot_under_2_years_feasible():
    assert feasibility_flag({"rto": "ERCOT", "speed_to_power": "<2 years"})["flag"] == "Feasible"


def test_long_horizon_always_feasible():
    for rto in ALL_RTOS:
        assert feasibility_flag({"rto": rto, "speed_to_power": "5+ years"})["flag"] == "Feasible"


def test_coal_is_never_eligible(base):
    for rto in ALL_RTOS:
        for goal in ("No mandate", "Annual Net-Zero"):
            assert "coal" not in apply({**base, "rto": rto, "carbon_goal": goal})["eligible"]


def test_geothermal_only_in_caiso(base):
    for rto in ALL_RTOS:
        eligible = apply({**base, "rto": rto, "speed_to_power": "5+ years"})["eligible"]
        assert ("geothermal" in eligible) == (rto == "CAISO")


def test_carbon_goal_removes_fossil(base):
    for goal in ("Annual Net-Zero", "24/7 Carbon-free"):
        res = apply({**base, "carbon_goal": goal})
        assert "natural_gas" not in res["eligible"]
        assert any(x["tech"] == "natural_gas" and x["rule"] == "Carbon goal" for x in res["excluded"])
    assert "natural_gas" in apply({**base, "carbon_goal": "No mandate"})["eligible"]


def test_short_horizon_removes_slow_builds(base):
    eligible = apply({**base, "speed_to_power": "<2 years", "carbon_goal": "No mandate"})["eligible"]
    assert eligible == ["solar"] or set(eligible) <= {"solar", "natural_gas"}
    assert "nuclear" not in eligible and "hydro" not in eligible


def test_no_ppa_keeps_only_on_site_resources(base):
    eligible = apply({**base, "ppa": "none", "carbon_goal": "No mandate"})["eligible"]
    assert set(eligible) <= {"solar", "natural_gas"}


def test_every_exclusion_has_a_reason(base):
    for x in apply({**base, "speed_to_power": "<2 years"})["excluded"]:
        assert x["rule"] and x["reason"]


def test_geography_mismatch_warns_but_does_not_exclude(base):
    res = apply({**base, "geography": "Texas Plains", "rto": "PJM"})
    assert res["warnings"]
    assert res["eligible"]
