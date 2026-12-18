"""Emissions follow the GHG Protocol split: Scope 1 on-site, Scope 2 grid purchases."""

import pytest

from energy import assumptions as A
from energy.optimizer import evaluate


def test_scope2_counts_only_grid_drawn_energy(base, datasets):
    # A grid-tied site with PPAs still draws all its power from the grid (location-based)
    r = evaluate(base, datasets)
    E, i = r["load"]["annual_mwh"], datasets["egrid_2022"]["PJM"]
    assert r["emissions"]["location_tons"] == pytest.approx(E * i / A.LB_PER_METRIC_TON, rel=1e-3)


def test_on_site_supply_lowers_location_based(base, datasets):
    ppa = evaluate({**base, "carbon_goal": "No mandate", "rto": "ERCOT"}, datasets)
    onsite = evaluate({**base, "carbon_goal": "No mandate", "rto": "ERCOT", "ppa": "none"}, datasets)
    assert onsite["emissions"]["location_tons"] < ppa["emissions"]["location_tons"]


def test_no_double_counting_of_gas(base, datasets):
    # Gas energy appears in Scope 1 and is never also charged grid intensity in market-based Scope 2
    r = evaluate({**base, "carbon_goal": "No mandate"}, datasets)
    an, E = r["balance"]["annual"], r["load"]["annual_mwh"]
    i = datasets["egrid_2022"]["PJM"]
    assert r["emissions"]["market_hourly_tons"] == pytest.approx(an["grid"] * i / A.LB_PER_METRIC_TON, abs=1)
    assert an["gas"] + an["grid"] + an["clean_to_load"] == pytest.approx(E, rel=1e-4)


def test_hourly_market_based_at_least_annual(base, datasets):
    for goal in ("No mandate", "Annual Net-Zero", "24/7 Carbon-free"):
        em = evaluate({**base, "carbon_goal": goal}, datasets)["emissions"]
        assert em["market_hourly_tons"] >= em["market_annual_tons"]


def test_scope1_is_only_backup_testing_without_gas(base, datasets):
    r = evaluate(base, datasets)   # net-zero mix: no gas
    assert "natural_gas" not in r["mix_pct"]
    expected = r["sizing"]["backup_mw"] * A.BACKUP_TEST_HOURS * A.DIESEL_LB_PER_MWH / A.LB_PER_METRIC_TON
    assert r["emissions"]["scope1_tons"] == pytest.approx(expected, abs=1)


def test_magnitude_reasonable(base, datasets):
    # 100 MW IT × PUE 1.3 × 8,760 h × 824 lb/MWh ≈ 425k t a year location-based
    r = evaluate(base, datasets)
    assert 400_000 < r["emissions"]["location_tons"] < 450_000
