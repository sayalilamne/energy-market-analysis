"""Strategic recommendations: rules over the inputs and the computed results.

Each rule is (condition, message). Messages quote the run's own numbers. The
first five that apply are returned, in priority order; nothing is padded.
"""


def _pct(x):
    return f"{round(x * 100)}%"


def _m(x):
    return f"${x / 1e6:,.1f}M"


def _cheaper_region(i, r):
    """A feasible RTO at least 15% cheaper than the selected one, if any."""
    here = r["costs"]["per_mwh_post"]
    best = min((x for x in r.get("regions", []) if x["feasible"] and x["rto"] != i["rto"]),
               key=lambda x: x["cost_per_mwh"], default=None)
    return best if best and best["cost_per_mwh"] <= 0.85 * here else None


RULES = [
    (lambda i, r: r["feasibility"]["flag"] == "Not Feasible",
     lambda i, r: f"Timeline: {r['feasibility']['reason']}"),
    (lambda i, r: bool(r["decision"]["warnings"]),
     lambda i, r: f"Location: {r['decision']['warnings'][0]}"),
    (lambda i, r: i["carbon_goal"] == "24/7 Carbon-free" and r["matching"]["hourly_cfe"] < r["matching"]["target"],
     lambda i, r: (f"24/7 gap: clean energy covers {_pct(r['matching']['hourly_cfe'])} of hours' load against a "
                   f"{_pct(r['matching']['target'])} target. Add firm clean supply (nuclear or geothermal contracts) "
                   "or longer-duration storage to cover nights and calm days.")),
    (lambda i, r: r["feasibility"]["flag"] == "Feasible"
                  and r["feasibility"]["queue_years"] >= r["feasibility"]["horizon_years"] - 0.5,
     lambda i, r: (f"Timeline: the {i['rto']} interconnection wait (about {r['feasibility']['queue_years']:g} years) "
                   f"uses {'the whole' if r['feasibility']['queue_years'] >= r['feasibility']['horizon_years'] else 'almost all of the'} "
                   "speed-to-power window. File the interconnection request now.")),
    (lambda i, r: i["carbon_goal"] != "24/7 Carbon-free"
                  and r["matching"]["annual_cfe"] - r["matching"]["hourly_cfe"] >= 0.05,
     lambda i, r: (f"Annual vs hourly: the mix matches {_pct(min(1, r['matching']['annual_cfe']))} of consumption over the year "
                   f"but {_pct(r['matching']['hourly_cfe'])} hour by hour. Hourly matching may be required "
                   "as the GHG Protocol Scope 2 rules are revised.")),
    (lambda i, r: _cheaper_region(i, r) is not None,
     lambda i, r: (lambda c: f"Location: {c['rto']} could supply the same goals at ${c['cost_per_mwh']:.0f}/MWh "
                   f"against ${r['costs']['per_mwh_post']:.0f}/MWh in {i['rto']}, if the site can move.")(_cheaper_region(i, r))),
    (lambda i, r: bool(r["sensitivity"]["tornado"]),
     lambda i, r: (lambda t: f"Biggest cost driver: {t['variable'].lower()} moves annual cost by about "
                   f"{_m(t['swing'] / 2)} either way. Lock it in early.")(r["sensitivity"]["tornado"][0])),
    (lambda i, r: r["mix_pct"].get("natural_gas", 0) >= 0.3,
     lambda i, r: (f"Fuel exposure: gas supplies {_pct(r['mix_pct']['natural_gas'])} of the mix; a 30% gas price rise "
                   f"adds about {_m(r['sensitivity']['fuel_swing_usd'])} a year. Hedge fuel or shift toward firm clean contracts.")),
    (lambda i, r: any(t in r["mix_pct"] for t in ("solar", "wind")),
     lambda i, r: ("Tax credits: under the 2025 budget law, new wind and solar lose federal credits unless placed in "
                   "service by end-2027. Price PPAs without them; batteries, nuclear, hydro and geothermal keep theirs.")),
    (lambda i, r: r["balance"]["annual"]["export"] > 0.15 * r["load"]["annual_mwh"],
     lambda i, r: (f"Surplus: {_pct(r['balance']['annual']['export'] / r['load']['annual_mwh'])} of consumption is exported "
                   "in low-price hours. Add storage or rebalance solar toward wind or firm supply.")),
    (lambda i, r: i["reliability"] == "Five Nines (99.999%)",
     lambda i, r: (f"Five nines: plan 2N backup ({r['sizing']['backup_mw']:.0f} MW) with dual utility feeds; "
                   "backup adds " f"${r['costs']['components_per_mwh']['backup']:.1f}/MWh.")),
    (lambda i, r: i["resilience"] == "Partial island",
     lambda i, r: (f"Island mode: a {r['sizing']['bess_mwh']:.0f} MWh battery carries the first 4 hours and the gensets "
                   f"the rest of the {i['duration']}; secure on-site fuel storage and microgrid controls.")),
    (lambda i, r: i["ppa"] == "none",
     lambda i, r: (f"No PPA: all supply is on-site, including {r['sizing']['nameplate_mw'].get('solar', 0):.0f} MW of solar; "
                   "confirm land and permitting, or allow virtual PPAs to widen the options.")),
    (lambda i, r: i["size_mw"] >= 500 and i["type"] == "Hyperscale",
     lambda i, r: "Scale: at 500 MW and above, negotiate transmission upgrades and multi-site PPAs early."),
]


def top_five(inputs: dict, results: dict) -> list:
    out = []
    for cond, msg in RULES:
        try:
            if cond(inputs, results):
                out.append(msg(inputs, results))
        except (KeyError, ZeroDivisionError):
            continue
        if len(out) == 5:
            break
    if not out:
        out.append(f"Price supply contracts against the modelled system cost of "
                   f"${results['costs']['per_mwh_post']:.0f}/MWh and secure an interconnection position early.")
    return out
