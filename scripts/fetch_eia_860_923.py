"""Rebuild capacity factors by technology and RTO from EIA-860 and EIA-923.

    python scripts/fetch_eia_860_923.py [--year 2023]

1. EIA-860 (generators): operating nameplate MW by plant and energy source.
2. EIA-923 (generation): annual net MWh by plant and fuel.
3. Join on plant and technology, map each plant's state to an RTO.
4. Capacity factor = Σ net MWh ÷ (Σ MW × 8,760), by technology and RTO.

State-to-RTO mapping is approximate: states split between RTOs (for example
Illinois, Kentucky, Missouri) are assigned to the one serving most load.
The sheet and column names below match the 2023 files; EIA renames them
occasionally, so check them when changing the year.
"""

from __future__ import annotations

import argparse
import io
import zipfile

import pandas as pd
import requests

from _common import write_dataset, check_rtos

STATE_TO_RTO = {
    "TX": "ERCOT", "CA": "CAISO", "NY": "NYISO",
    "ME": "ISO-NE", "NH": "ISO-NE", "VT": "ISO-NE", "MA": "ISO-NE", "RI": "ISO-NE", "CT": "ISO-NE",
    "PA": "PJM", "NJ": "PJM", "DE": "PJM", "MD": "PJM", "VA": "PJM", "WV": "PJM",
    "OH": "PJM", "KY": "PJM", "DC": "PJM",
    "IL": "MISO", "IN": "MISO", "MI": "MISO", "WI": "MISO", "MN": "MISO",
    "IA": "MISO", "MO": "MISO", "AR": "MISO", "LA": "MISO", "MS": "MISO",
    "KS": "SPP", "OK": "SPP", "NE": "SPP", "ND": "SPP", "SD": "SPP",
}
# EIA energy-source codes -> technology
SOURCE_TO_TECH = {"SUN": "solar", "WND": "wind", "GEO": "geothermal", "NUC": "nuclear",
                  "WAT": "hydro", "NG": "natural_gas", "BIT": "coal", "SUB": "coal", "LIG": "coal"}


def _zip(url: str) -> zipfile.ZipFile:
    print(f"Downloading {url} ...")
    r = requests.get(url, timeout=300)
    r.raise_for_status()
    return zipfile.ZipFile(io.BytesIO(r.content))


def _clean(cols):
    return [" ".join(str(c).split()) for c in cols]


def main(year: int) -> None:
    z860 = _zip(f"https://www.eia.gov/electricity/data/eia860/xls/eia860{year}.zip")
    gen_file = next(n for n in z860.namelist() if n.startswith("3_1_Generator"))
    gens = pd.read_excel(z860.open(gen_file), sheet_name="Operable", skiprows=1)
    gens.columns = _clean(gens.columns)
    gens["tech"] = gens["Energy Source 1"].map(SOURCE_TO_TECH)
    gens["rto"] = gens["State"].map(STATE_TO_RTO)
    cap = (gens.dropna(subset=["tech", "rto"])
               .groupby(["Plant Code", "tech", "rto"])["Nameplate Capacity (MW)"].sum().reset_index())

    z923 = _zip(f"https://www.eia.gov/electricity/data/eia923/xls/f923_{year}.zip")
    f923 = next(n for n in z923.namelist() if "Schedules_2_3_4_5" in n)
    gen = pd.read_excel(z923.open(f923), sheet_name="Page 1 Generation and Fuel Data", skiprows=5)
    gen.columns = _clean(gen.columns)
    net_col = next(c for c in gen.columns if c.startswith("Net Generation") and "Megawatthours" in c)
    gen["tech"] = gen["Reported Fuel Type Code"].map(SOURCE_TO_TECH)
    mwh = (gen.dropna(subset=["tech"]).groupby(["Plant Id", "tech"])[net_col].sum()
              .reset_index().rename(columns={"Plant Id": "Plant Code", net_col: "mwh"}))

    joined = cap.merge(mwh, on=["Plant Code", "tech"], how="inner")
    joined = joined[joined["mwh"] > 0]
    agg = joined.groupby(["tech", "rto"]).agg(mw=("Nameplate Capacity (MW)", "sum"), mwh=("mwh", "sum"))
    agg["cf"] = (agg["mwh"] / (agg["mw"] * 8760)).clip(upper=1).round(3)

    body = {}
    for (tech, rto), row in agg.iterrows():
        body.setdefault(tech, {})[rto] = float(row["cf"])
    for tech, by_rto in body.items():
        # Fill RTOs with no plants of a type with the national value.
        national = float((agg.loc[tech, "mwh"].sum() / (agg.loc[tech, "mw"].sum() * 8760)).round(3))
        for rto in ("CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"):
            by_rto.setdefault(rto, national)
        check_rtos(by_rto, f"eia_capacity_factors/{tech}")
    write_dataset("eia_capacity_factors", body, vintage=str(year), status="fetched",
                  source=f"EIA Form 860 and Form 923, {year}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, default=2023)
    main(ap.parse_args().year)
