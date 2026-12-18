"""Load and capacity sizing: turn annual energy shares into megawatts.

An energy share is a share of annual MWh, not of MW. A resource with capacity
factor CF must be built at   MW = share × annual MWh ÷ (8,760 × CF)
so 20% of the energy from solar at a 22% capacity factor needs about 91% of the
average load in solar nameplate.
"""

from .. import assumptions as A


def site_load(it_mw: float, pue: float) -> dict:
    """Flat facility load = IT capacity × utilization × PUE in every hour."""
    facility_mw = it_mw * A.IT_UTILIZATION * pue
    return {
        "it_mw": it_mw,
        "pue": pue,
        "facility_mw": facility_mw,
        "annual_mwh": facility_mw * A.HOURS_PER_YEAR,
    }


def nameplate_mw(mix: dict, cfs: dict, annual_mwh: float) -> dict:
    """Nameplate MW each generation technology needs to deliver its energy share."""
    out = {}
    for tech, share in mix.items():
        cf = cfs.get(tech, 0)
        out[tech] = share * annual_mwh / (A.HOURS_PER_YEAR * cf) if cf > 0 else 0.0
    return out


def battery(facility_mw: float, inputs: dict) -> dict:
    """4-hour battery sized by carbon goal, grid relationship and island mode."""
    share = A.BESS_POWER_SHARE.get(inputs.get("carbon_goal"), 0.10)
    if inputs.get("grid_relationship") == "Grid-tied, RE + storage":
        share += A.BESS_EXTRA_RE_STORAGE
    if inputs.get("resilience") == "Partial island":
        share = max(share, A.ISLAND_BESS_POWER_SHARE)
    mw = share * facility_mw
    return {"mw": mw, "mwh": mw * A.BESS_DURATION_H, "power_share": share}


def backup_mw(facility_mw: float, reliability: str) -> float:
    """Emergency backup generation sized by redundancy for the reliability target."""
    return facility_mw * A.BACKUP_REDUNDANCY.get(reliability, 1.15)
