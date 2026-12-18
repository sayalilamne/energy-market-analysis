"""Hard constraints: rules that remove a technology from consideration outright.

Hard constraints are pass/fail. They are applied before any scoring, so a
technology that fails one can never enter the mix however well it scores.
Soft preferences (energy.decision.scoring) only change weights and scores.
"""

from .. import assumptions as A


def apply(inputs: dict) -> dict:
    """Return eligible technologies, the exclusions with reasons, and warnings."""
    rto = inputs["rto"]
    horizon = A.SPEED_TO_POWER_YEARS.get(inputs.get("speed_to_power"), 5)
    goal = inputs.get("carbon_goal", "No mandate")
    excluded = []

    def drop(tech, rule, why):
        excluded.append({"tech": tech, "rule": rule, "reason": why})

    eligible = []
    for tech in A.GENERATION_TECHS:
        if tech in A.RESOURCE_AVAILABLE and rto not in A.RESOURCE_AVAILABLE[tech]:
            drop(tech, "Resource availability", f"No developable {tech.replace('_', ' ')} resource in {rto}")
            continue
        lead = A.LEAD_TIME_YEARS[tech]
        if lead > horizon:
            drop(tech, "Speed to power", f"Takes about {lead:g} years, beyond the {horizon}-year horizon")
            continue
        if goal in ("Annual Net-Zero", "24/7 Carbon-free") and tech not in A.CARBON_FREE:
            drop(tech, "Carbon goal", f"Fossil generation is not allowed under {goal.lower()}")
            continue
        if inputs.get("ppa") == "none" and tech not in A.ON_SITE_CAPABLE:
            drop(tech, "No PPA", "Can only be reached through a power purchase agreement")
            continue
        eligible.append(tech)

    rules = [
        "No new coal: coal is never eligible",
        "Resource availability: geothermal only in CAISO; no new hydro in ERCOT or SPP",
        f"Speed to power: lead time must fit {horizon} years",
    ]
    if goal in ("Annual Net-Zero", "24/7 Carbon-free"):
        rules.append(f"Carbon goal: {goal.lower()} excludes fossil generation from the mix")
    if inputs.get("ppa") == "none":
        rules.append("No PPA: only on-site resources (solar, gas) can supply energy")

    warnings = []
    geo = inputs.get("geography")
    if geo in A.GEOGRAPHY_RTOS and rto not in A.GEOGRAPHY_RTOS[geo]:
        warnings.append(f"{geo} is not served by {rto}; the results use {rto} data. "
                        f"Usual match: {', '.join(sorted(A.GEOGRAPHY_RTOS[geo]))}.")
    return {"eligible": eligible, "excluded": excluded, "rules": rules, "warnings": warnings}
