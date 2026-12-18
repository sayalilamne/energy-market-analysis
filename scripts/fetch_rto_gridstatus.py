"""Pull one representative week of hourly RTO generation via gridstatus.

gridstatus wraps each RTO's public data feed in a single Python API.
We keep the average carbon-free share of generation per RTO, shown in the
regional comparison. Increase DAYS (up to 365) for a full-year average.

    python scripts/fetch_rto_gridstatus.py
"""

from __future__ import annotations

from datetime import date, timedelta

import gridstatus
import pandas as pd

from _common import write_dataset

CFE_FUELS = {"solar", "wind", "hydro", "nuclear", "geothermal"}

RTOS = {
    "CAISO":  gridstatus.CAISO,
    "ERCOT":  gridstatus.Ercot,
    "SPP":    gridstatus.SPP,
    "MISO":   gridstatus.MISO,
    "PJM":    gridstatus.PJM,
    "NYISO":  gridstatus.NYISO,
    "ISO-NE": gridstatus.ISONE,
}

DAYS = 7


def cf_share_for(iso) -> float:
    """Return average carbon-free share across the last DAYS full days."""
    end = date.today() - timedelta(days=1)
    start = end - timedelta(days=DAYS)
    df = iso().get_fuel_mix(start=start, end=end)

    # gridstatus returns wide-format: cols = fuel names, rows = timestamps.
    df.columns = [c.lower() for c in df.columns]
    cfe_cols = [c for c in df.columns if c in CFE_FUELS]
    other_cols = [c for c in df.columns if c not in cfe_cols and c != "time"]

    cfe_total = df[cfe_cols].sum(axis=1)
    grand_total = df[cfe_cols + other_cols].sum(axis=1).replace(0, pd.NA)
    return float((cfe_total / grand_total).mean())


def main() -> None:
    failed = []
    body = {}
    for name, iso in RTOS.items():
        try:
            body[name] = {"avg_cf_share": round(cf_share_for(iso), 3)}
            print(f"{name}: {body[name]}")
        except Exception as exc:  # keep going; report which RTOs failed
            print(f"{name}: skipped ({exc})")
            failed.append(name)
    if failed:
        raise SystemExit(f"Fetch failed for {failed}; not writing a partial file.")
    end = date.today() - timedelta(days=1)
    write_dataset("rto_hourly_sample", body, status="fetched",
                  vintage=f"{(end - timedelta(days=DAYS)).isoformat()} to {end.isoformat()}")


if __name__ == "__main__":
    main()
