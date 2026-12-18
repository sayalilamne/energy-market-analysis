"""Put the repo root on sys.path and point the data loader at data/."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from energy import data  # noqa: E402

data.set_data_dir(str(ROOT / "data"))


BASE = {
    "primary_goal": "Balanced",
    "reliability": "High (99.99%)",
    "carbon_goal": "Annual Net-Zero",
    "geography": "Mid-Atlantic",
    "primary_workload": "AI Training",
    "speed_to_power": "2-5 years",
    "cost_priority": "Balanced",
    "rto": "PJM",
    "size_mw": 100,
    "type": "Hyperscale",
    "ppa": "physical",
    "grid_relationship": "Grid-tied, mixed fleet",
    "resilience": "Non-island",
    "duration": "n/a",
    "pue": 1.3,
}


@pytest.fixture
def base():
    return dict(BASE)


@pytest.fixture(scope="session")
def datasets():
    return data.load_all()
