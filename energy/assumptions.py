"""Model assumptions: every number that is a modelling choice rather than a dataset.

Datasets (costs, capacity factors, grid intensity, prices) live in data/*.json with
source, vintage, geography and units. This module holds the judgement calls that
turn those datasets into a decision: how the load is modelled, which technologies
are eligible where, how criteria are weighted and how firming and backup are sized.
Each value carries a short note; values marked ILLUSTRATIVE are reasonable
screening defaults, not sourced figures, and should be replaced for a real project.
"""

# ---------------------------------------------------------------- units and time
HOURS_PER_YEAR = 8760
DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
LB_PER_METRIC_TON = 2204.62
KW_PER_MW = 1000

# Real discount rate for annualizing capital (NREL ATB uses project-specific WACC;
# 7% is a common screening value).
DISCOUNT_RATE = 0.07

# ---------------------------------------------------------------- load
# The data center draws a flat load equal to IT capacity x PUE in every hour
# (100% IT utilization). This is the conservative case for sizing supply;
# real average utilization is lower, so annual energy and cost are upper bounds.
# 175 MW IT x PUE 1.4 = 245 MW facility load: the same 250 MW campus the PPA Risk Engine
# (sayalilamne/ppa-risk-engine) contracts power for, in CAISO.
DEFAULT_IT_MW = 175
IT_UTILIZATION = 1.0

# ---------------------------------------------------------------- technology groups
GENERATION_TECHS = ["solar", "wind", "hydro", "geothermal", "nuclear", "natural_gas"]
CARBON_FREE = {"solar", "wind", "hydro", "geothermal", "nuclear"}
VARIABLE_RENEWABLE = {"solar", "wind"}          # follow hourly weather profiles
FIRM_CLEAN = {"hydro", "geothermal", "nuclear"} # modelled flat at their capacity factor
DISPATCHABLE = {"natural_gas"}                  # follows the load gap hour by hour
# Batteries store energy and diesel gensets are emergency backup: neither is part
# of the annual energy mix. They are sized as capacity (see below).

# Resources that can be built on or next to a data-center campus (behind the meter).
# Everything else reaches the site through a power purchase agreement.
ON_SITE_CAPABLE = {"solar", "natural_gas"}

# ---------------------------------------------------------------- hard-constraint inputs
# Years to contract or build and energize, for a typical new or newly contracted
# resource. ILLUSTRATIVE, informed by LBNL Queued Up and recent PPA announcements
# (nuclear assumes contracting an existing plant or a restart, not a new build).
LEAD_TIME_YEARS = {
    "solar": 1.5, "wind": 2.5, "natural_gas": 2.0,
    "hydro": 4.0, "geothermal": 4.0, "nuclear": 6.0,
}
SPEED_TO_POWER_YEARS = {"<2 years": 2, "2-5 years": 5, "5+ years": 10}

# Where a resource can realistically be developed or contracted.
# Conventional geothermal is a western resource (CAISO); new hydro is not available
# at scale in ERCOT or SPP. Coal is never eligible (no new coal is being built).
RESOURCE_AVAILABLE = {
    "geothermal": {"CAISO"},
    "hydro": {"CAISO", "NYISO", "ISO-NE", "MISO", "PJM"},
}

# Which RTOs serve each geography choice. A mismatch is flagged, not blocked.
GEOGRAPHY_RTOS = {
    "Pacific Northwest": {"CAISO"},     # the Northwest has no RTO; CAISO's market is the nearest
    "Mid-Atlantic": {"PJM", "NYISO"},
    "Sun-belt SW": {"CAISO"},
    "Texas Plains": {"ERCOT", "SPP"},
}

# ---------------------------------------------------------------- decision criteria
CRITERIA = ["cost", "carbon", "firmness", "speed", "resource"]
CRITERIA_LABEL = {
    "cost": "Cost", "carbon": "Carbon", "firmness": "Firm capacity",
    "speed": "Speed to power", "resource": "Regional resource",
}
CRITERIA_HOW = {
    "cost": "Cheapest regional LCOE ÷ this technology's LCOE",
    "carbon": "1 for carbon-free; for gas, how much cleaner it is than the regional grid",
    "firmness": "Share of capacity counted on at peak (ELCC-style)",
    "speed": "1 − lead time ÷ 10 years",
    "resource": "Regional capacity factor ÷ best U.S. RTO for that technology",
}

# Firm capacity value: share of nameplate an RTO would count on at peak.
# ILLUSTRATIVE, informed by RTO effective load-carrying capability (ELCC) classes.
FIRMNESS = {
    "nuclear": 0.95, "geothermal": 0.90, "natural_gas": 0.80,
    "hydro": 0.60, "wind": 0.30, "solar": 0.15,
}

# Base weights by primary goal (each row sums to 1).
GOAL_WEIGHTS = {
    "Cost":        {"cost": 0.50, "carbon": 0.10, "firmness": 0.20, "speed": 0.10, "resource": 0.10},
    "Carbon":      {"cost": 0.15, "carbon": 0.50, "firmness": 0.15, "speed": 0.10, "resource": 0.10},
    "Reliability": {"cost": 0.15, "carbon": 0.10, "firmness": 0.50, "speed": 0.10, "resource": 0.15},
    "Balanced":    {"cost": 0.25, "carbon": 0.25, "firmness": 0.25, "speed": 0.10, "resource": 0.15},
}

# Soft preferences: (input key, value, criterion, weight added). Weights are
# renormalized to sum to 1 after all adjustments.
WEIGHT_ADJUSTMENTS = [
    ("cost_priority", "Minimize Cost", "cost", 0.10),
    ("cost_priority", "Performance First", "firmness", 0.10),
    ("reliability", "High (99.99%)", "firmness", 0.05),
    ("reliability", "Five Nines (99.999%)", "firmness", 0.10),
    ("speed_to_power", "<2 years", "speed", 0.10),
    ("carbon_goal", "Annual Net-Zero", "carbon", 0.10),
    ("carbon_goal", "24/7 Carbon-free", "firmness", 0.10),
]

# Soft preference multipliers on a technology's score from the grid relationship.
GRID_RELATIONSHIP_MULTIPLIER = {
    "Grid-tied, RE + storage": {"solar": 1.3, "wind": 1.3, "hydro": 1.3},
    "Grid-tied, mixed fleet": {},
    "Grid-tied, gas bridge": {"natural_gas": 1.3},
}

# Score -> share: share_i is proportional to score_i ** SHARPNESS, so better-scoring
# technologies get clearly more of the mix. Shares under MIN_SHARE are dropped.
SHARPNESS = 3.0
MIN_SHARE = 0.05

# ---------------------------------------------------------------- firming and backup sizing
# Battery power as a share of facility load, by carbon goal (4-hour batteries).
# Plus an extra share when the grid relationship favors renewables + storage.
BESS_POWER_SHARE = {"No mandate": 0.10, "Annual Net-Zero": 0.25, "24/7 Carbon-free": 0.50}
BESS_EXTRA_RE_STORAGE = 0.15
BESS_DURATION_H = 4
BESS_ROUND_TRIP = 0.85

# Emergency backup generation (diesel gensets) as a multiple of facility load.
# Standard ~ N+1, High ~ N+2, Five nines ~ 2N redundancy.
BACKUP_REDUNDANCY = {
    "Standard (99.9%)": 1.15, "High (99.99%)": 1.30, "Five Nines (99.999%)": 2.00,
}
BACKUP_TEST_HOURS = 24        # full-load-equivalent hours a year of testing (EPA caps emergency engines at 100 h)
BACKUP_CAPEX_PER_KW = 900     # ILLUSTRATIVE installed diesel genset cost; not covered by NREL ATB
BACKUP_FIXED_OM = 20          # $/kW-yr, ILLUSTRATIVE
BACKUP_LIFETIME = 20
DIESEL_LB_PER_MWH = 1630

# Partial island: batteries carry the full facility load for the first hours, and
# the microgrid (controls, switchgear, fuel storage) adds a premium on the on-site
# resilience assets (batteries + backup). ILLUSTRATIVE premiums.
ISLAND_BESS_POWER_SHARE = 1.0
ISLAND_PREMIUM = {"n/a": 0.0, "4 hr": 0.10, "24 hr": 0.22, "72 hr+": 0.40}

# ---------------------------------------------------------------- matching and markets
# Target hourly match for a 24/7 carbon-free goal (share of load met by clean
# energy in the same hour). Industry programs commonly aim for 90%+.
HOURLY_CFE_TARGET = 0.90

# Surplus clean energy exported to the grid earns this share of the average
# wholesale price (surplus arrives when prices are low).
EXPORT_VALUE_FACTOR = 0.5

# Grid intensity is assumed to fall this much a year in the carbon trajectory.
GRID_DECARBONIZATION_PER_YEAR = 0.03

# Production tax credits are paid for 10 years; levelize them over the asset life.
PTC_YEARS = 10
