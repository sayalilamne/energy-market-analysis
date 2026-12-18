"""Energy balance: sizing converts energy to capacity, and every hour balances."""

import pytest

from energy import assumptions as A
from energy.optimizer import evaluate
from energy.calc.sizing import nameplate_mw, site_load

SCENARIOS = [
    {},
    {"carbon_goal": "No mandate", "primary_goal": "Cost"},
    {"carbon_goal": "24/7 Carbon-free", "rto": "CAISO", "speed_to_power": "5+ years"},
    {"carbon_goal": "No mandate", "ppa": "none", "rto": "ERCOT"},
    {"resilience": "Partial island", "duration": "24 hr", "rto": "SPP"},
]


def test_site_load_100_mw():
    load = site_load(100, 1.3)
    assert load["facility_mw"] == pytest.approx(130)
    assert load["annual_mwh"] == pytest.approx(130 * 8760)


def test_nameplate_delivers_its_energy_share():
    mix, cfs, E = {"solar": 0.4, "wind": 0.6}, {"solar": 0.22, "wind": 0.32}, 1_000_000
    mw = nameplate_mw(mix, cfs, E)
    for t in mix:
        assert mw[t] * cfs[t] * A.HOURS_PER_YEAR == pytest.approx(mix[t] * E)
    # 40% of the energy from solar needs far more than 40% of average load in MW
    assert mw["solar"] > 0.4 * E / A.HOURS_PER_YEAR * 4


@pytest.mark.parametrize("over", SCENARIOS)
def test_every_hour_balances(base, datasets, over):
    r = evaluate({**base, **over}, datasets)
    for day in r["balance"]["days"]:
        for h in range(24):
            served = day["clean_to_load"][h] + day["gas"][h] + day["grid"][h]
            assert served == pytest.approx(day["load"][h], abs=0.05)
            # clean supply + battery discharge = clean used + battery charge + export
            lhs = day["clean"][h] + day["bess_discharge"][h]
            rhs = day["clean_to_load"][h] + day["bess_charge"][h] + day["export"][h]
            assert lhs == pytest.approx(rhs, abs=0.05)
            assert day["export"][h] >= -1e-6 and day["grid"][h] >= -1e-6


@pytest.mark.parametrize("over", SCENARIOS)
def test_annual_totals(base, datasets, over):
    r = evaluate({**base, **over}, datasets)
    an, E = r["balance"]["annual"], r["load"]["annual_mwh"]
    assert an["clean_to_load"] + an["gas"] + an["grid"] == pytest.approx(E, rel=1e-4)
    assert abs(sum(r["mix_pct"].values()) - 1) < 0.002
    # hourly matching can never beat annual matching (battery losses only lower it)
    assert r["matching"]["hourly_cfe"] <= r["matching"]["annual_cfe"] + 1e-6
    assert 0 <= r["matching"]["hourly_cfe"] <= 1


def test_clean_mix_meets_its_annual_share(base, datasets):
    r = evaluate(base, datasets)   # annual net-zero: all generation carbon-free
    assert r["matching"]["annual_cfe"] == pytest.approx(1.0, abs=0.01)


def test_more_battery_raises_hourly_matching(base, datasets):
    low = evaluate({**base, "carbon_goal": "Annual Net-Zero"}, datasets)
    high = evaluate({**base, "carbon_goal": "Annual Net-Zero", "grid_relationship": "Grid-tied, RE + storage"}, datasets)
    assert high["sizing"]["bess_mw"] > low["sizing"]["bess_mw"]
    assert high["matching"]["hourly_cfe"] >= low["matching"]["hourly_cfe"] - 0.01
