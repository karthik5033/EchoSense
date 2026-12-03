"""
Topological Random Forest Classifier for Bridge Damage Detection.

All training and evaluation operate strictly on topological feature vectors
extracted from actual bridge vibration waveforms (real Z24 or config-driven
SYNTHETIC Euler-Bernoulli beam), using grouped splits (`StratifiedGroupKFold`)
so windows from one recording never leak across train and test folds.

Removed from legacy prototype:
- `generate_synthetic_benchmark_dataset()` (synthetic 128-dim Gaussian blobs)
- Hardcoded `340.0 ms` acoustic precursor lead-time formula
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import StratifiedGroupKFold

from app.core.bridge_config import resolve_repo_path

# Retained only for legacy API import compatibility
CRACK_CLASSES = ["[LEGACY] Tensile Micro-Crack", "[LEGACY] Shear Interface Slip", "[LEGACY] Mixed Fracture"]


def build_rf_classifier(
    n_estimators: int = 200,
    max_depth: Optional[int] = 16,
    seed: int = 42,
) -> RandomForestClassifier:
    """Instantiate a deterministic Random Forest classifier for topological features."""
    return RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_split=3,
        class_weight="balanced",
        random_state=seed,
        n_jobs=-1,
    )


def train_topological_rf(
    X_train: np.ndarray,
    y_train: np.ndarray,
    seed: int = 42,
    n_estimators: int = 200,
    save_path: Optional[str] = None,
) -> RandomForestClassifier:
    """Train Random Forest on real/simulated waveform-derived topological vectors."""
    rf = build_rf_classifier(n_estimators=n_estimators, seed=seed)
    rf.fit(np.asarray(X_train, dtype=np.float32), np.asarray(y_train, dtype=np.int64))
    if save_path:
        out = resolve_repo_path(save_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(rf, out)
    return rf


def evaluate_grouped_rf(
    X: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
    class_names: Optional[List[str]] = None,
    n_splits: int = 5,
    seed: int = 42,
    n_estimators: int = 200,
) -> Dict[str, Any]:
    """
    Evaluate Topological Random Forest using StratifiedGroupKFold so windows from
    the same recording (`groups`) never appear in both train and test folds.
    """
    X_arr = np.asarray(X, dtype=np.float32)
    y_arr = np.asarray(y, dtype=np.int64)
    g_arr = np.asarray(groups)

    unique_groups_per_class = min(
        len(np.unique(g_arr[y_arr == c])) for c in np.unique(y_arr)
    )
    k = max(2, min(int(n_splits), int(unique_groups_per_class)))
    cv = StratifiedGroupKFold(n_splits=k, shuffle=True, random_state=seed)

    y_true_all: List[np.ndarray] = []
    y_pred_all: List[np.ndarray] = []
    fold_metrics: List[Dict[str, float]] = []

    for fold_idx, (tr_idx, te_idx) in enumerate(cv.split(X_arr, y_arr, g_arr)):
        # Verify zero group leakage
        assert set(g_arr[tr_idx]).isdisjoint(set(g_arr[te_idx])), "Group leakage detected!"
        clf = build_rf_classifier(n_estimators=n_estimators, seed=seed + fold_idx)
        clf.fit(X_arr[tr_idx], y_arr[tr_idx])
        preds = clf.predict(X_arr[te_idx])

        y_true_all.append(y_arr[te_idx])
        y_pred_all.append(preds)
        fold_metrics.append({
            "fold": fold_idx,
            "accuracy": float(accuracy_score(y_arr[te_idx], preds)),
            "f1_macro": float(f1_score(y_arr[te_idx], preds, average="macro", zero_division=0)),
        })

    y_true = np.concatenate(y_true_all)
    y_pred = np.concatenate(y_pred_all)
    cm = confusion_matrix(y_true, y_pred).tolist()

    return {
        "model": "TopoAE_RandomForest",
        "cv_strategy": f"StratifiedGroupKFold(n_splits={k})",
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision_macro": round(float(precision_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "confusion_matrix": cm,
        "fold_metrics": fold_metrics,
        "n_windows": int(len(y_arr)),
        "n_groups": int(len(np.unique(g_arr))),
        "class_names": class_names or [str(c) for c in sorted(np.unique(y_arr))],
    }


def predict_bridge_condition(
    model: RandomForestClassifier,
    v_topo: np.ndarray,
    class_names: List[str],
) -> Dict[str, Any]:
    """Predict bridge condition state and class probabilities from a topological vector."""
    vec = np.asarray(v_topo, dtype=np.float32).reshape(1, -1)
    probs = model.predict_proba(vec)[0]
    pred_idx = int(np.argmax(probs))
    return {
        "predicted_label": int(model.classes_[pred_idx]),
        "predicted_state": class_names[pred_idx] if pred_idx < len(class_names) else str(model.classes_[pred_idx]),
        "confidence": float(probs[pred_idx]),
        "class_probabilities": {
            (class_names[i] if i < len(class_names) else str(model.classes_[i])): float(probs[i])
            for i in range(len(probs))
        },
    }


# ------------------------------------------------------------------------------
# Legacy API Stubs (no synthetic Gaussian blob generation)
# ------------------------------------------------------------------------------

def evaluate_rf_classifier() -> Dict[str, Any]:
    """
    [LEGACY] Disabled synthetic-Gaussian-blob evaluation.
    Use `evaluate_grouped_rf(X_topo, y, groups)` with waveform-extracted features.
    """
    raise RuntimeError(
        "[LEGACY] Synthetic-Gaussian-blob training/evaluation has been removed. "
        "Run `evaluate_grouped_rf` on waveform-extracted features via the Stage 2 pipeline."
    )


def predict_crack_mode(v_topo: np.ndarray, entropy_h0: float = 0.0, entropy_h1: float = 0.0) -> Dict[str, Any]:
    """[LEGACY] Disabled without a waveform-trained bridge model."""
    raise RuntimeError(
        "[LEGACY] predict_crack_mode (with synthetic Gaussian blobs and hardcoded 340 ms lead time) "
        "has been disabled. Use `predict_bridge_condition` with a waveform-trained model."
    )
