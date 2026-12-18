from energy.calc.lcoe import blended_lcoe, capital_recovery_factor, params_with, tech_lcoe

ATB = {
    "solar": {"capex_per_kw": 1200, "fixed_om": 18, "variable_om": 0, "fuel_cost": 0, "lifetime": 30},
    "natural_gas": {"capex_per_kw": 1100, "fixed_om": 15, "variable_om": 2.5, "fuel_cost": 28, "lifetime": 30},
}
P = params_with()


def test_crf_matches_textbook():
    # r = 7%, n = 30 -> CRF ≈ 0.0806
    assert round(capital_recovery_factor(0.07, 30), 4) == 0.0806


def test_solar_lcoe_by_hand():
    # (0.0806 × 1200 + 18) ÷ (8760 × 0.22 / 1000) = 59.5 $/MWh
    assert abs(tech_lcoe("solar", 0.22, ATB, P) - 59.5) < 0.2


def test_lower_capacity_factor_raises_lcoe():
    assert tech_lcoe("solar", 0.18, ATB, P) > tech_lcoe("solar", 0.28, ATB, P)


def test_blended_is_energy_weighted_average():
    cfs = {"solar": 0.22, "natural_gas": 0.55}
    blended = blended_lcoe({"solar": 0.5, "natural_gas": 0.5}, cfs, ATB, P)
    assert abs(blended - 0.5 * (tech_lcoe("solar", 0.22, ATB, P) + tech_lcoe("natural_gas", 0.55, ATB, P))) < 1e-9
