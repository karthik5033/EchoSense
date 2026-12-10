"""Stage B Tests: FastAPI Bridge Table Upload API & Age-Only Baseline Reproduction."""

from __future__ import annotations

import hashlib
import io
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import StratifiedGroupKFold

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.fleet.nbi_loader import load_nbi_panel
from src.topoae.api.app import (
    AGE_BASELINE_PATH,
    DISCLAIMER,
    MAX_UPLOAD_BYTES,
    REQUIRED_RAW_COLS,
    app,
    load_age_baseline_params,
    predict_age_only_baseline,
)

client = TestClient(app)

PA_2025_PATH = REPO_ROOT / "storage" / "datasets" / "nbi" / "PA_2025.txt"


def _load_real_raw_sample(n: int = 15) -> pd.DataFrame:
    cols = REQUIRED_RAW_COLS + [
        "DECK_COND_058",
        "SUPERSTRUCTURE_COND_059",
        "SUBSTRUCTURE_COND_060",
        "CULVERT_COND_062",
        "BRIDGE_CONDITION",
    ]
    df = pd.read_csv(
        PA_2025_PATH,
        dtype=str,
        encoding="latin-1",
        nrows=n,
        usecols=lambda c: c in cols,
    )
    return df


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["data_label"] == "REAL_PA_NBI_MODEL_OUTPUT"
    assert data["disclaimer"] == DISCLAIMER


def test_upload_accepted_and_predictions_sum_to_one():
    df = _load_real_raw_sample(15)
    csv_bytes = df.to_csv(index=False).encode("utf-8")

    resp = client.post(
        "/api/predict/bridges",
        files={"file": ("sample.csv", csv_bytes, "text/csv")},
        data={"reference_year": "2025"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["data_label"] == "REAL_PA_NBI_MODEL_OUTPUT"
    assert body["input_data_label"] == "USER_UPLOADED_UNVERIFIED"
    assert body["disclaimer"] == DISCLAIMER
    assert body["reference_year"] == 2025
    assert body["input_summary"]["parsed_rows"] == len(df)
    assert len(body["predictions"]) == len(df)

    for step_name in ("schema_check", "leakage_guard", "imputation", "prediction", "baseline", "validation"):
        assert step_name in body["steps"]
        assert "status" in body["steps"][step_name]
        assert "message" in body["steps"][step_name]
        assert "counts" in body["steps"][step_name]

    assert body["steps"]["validation"]["label"] == "VALIDATION_ONLY_NOT_USED_FOR_PREDICTION"

    for row in body["predictions"]:
        prob_sum = row["p_good"] + row["p_fair"] + row["p_poor"]
        assert prob_sum == pytest.approx(1.0, abs=1e-4)
        assert row["predicted_class"] in ("Good", "Fair", "Poor")
        assert row["age_only_class"] in ("Good", "Fair", "Poor")


def test_oversized_upload_rejected():
    too_big = b"a" * (MAX_UPLOAD_BYTES + 1024)
    resp = client.post(
        "/api/predict/bridges",
        files={"file": ("big.csv", too_big, "text/csv")},
    )
    assert resp.status_code == 413
    body = resp.json()
    assert body["status"] == "error"
    assert "5 MB" in body["error"]
    assert body["disclaimer"] == DISCLAIMER


def test_too_many_rows_rejected():
    df = _load_real_raw_sample(1)
    big_df = pd.concat([df] * 5001, ignore_index=True)
    csv_bytes = big_df.to_csv(index=False).encode("utf-8")

    resp = client.post(
        "/api/predict/bridges",
        files={"file": ("many_rows.csv", csv_bytes, "text/csv")},
    )
    assert resp.status_code == 400
    body = resp.json()
    assert body["status"] == "error"
    assert "5,000" in body["error"]


def test_missing_column_error():
    df = _load_real_raw_sample(5).drop(columns=["ADT_029", "YEAR_BUILT_027"])
    csv_bytes = df.to_csv(index=False).encode("utf-8")

    resp = client.post(
        "/api/predict/bridges",
        files={"file": ("missing.csv", csv_bytes, "text/csv")},
    )
    assert resp.status_code == 400
    body = resp.json()
    assert body["status"] == "error"
    sc = body["steps"]["schema_check"]
    assert sc["status"] == "error"
    assert set(sc["missing_columns"]) == {"ADT_029", "YEAR_BUILT_027"}


def test_leakage_columns_ignored_even_when_present():
    df = _load_real_raw_sample(10)

    df_good = df.copy()
    for col in ("DECK_COND_058", "SUPERSTRUCTURE_COND_059", "SUBSTRUCTURE_COND_060", "CULVERT_COND_062"):
        df_good[col] = "9"
    df_good["BRIDGE_CONDITION"] = "G"
    df_good["LOWEST_RATING"] = "9"
    df_good["SUFFICIENCY_RATING"] = "99.0"

    df_poor = df.copy()
    for col in ("DECK_COND_058", "SUPERSTRUCTURE_COND_059", "SUBSTRUCTURE_COND_060", "CULVERT_COND_062"):
        df_poor[col] = "1"
    df_poor["BRIDGE_CONDITION"] = "P"
    df_poor["LOWEST_RATING"] = "1"
    df_poor["SUFFICIENCY_RATING"] = "5.0"

    r_good = client.post("/api/predict/bridges", files={"file": ("g.csv", df_good.to_csv(index=False).encode("utf-8"), "text/csv")})
    r_poor = client.post("/api/predict/bridges", files={"file": ("p.csv", df_poor.to_csv(index=False).encode("utf-8"), "text/csv")})

    assert r_good.status_code == 200
    assert r_poor.status_code == 200
    bg = r_good.json()
    bp = r_poor.json()

    assert "DECK_COND_058" in bg["steps"]["leakage_guard"]["dropped_columns"]
    assert "SUFFICIENCY_RATING" in bg["steps"]["leakage_guard"]["dropped_columns"]

    for pg, pp in zip(bg["predictions"], bp["predictions"]):
        assert pg["p_good"] == pytest.approx(pp["p_good"], abs=1e-12)
        assert pg["p_fair"] == pytest.approx(pp["p_fair"], abs=1e-12)
        assert pg["p_poor"] == pytest.approx(pp["p_poor"], abs=1e-12)
        assert pg["predicted_class"] == pp["predicted_class"]
        assert pg["age_only_class"] == pp["age_only_class"]


def test_validation_skipped_when_no_label_columns():
    df = _load_real_raw_sample(5)[REQUIRED_RAW_COLS]
    resp = client.post(
        "/api/predict/bridges",
        files={"file": ("nolabels.csv", df.to_csv(index=False).encode("utf-8"), "text/csv")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["steps"]["validation"]["status"] == "skipped"


def test_age_baseline_hash_and_stage3_reproduction():
    with open(AGE_BASELINE_PATH, "r", encoding="utf-8") as f:
        raw_params = json.load(f)
    clean = {k: v for k, v in raw_params.items() if k not in {"sha256", "sha256_scope"}}
    recomputed_sha = hashlib.sha256(
        json.dumps(clean, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    assert recomputed_sha == raw_params["sha256"]

    params = load_age_baseline_params()
    loaded = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")
    panel = loaded["panel_df"]
    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=int(params["seed"]))
    _, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))

    _, pred_idx = predict_age_only_baseline(panel["bridge_age"].iloc[te_idx], params)
    acc = round(float(accuracy_score(y[te_idx], pred_idx)), 4)
    f1 = round(float(f1_score(y[te_idx], pred_idx, average="macro", zero_division=0)), 4)

    assert acc == 0.5778
    assert f1 == 0.5681
