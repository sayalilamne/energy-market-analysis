"""Shared helpers for the refresh scripts.

Every dataset in data/ starts with a "_meta" block (title, source, url, vintage,
geography, units, status, notes, refreshed). write_dataset() keeps that block,
merges any updates, stamps today's date, and mirrors the summary into
data/_meta.json, which the dashboard's Methodology page reads.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
RTOS = ["CAISO", "ERCOT", "SPP", "MISO", "PJM", "NYISO", "ISO-NE"]


def write_dataset(name: str, body: dict, **meta_updates) -> Path:
    path = DATA / f"{name}.json"
    old = json.loads(path.read_text()) if path.exists() else {}
    meta = dict(old.get("_meta", {}))
    meta.update(meta_updates)
    meta["refreshed"] = date.today().isoformat()
    path.write_text(json.dumps({"_meta": meta, **body}, indent=2, ensure_ascii=False) + "\n")

    index_path = DATA / "_meta.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {}
    index[name] = {k: meta.get(k) for k in ("title", "source", "vintage", "geography", "status", "refreshed")}
    index_path.write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {path.relative_to(DATA.parent)}")
    return path


def check_rtos(body: dict, name: str) -> None:
    """Fail loudly if a by-RTO dataset is missing any RTO the dashboard offers."""
    missing = [r for r in RTOS if r not in body]
    if missing:
        raise SystemExit(f"{name}: missing RTOs {missing}; not writing a partial file.")
