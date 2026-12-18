"""Refresh technology costs from the NREL Annual Technology Baseline (ATB).

    python scripts/fetch_nrel_atb.py

Keeps the Moderate scenario, Market financials, 2024 cost year, and the
representative class of each technology, then writes data/nrel_atb_2024.json.
Rows the ATB does not cover (diesel backup gensets) are carried over unchanged.
"""

from __future__ import annotations

import json

import pandas as pd

from _common import DATA, write_dataset

ATB_URL = "https://oedi-data-lake.s3.amazonaws.com/ATB/electricity/csv/2024/ATBe.csv"
YEAR = 2024

# ATB technology -> (tech key, representative techdetail, lifetime years)
TECH_MAP = {
    "UtilityPV":           ("solar", "Class1", 30),
    "LandbasedWind":       ("wind", "Class4", 30),
    "Geothermal":          ("geothermal", "HydroFlash", 30),
    "NaturalGas_FE":       ("natural_gas", "CCAvgCF", 30),
    "Coal_FE":             ("coal", "newAvgCF", 40),
    "Nuclear":             ("nuclear", "Large", 60),
    "Hydropower":          ("hydro", "NPD1", 60),
    "Utility-Scale Battery Storage": ("bess", "4Hr Battery Storage", 15),
}
PARAMS = {"CAPEX": "capex_per_kw", "Fixed O&M": "fixed_om",
          "Variable O&M": "variable_om", "Fuel": "fuel_cost"}


def main() -> None:
    print(f"Downloading {ATB_URL} (large file) ...")
    df = pd.read_csv(ATB_URL, low_memory=False)
    df = df[(df["core_metric_case"] == "Market") & (df["scenario"] == "Moderate")
            & (df["core_metric_variable"] == YEAR) & (df["crpyears"].astype(str) == "30")]

    old = json.loads((DATA / "nrel_atb_2024.json").read_text())
    result = {k: v for k, v in old.items() if not k.startswith("_")}
    for atb_name, (key, detail, life) in TECH_MAP.items():
        rows = df[(df["technology"] == atb_name) & (df["techdetail"] == detail)]
        if rows.empty:
            print(f"  {atb_name}/{detail}: not found, keeping previous values")
            continue
        entry = {"lifetime": life}
        for param, field in PARAMS.items():
            vals = rows[rows["core_metric_parameter"] == param]["value"]
            entry[field] = round(float(vals.mean()), 2) if not vals.empty else 0.0
        result[key] = entry
        print(f"  {key}: {entry}")

    write_dataset("nrel_atb_2024", result, vintage=str(YEAR), status="fetched",
                  source=f"NREL ATB {YEAR}, Moderate scenario, Market financials")


if __name__ == "__main__":
    main()
