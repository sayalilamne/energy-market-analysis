"""Capacity factors and levelized cost of energy (LCOE) per technology.

    CRF  = r(1+r)^n / ((1+r)^n − 1)
    LCOE = (CRF × CapEx + Fixed O&M) / (8,760 × CF / 1,000) + Variable O&M + Fuel

CapEx in $/kW, Fixed O&M in $/kW-yr, Variable O&M and fuel in $/MWh, LCOE in $/MWh.
"""

from .. import assumptions as A

DEFAULT_PARAMS = {
    "capex_mult": 1.0,       # scales every technology's CapEx
    "fuel_mult": 1.0,        # scales fuel cost
    "discount_rate": A.DISCOUNT_RATE,
    "grid_price_mult": 1.0,  # scales the wholesale grid price
    "vre_cf_mult": 1.0,      # scales solar and wind capacity factors
}


def params_with(overrides=None) -> dict:
    p = dict(DEFAULT_PARAMS)
    p.update(overrides or {})
    return p


def capital_recovery_factor(rate: float, lifetime_years: int) -> float:
    """Spreads an upfront cost over the asset life as an equal annual payment."""
    if rate == 0:
        return 1 / lifetime_years
    factor = (1 + rate) ** lifetime_years
    return rate * factor / (factor - 1)


def capacity_factor(tech: str, rto: str, eia: dict, params: dict) -> float:
    """Regional capacity factor from EIA 860/923; solar and wind scaled for sensitivity."""
    cf = eia.get(tech, {}).get(rto, 0.0)
    if tech in A.VARIABLE_RENEWABLE:
        cf *= params["vre_cf_mult"]
    return min(cf, 1.0)


def annual_fixed_cost_per_kw(row: dict, params: dict) -> float:
    """$/kW-yr: annualized CapEx plus fixed O&M."""
    crf = capital_recovery_factor(params["discount_rate"], row["lifetime"])
    return crf * row["capex_per_kw"] * params["capex_mult"] + row["fixed_om"]


def lcoe_components(tech: str, cf: float, atb: dict, params: dict) -> dict:
    """$/MWh split into capital, fixed O&M, variable O&M and fuel."""
    row = atb.get(tech)
    if not row or cf <= 0:
        return {"capital": 0.0, "fixed_om": 0.0, "variable_om": 0.0, "fuel": 0.0}
    mwh_per_kw = A.HOURS_PER_YEAR * cf / A.KW_PER_MW
    crf = capital_recovery_factor(params["discount_rate"], row["lifetime"])
    return {
        "capital": crf * row["capex_per_kw"] * params["capex_mult"] / mwh_per_kw,
        "fixed_om": row["fixed_om"] / mwh_per_kw,
        "variable_om": row["variable_om"],
        "fuel": row.get("fuel_cost", 0.0) * params["fuel_mult"],
    }


def tech_lcoe(tech: str, cf: float, atb: dict, params: dict) -> float:
    return sum(lcoe_components(tech, cf, atb, params).values())


def blended_lcoe(mix: dict, cfs: dict, atb: dict, params: dict) -> float:
    """Energy-weighted average LCOE of the generation mix (shares sum to 1)."""
    return sum(share * tech_lcoe(t, cfs[t], atb, params) for t, share in mix.items())
