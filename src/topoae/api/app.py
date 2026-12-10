"""FastAPI service for Bridge Table Upload (Stage 3 PA NBI Fleet Model + Age-Only Baseline)."""

from __future__ import annotations

import hashlib
import io
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sklearn.metrics import accuracy_score, f1_score

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.fleet.nbi_loader import (
    CONDITION_LABELS,
    FORBIDDEN_LEAKAGE_COLS,
    _parse_dms_coord,
    _parse_nbi_rating,
)
from src.topoae.fleet.predict import LEAKAGE_COLUMNS, predict

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_UPLOAD_ROWS = 5000
MIN_REF_YEAR = 2011
MAX_REF_YEAR = 2025

DISCLAIMER = (
    "Classifier of current condition trained on Pennsylvania NBI 2011-2025. "
    "Not a structural assessment and not a forecast."
)

META_PATH = REPO_ROOT / "storage" / "models" / "fleet_boosting_v1_meta.json"
AGE_BASELINE_PATH = REPO_ROOT / "src" / "topoae" / "fleet" / "age_baseline_params.json"

REQUIRED_RAW_COLS: List[str] = [
    "STATE_CODE_001",
    "STRUCTURE_NUMBER_008",
    "LAT_016",
    "LONG_017",
    "YEAR_BUILT_027",
    "ADT_029",
    "DESIGN_LOAD_031",
    "STRUCTURE_KIND_043A",
    "STRUCTURE_TYPE_043B",
    "MAIN_UNIT_SPANS_045",
    "MAX_SPAN_LEN_MT_048",
    "STRUCTURE_LEN_MT_049",
    "DECK_WIDTH_MT_052",
    "OPERATING_RATING_064",
    "INVENTORY_RATING_066",
    "YEAR_RECONSTRUCTED_106",
    "PERCENT_ADT_TRUCK_109",
]

ALL_LEAKAGE_COLS = frozenset(LEAKAGE_COLUMNS) | frozenset(FORBIDDEN_LEAKAGE_COLS)

NUMERIC_RAW_PARSE_COLS: List[str] = [
    "YEAR_BUILT_027",
    "YEAR_RECONSTRUCTED_106",
    "ADT_029",
    "PERCENT_ADT_TRUCK_109",
    "MAIN_UNIT_SPANS_045",
    "MAX_SPAN_LEN_MT_048",
    "STRUCTURE_LEN_MT_049",
    "DECK_WIDTH_MT_052",
    "STRUCTURE_KIND_043A",
    "STRUCTURE_TYPE_043B",
    "OPERATING_RATING_064",
    "INVENTORY_RATING_066",
]

app = FastAPI(
    title="TopoAE Bridge Table Upload API",
    version="1.0.0",
    description="In-memory NBI bridge CSV inference API using the saved Stage 3 PA NBI fleet model.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _load_meta() -> Dict[str, Any]:
    with open(META_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def load_age_baseline_params() -> Dict[str, Any]:
    with open(AGE_BASELINE_PATH, "r", encoding="utf-8") as f:
        params = json.load(f)
    clean = {k: v for k, v in params.items() if k not in {"sha256", "sha256_scope"}}
    canonical = json.dumps(clean, sort_keys=True, separators=(",", ":")).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()
    if digest != params.get("sha256"):
        raise ValueError("Age baseline params SHA256 verification failed.")
    return params


def predict_age_only_baseline(age_series: pd.Series, params: Dict[str, Any]) -> Tuple[np.ndarray, np.ndarray]:
    """Compute LogisticRegression class probabilities and labels using saved Stage 3 parameters."""
    age = pd.to_numeric(age_series, errors="coerce").fillna(float(params["imputer_statistic"])).to_numpy(dtype=np.float64)
    z = (age - float(params["scaler_mean"])) / float(params["scaler_scale"])
    coef = np.asarray(params["coef_"], dtype=np.float64).reshape(-1)  # (3,)
    intercept = np.asarray(params["intercept_"], dtype=np.float64)  # (3,)
    logits = z[:, None] * coef[None, :] + intercept[None, :]
    logits_shift = logits - np.max(logits, axis=1, keepdims=True)
    exp_logits = np.exp(logits_shift)
    probs = exp_logits / np.sum(exp_logits, axis=1, keepdims=True)
    pred_idx = np.argmax(probs, axis=1)
    return probs, pred_idx


def _extract_validation_labels(raw_df: pd.DataFrame) -> Tuple[Optional[np.ndarray], str]:
    """
    Extract Good/Fair/Poor (0/1/2) ground truth strictly for post-prediction validation.
    Never used in feature derivation or model inference.
    """
    has_comp_ratings = all(c in raw_df.columns for c in ("DECK_COND_058", "SUPERSTRUCTURE_COND_059", "SUBSTRUCTURE_COND_060"))
    if has_comp_ratings:
        deck_r = _parse_nbi_rating(raw_df["DECK_COND_058"])
        sup_r = _parse_nbi_rating(raw_df["SUPERSTRUCTURE_COND_059"])
        sub_r = _parse_nbi_rating(raw_df["SUBSTRUCTURE_COND_060"])
        culv_r = _parse_nbi_rating(raw_df["CULVERT_COND_062"]) if "CULVERT_COND_062" in raw_df.columns else pd.Series(np.nan, index=raw_df.index)
        bridge_min = pd.concat([deck_r, sup_r, sub_r], axis=1).min(axis=1, skipna=True)
        struct_type = pd.to_numeric(raw_df["STRUCTURE_TYPE_043B"].astype(str).str.strip(), errors="coerce") if "STRUCTURE_TYPE_043B" in raw_df.columns else pd.Series(np.nan, index=raw_df.index)
        is_culv = (struct_type == 19) | (bridge_min.isna() & culv_r.notna())
        lowest = pd.to_numeric(np.where(is_culv & culv_r.notna(), culv_r, bridge_min), errors="coerce")
        labels = np.where(lowest >= 7, 0, np.where(lowest >= 5, 1, np.where(pd.notna(lowest), 2, np.nan)))
        return labels, "rating_items_058_059_060_062"

    if "BRIDGE_CONDITION" in raw_df.columns:
        mapped = raw_df["BRIDGE_CONDITION"].fillna("").astype(str).str.strip().str.upper().map({"G": 0.0, "F": 1.0, "P": 2.0})
        return mapped.to_numpy(dtype=float), "BRIDGE_CONDITION"

    for col in ("LOWEST_RATING", "lowest_rating"):
        if col in raw_df.columns:
            lowest = _parse_nbi_rating(raw_df[col])
            labels = np.where(lowest >= 7, 0, np.where(lowest >= 5, 1, np.where(lowest.notna(), 2, np.nan)))
            return labels, col

    if "condition_label" in raw_df.columns:
        vals = pd.to_numeric(raw_df["condition_label"], errors="coerce")
        vals = vals.where(vals.isin([0, 1, 2]))
        return vals.to_numpy(dtype=float), "condition_label"

    if "condition_state" in raw_df.columns:
        mapped = raw_df["condition_state"].fillna("").astype(str).str.strip().str.title().map({"Good": 0.0, "Fair": 1.0, "Poor": 2.0})
        return mapped.to_numpy(dtype=float), "condition_state"

    return None, ""


def _derive_harmonised_features(work_df: pd.DataFrame, reference_year: int) -> pd.DataFrame:
    """Derive Stage 3 harmonised features from raw NBI columns (zero leakage columns)."""
    df = work_df.copy()
    df["YEAR"] = int(reference_year)
    df["bridge_id"] = (
        df["STATE_CODE_001"].fillna("").astype(str).str.strip()
        + "_"
        + df["STRUCTURE_NUMBER_008"].fillna("").astype(str).str.strip()
    )

    for col in NUMERIC_RAW_PARSE_COLS:
        df[col] = pd.to_numeric(df[col].astype(str).str.strip(), errors="coerce")

    df["lat_deg"] = _parse_dms_coord(df["LAT_016"], is_lon=False)
    df["lon_deg"] = _parse_dms_coord(df["LONG_017"], is_lon=True)
    df["design_load_code"] = df["DESIGN_LOAD_031"].fillna("").astype(str).str.strip()
    df["is_culvert"] = (df["STRUCTURE_TYPE_043B"] == 19).astype(int)

    df["bridge_age"] = df["YEAR"] - df["YEAR_BUILT_027"]
    rehab_yr = df["YEAR_RECONSTRUCTED_106"].where(df["YEAR_RECONSTRUCTED_106"] > 1800)
    df["has_rehab"] = rehab_yr.notna().astype(int)
    df["years_since_rehab"] = np.where(rehab_yr.notna(), df["YEAR"] - rehab_yr, df["bridge_age"])
    df["truck_adt"] = df["ADT_029"] * (df["PERCENT_ADT_TRUCK_109"].fillna(0.0) / 100.0)
    return df


def _error_response(
    status_code: int,
    message: str,
    reference_year: int,
    steps: Optional[Dict[str, Any]] = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "error",
            "error": message,
            "data_label": "USER_UPLOADED_UNVERIFIED",
            "input_data_label": "USER_UPLOADED_UNVERIFIED",
            "disclaimer": DISCLAIMER,
            "reference_year": reference_year,
            "steps": steps or {},
        },
    )


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "topoae-bridge-upload-api",
        "model": "fleet_boosting_v1",
        "data_label": "REAL_PA_NBI_MODEL_OUTPUT",
        "disclaimer": DISCLAIMER,
    }


@app.post("/api/predict/bridges")
async def predict_bridges(
    file: UploadFile = File(...),
    reference_year: int = Form(2025),
) -> Any:
    if not (MIN_REF_YEAR <= reference_year <= MAX_REF_YEAR):
        return _error_response(
            400,
            f"reference_year must be between {MIN_REF_YEAR} and {MAX_REF_YEAR}, got {reference_year}.",
            reference_year=reference_year,
        )

    raw_bytes = await file.read()
    if len(raw_bytes) == 0:
        return _error_response(400, "Uploaded CSV file is empty.", reference_year=reference_year)
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        return _error_response(
            413,
            f"Uploaded file size ({len(raw_bytes):,} bytes) exceeds the 5 MB ({MAX_UPLOAD_BYTES:,} bytes) limit.",
            reference_year=reference_year,
        )

    try:
        text = raw_bytes.decode("utf-8")
        encoding_used = "utf-8"
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")
        encoding_used = "latin-1"

    lines = text.splitlines()
    raw_data_lines = max(0, len(lines) - 1)

    try:
        raw_df = pd.read_csv(
            io.BytesIO(raw_bytes),
            dtype=str,
            encoding=encoding_used,
            low_memory=False,
            on_bad_lines="skip",
        )
    except Exception as exc:
        return _error_response(400, f"Failed to parse CSV: {exc}", reference_year=reference_year)

    parsed_rows = len(raw_df)
    bad_lines_skipped = max(0, raw_data_lines - parsed_rows)

    if parsed_rows == 0:
        return _error_response(400, "Uploaded CSV contains 0 valid data rows.", reference_year=reference_year)
    if parsed_rows > MAX_UPLOAD_ROWS:
        return _error_response(
            400,
            f"Uploaded CSV has {parsed_rows:,} rows, exceeding the maximum allowed {MAX_UPLOAD_ROWS:,} rows.",
            reference_year=reference_year,
        )

    # Step 1: schema_check (raw NBI columns required to derive model features)
    present_cols = [c for c in REQUIRED_RAW_COLS if c in raw_df.columns]
    missing_cols = [c for c in REQUIRED_RAW_COLS if c not in raw_df.columns]
    if missing_cols:
        schema_step = {
            "status": "error",
            "message": f"Missing {len(missing_cols)} required raw NBI column(s): {', '.join(missing_cols)}",
            "counts": {
                "required": len(REQUIRED_RAW_COLS),
                "present": len(present_cols),
                "missing": len(missing_cols),
            },
            "present_columns": present_cols,
            "missing_columns": missing_cols,
        }
        return _error_response(
            400,
            schema_step["message"],
            reference_year=reference_year,
            steps={"schema_check": schema_step},
        )

    schema_step = {
        "status": "ok",
        "message": f"All {len(REQUIRED_RAW_COLS)} required raw NBI columns present.",
        "counts": {
            "required": len(REQUIRED_RAW_COLS),
            "present": len(present_cols),
            "missing": 0,
        },
        "present_columns": present_cols,
        "missing_columns": [],
    }

    # Extract optional validation labels BEFORE dropping leakage columns (never used as features)
    y_true_arr, label_source = _extract_validation_labels(raw_df)

    # Step 2: leakage_guard
    detected_leak = sorted([c for c in raw_df.columns if c in ALL_LEAKAGE_COLS])
    work_df = raw_df.drop(columns=detected_leak) if detected_leak else raw_df.copy()
    leakage_step = {
        "status": "ok",
        "message": (
            f"Detected and dropped {len(detected_leak)} leakage column(s); never used as features."
            if detected_leak
            else "No target/rating leakage columns detected."
        ),
        "counts": {
            "detected": len(detected_leak),
            "dropped": len(detected_leak),
        },
        "dropped_columns": detected_leak,
    }

    # Derive harmonised features from cleaned raw NBI columns
    derived_df = _derive_harmonised_features(work_df, reference_year=reference_year)

    # Step 3: imputation (using medians/values from fleet_boosting_v1_meta.json)
    meta = _load_meta()
    feature_names = list(meta["feature_names"])
    imputation_values = meta["imputation_values"]
    numeric_cols = set(meta.get("numeric_features", []))
    categorical_cols = set(meta.get("categorical_features", []))

    filled_per_col: Dict[str, int] = {}
    imputed_df = derived_df.copy()
    for col in feature_names:
        if col in numeric_cols:
            s = pd.to_numeric(imputed_df[col], errors="coerce")
            n_miss = int(s.isna().sum())
            imputed_df[col] = s.fillna(float(imputation_values[col]))
            filled_per_col[col] = n_miss
        elif col in categorical_cols:
            s = imputed_df[col]
            n_miss = int(s.isna().sum())
            imputed_df[col] = s.where(s.notna(), str(imputation_values[col])).astype(str)
            filled_per_col[col] = n_miss

    total_filled = int(sum(filled_per_col.values()))
    cols_with_missing = int(sum(1 for cnt in filled_per_col.values() if cnt > 0))
    imputation_step = {
        "status": "ok",
        "message": (
            f"Filled {total_filled} missing value(s) across {cols_with_missing} feature(s) "
            "using saved Stage 3 training medians/defaults."
        ),
        "counts": {
            "total_filled": total_filled,
            "columns_with_missing": cols_with_missing,
        },
        "filled_per_column": filled_per_col,
    }

    # Step 4: prediction (call existing predict() from src/topoae/fleet/predict.py)
    probs_df = predict(imputed_df)
    pred_idx = np.argmax(probs_df.to_numpy(), axis=1)
    pred_classes = [CONDITION_LABELS[int(i)] for i in pred_idx]
    pred_counts = {lbl: int(sum(1 for c in pred_classes if c == lbl)) for lbl in CONDITION_LABELS}
    prediction_step = {
        "status": "ok",
        "message": f"Generated fleet boosting predictions for {len(probs_df)} bridge(s).",
        "counts": {
            "rows_predicted": len(probs_df),
            **pred_counts,
        },
    }

    # Step 5: baseline (Stage 3 Age-Only LogisticRegression)
    age_params = load_age_baseline_params()
    base_probs, base_idx = predict_age_only_baseline(imputed_df["bridge_age"], age_params)
    base_classes = [CONDITION_LABELS[int(i)] for i in base_idx]
    base_counts = {lbl: int(sum(1 for c in base_classes if c == lbl)) for lbl in CONDITION_LABELS}
    baseline_step = {
        "status": "ok",
        "message": f"Computed Age-Only LogisticRegression baseline (reference_year={reference_year}).",
        "counts": {
            "rows_predicted": len(base_classes),
            **base_counts,
        },
        "age_formula": age_params["age_formula"],
    }

    # Step 6: validation (optional post-prediction comparison only)
    if y_true_arr is not None and np.any(~np.isnan(y_true_arr)):
        valid_mask = ~np.isnan(y_true_arr)
        y_true_valid = y_true_arr[valid_mask].astype(int)
        y_pred_valid = pred_idx[valid_mask].astype(int)
        y_base_valid = base_idx[valid_mask].astype(int)
        acc = round(float(accuracy_score(y_true_valid, y_pred_valid)), 4)
        f1 = round(float(f1_score(y_true_valid, y_pred_valid, average="macro", zero_division=0)), 4)
        base_acc = round(float(accuracy_score(y_true_valid, y_base_valid)), 4)
        base_f1 = round(float(f1_score(y_true_valid, y_base_valid, average="macro", zero_division=0)), 4)
        validation_step: Dict[str, Any] = {
            "status": "ok",
            "label": "VALIDATION_ONLY_NOT_USED_FOR_PREDICTION",
            "message": (
                f"Validated against {int(valid_mask.sum())} labeled row(s) from {label_source}: "
                f"Fleet Accuracy={acc:.4f}, Macro F1={f1:.4f}."
            ),
            "counts": {
                "labeled_rows": int(valid_mask.sum()),
                "correct": int(np.sum(y_true_valid == y_pred_valid)),
            },
            "label_source": label_source,
            "accuracy": acc,
            "f1_macro": f1,
            "baseline_accuracy": base_acc,
            "baseline_f1_macro": base_f1,
        }
    else:
        validation_step = {
            "status": "skipped",
            "message": "No BRIDGE_CONDITION or rating-derived label column present; validation skipped.",
            "counts": {
                "labeled_rows": 0,
            },
        }

    records = []
    bridge_ids = imputed_df["bridge_id"].tolist()
    ages = imputed_df["bridge_age"].tolist()
    probs_np = probs_df.to_numpy()
    for i in range(len(probs_df)):
        rec: Dict[str, Any] = {
            "bridge_id": str(bridge_ids[i]),
            "bridge_age": float(ages[i]),
            "p_good": round(float(probs_np[i, 0]), 6),
            "p_fair": round(float(probs_np[i, 1]), 6),
            "p_poor": round(float(probs_np[i, 2]), 6),
            "predicted_class": pred_classes[i],
            "age_only_class": base_classes[i],
            "age_only_p_good": round(float(base_probs[i, 0]), 6),
            "age_only_p_fair": round(float(base_probs[i, 1]), 6),
            "age_only_p_poor": round(float(base_probs[i, 2]), 6),
        }
        if y_true_arr is not None and not np.isnan(y_true_arr[i]):
            rec["recorded_class"] = CONDITION_LABELS[int(y_true_arr[i])]
        records.append(rec)

    return {
        "status": "ok",
        "data_label": "REAL_PA_NBI_MODEL_OUTPUT",
        "input_data_label": "USER_UPLOADED_UNVERIFIED",
        "disclaimer": DISCLAIMER,
        "reference_year": int(reference_year),
        "input_summary": {
            "filename": file.filename or "uploaded.csv",
            "size_bytes": len(raw_bytes),
            "parsed_rows": parsed_rows,
            "bad_lines_skipped": bad_lines_skipped,
            "data_label": "USER_UPLOADED_UNVERIFIED",
        },
        "steps": {
            "schema_check": schema_step,
            "leakage_guard": leakage_step,
            "imputation": imputation_step,
            "prediction": prediction_step,
            "baseline": baseline_step,
            "validation": validation_step,
        },
        "predictions": records,
    }
