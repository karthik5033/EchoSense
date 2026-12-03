"""
Stage 3 Fleet Modeling & K-Means Clustering on Real PA NBI Data.

Strict rules enforced:
1. Grouped stratified train/test split by `bridge_id` (same bridge NEVER appears
   on both sides; verified by disjointness assertion).
2. Strict anti-target-leakage assertion: `FORBIDDEN_LEAKAGE_COLS` are never used.
3. Evaluates Age-Only baseline + 7 classifiers (Decision Tree, kNN, Naive Bayes,
   Logistic Regression, Bagging, Boosting [HistGradientBoosting], Random Forest)
   reporting accuracy, macro & per-class precision/recall/F1, confusion matrix,
   and exact improvement over Age-Only baseline.
4. K-means clustering with exact WCSS cohesion, BCSS separation, and sampled
   silhouette score (to keep O(N^2) silhouette tractable on >300k rows), plus
   cluster profiles by material, age, span, ADT, and condition distribution.
5. Extracts top 10 PA bridges with longest consistent history (2011-2025) for
   Stage 4 bridge selection.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.ensemble import BaggingClassifier, HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    calinski_harabasz_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    silhouette_score,
)
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.compose import ColumnTransformer
from sklearn.tree import DecisionTreeClassifier

from app.core.bridge_config import load_bridge_config, resolve_repo_path, set_global_seeds
from app.fleet.nbi_loader import (
    CONDITION_LABELS,
    FORBIDDEN_LEAKAGE_COLS,
    build_deterioration_transitions,
    load_nbi_panel,
)

logger = logging.getLogger("topoae.fleet.models")

NUMERIC_FEATURE_COLS = [
    "bridge_age",
    "years_since_rehab",
    "has_rehab",
    "MAX_SPAN_LEN_MT_048",
    "STRUCTURE_LEN_MT_049",
    "MAIN_UNIT_SPANS_045",
    "DECK_WIDTH_MT_052",
    "ADT_029",
    "PERCENT_ADT_TRUCK_109",
    "truck_adt",
    "OPERATING_RATING_064",
    "INVENTORY_RATING_066",
    "lat_deg",
    "lon_deg",
    "is_culvert",
]

CATEGORICAL_FEATURE_COLS = [
    "STRUCTURE_KIND_043A",
    "STRUCTURE_TYPE_043B",
    "design_load_code",
]


def _build_preprocessor(numeric_cols: List[str], cat_cols: List[str]) -> ColumnTransformer:
    num_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    cat_pipe = Pipeline([
        ("imputer", SimpleImputer(strategy="most_frequent")),
        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
    ])
    return ColumnTransformer(
        transformers=[
            ("num", num_pipe, numeric_cols),
            ("cat", cat_pipe, cat_cols),
        ],
        remainder="drop",
    )


def _eval_predictions(y_true: np.ndarray, y_pred: np.ndarray, model_name: str) -> Dict[str, Any]:
    per_p = precision_score(y_true, y_pred, average=None, labels=[0, 1, 2], zero_division=0)
    per_r = recall_score(y_true, y_pred, average=None, labels=[0, 1, 2], zero_division=0)
    per_f = f1_score(y_true, y_pred, average=None, labels=[0, 1, 2], zero_division=0)
    return {
        "model": model_name,
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision_macro": round(float(precision_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "per_class": {
            CONDITION_LABELS[i]: {
                "precision": round(float(per_p[i]), 4),
                "recall": round(float(per_r[i]), 4),
                "f1": round(float(per_f[i]), 4),
            }
            for i in range(3)
        },
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=[0, 1, 2]).tolist(),
        "class_names": CONDITION_LABELS,
    }


def run_kmeans_fleet_clustering(
    panel_df: pd.DataFrame,
    n_clusters: int = 4,
    seed: int = 42,
) -> Dict[str, Any]:
    """
    Cluster bridges using latest-year physical/traffic/age profile per unique bridge
    (zero rating columns), reporting silhouette, WCSS cohesion, BCSS separation,
    and cluster relationships with material and age.
    """
    latest = panel_df.sort_values("YEAR").groupby("bridge_id", as_index=False).last()
    cluster_cols = [
        "bridge_age",
        "MAX_SPAN_LEN_MT_048",
        "STRUCTURE_LEN_MT_049",
        "DECK_WIDTH_MT_052",
        "ADT_029",
        "STRUCTURE_KIND_043A",
    ]
    assert set(cluster_cols).isdisjoint(FORBIDDEN_LEAKAGE_COLS)

    prep = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    X_c = prep.fit_transform(latest[cluster_cols])

    km = KMeans(n_clusters=n_clusters, n_init=10, random_state=seed)
    labels = km.fit_predict(X_c)
    latest = latest.copy()
    latest["cluster_id"] = labels

    cohesion_wcss = float(km.inertia_)
    global_center = np.mean(X_c, axis=0)
    separation_bcss = float(sum(
        np.sum(labels == k) * np.sum((km.cluster_centers_[k] - global_center) ** 2)
        for k in range(n_clusters)
    ))
    sil_sample = min(10000, len(X_c))
    sil = float(silhouette_score(X_c, labels, sample_size=sil_sample, random_state=seed))
    ch = float(calinski_harabasz_score(X_c, labels))

    profiles: List[Dict[str, Any]] = []
    for k in range(n_clusters):
        sub = latest[latest["cluster_id"] == k]
        top_mat = sub["material_name"].value_counts().head(3).to_dict()
        cond_dist = sub["condition_state"].value_counts(normalize=True).round(4).to_dict()
        profiles.append({
            "cluster_id": k,
            "n_bridges": int(len(sub)),
            "mean_age_yr": round(float(sub["bridge_age"].mean()), 1),
            "median_age_yr": round(float(sub["bridge_age"].median()), 1),
            "mean_max_span_m": round(float(sub["MAX_SPAN_LEN_MT_048"].mean()), 2),
            "mean_deck_width_m": round(float(sub["DECK_WIDTH_MT_052"].mean()), 2),
            "median_adt": round(float(sub["ADT_029"].median()), 1),
            "top_materials": {str(m): int(cnt) for m, cnt in top_mat.items()},
            "condition_share": {str(c): float(v) for c, v in cond_dist.items()},
        })

    return {
        "is_synthetic": False,
        "data_source": "REAL_PA_NBI_DATA",
        "n_unique_bridges": int(len(latest)),
        "n_clusters": n_clusters,
        "features_used": cluster_cols,
        "silhouette_score_sampled_10k": round(sil, 4),
        "cohesion_wcss": round(cohesion_wcss, 2),
        "separation_bcss": round(separation_bcss, 2),
        "calinski_harabasz": round(ch, 2),
        "cluster_profiles": profiles,
    }


def extract_top10_longest_history_bridges(panel_df: pd.DataFrame) -> List[Dict[str, Any]]:
    """
    Return the 10 PA bridges with the longest consistent multi-year history (2011-2025)
    with full geometry, material, ADT, design load, and operating/inventory ratings
    so the user can select one for the Stage 4 case study.
    """
    counts = panel_df.groupby("bridge_id")["YEAR"].nunique()
    max_yrs = int(counts.max())
    # Prefer highway bridges (non-culverts, substantial span >= 15m) with full history
    latest = panel_df.sort_values("YEAR").groupby("bridge_id", as_index=False).last()
    latest["years_present"] = latest["bridge_id"].map(counts)
    candidates = latest[
        (latest["years_present"] == max_yrs)
        & (latest["is_culvert"] == 0)
        & (latest["MAX_SPAN_LEN_MT_048"].fillna(0) >= 15.0)
        & (latest["DECK_WIDTH_MT_052"].fillna(0) > 0)
        & (latest["OPERATING_RATING_064"].fillna(0) > 0)
        & (latest["INVENTORY_RATING_066"].fillna(0) > 0)
    ].sort_values(["ADT_029", "MAX_SPAN_LEN_MT_048"], ascending=[False, False]).head(10)

    out: List[Dict[str, Any]] = []
    for _, row in candidates.iterrows():
        out.append({
            "bridge_id": str(row["bridge_id"]),
            "years_present": int(row["years_present"]),
            "latest_year": int(row["YEAR"]),
            "year_built": int(row["YEAR_BUILT_027"]),
            "max_span_len_m": round(float(row["MAX_SPAN_LEN_MT_048"]), 2),
            "structure_len_m": round(float(row["STRUCTURE_LEN_MT_049"]), 2),
            "deck_width_m": round(float(row["DECK_WIDTH_MT_052"]), 2),
            "main_unit_spans": int(row["MAIN_UNIT_SPANS_045"]) if pd.notna(row["MAIN_UNIT_SPANS_045"]) else None,
            "material": str(row["material_name"]),
            "adt": int(row["ADT_029"]) if pd.notna(row["ADT_029"]) else None,
            "truck_pct": round(float(row["PERCENT_ADT_TRUCK_109"]), 1) if pd.notna(row["PERCENT_ADT_TRUCK_109"]) else None,
            "design_load_code": str(row["design_load_code"]),
            "operating_rating_tons": round(float(row["OPERATING_RATING_064"]), 2),
            "inventory_rating_tons": round(float(row["INVENTORY_RATING_066"]), 2),
            "latest_condition": str(row["condition_state"]),
            "lowest_rating": int(row["lowest_rating"]),
        })
    return out


def run_stage3_fleet_pipeline(
    config: Optional[Dict[str, Any]] = None,
    config_path: Optional[str] = None,
    save_json: bool = True,
) -> Dict[str, Any]:
    """Execute the full Stage 3 fleet pipeline on real Pennsylvania NBI data."""
    t0 = time.perf_counter()
    cfg = config if config is not None else load_bridge_config(config_path)
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)

    fleet_cfg = cfg.get("fleet", {})
    nbi_dir = fleet_cfg.get("nbi_data_dir", "storage/datasets/nbi")
    n_clusters = int(fleet_cfg.get("n_clusters", 4))

    loaded = load_nbi_panel(nbi_dir=nbi_dir, state_prefix="PA")
    panel = loaded["panel_df"]
    transitions = build_deterioration_transitions(panel)

    # Anti-leakage verification
    all_feat_cols = NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS
    leaks = set(all_feat_cols) & FORBIDDEN_LEAKAGE_COLS
    assert not leaks, f"TARGET LEAKAGE DETECTED: {leaks}"

    # Grouped stratified split by bridge_id (5-fold -> 80% train / 20% test, zero bridge overlap)
    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    tr_idx, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))
    assert set(groups[tr_idx]).isdisjoint(set(groups[te_idx])), "Bridge leakage between train and test!"

    X_df = panel[all_feat_cols].copy()
    # Cast categoricals to string for clean OneHotEncoder
    for c in CATEGORICAL_FEATURE_COLS:
        X_df[c] = X_df[c].fillna("MISSING").astype(str)

    X_tr_df, X_te_df = X_df.iloc[tr_idx], X_df.iloc[te_idx]
    y_tr, y_te = y[tr_idx], y[te_idx]

    # Fit preprocessor strictly on training rows
    prep = _build_preprocessor(NUMERIC_FEATURE_COLS, CATEGORICAL_FEATURE_COLS)
    X_tr = prep.fit_transform(X_tr_df)
    X_te = prep.transform(X_te_df)

    # 1. Age-Only Baseline
    age_prep = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    X_age_tr = age_prep.fit_transform(X_tr_df[["bridge_age"]])
    X_age_te = age_prep.transform(X_te_df[["bridge_age"]])
    age_clf = LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed)
    age_clf.fit(X_age_tr, y_tr)
    age_res = _eval_predictions(y_te, age_clf.predict(X_age_te), "Age_Only_Baseline")

    # 2. Fleet Classification Models
    models_spec = [
        ("Decision_Tree", DecisionTreeClassifier(max_depth=12, min_samples_leaf=20, class_weight="balanced", random_state=seed)),
        ("kNN_k15", KNeighborsClassifier(n_neighbors=15, n_jobs=-1)),
        ("Naive_Bayes", GaussianNB()),
        ("Logistic_Regression", LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed)),
        ("Bagging_DT", BaggingClassifier(
            estimator=DecisionTreeClassifier(max_depth=12, class_weight="balanced", random_state=seed),
            n_estimators=30,
            random_state=seed,
            n_jobs=-1,
        )),
        ("Boosting_HistGB", HistGradientBoostingClassifier(max_iter=150, max_depth=8, class_weight="balanced", random_state=seed)),
        ("Random_Forest", RandomForestClassifier(n_estimators=100, max_depth=16, min_samples_leaf=10, class_weight="balanced", random_state=seed, n_jobs=-1)),
    ]

    model_results: Dict[str, Any] = {"Age_Only_Baseline": age_res}
    for m_name, clf in models_spec:
        t_m = time.perf_counter()
        if m_name == "kNN_k15":
            # Fit on full train, query test in chunks or directly
            clf.fit(X_tr, y_tr)
            preds = clf.predict(X_te)
        else:
            clf.fit(X_tr, y_tr)
            preds = clf.predict(X_te)
        m_res = _eval_predictions(y_te, preds, m_name)
        m_res["delta_acc_vs_age_only"] = round(m_res["accuracy"] - age_res["accuracy"], 4)
        m_res["delta_f1_vs_age_only"] = round(m_res["f1_macro"] - age_res["f1_macro"], 4)
        m_res["fit_eval_sec"] = round(time.perf_counter() - t_m, 2)
        model_results[m_name] = m_res
        logger.info(
            "Stage 3 %-20s | Acc=%.4f (d=%+.4f) | F1=%.4f (d=%+.4f) | %.1fs",
            m_name, m_res["accuracy"], m_res["delta_acc_vs_age_only"], m_res["f1_macro"], m_res["delta_f1_vs_age_only"], m_res["fit_eval_sec"]
        )

    # 3. K-Means Fleet Clustering
    kmeans_res = run_kmeans_fleet_clustering(panel, n_clusters=n_clusters, seed=seed)

    # 4. Top 10 PA Bridges for Stage 4 Selection
    top10_bridges = extract_top10_longest_history_bridges(panel)

    class_dist = panel["condition_state"].value_counts().to_dict()
    results: Dict[str, Any] = {
        "stage": "stage3_fleet_model",
        "is_synthetic": False,
        "data_source": "REAL_PA_NBI_DATA",
        "seed": seed,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "id_continuity": loaded["id_continuity"],
        "malformed_rows_skipped": loaded["malformed_rows_skipped"],
        "label_crosscheck_2019_2025": loaded["label_crosscheck_2019_2025"],
        "panel_summary": {
            "years_used": [int(panel["YEAR"].min()), int(panel["YEAR"].max())],
            "total_rows": int(len(panel)),
            "unique_bridges": int(panel["bridge_id"].nunique()),
            "class_distribution": {str(k): int(v) for k, v in class_dist.items()},
            "train_rows": int(len(tr_idx)),
            "test_rows": int(len(te_idx)),
            "train_unique_bridges": int(len(np.unique(groups[tr_idx]))),
            "test_unique_bridges": int(len(np.unique(groups[te_idx]))),
            "bridge_overlap_count": 0,
            "features_used": all_feat_cols,
            "excluded_leakage_columns": sorted(FORBIDDEN_LEAKAGE_COLS),
        },
        "deterioration_transitions_summary": {
            k: v for k, v in transitions.items() if not isinstance(v, pd.DataFrame)
        },
        "classification_models": model_results,
        "kmeans_clustering": kmeans_res,
        "top10_longest_history_pa_bridges": top10_bridges,
    }

    if save_json:
        results_dir = resolve_repo_path(cfg.get("project", {}).get("results_dir", "results"))
        results_dir.mkdir(parents=True, exist_ok=True)
        out_path = results_dir / "REAL_PA_NBI_stage3_fleet.json"
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
        results["saved_json_path"] = str(out_path)

    return results
