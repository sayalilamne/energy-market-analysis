# Data refresh

Each file in `data/` is a small JSON with a `_meta` block (title, source, url,
vintage, geography, units, status, notes, refreshed). The dashboard reads the
files as they are committed; nothing is fetched in the browser.

| File | Script | Source | How often |
|---|---|---|---|
| `nrel_atb_2024.json` | `fetch_nrel_atb.py` | NREL Annual Technology Baseline | Yearly (summer release) |
| `eia_capacity_factors.json` | `fetch_eia_860_923.py --year 2023` | EIA-860 and EIA-923 | Yearly (final data each autumn) |
| `egrid_2022.json` | `fetch_egrid.py` | EPA eGRID | When a new eGRID year is released |
| `rto_hourly_sample.json` | `fetch_rto_gridstatus.py` | RTO fuel-mix feeds via gridstatus | Any time |
| `scope1_factors.json`, `iea_nze_benchmark.json`, `ira_incentives.json`, `capex_components.json`, `hourly_profiles.json`, `grid_prices.json` | edited by hand | see each file's `_meta` | When the source or the law changes |

> **Status (December 2026).** These scripts were rewritten to keep each file's `_meta` block and have not yet been run against the live NREL, EIA, EPA and RTO sources. The committed data files are curated seed values. Expect to adjust sheet, column or technology names on the first run; each script fails loudly rather than writing a partial file.

## Steps

1. `pip install -r requirements-dev.txt`
2. `python scripts/refresh_all.py` (or name some: `python scripts/refresh_all.py egrid atb`)
3. Review `git diff data/`. A script refuses to write a file that is missing an RTO.
4. `pytest` — the energy-balance and scoring tests catch broken or out-of-range data.
5. Commit the data change on its own, with the source vintage in the message.

Scripts write through `_common.write_dataset()`, which keeps each file's
`_meta` block, updates `refreshed`, and mirrors the summary into `data/_meta.json`.
