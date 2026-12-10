"""Train the Stage 3 PA NBI fleet boosting model used by the Bridge Table Upload API.

Writes storage/models/fleet_boosting_v1.joblib and fleet_boosting_v1_meta.json,
the two files src/topoae/fleet/predict.py and src/topoae/api/app.py load.

Needs the FHWA NBI delimited files at storage/datasets/nbi/PA_<year>.txt, e.g.
https://www.fhwa.dot.gov/bridge/nbi/2025/delimited/PA25.txt saved as PA_2025.txt.

Run from the repo root:  python scripts/train_fleet_model.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.core.bridge_config import load_bridge_config, set_global_seeds  # noqa: E402
from app.fleet.fleet_models import (  # noqa: E402
    CATEGORICAL_FEATURE_COLS,
    NUMERIC_FEATURE_COLS,
    _build_preprocessor,
)
from app.fleet.nbi_loader import FORBIDDEN_LEAKAGE_COLS, load_nbi_panel  # noqa: E402

MODEL_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1.joblib"
META_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1_meta.json"
CAT_NA_FILL = "MISSING"
LABELS = {"Good": 0, "Fair": 1, "Poor": 2}


def main() -> None:
    seed = int(load_bridge_config().get("project", {}).get("seed", 42))
    set_global_seeds(seed)

    panel = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")["panel_df"]
    features = NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS
    assert not set(features) & FORBIDDEN_LEAKAGE_COLS, "target leakage in features"

    # Same grouped split as run_stage3_fleet_pipeline: no bridge on both sides.
    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    tr_idx, te_idx = next(
        StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed).split(np.zeros(len(y)), y, groups)
    )
    assert set(groups[tr_idx]).isdisjoint(groups[te_idx]), "bridge leakage between train and test"

    X = panel[features].copy()
    for c in CATEGORICAL_FEATURE_COLS:
        X[c] = X[c].where(X[c].notna(), CAT_NA_FILL).astype(str)
    X_tr, X_te, y_tr, y_te = X.iloc[tr_idx], X.iloc[te_idx], y[tr_idx], y[te_idx]

    model = Pipeline([
        ("prep", _build_preprocessor(NUMERIC_FEATURE_COLS, CATEGORICAL_FEATURE_COLS)),
        ("clf", HistGradientBoostingClassifier(
            max_iter=150, max_depth=8, class_weight="balanced", random_state=seed
        )),
    ])
    model.fit(X_tr, y_tr)
    pred = model.predict(X_te)
    acc = float(accuracy_score(y_te, pred))
    f1 = float(f1_score(y_te, pred, average="macro"))
    assert list(model.classes_) == list(LABELS.values()), model.classes_

    imputation = {c: float(X_tr[c].astype(float).median()) for c in NUMERIC_FEATURE_COLS}
    imputation.update({c: CAT_NA_FILL for c in CATEGORICAL_FEATURE_COLS})

    meta = {
        "model_name": "Boosting_HistGB",
        "description": "HistGradientBoosting on PA NBI, grouped 80/20 split by bridge_id.",
        "seed": seed,
        "years": sorted(int(v) for v in panel["YEAR"].unique()),
        "n_rows_train": int(len(tr_idx)),
        "n_rows_test": int(len(te_idx)),
        "n_bridges": int(panel["bridge_id"].nunique()),
        "test_accuracy": round(acc, 4),
        "test_f1_macro": round(f1, 4),
        "feature_names": features,
        "numeric_features": NUMERIC_FEATURE_COLS,
        "categorical_features": CATEGORICAL_FEATURE_COLS,
        "categorical_na_fill": CAT_NA_FILL,
        "imputation_values": imputation,
        "label_mapping": LABELS,
        "excluded_leakage_columns": sorted(FORBIDDEN_LEAKAGE_COLS),
        "sklearn_version": sklearn.__version__,
    }

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, MODEL_PATH, compress=3)
    META_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"rows train={len(tr_idx):,} test={len(te_idx):,}  acc={acc:.4f}  f1_macro={f1:.4f}")
    print(f"wrote {MODEL_PATH.relative_to(REPO_ROOT)} ({MODEL_PATH.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
