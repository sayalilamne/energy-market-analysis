"""Emissions under the GHG Protocol, from the hourly energy balance.

Scope 1   on-site combustion: natural gas generation + backup genset testing.
Scope 2   purchased electricity, reported two ways:
  Location-based   electricity drawn from the grid × regional grid intensity (eGRID).
                   Power bought through a PPA still arrives over the grid, so it
                   does not reduce location-based emissions; only on-site supply does.
  Market-based     grid electricity not covered by clean-energy contracts × grid intensity
                   (eGRID used as a proxy for the residual mix), counted two ways:
                   annual matching   contracts cover any hour of the year
                   hourly matching   contracts only cover the same hour (24/7)

Units: lb CO2e/MWh in, metric tons CO2e a year out.
"""

from .. import assumptions as A


def emissions(load: dict, bal: dict, backup_mw: float, grid_intensity: float,
              gas_factor: float, ppa: str) -> dict:
    E = load["annual_mwh"]
    an = bal["annual"]
    to_t = 1 / A.LB_PER_METRIC_TON

    gas_lb = an["gas"] * gas_factor
    test_lb = backup_mw * A.BACKUP_TEST_HOURS * A.DIESEL_LB_PER_MWH
    scope1 = (gas_lb + test_lb) * to_t

    # Physical on-site supply: gas always; clean energy too when there are no PPAs
    # (then all clean supply is on-site solar and batteries).
    on_site = an["gas"] + (an["clean_to_load"] if ppa == "none" else 0.0)
    grid_drawn = max(0.0, E - on_site)
    location = grid_drawn * grid_intensity * to_t

    market_annual = max(0.0, E - an["gas"] - an["clean"]) * grid_intensity * to_t
    market_hourly = an["grid"] * grid_intensity * to_t

    return {
        "scope1_tons": round(scope1),
        "location_tons": round(location),
        "market_annual_tons": round(market_annual),
        "market_hourly_tons": round(market_hourly),
        "grid_intensity_lb_per_mwh": grid_intensity,
        "intensity_hourly_lb_per_mwh": round((gas_lb + test_lb + an["grid"] * grid_intensity) / E, 1) if E else 0,
    }


def trajectory(load: dict, bal: dict, backup_mw: float, grid_intensity: float,
               gas_factor: float, iea: dict) -> dict:
    """Site carbon intensity (lb/MWh consumed) over time vs an illustrative net-zero path.

    On-site combustion stays constant; the grid share decarbonizes at an assumed
    rate a year. Hourly accounting counts unmatched grid hours; annual accounting
    counts only the annual shortfall of clean MWh.
    """
    E = load["annual_mwh"]
    an = bal["annual"]
    on_site_lb = an["gas"] * gas_factor + backup_mw * A.BACKUP_TEST_HOURS * A.DIESEL_LB_PER_MWH
    shortfall_annual = max(0.0, E - an["gas"] - an["clean"])
    years = list(range(2026, 2051))
    hourly, annual, bench = [], [], []
    for i, y in enumerate(years):
        g = grid_intensity * (1 - A.GRID_DECARBONIZATION_PER_YEAR) ** i
        hourly.append(round((on_site_lb + an["grid"] * g) / E, 1))
        annual.append(round((on_site_lb + shortfall_annual * g) / E, 1))
        bench.append(_interp(iea, y))
    return {"years": years, "hourly": hourly, "annual": annual, "iea": bench}


def _interp(curve: dict, year: int):
    pts = sorted((int(k), v) for k, v in curve.items())
    for (y0, v0), (y1, v1) in zip(pts, pts[1:]):
        if y0 <= year <= y1:
            return round(v0 + (v1 - v0) * (year - y0) / (y1 - y0), 1)
    return pts[-1][1] if year > pts[-1][0] else pts[0][1]
