"""Stage 4 Tests: Simply-Supported HS20 Capacity, Sensitivity, and Markov Deterioration."""

import numpy as np
import pytest

from app.capacity.deterioration import _estimate_absorbing_markov_matrix, _simulate_markov_trajectory
from app.capacity.load_rating import compute_single_span_hs20_moment, evaluate_bridge_capacity_with_sensitivity
from app.core.bridge_config import load_bridge_config


def test_hs20_simply_supported_moment_and_sensitivity():
    cfg = load_bridge_config()
    m_truck, m_hl93 = compute_single_span_hs20_moment(26.2)
    # Analytical check: 320.2 kN truck on 26.2m span has max moment ~ 1400-1700 kN*m
    assert 1300.0 < m_truck < 1800.0
    assert m_hl93 > m_truck

    cap = evaluate_bridge_capacity_with_sensitivity(cfg["target_bridge"], condition_capacity_factor=0.85)
    assert "SIMPLIFIED_SINGLE_SPAN_MODEL" in cap["disclaimer"]
    sr = cap["sensitivity_ranges_ASSUMED_uncalibrated"]
    assert sr["rf_inventory"]["min"] < sr["rf_inventory"]["median"] < sr["rf_inventory"]["max"]
    assert sr["rf_operating"]["min"] < sr["rf_operating"]["median"] < sr["rf_operating"]["max"]
    assert cap["CALIBRATED_SECTION_SCENARIO"]["ratings"]["rf_inventory"] == pytest.approx(
        cap["nbi_sanity_check_REAL_PA_NBI"]["nbi_implied_rf_inventory_vs_hs20"], abs=0.01
    )
    assert cap["nbi_sanity_check_REAL_PA_NBI"]["nbi_implied_rf_operating_vs_hs20"] > 2.0


def test_markov_absorbing_and_monotonic_poor_curve():
    import pandas as pd

    df = pd.DataFrame({
        "condition_label": [0, 0, 0, 1, 1, 1, 2],
        "next_state_id": [0, 0, 1, 1, 1, 2, 2],
    })
    P = _estimate_absorbing_markov_matrix(df)
    assert np.allclose(P.sum(axis=1), 1.0)
    assert P[2, 2] == 1.0
    traj = _simulate_markov_trajectory(P, initial_state_idx=1, horizon_years=20, annual_growth_rate=0.0)
    # P(Poor) must increase monotonically
    assert np.all(np.diff(traj[:, 2]) >= -1e-9)
