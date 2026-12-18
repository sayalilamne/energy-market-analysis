"""The browser loader must mount every engine file and dataset, or Pyodide fails to import."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNNER = (ROOT / "js" / "pyodide-runner.js").read_text()


def _list(name):
    block = re.search(rf"const {name} = \[(.*?)\];", RUNNER, re.S).group(1)
    return set(re.findall(r'"([^"]+)"', block))


def test_every_engine_file_is_loaded():
    on_disk = {p.relative_to(ROOT / "energy").as_posix() for p in (ROOT / "energy").rglob("*.py")}
    assert _list("PY_FILES") == on_disk


def test_every_dataset_is_loaded():
    on_disk = {p.name for p in (ROOT / "data").glob("*.json")}
    assert _list("DATA_FILES") == on_disk
