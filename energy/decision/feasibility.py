"""Interconnection feasibility: a hard pass/fail check on the timeline.

New grid-connected supply and a large new load both wait in the RTO's
interconnection process. The typical waits below are ILLUSTRATIVE screening
values informed by LBNL "Queued Up" (which reports multi-year median waits from
interconnection request to operation, shortest in ERCOT). Replace them with the
latest edition's figures or a utility load study for a real site. Feasible if
the wait fits the speed-to-power horizon.
"""

from .. import assumptions as A

TYPICAL_QUEUE_YEARS = {
    "CAISO": 4.5, "ERCOT": 2.0, "SPP": 4.0, "MISO": 4.5,
    "PJM": 5.0, "NYISO": 3.5, "ISO-NE": 3.0,
}


def feasibility_flag(inputs: dict) -> dict:
    """Return {'flag', 'reason', 'queue_years', 'horizon_years'}."""
    rto = inputs.get("rto", "PJM")
    speed = inputs.get("speed_to_power", "2-5 years")
    horizon = A.SPEED_TO_POWER_YEARS.get(speed, 5)
    queue = TYPICAL_QUEUE_YEARS.get(rto, 4.0)
    label = speed.replace("-", " to ")
    if queue <= horizon:
        return {"flag": "Feasible", "queue_years": queue, "horizon_years": horizon,
                "reason": f"{rto} typical interconnection wait of about {queue:g} years fits within {label}."}
    return {"flag": "Not Feasible", "queue_years": queue, "horizon_years": horizon,
            "reason": (f"{rto} typical interconnection wait of about {queue:g} years exceeds {label}. "
                       "Consider ERCOT, on-site (behind-the-meter) supply or a longer timeline.")}
