"""
Stage 3 supplement: bridge-grouped 5-fold CV + feature ablations on real PA NBI data.
Reuses the Stage 3 loader, features, splitter and model settings; does not modify the pipeline.

Usage (from repo root):
    .venv/bin/python backend/app/scripts/run_stage3_cv_ablation.py --n-folds-run 1
    .venv/bin/python backend/app/scripts/run_stage3_cv_ablation.py
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))

from sklearn.dummy import DummyClassifier
from sklearn.ensemble import BaggingClassifier, HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.fleet.fleet_models import CATEGORICAL_FEATURE_COLS, NUMERIC_FEATURE_COLS, _build_preprocessor
from app.fleet.nbi_loader import FORBIDDEN_LEAKAGE_COLS, load_nbi_panel

logger = logging.getLogger("topoae.stage3.cv_ablation")

LOAD = ["OPERATING_RATING_064", "INVENTORY_RATING_066"]
REHAB = ["years_since_rehab", "has_rehab"]
CONFIGS = {
    "full": [],
    "no_load_ratings": LOAD,
    "no_load_ratings_no_rehab": LOAD + REHAB,
}
ABLATION_MODELS = ["Random_Forest", "Boosting_HistGB"]
METRICS = ("acc", "f1_macro", "poor_recall", "poor_f1")


def make_models(seed):
    # Keep identical to backend/app/fleet/fleet_models.py
    return {
        "Decision_Tree": DecisionTreeClassifier(max_depth=12, min_samples_leaf=20, class_weight="balanced", random_state=seed),
        "kNN_k15": KNeighborsClassifier(n_neighbors=15, n_jobs=-1),
        "Naive_Bayes": GaussianNB(),
        "Logistic_Regression": LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed),
        "Bagging_DT": BaggingClassifier(
            estimator=DecisionTreeClassifier(max_depth=12, class_weight="balanced", random_state=seed),
            n_estimators=30, random_state=seed, n_jobs=-1),
        "Boosting_HistGB": HistGradientBoostingClassifier(max_iter=150, max_depth=8, class_weight="balanced", random_state=seed),
        "Random_Forest": RandomForestClassifier(n_estimators=100, max_depth=16, min_samples_leaf=10,
                                                class_weight="balanced", random_state=seed, n_jobs=-1),
    }


def score(y_true, y_pred):
    return {
        "acc": float(accuracy_score(y_true, y_pred)),
        "f1_macro": float(f1_score(y_true, y_pred, average="macro", zero_division=0)),
        "poor_recall": float(recall_score(y_true, y_pred, labels=[2], average=None, zero_division=0)[0]),
        "poor_f1": float(f1_score(y_true, y_pred, labels=[2], average=None, zero_division=0)[0]),
    }


def ms(vals):
    return float(np.mean(vals)), (float(np.std(vals, ddof=1)) if len(vals) > 1 else 0.0)


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=None)
    ap.add_argument("--n-folds-run", type=int, default=5)
    args = ap.parse_args()

    cfg = load_bridge_config(args.config)
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)
    nbi_dir = cfg.get("fleet", {}).get("nbi_data_dir", "storage/datasets/nbi")
    panel = load_nbi_panel(nbi_dir=nbi_dir, state_prefix="PA")["panel_df"]

    all_cols = NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS
    assert not (set(all_cols) & FORBIDDEN_LEAKAGE_COLS), "Leakage column in features"
    print("rows with years_since_rehab < 0:", int((panel["years_since_rehab"] < 0).sum()),
          "| rows with bridge_age < 0:", int((panel["bridge_age"] < 0).sum()))

    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    X_df = panel[all_cols].copy()
    for c in CATEGORICAL_FEATURE_COLS:
        X_df[c] = X_df[c].fillna("MISSING").astype(str)

    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    rec = {}

    def add(cfg_name, model, m):
        rec.setdefault(cfg_name, {}).setdefault(model, []).append(m)

    for fold, (tr, te) in enumerate(splitter.split(np.zeros(len(y)), y, groups)):
        if fold >= args.n_folds_run:
            break
        t0 = time.perf_counter()
        assert set(groups[tr]).isdisjoint(set(groups[te])), "Bridge leakage between train and test!"
        y_tr, y_te = y[tr], y[te]
        Xtr_df, Xte_df = X_df.iloc[tr], X_df.iloc[te]

        dummy = DummyClassifier(strategy="most_frequent").fit(np.zeros((len(y_tr), 1)), y_tr)
        add("baselines", "Majority_Class", score(y_te, dummy.predict(np.zeros((len(y_te), 1)))))

        age_prep = Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())])
        Xa_tr = age_prep.fit_transform(Xtr_df[["bridge_age"]])
        Xa_te = age_prep.transform(Xte_df[["bridge_age"]])
        age = LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed).fit(Xa_tr, y_tr)
        add("baselines", "Age_Only_Baseline", score(y_te, age.predict(Xa_te)))

        for cfg_name, dropped in CONFIGS.items():
            num = [c for c in NUMERIC_FEATURE_COLS if c not in dropped]
            cat = list(CATEGORICAL_FEATURE_COLS)
            prep = _build_preprocessor(num, cat)
            X_tr = prep.fit_transform(Xtr_df[num + cat])
            X_te = prep.transform(Xte_df[num + cat])
            for m_name, clf in make_models(seed).items():
                if cfg_name != "full" and m_name not in ABLATION_MODELS:
                    continue
                clf.fit(X_tr, y_tr)
                add(cfg_name, m_name, score(y_te, clf.predict(X_te)))
        logger.info("fold %d done in %.1fs (test bridges=%d)", fold, time.perf_counter() - t0,
                    len(set(groups[te])))

    n_run = len(rec["full"]["Random_Forest"])
    summary = {}
    print(f"\n=== mean ± std over {n_run} bridge-grouped fold(s) ===")
    for cfg_name, models in rec.items():
        for m_name, folds in models.items():
            row = {k: ms([f[k] for f in folds]) for k in METRICS}
            summary.setdefault(cfg_name, {})[m_name] = {k: {"mean": round(v[0], 4), "std": round(v[1], 4)} for k, v in row.items()}
            print(f"{cfg_name:26s} {m_name:20s} " + " | ".join(f"{k}={v[0]:.4f}±{v[1]:.4f}" for k, v in row.items()))

    paired = {}

    def paired_diff(label, a, b):
        d = [x["f1_macro"] - z["f1_macro"] for x, z in zip(a, b)]
        mean, std = ms(d)
        paired[label] = {"mean": round(mean, 4), "std": round(std, 4), "per_fold": [round(v, 4) for v in d]}
        print(f"paired macro-F1 {label}: {mean:+.4f} ± {std:.4f} | per fold {[round(v, 4) for v in d]}")

    print("\n=== paired per-fold macro-F1 differences ===")
    full = rec["full"]
    paired_diff("Boosting_HistGB - Random_Forest (full)", full["Boosting_HistGB"], full["Random_Forest"])
    paired_diff("Random_Forest - Bagging_DT (full)", full["Random_Forest"], full["Bagging_DT"])
    for cfg_name in ("no_load_ratings", "no_load_ratings_no_rehab"):
        for m in ABLATION_MODELS:
            paired_diff(f"{m}: full - {cfg_name}", full[m], rec[cfg_name][m])

    committed = os.path.join(REPO, "results", "REAL_PA_NBI_stage3_fleet.json")
    if os.path.exists(committed):
        com = json.load(open(committed))["classification_models"]
        print("\n=== fold-0 reproduction check: this run vs committed Stage 3 JSON ===")
        pairs = [("Age_Only_Baseline", rec["baselines"]["Age_Only_Baseline"][0])]
        pairs += [(m, f[0]) for m, f in full.items()]
        for m_name, f0 in pairs:
            c = com.get(m_name)
            if c:
                print(f"  {m_name:20s} acc {f0['acc']:.4f} vs {c['accuracy']:.4f} | F1 {f0['f1_macro']:.4f} vs {c['f1_macro']:.4f}")

    out = {
        "stage": "stage3_cv_ablation",
        "is_synthetic": False,
        "data_source": "REAL_PA_NBI_DATA",
        "seed": seed,
        "n_folds_run": n_run,
        "per_fold": rec,
        "summary": summary,
        "paired_macro_f1_differences": paired,
    }
    out_path = os.path.join(REPO, "results", f"REAL_PA_NBI_stage3_cv_ablation_{n_run}fold.json")
    with open(out_path, "w") as fh:
        json.dump(out, fh, indent=2)
    print("Saved ->", out_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
