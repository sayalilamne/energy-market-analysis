"""Data center energy-mix engine (runs in the browser through Pyodide, and under pytest).

Layout
  assumptions.py   modelling choices: load model, eligibility, weights, sizing rules
  data.py          loads data/*.json (each file carries source, vintage, units)
  calc/            calculations: LCOE, sizing, hourly balance, emissions, costs
  decision/        decision logic: hard constraints, weighted scoring, feasibility,
                   recommendations
  optimizer.py     orchestration: run_analysis(inputs) -> results for the dashboard
"""
