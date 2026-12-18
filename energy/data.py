"""Dataset loader. Pyodide mounts data at /data; tests point it at the repo's data/ folder.

Every data/*.json file carries a "_meta" block (source, vintage, geography, units,
status). load() returns the data without it; meta() returns the block.
"""

import json

DATA_DIR = "/data"

DATASETS = [
    "nrel_atb_2024", "eia_capacity_factors", "egrid_2022", "scope1_factors",
    "iea_nze_benchmark", "ira_incentives", "capex_components", "hourly_profiles",
    "rto_hourly_sample", "grid_prices",
]

_cache = {}


def set_data_dir(path: str) -> None:
    """Point the loader at a different folder (used by pytest)."""
    global DATA_DIR
    DATA_DIR = path
    _cache.clear()


def _read(name: str) -> dict:
    if name not in _cache:
        with open(f"{DATA_DIR}/{name}.json", "r") as f:
            _cache[name] = json.load(f)
    return _cache[name]


def load(name: str) -> dict:
    """Dataset contents without keys that start with an underscore."""
    return {k: v for k, v in _read(name).items() if not k.startswith("_")}


def meta(name: str) -> dict:
    return _read(name).get("_meta", {})


def load_all() -> dict:
    return {name: load(name) for name in DATASETS}
