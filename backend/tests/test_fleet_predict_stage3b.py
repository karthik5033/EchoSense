"""Stage 3b Tests: Saved Fleet Boosting Model & src/topoae/fleet/predict.py."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.model_selection import StratifiedGroupKFold

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.fleet.fleet_models import CATEGORICAL_FEATURE_COLS, NUMERIC_FEATURE_COLS
from app.fleet.nbi_loader import load_nbi_panel
from src.topoae.fleet.predict import LEAKAGE_COLUMNS, predict

MODEL_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1.joblib"
META_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1_meta.json"


def _sample_feature_row() -> dict:
    with open(META_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)
    return dict(meta["imputation_values"])


def test_predict_reproduces_saved_model_on_heldout_sample():
    loaded = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")
    panel = loaded["panel_df"]

    with open(META_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)
    seed = int(meta["seed"])

    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    _, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))

    sample_idx = te_idx[:100]
    sample_df = panel.iloc[sample_idx].copy()

    probs_df = predict(sample_df)
    assert list(probs_df.columns) == ["Good", "Fair", "Poor"]
    assert probs_df.shape == (100, 3)
    assert np.allclose(probs_df.sum(axis=1).to_numpy(), 1.0, atol=1e-6)

    saved_model = joblib.load(MODEL_PATH)
    all_feat_cols = NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS
    X_direct = sample_df[all_feat_cols].copy()
    for c in CATEGORICAL_FEATURE_COLS:
        X_direct[c] = X_direct[c].where(X_direct[c].notna(), "MISSING").astype(str)
    direct_probs = saved_model.predict_proba(X_direct)

    assert np.allclose(probs_df.to_numpy(), direct_probs, atol=1e-12)


def test_predict_raises_on_missing_required_columns():
    row = _sample_feature_row()
    df_missing = pd.DataFrame([row]).drop(columns=["bridge_age", "ADT_029"])

    with pytest.raises(ValueError, match="Missing required harmonised feature column"):
        predict(df_missing)


def test_predict_ignores_leakage_columns():
    row = _sample_feature_row()
    df_clean = pd.DataFrame([row])

    df_leak_good = df_clean.copy()
    for col in LEAKAGE_COLUMNS:
        df_leak_good[col] = 9 if col != "BRIDGE_CONDITION" else "G"
    df_leak_good["condition_state"] = "Good"
    df_leak_good["condition_label"] = 0

    df_leak_poor = df_clean.copy()
    for col in LEAKAGE_COLUMNS:
        df_leak_poor[col] = 1 if col != "BRIDGE_CONDITION" else "P"
    df_leak_poor["condition_state"] = "Poor"
    df_leak_poor["condition_label"] = 2

    probs_clean = predict(df_clean)
    probs_good = predict(df_leak_good)
    probs_poor = predict(df_leak_poor)

    assert np.allclose(probs_clean.to_numpy(), probs_good.to_numpy(), atol=1e-12)
    assert np.allclose(probs_clean.to_numpy(), probs_poor.to_numpy(), atol=1e-12)
