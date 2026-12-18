"""Fetch EPA eGRID 2022 emissions intensity by RTO.

eGRID publishes data at the subregion level (e.g. RFCE, SRTV). This script
maps subregions to RTOs using a hand-curated table, takes the generation-weighted
average CO2e rate within each RTO, and writes a slim JSON.

    python scripts/fetch_egrid.py
"""

from __future__ import annotations

import pandas as pd

from _common import write_dataset, check_rtos

EGRID_URL = "https://www.epa.gov/system/files/documents/2024-01/egrid2022_data.xlsx"

SUBREGION_TO_RTO = {
    "CAMX": "CAISO",
    "ERCT": "ERCOT",
    "SPSO": "SPP",  "SPNO": "SPP",
    "MROE": "MISO", "MROW": "MISO",
    "RFCE": "PJM",  "RFCW": "PJM",
    "NYUP": "NYISO","NYCW": "NYISO","NYLI": "NYISO",
    "NEWE": "ISO-NE",
}



def main() -> None:
    print(f"Downloading {EGRID_URL} ...")
    df = pd.read_excel(EGRID_URL, sheet_name="SRL22", header=1)
    # SRC2ERTA = total output CO2-equivalent rate (lb/MWh); SRNGENAN = annual net generation (MWh)
    df = df[["SUBRGN", "SRC2ERTA", "SRNGENAN"]].rename(
        columns={"SUBRGN": "subregion", "SRC2ERTA": "rate", "SRNGENAN": "mwh"})
    df["rto"] = df["subregion"].map(SUBREGION_TO_RTO)
    df = df.dropna(subset=["rto"])
    df["lb"] = df["rate"] * df["mwh"]
    g = df.groupby("rto")[["lb", "mwh"]].sum()
    body = (g["lb"] / g["mwh"]).round(1).to_dict()   # generation-weighted average
    check_rtos(body, "egrid_2022")
    write_dataset("egrid_2022", body, status="fetched")


if __name__ == "__main__":
    main()
