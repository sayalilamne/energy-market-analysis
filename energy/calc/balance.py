"""Hourly energy balance and carbon-free matching.

The year is modelled as 12 representative days (one per month, 24 hours each),
weighted by the days in the month. In every hour:

    clean supply   = solar + wind (hourly weather profiles) + firm clean (flat)
    battery        charges from clean surplus, discharges into clean shortfalls
    clean to load  = min(load, clean supply) + battery discharge
    natural gas    fills the remaining gap, up to its nameplate
    grid import    = whatever is still unmet
    export         = clean surplus the battery could not store

Annual matching (today's GHG Protocol market-based method) compares clean MWh
with load MWh over the whole year:   annual CFE = Σ clean supply ÷ Σ load.
Hourly (24/7) matching only counts clean energy used in the same hour:
                                     hourly CFE = Σ clean to load ÷ Σ load.
Hourly can never exceed annual (before battery losses): surplus in one hour
cannot serve load in another unless a battery moves it.
"""

from .. import assumptions as A


def _scaled_profile(matrix, cf: float) -> list:
    """Rescale a 12x24 shape so its day-weighted annual mean equals cf (capped at 1)."""
    days = A.DAYS_IN_MONTH
    out = [row[:] for row in matrix]
    for _ in range(6):
        mean = sum(days[m] * sum(out[m]) for m in range(12)) / (365 * 24)
        if mean <= 0:
            return out
        k = cf / mean
        out = [[min(1.0, v * k) for v in row] for row in out]
        if abs(k - 1) < 1e-4:
            break
    return out


def hourly_balance(load: dict, nameplate: dict, cfs: dict, profiles: dict, bess: dict) -> dict:
    L = load["facility_mw"]
    shapes = {t: _scaled_profile(profiles[t], cfs.get(t, 0)) for t in A.VARIABLE_RENEWABLE if t in profiles}
    firm = sum(nameplate.get(t, 0) * cfs.get(t, 0) for t in A.FIRM_CLEAN)
    gas_mw = nameplate.get("natural_gas", 0.0)
    b_mw, b_mwh = bess["mw"], bess["mwh"]
    eff = A.BESS_ROUND_TRIP ** 0.5   # one-way efficiency

    keys = ["load", "solar", "wind", "firm", "clean", "clean_to_load", "bess_charge",
            "bess_discharge", "gas", "grid", "export"]
    totals = {k: 0.0 for k in keys}
    days_out = []
    match_grid = []

    for m in range(12):
        solar = [nameplate.get("solar", 0) * v for v in shapes["solar"][m]] if "solar" in shapes else [0.0] * 24
        wind = [nameplate.get("wind", 0) * v for v in shapes["wind"][m]] if "wind" in shapes else [0.0] * 24
        # Run the day twice so the battery starts the counted day at its steady-state charge.
        soc = 0.0
        for pass_no in range(2):
            day = {k: [0.0] * 24 for k in keys}
            for h in range(24):
                clean = solar[h] + wind[h] + firm
                direct = min(L, clean)
                surplus = clean - direct
                charge = min(b_mw, surplus, (b_mwh - soc) / eff) if b_mw > 0 else 0.0
                soc += charge * eff
                short = L - direct
                discharge = min(b_mw, short, soc * eff) if b_mw > 0 else 0.0
                soc -= discharge / eff
                clean_to_load = direct + discharge
                gap = L - clean_to_load
                gas = min(gas_mw, gap)
                row = {
                    "load": L, "solar": solar[h], "wind": wind[h], "firm": firm, "clean": clean,
                    "clean_to_load": clean_to_load, "bess_charge": charge, "bess_discharge": discharge,
                    "gas": gas, "grid": gap - gas, "export": surplus - charge,
                }
                for k in keys:
                    day[k][h] = row[k]
        w = A.DAYS_IN_MONTH[m]
        for k in keys:
            totals[k] += w * sum(day[k])
        days_out.append({k: [round(v, 2) for v in day[k]] for k in keys})
        match_grid.append([round(day["clean_to_load"][h] / L, 3) if L else 0 for h in range(24)])

    E = load["annual_mwh"]
    return {
        "annual": {k: round(v, 1) for k, v in totals.items()},
        "annual_cfe": totals["clean"] / E if E else 0.0,
        "hourly_cfe": totals["clean_to_load"] / E if E else 0.0,
        "gas_cf": totals["gas"] / (gas_mw * A.HOURS_PER_YEAR) if gas_mw else 0.0,
        "days": days_out,          # 12 average days of MW by hour, for charts
        "match_matrix": match_grid,  # 12 x 24 share of load met by clean energy in the hour
    }
