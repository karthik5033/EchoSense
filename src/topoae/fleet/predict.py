"""Inference helper for the saved Stage 3 PA NBI fleet boosting model."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import joblib
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_MODEL_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1.joblib"
DEFAULT_META_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1_meta.json"

LEAKAGE_COLUMNS = frozenset({
    "DECK_COND_058",
    "SUPERSTRUCTURE_COND_059",
    "SUBSTRUCTURE_COND_060",
    "CULVERT_COND_062",
    "BRIDGE_CONDITION",
    "LOWEST_RATING",
    "SUFFICIENCY_RATING",
    "lowest_rating",
    "condition_label",
    "condition_state",
})


def _load_artifacts(
    model_path: Optional[str | Path] = None,
    meta_path: Optional[str | Path] = None,
) -> Tuple[Any, Dict[str, Any]]:
    m_path = Path(model_path) if model_path is not None else DEFAULT_MODEL_PATH
    j_path = Path(meta_path) if meta_path is not None else DEFAULT_META_PATH

    if not m_path.exists():
        raise FileNotFoundError(f"Saved fleet model not found: {m_path}")
    if not j_path.exists():
        raise FileNotFoundError(f"Saved fleet model metadata not found: {j_path}")

    model = joblib.load(m_path)
    with open(j_path, "r", encoding="utf-8") as f:
        meta = json.load(f)
    return model, meta


def predict(
    df: pd.DataFrame,
    model_path: Optional[str | Path] = None,
    meta_path: Optional[str | Path] = None,
) -> pd.DataFrame:
    """
    Predict bridge condition class probabilities (Good, Fair, Poor) from a DataFrame
    with harmonised NBI columns.

    Explicitly excludes any target/rating leakage columns, validates that all required
    model features are present, applies the saved training-split imputation, and returns
    a DataFrame of class probabilities indexed like `df`.
    """
    if not isinstance(df, pd.DataFrame):
        raise TypeError(f"Expected a pandas DataFrame, got {type(df).__name__}")

    model, meta = _load_artifacts(model_path=model_path, meta_path=meta_path)

    leakage_cols = set(LEAKAGE_COLUMNS) | set(meta.get("excluded_leakage_columns", []))
    drop_cols = [c for c in df.columns if c in leakage_cols]
    clean_df = df.drop(columns=drop_cols) if drop_cols else df

    required_features = list(meta["feature_names"])
    missing_cols = [c for c in required_features if c not in clean_df.columns]
    if missing_cols:
        raise ValueError(
            f"Missing required harmonised feature column(s): {missing_cols}"
        )

    X = clean_df[required_features].copy()
    imputation_values = meta["imputation_values"]
    numeric_cols = set(meta.get("numeric_features", []))
    categorical_cols = set(meta.get("categorical_features", []))
    cat_na_fill = str(meta.get("categorical_na_fill", "MISSING"))

    for col in required_features:
        if col in numeric_cols:
            s = pd.to_numeric(X[col], errors="coerce")
            X[col] = s.fillna(float(imputation_values[col]))
        elif col in categorical_cols:
            X[col] = X[col].where(X[col].notna(), cat_na_fill).astype(str)

    probs = model.predict_proba(X)
    label_mapping = meta["label_mapping"]
    ordered_labels = [
        lbl for lbl, _ in sorted(label_mapping.items(), key=lambda kv: kv[1])
    ]
    return pd.DataFrame(probs, columns=ordered_labels, index=df.index)
