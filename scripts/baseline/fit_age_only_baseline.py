"""Fit and verify the Stage 3 Age-Only LogisticRegression baseline on REAL PA NBI (2011-2025).

Reuses the exact Stage 3 data loader, grouped split (seed=42), preprocessing,
and LogisticRegression specification, verifies reproduction of Stage 3 metrics
(accuracy=0.5778, f1_macro=0.5681), and writes `src/topoae/fleet/age_baseline_params.json`.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import sklearn
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.fleet.fleet_models import _eval_predictions
from app.fleet.nbi_loader import CONDITION_LABELS, load_nbi_panel

EXPECTED_ACCURACY = 0.5778
EXPECTED_F1_MACRO = 0.5681
OUT_PATH = REPO_ROOT / "src" / "topoae" / "fleet" / "age_baseline_params.json"


def compute_canonical_sha256(payload: dict) -> str:
    """Compute SHA256 over canonical JSON representation excluding sha256 metadata keys."""
    clean = {k: v for k, v in payload.items() if k not in {"sha256", "sha256_scope"}}
    canonical = json.dumps(clean, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def main() -> int:
    cfg = load_bridge_config()
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)

    nbi_dir = cfg.get("fleet", {}).get("nbi_data_dir", "storage/datasets/nbi")
    loaded = load_nbi_panel(nbi_dir=nbi_dir, state_prefix="PA")
    panel = loaded["panel_df"]

    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    tr_idx, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))
    assert set(groups[tr_idx]).isdisjoint(set(groups[te_idx]))

    X_age_tr_df = panel[["bridge_age"]].iloc[tr_idx]
    X_age_te_df = panel[["bridge_age"]].iloc[te_idx]
    y_tr, y_te = y[tr_idx], y[te_idx]

    age_prep = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    X_age_tr = age_prep.fit_transform(X_age_tr_df)
    X_age_te = age_prep.transform(X_age_te_df)

    age_clf = LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed)
    age_clf.fit(X_age_tr, y_tr)
    y_pred = age_clf.predict(X_age_te)

    metrics = _eval_predictions(y_te, y_pred, "Age_Only_Baseline")
    print("Reproduced Age-Only Baseline metrics:", json.dumps(metrics, indent=2))

    if metrics["accuracy"] != EXPECTED_ACCURACY or metrics["f1_macro"] != EXPECTED_F1_MACRO:
        print(
            f"MISMATCH: expected accuracy={EXPECTED_ACCURACY}, f1_macro={EXPECTED_F1_MACRO}; "
            f"got accuracy={metrics['accuracy']}, f1_macro={metrics['f1_macro']}",
            file=sys.stderr,
        )
        return 2

    imputer: SimpleImputer = age_prep.named_steps["imputer"]
    scaler: StandardScaler = age_prep.named_steps["scaler"]

    payload = {
        "model_name": "age_only_baseline_v1",
        "estimator": "LogisticRegression",
        "hyperparameters": {
            "max_iter": 500,
            "class_weight": "balanced",
            "random_state": seed,
        },
        "data_label": "REAL_PA_NBI",
        "years_used": [int(panel["YEAR"].min()), int(panel["YEAR"].max())],
        "seed": seed,
        "sklearn_version": sklearn.__version__,
        "feature": "bridge_age",
        "age_formula": "YEAR - YEAR_BUILT_027",
        "imputer_strategy": "median",
        "imputer_statistic": float(imputer.statistics_[0]),
        "scaler_mean": float(scaler.mean_[0]),
        "scaler_scale": float(scaler.scale_[0]),
        "coef_": [[float(v) for v in row] for row in age_clf.coef_.tolist()],
        "intercept_": [float(v) for v in age_clf.intercept_.tolist()],
        "classes_": [int(c) for c in age_clf.classes_.tolist()],
        "class_names": list(CONDITION_LABELS),
        "training_row_count": int(len(tr_idx)),
        "training_bridge_count": int(len(np.unique(groups[tr_idx]))),
        "test_row_count": int(len(te_idx)),
        "test_bridge_count": int(len(np.unique(groups[te_idx]))),
        "metrics": {
            "accuracy": metrics["accuracy"],
            "f1_macro": metrics["f1_macro"],
            "precision_macro": metrics["precision_macro"],
            "recall_macro": metrics["recall_macro"],
        },
    }
    payload["sha256_scope"] = "canonical_json_excluding_sha256_fields"
    payload["sha256"] = compute_canonical_sha256(payload)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)

    print(f"Saved age-only baseline params -> {OUT_PATH} (sha256={payload['sha256']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
