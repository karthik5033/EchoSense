"""Stage 3 Tests: Real PA NBI Loader, Anti-Leakage, Transitions, and Fleet Models."""

import numpy as np
import pandas as pd
import pytest

from app.fleet.fleet_models import CATEGORICAL_FEATURE_COLS, NUMERIC_FEATURE_COLS
from app.fleet.nbi_loader import (
    FORBIDDEN_LEAKAGE_COLS,
    _parse_dms_coord,
    build_deterioration_transitions,
    load_nbi_panel,
)


def test_no_target_leakage_in_feature_lists():
    all_cols = set(NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS)
    assert all_cols.isdisjoint(FORBIDDEN_LEAKAGE_COLS)


def test_dms_coordinate_parsing():
    lats = _parse_dms_coord(pd.Series(["40123000", "00000000", ""]), is_lon=False)
    lons = _parse_dms_coord(pd.Series(["076300000", ""]), is_lon=True)
    assert lats.iloc[0] == pytest.approx(40.208333, abs=1e-4)
    assert pd.isna(lats.iloc[1])
    assert lons.iloc[0] == pytest.approx(-76.5, abs=1e-4)


def test_deterioration_transition_intervention_flagging():
    df = pd.DataFrame({
        "bridge_id": ["B1", "B1", "B1", "B2", "B2"],
        "YEAR": [2020, 2021, 2022, 2020, 2021],
        "lowest_rating": [7.0, 6.0, 8.0, 6.0, 6.0],
        "condition_state": ["Good", "Fair", "Good", "Fair", "Fair"],
        "condition_label": [0, 1, 0, 1, 1],
        "YEAR_RECONSTRUCTED_106": [0, 0, 2022, 0, 2021],
        "YEAR_BUILT_027": [1980, 1980, 1980, 1990, 1990],
    })
    res = build_deterioration_transitions(df)
    assert res["total_consecutive_transitions"] == 3
    # B1 2020->2021: natural drop (7->6); B1 2021->2022: improved + rehab; B2 2020->2021: rehab changed
    assert res["natural_deterioration_rows"] == 1
    assert res["intervention_rows_total"] == 2
    assert res["rating_improved_rows"] == 1
    assert res["reconstructed_changed_rows"] == 2


def test_real_pa_nbi_panel_loads_consistent_years():
    loaded = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")
    assert loaded["is_synthetic"] is False
    assert loaded["data_source"] == "REAL_PA_NBI_DATA"
    panel = loaded["panel_df"]
    assert int(panel["YEAR"].min()) == 2011
    assert int(panel["YEAR"].max()) == 2025
    assert loaded["label_crosscheck_2019_2025"]["agreement_rate"] > 0.99
