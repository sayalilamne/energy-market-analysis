"""Weighted decision matrix: weights are transparent and scores behave sensibly."""

import pytest

from energy import assumptions as A
from energy.decision import scoring
from energy.optimizer import evaluate


@pytest.mark.parametrize("goal", list(A.GOAL_WEIGHTS))
def test_base_weights_sum_to_one(goal):
    assert sum(A.GOAL_WEIGHTS[goal].values()) == pytest.approx(1)


def test_soft_preferences_shift_weight(base):
    plain = scoring.weights({**base, "cost_priority": "Balanced"})
    cheap = scoring.weights({**base, "cost_priority": "Minimize Cost"})
    assert sum(cheap["final"].values()) == pytest.approx(1)
    assert cheap["final"]["cost"] > plain["final"]["cost"]
    assert any(a["input"] == "cost_priority" for a in cheap["applied"])


def test_scores_are_between_zero_and_one(base, datasets):
    r = evaluate({**base, "carbon_goal": "No mandate", "speed_to_power": "5+ years"}, datasets)
    for row in r["decision"]["table"]:
        for c in A.CRITERIA:
            assert 0 <= row[c] <= 1


def test_total_is_weighted_sum(base, datasets):
    r = evaluate(base, datasets)
    w = r["decision"]["weights"]["final"]
    for row in r["decision"]["table"]:
        assert row["weighted"] == pytest.approx(sum(w[c] * row[c] for c in A.CRITERIA), abs=0.002)


def test_cheapest_technology_scores_one_on_cost(base, datasets):
    r = evaluate(base, datasets)
    table = r["decision"]["table"]
    cheapest = min(table, key=lambda x: x["lcoe"])
    assert cheapest["cost"] == pytest.approx(1)


def test_higher_score_gets_larger_share(base, datasets):
    r = evaluate(base, datasets)
    rows = [x for x in r["decision"]["table"] if x["share"] > 0]
    for a, b in zip(rows, rows[1:]):
        assert a["share"] >= b["share"]


def test_small_shares_are_dropped(base, datasets):
    for over in ({}, {"carbon_goal": "No mandate"}, {"rto": "CAISO", "speed_to_power": "5+ years"}):
        r = evaluate({**base, **over}, datasets)
        assert all(s >= A.MIN_SHARE - 0.001 for s in r["mix_pct"].values())


def test_carbon_goal_shifts_mix_to_carbon_free(base, datasets):
    loose = evaluate({**base, "carbon_goal": "No mandate"}, datasets)
    strict = evaluate({**base, "carbon_goal": "Annual Net-Zero"}, datasets)
    assert strict["matching"]["annual_cfe"] >= loose["matching"]["annual_cfe"]


def test_excluded_technology_never_in_mix(base, datasets):
    r = evaluate({**base, "speed_to_power": "<2 years", "rto": "ERCOT"}, datasets)
    excluded = {x["tech"] for x in r["decision"]["excluded"]}
    assert not excluded & set(r["mix_pct"])
