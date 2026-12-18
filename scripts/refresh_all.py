"""Run every refresh script in order and report what changed.

    pip install -r requirements-dev.txt
    python scripts/refresh_all.py            # all sources
    python scripts/refresh_all.py egrid atb  # only some

Each script overwrites one file in data/ and stamps its _meta block. Review the
diff (git diff data/) and run pytest before committing refreshed data.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = {
    "atb": "fetch_nrel_atb.py",
    "eia": "fetch_eia_860_923.py",
    "egrid": "fetch_egrid.py",
    "rto": "fetch_rto_gridstatus.py",
}


def main(names) -> int:
    failed = []
    for key in names or SCRIPTS:
        print(f"\n== {key}: {SCRIPTS[key]}")
        if subprocess.run([sys.executable, str(HERE / SCRIPTS[key])], cwd=HERE).returncode:
            failed.append(key)
    print("\nDone." if not failed else f"\nFailed: {', '.join(failed)}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
