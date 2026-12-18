"""Weighted decision matrix: transparent weights × technology scores → energy shares.

1. Weights   start from the primary goal, then soft preferences add weight to a
             criterion; weights are renormalized to sum to 1.
2. Scores    each eligible technology gets a 0-1 score on every criterion, computed
             from the regional data (see assumptions.CRITERIA_HOW).
3. Total     Σ weight × score, times any grid-relationship multiplier.
4. Shares    share ∝ total ** SHARPNESS; shares under MIN_SHARE are dropped and
             the rest rescaled to 100%.
"""

from .. import assumptions as A
from ..calc.lcoe import tech_lcoe


def weights(inputs: dict) -> dict:
    base = dict(A.GOAL_WEIGHTS.get(inputs.get("primary_goal"), A.GOAL_WEIGHTS["Balanced"]))
    w = dict(base)
    applied = []
    for key, value, crit, add in A.WEIGHT_ADJUSTMENTS:
        if inputs.get(key) == value:
            w[crit] += add
            applied.append({"input": key, "value": value, "criterion": crit, "added": add})
    total = sum(w.values())
    final = {k: v / total for k, v in w.items()}
    return {"base": base, "final": final, "applied": applied}


def scores(eligible: list, rto: str, cfs: dict, data: dict, params: dict) -> dict:
    atb, eia = data["nrel_atb_2024"], data["eia_capacity_factors"]
    grid_i = data["egrid_2022"][rto]
    factors = data["scope1_factors"]
    lcoe = {t: tech_lcoe(t, cfs[t], atb, params) for t in eligible}
    cheapest = min(lcoe.values()) if lcoe else 1
    out = {}
    for t in eligible:
        if t in A.CARBON_FREE:
            carbon = 1.0
        else:
            carbon = max(0.0, 1 - factors.get(t, 0) / grid_i)
        if t in ("solar", "wind", "hydro", "geothermal"):
            best = max(eia[t].values())
            resource = cfs[t] / best if best else 0
        else:
            resource = 1.0   # fuel-based: output is not limited by local weather
        out[t] = {
            "cost": cheapest / lcoe[t] if lcoe[t] else 0,
            "carbon": carbon,
            "firmness": A.FIRMNESS[t],
            "speed": max(0.0, 1 - A.LEAD_TIME_YEARS[t] / 10),
            "resource": min(1.0, resource),
            "lcoe": lcoe[t],
        }
    return out


def allocate(tech_scores: dict, w: dict, inputs: dict) -> dict:
    mult = A.GRID_RELATIONSHIP_MULTIPLIER.get(inputs.get("grid_relationship"), {})
    rows = []
    for t, s in tech_scores.items():
        weighted = sum(w[c] * s[c] for c in A.CRITERIA)
        m = mult.get(t, 1.0)
        rows.append({"tech": t, **{c: round(s[c], 3) for c in A.CRITERIA},
                     "lcoe": round(s["lcoe"], 1), "weighted": round(weighted, 3),
                     "multiplier": m, "total": round(weighted * m, 3)})

    active = {r["tech"]: r["total"] ** A.SHARPNESS for r in rows if r["total"] > 0}
    while True:
        tot = sum(active.values())
        shares = {t: v / tot for t, v in active.items()}
        small = [t for t, s in shares.items() if s < A.MIN_SHARE]
        if not small or len(active) == 1:
            break
        for t in small:
            active.pop(t)

    mix = {t: round(s, 3) for t, s in sorted(shares.items(), key=lambda kv: -kv[1])}
    drift = round(1 - sum(mix.values()), 3)
    if drift and mix:
        top = next(iter(mix))
        mix[top] = round(mix[top] + drift, 3)
    for r in rows:
        r["share"] = mix.get(r["tech"], 0.0)
    rows.sort(key=lambda r: -r["total"])
    return {"mix": mix, "table": rows}
