"""Capital cost and annual cost of supplying the data center.

Annual cost of supply ($/yr), divided by annual consumption to give $/MWh:
  generation   annualized CapEx + fixed O&M of each resource, plus variable O&M and
               fuel on the MWh it actually generates (gas from the hourly dispatch)
  storage      annualized battery CapEx + fixed O&M
  backup       annualized genset CapEx + fixed O&M + testing fuel
  resilience   island premium on battery and backup CapEx, annualized
  grid         grid imports × wholesale price
  exports      − surplus clean energy × wholesale price × export value factor
  tax credits  − levelized ITC/PTC value for eligible resources (post-credit view)

Capital cost counts every MW the portfolio needs, whoever pays for it: under a PPA
the developer funds the plant and the buyer pays it back through the PPA price.
"""

from .. import assumptions as A
from .lcoe import annual_fixed_cost_per_kw, capital_recovery_factor


def _ptc_levelized(ptc: float, lifetime: int, rate: float) -> float:
    """A PTC paid for 10 years, spread evenly over the asset life ($/MWh)."""
    if not ptc:
        return 0.0
    n = min(A.PTC_YEARS, lifetime)
    pv10 = (1 - (1 + rate) ** -n) / rate
    pvn = (1 - (1 + rate) ** -lifetime) / rate
    return ptc * pv10 / pvn


def annual_costs(load, nameplate, cfs, bal, bess, backup_mw, island_premium,
                 atb, credits, grid_price, params) -> dict:
    r = params["discount_rate"]
    an = bal["annual"]
    kw = A.KW_PER_MW
    c = {k: 0.0 for k in ["capital", "fixed_om", "variable_om", "fuel", "storage",
                          "backup", "resilience", "grid", "exports", "credits"]}
    capex_rows = []

    for tech, mw in nameplate.items():
        row = atb[tech]
        gen = an["gas"] if tech == "natural_gas" else mw * cfs[tech] * A.HOURS_PER_YEAR
        crf = capital_recovery_factor(r, row["lifetime"])
        capex = row["capex_per_kw"] * params["capex_mult"] * mw * kw
        c["capital"] += crf * capex
        c["fixed_om"] += row["fixed_om"] * mw * kw
        c["variable_om"] += row["variable_om"] * gen
        c["fuel"] += row.get("fuel_cost", 0.0) * params["fuel_mult"] * gen
        cr = credits.get(tech, {})
        if cr.get("eligible_new_projects"):
            c["credits"] -= cr.get("itc_pct", 0) * crf * capex
            c["credits"] -= _ptc_levelized(cr.get("ptc_per_mwh", 0), row["lifetime"], r) * gen
        capex_rows.append({"tech": tech, "mw": mw, "capex": capex})

    # Battery
    b = atb["bess"]
    b_capex = b["capex_per_kw"] * params["capex_mult"] * bess["mw"] * kw
    b_crf = capital_recovery_factor(r, b["lifetime"])
    c["storage"] = b_crf * b_capex + b["fixed_om"] * bess["mw"] * kw
    if credits.get("bess", {}).get("eligible_new_projects"):
        c["credits"] -= credits["bess"].get("itc_pct", 0) * b_crf * b_capex
    capex_rows.append({"tech": "bess", "mw": bess["mw"], "capex": b_capex})

    # Backup gensets
    k_crf = capital_recovery_factor(r, A.BACKUP_LIFETIME)
    k_capex = A.BACKUP_CAPEX_PER_KW * params["capex_mult"] * backup_mw * kw
    diesel = atb.get("diesel", {})
    test_mwh = backup_mw * A.BACKUP_TEST_HOURS
    c["backup"] = (k_crf * k_capex + A.BACKUP_FIXED_OM * backup_mw * kw
                   + test_mwh * (diesel.get("fuel_cost", 0) * params["fuel_mult"] + diesel.get("variable_om", 0)))
    capex_rows.append({"tech": "backup", "mw": backup_mw, "capex": k_capex})

    # Island premium on on-site resilience assets
    prem_capex = island_premium * (b_capex + k_capex)
    c["resilience"] = k_crf * prem_capex
    if prem_capex:
        capex_rows.append({"tech": "microgrid", "mw": 0.0, "capex": prem_capex})

    price = grid_price * params["grid_price_mult"]
    c["grid"] = an["grid"] * price
    c["exports"] = -an["export"] * price * A.EXPORT_VALUE_FACTOR

    E = load["annual_mwh"]
    before = sum(v for k, v in c.items() if k != "credits")
    after = before + c["credits"]
    return {
        "annual_usd": round(before),
        "annual_usd_post": round(after),
        "per_mwh": round(before / E, 2),
        "per_mwh_post": round(after / E, 2),
        "components_per_mwh": {k: round(v / E, 2) for k, v in c.items()},
        "capex_total": round(sum(r_["capex"] for r_ in capex_rows)),
        "capex_rows": capex_rows,
    }


def capex_breakdown(capex_rows: list, components: dict) -> list:
    """Split each asset's CapEx into land / equipment / EPC / interconnection / financing."""
    buckets = ["land", "equipment", "epc", "interconnection", "financing"]
    key = {"backup": "diesel", "microgrid": "bess"}
    out = []
    for row in capex_rows:
        split = components.get(key.get(row["tech"], row["tech"]), {})
        out.append({"tech": row["tech"], "mw": round(row["mw"], 1), "total": round(row["capex"]),
                    **{b: round(row["capex"] * split.get(b, 0.0)) for b in buckets}})
    return out
