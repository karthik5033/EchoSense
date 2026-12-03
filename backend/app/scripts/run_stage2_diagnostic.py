"""
Stage 2 Diagnostic Suite (Zero Test-Split Tuning, Preserves Original Stage 2 Results).

Runs four diagnostics on the Stage 2 bridge vibration dataset:
1. Per-class confusion matrices and per-damage-level F1 for TopoAE RF and Conventional Bridge RF.
2. Feature-group ablations of TopoAE (H0, H1, Landscapes, Betti curves, Persistence Entropy,
   Stats+Entropy, each frequency band individually, and without RMS-radius normalization).
3. Hybrid model (TopoAE + Conventional Bridge Features -> RF) vs each model alone under the
   exact same 5-fold StratifiedGroupKFold CV, grouped 80/20 holdout, and temperature OOD split.
4. BOCD evaluated across 30 independent transition streams (20s healthy -> 20s 25% stiffness loss)
   and 30 independent healthy temperature-drift streams (-5 C -> +35 C).

Saves output to `results/SYNTHETIC_stage2_diagnostic.json` (leaving
`results/SYNTHETIC_stage2_signal_pipeline.json` untouched).
"""

from __future__ import annotations

import json
import logging
import os
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from joblib import Parallel, delayed
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import StratifiedGroupKFold

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.core.bridge_config import load_bridge_config, resolve_repo_path, set_global_seeds
from app.data import generate_synthetic_transition_stream, load_vibration_dataset
from app.data.beam_simulator import simulate_beam_acceleration
from app.ml.baselines.bridge_features import extract_bridge_vibration_features
from app.ml.bocd import run_bocd_on_stream
from app.ml.classifier import build_rf_classifier
from app.ml.feature_extraction import extract_topological_feature_vector
from app.ml.persistent_homology import compute_persistent_homology
from app.ml.preprocessing import preprocess_vibration_signal
from app.ml.segmentation import segment_vibration_windows
from app.ml.takens import reconstruct_phase_space, select_takens_parameters
from app.ml.vibration_pipeline import _get_modal_bands, _grouped_train_test_indices

logger = logging.getLogger("topoae.diagnostic")


def _process_record_features(
    rec_signal: np.ndarray,
    rec_sr: float,
    rec_id: str,
    rec_label: int,
    rec_state: str,
    rec_temp: Optional[float],
    rec_is_synth: bool,
    bands: List[Tuple[str, float, float]],
    band_params: Dict[str, Tuple[int, int]],
    filter_order: int,
    win_size: int,
    step_size: int,
    max_cloud_points: int,
    scale_unit_rms: bool,
    t_max: float,
    compute_conv: bool = True,
) -> Dict[str, Any]:
    """Extract per-window TDA (and optional conventional) features for one recording."""
    per_band_wins: Dict[str, List[Dict[str, Any]]] = {}
    for b_name, lo_hz, hi_hz in bands:
        clean = preprocess_vibration_signal(
            rec_signal,
            sample_rate=rec_sr,
            low_cut_hz=lo_hz,
            high_cut_hz=hi_hz,
            order=filter_order,
            norm_mode="zscore",
        )
        per_band_wins[b_name] = segment_vibration_windows(
            clean,
            sample_rate=rec_sr,
            window_size=win_size,
            step_size=step_size,
            record_id=rec_id,
            damage_label=rec_label,
            damage_state=rec_state,
            temperature_c=rec_temp,
            is_synthetic=rec_is_synth,
        )

    n_w = len(per_band_wins[bands[0][0]])
    topo_rows: List[np.ndarray] = []
    conv_rows: List[np.ndarray] = []
    raw_rows: List[np.ndarray] = []

    for i in range(n_w):
        parts: List[np.ndarray] = []
        for b_name, _, _ in bands:
            w = per_band_wins[b_name][i]["window"]
            tau, dim = band_params[b_name]
            emb = reconstruct_phase_space(
                w,
                tau=tau,
                d=dim,
                sample_rate=int(rec_sr),
                max_cloud_points=max_cloud_points,
                scale_unit_rms=scale_unit_rms,
            )
            ph = compute_persistent_homology(emb["point_cloud"], max_dim=1)
            parts.append(extract_topological_feature_vector(ph["h0_diagram"], ph["h1_diagram"], t_max=t_max))
        topo_rows.append(np.concatenate(parts).astype(np.float32))
        w_full = per_band_wins["full"][i]["window"]
        raw_rows.append(w_full)
        if compute_conv:
            conv_rows.append(extract_bridge_vibration_features(w_full, sample_rate=rec_sr))

    return {
        "topo": topo_rows,
        "conv": conv_rows,
        "raw": raw_rows,
        "y": [int(rec_label)] * n_w,
        "groups": [str(rec_id)] * n_w,
        "temps": [float(rec_temp) if rec_temp is not None else np.nan] * n_w,
    }


def _extract_parallel(
    dataset: Any,
    cfg: Dict[str, Any],
    bands: List[Tuple[str, float, float]],
    band_params: Dict[str, Tuple[int, int]],
    scale_unit_rms: bool = True,
    t_max: float = 1.2,
    compute_conv: bool = True,
    n_jobs: int = 8,
) -> Dict[str, np.ndarray]:
    sig_cfg = cfg.get("signal_pipeline", {})
    order = int(sig_cfg.get("filter_order", 4))
    win_size = int(sig_cfg.get("window_size_samples", 512))
    step_size = int(sig_cfg.get("window_step_samples", 256))
    max_cloud = int(sig_cfg.get("takens", {}).get("max_cloud_points", 120))

    outs = Parallel(n_jobs=n_jobs)(
        delayed(_process_record_features)(
            rec.signal,
            float(rec.sample_rate_hz),
            rec.record_id,
            rec.damage_label,
            rec.damage_state,
            rec.temperature_c,
            rec.is_synthetic,
            bands,
            band_params,
            order,
            win_size,
            step_size,
            max_cloud,
            scale_unit_rms,
            t_max,
            compute_conv,
        )
        for rec in dataset.records
    )

    X_topo = np.asarray([row for o in outs for row in o["topo"]], dtype=np.float32)
    X_raw = np.asarray([row for o in outs for row in o["raw"]], dtype=np.float32)
    y = np.asarray([val for o in outs for val in o["y"]], dtype=np.int64)
    groups = np.asarray([val for o in outs for val in o["groups"]])
    temps = np.asarray([val for o in outs for val in o["temps"]], dtype=np.float64)
    res: Dict[str, np.ndarray] = {
        "X_topo": X_topo,
        "X_raw": X_raw,
        "y": y,
        "groups": groups,
        "temperatures_c": temps,
    }
    if compute_conv:
        res["X_conv"] = np.asarray([row for o in outs for row in o["conv"]], dtype=np.float32)
    return res


def _eval_grouped_cv_detailed(
    X: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
    class_names: List[str],
    model_name: str,
    n_splits: int = 5,
    seed: int = 42,
) -> Dict[str, Any]:
    """Run StratifiedGroupKFold CV and return macro metrics, per-class F1, and confusion matrix."""
    cv = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    y_true_all, y_pred_all = [], []
    for fold_idx, (tr_idx, te_idx) in enumerate(cv.split(X, y, groups)):
        assert set(groups[tr_idx]).isdisjoint(set(groups[te_idx]))
        clf = build_rf_classifier(n_estimators=200, seed=seed + fold_idx)
        clf.fit(X[tr_idx], y[tr_idx])
        y_true_all.append(y[te_idx])
        y_pred_all.append(clf.predict(X[te_idx]))

    yt = np.concatenate(y_true_all)
    yp = np.concatenate(y_pred_all)
    per_cls = f1_score(yt, yp, average=None, labels=list(range(len(class_names))), zero_division=0)
    return {
        "model": model_name,
        "n_features": int(X.shape[1]),
        "accuracy": round(float(accuracy_score(yt, yp)), 4),
        "precision_macro": round(float(precision_score(yt, yp, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(yt, yp, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(yt, yp, average="macro", zero_division=0)), 4),
        "per_class_f1": {class_names[i]: round(float(per_cls[i]), 4) for i in range(len(class_names))},
        "confusion_matrix": confusion_matrix(yt, yp, labels=list(range(len(class_names)))).tolist(),
        "class_names": class_names,
    }


def _eval_holdout_detailed(
    X: np.ndarray,
    y: np.ndarray,
    tr_idx: np.ndarray,
    te_idx: np.ndarray,
    class_names: List[str],
    model_name: str,
    seed: int = 42,
) -> Dict[str, Any]:
    clf = build_rf_classifier(n_estimators=200, seed=seed)
    clf.fit(X[tr_idx], y[tr_idx])
    yp = clf.predict(X[te_idx])
    yt = y[te_idx]
    per_cls = f1_score(yt, yp, average=None, labels=list(range(len(class_names))), zero_division=0)
    return {
        "model": model_name,
        "n_features": int(X.shape[1]),
        "accuracy": round(float(accuracy_score(yt, yp)), 4),
        "precision_macro": round(float(precision_score(yt, yp, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(yt, yp, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(yt, yp, average="macro", zero_division=0)), 4),
        "per_class_f1": {class_names[i]: round(float(per_cls[i]), 4) for i in range(len(class_names))},
        "confusion_matrix": confusion_matrix(yt, yp, labels=list(range(len(class_names)))).tolist(),
        "class_names": class_names,
    }


def _build_topo_ablation_slices() -> Dict[str, List[int]]:
    """
    Build exact column index lists for each TopoAE feature group across the 4 bands
    (each band occupies 128 dims:
      0..60:   H1 Persistence Landscapes (3x20)
      60..80:  H0 Betti Curve (20)
      80..100: H1 Betti Curve (20)
      100..109: H0 Stats + Entropy (107 = H0 entropy)
      109..118: H1 Stats + Entropy (116 = H1 entropy)
      118..123: [b0_auc, b1_auc, l1_norm_l1, l1_norm_l2, h1_h0_ratio]
    ).
    """
    band_offsets = [0, 128, 256, 384]

    def _across_bands(local_idxs: List[int]) -> List[int]:
        return [off + idx for off in band_offsets for idx in local_idxs]

    return {
        "Full_TopoAE_4bands": list(range(512)),
        "H0_only": _across_bands(list(range(60, 80)) + list(range(100, 109)) + [118]),
        "H1_only": _across_bands(list(range(0, 60)) + list(range(80, 100)) + list(range(109, 118)) + [119, 120, 121]),
        "Landscapes_only": _across_bands(list(range(0, 60))),
        "Betti_curves_only": _across_bands(list(range(60, 100))),
        "Persistence_entropy_only": _across_bands([107, 116]),
        "Stats_plus_entropy_only": _across_bands(list(range(100, 118))),
        "Band_full_0p5_60Hz_only": list(range(0, 128)),
        "Band_modal_low_0p5_8Hz_only": list(range(128, 256)),
        "Band_modal_mid_8_28Hz_only": list(range(256, 384)),
        "Band_modal_high_28_60Hz_only": list(range(384, 512)),
    }


def _eval_single_bocd_seed(
    seed_i: int,
    cfg: Dict[str, Any],
    bands: List[Tuple[str, float, float]],
    band_params: Dict[str, Tuple[int, int]],
    topo_clf: Any,
    hazard_lambda: float,
    alarm_thresh: float,
    win_size: int,
    step: int,
    max_cloud: int,
    filter_order: int,
) -> Dict[str, Any]:
    """Run BOCD on one transition stream and one healthy temperature-sweep stream."""
    # 1. Damage transition stream (20s healthy -> 20s 25% stiffness loss)
    trans = generate_synthetic_transition_stream(
        config=cfg,
        pre_damage_sec=20.0,
        post_damage_sec=20.0,
        stiffness_reduction=0.25,
        temperature_c=20.0,
        seed=seed_i,
    )
    sr = float(trans["sample_rate_hz"])
    per_band = {
        b_name: preprocess_vibration_signal(
            trans["signal"], sample_rate=sr, low_cut_hz=lo_hz, high_cut_hz=hi_hz, order=filter_order, norm_mode="zscore"
        )
        for b_name, lo_hz, hi_hz in bands
    }
    n = len(per_band[bands[0][0]])
    dmg_scores: List[float] = []
    end_times: List[float] = []
    for s in range(0, n - win_size + 1, step):
        parts = []
        for b_name, _, _ in bands:
            tau, dim = band_params[b_name]
            emb = reconstruct_phase_space(
                per_band[b_name][s: s + win_size],
                tau=tau,
                d=dim,
                sample_rate=int(sr),
                max_cloud_points=max_cloud,
                scale_unit_rms=True,
            )
            ph = compute_persistent_homology(emb["point_cloud"], max_dim=1)
            parts.append(extract_topological_feature_vector(ph["h0_diagram"], ph["h1_diagram"], t_max=1.2))
        v_topo = np.concatenate(parts).astype(np.float32)
        p_dmg = float(1.0 - topo_clf.predict_proba(v_topo.reshape(1, -1))[0][0])
        dmg_scores.append(p_dmg)
        end_times.append((s + win_size) / sr)

    bocd_dmg = run_bocd_on_stream(
        np.asarray(dmg_scores, dtype=np.float64),
        hazard_lambda=hazard_lambda,
        alarm_threshold=alarm_thresh,
    )
    onset_t = float(trans["onset_time_sec"])
    eval_pre_steps = [idx for idx, t in enumerate(end_times) if idx >= 5 and t < onset_t]
    pre_alarms = [end_times[s] for s in bocd_dmg["alarm_steps"] if s < len(end_times) and end_times[s] < onset_t]
    post_alarms = [end_times[s] for s in bocd_dmg["alarm_steps"] if s < len(end_times) and end_times[s] >= onset_t]

    # 2. Healthy-only temperature-sweep stream (-5 C -> +35 C, zero damage)
    beam_cfg = cfg["data"]["synthetic_beam"]["beam"]
    rng = np.random.default_rng(seed_i + 50000)
    drift_segs = []
    for temp_c in [-5.0, 5.0, 15.0, 25.0, 35.0]:
        seg, _ = simulate_beam_acceleration(
            beam_cfg=beam_cfg,
            stiffness_reduction=0.0,
            temperature_c=temp_c,
            snr_db=float(beam_cfg.get("noise_snr_db", 20.0)),
            rng=rng,
            duration_sec=8.0,
        )
        drift_segs.append(seg)
    drift_sig = np.concatenate(drift_segs)
    drift_bands = {
        b_name: preprocess_vibration_signal(
            drift_sig, sample_rate=sr, low_cut_hz=lo_hz, high_cut_hz=hi_hz, order=filter_order, norm_mode="zscore"
        )
        for b_name, lo_hz, hi_hz in bands
    }
    n_d = len(drift_bands[bands[0][0]])
    drift_scores: List[float] = []
    for s in range(0, n_d - win_size + 1, step):
        parts = []
        for b_name, _, _ in bands:
            tau, dim = band_params[b_name]
            emb = reconstruct_phase_space(
                drift_bands[b_name][s: s + win_size],
                tau=tau,
                d=dim,
                sample_rate=int(sr),
                max_cloud_points=max_cloud,
                scale_unit_rms=True,
            )
            ph = compute_persistent_homology(emb["point_cloud"], max_dim=1)
            parts.append(extract_topological_feature_vector(ph["h0_diagram"], ph["h1_diagram"], t_max=1.2))
        v_topo = np.concatenate(parts).astype(np.float32)
        drift_scores.append(float(1.0 - topo_clf.predict_proba(v_topo.reshape(1, -1))[0][0]))

    bocd_healthy = run_bocd_on_stream(
        np.asarray(drift_scores, dtype=np.float64),
        hazard_lambda=hazard_lambda,
        alarm_threshold=alarm_thresh,
    )

    return {
        "seed": seed_i,
        "detected": len(post_alarms) > 0,
        "delay_sec": float(post_alarms[0] - onset_t) if post_alarms else None,
        "n_pre_onset_alarms": len(pre_alarms),
        "n_pre_onset_eval_steps": len(eval_pre_steps),
        "n_healthy_drift_alarms": len(bocd_healthy["alarm_steps"]),
        "n_healthy_drift_eval_steps": max(1, bocd_healthy["total_steps"] - 5),
    }


def run_diagnostic(n_bocd_streams: int = 30, n_jobs: int = 8) -> Dict[str, Any]:
    t0 = time.perf_counter()
    cfg = load_bridge_config()
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)

    dataset = load_vibration_dataset(source="auto", config=cfg, seed=seed)
    sr_main = float(dataset.records[0].sample_rate_hz)
    bands = _get_modal_bands(sr_main, cfg)
    sig_cfg = cfg.get("signal_pipeline", {})
    takens_cfg = sig_cfg.get("takens", {})
    max_delay = int(takens_cfg.get("max_delay", 40))
    max_dim = int(takens_cfg.get("max_dimension", 6))
    win_size = int(sig_cfg.get("window_size_samples", 512))
    step_size = int(sig_cfg.get("window_step_samples", 256))
    order = int(sig_cfg.get("filter_order", 4))

    # Select Takens (tau, d) on healthy training windows (matching Stage 2)
    healthy_recs = [r for r in dataset.records if r.damage_label == 0]
    sample_recs = healthy_recs[:: max(1, len(healthy_recs) // 20)][:20]
    band_params: Dict[str, Tuple[int, int]] = {}
    for b_name, lo_hz, hi_hz in bands:
        wins = [
            preprocess_vibration_signal(r.signal, r.sample_rate_hz, lo_hz, hi_hz, order, "zscore")[:win_size]
            for r in sample_recs
        ]
        sel = select_takens_parameters(wins, sample_rate=sr_main, max_delay=max_delay, max_dim=max_dim)
        band_params[b_name] = (int(sel["delay_lag_tau"]), int(sel["embedding_dimension"]))

    logger.info("Diagnostic extraction (scale_unit_rms=True, t_max=1.2) across %d records...", len(dataset.records))
    ext = _extract_parallel(dataset, cfg, bands, band_params, scale_unit_rms=True, t_max=1.2, compute_conv=True, n_jobs=n_jobs)
    X_topo, X_conv, y, groups, temps = ext["X_topo"], ext["X_conv"], ext["y"], ext["groups"], ext["temperatures_c"]
    X_hybrid = np.hstack([X_topo, X_conv]).astype(np.float32)

    # 1 & 3. Grouped 5-fold CV and 80/20 holdout for TopoAE, Conventional, and Hybrid
    cv_topo = _eval_grouped_cv_detailed(X_topo, y, groups, dataset.class_names, "TopoAE_RandomForest", 5, seed)
    cv_conv = _eval_grouped_cv_detailed(X_conv, y, groups, dataset.class_names, "Conventional_Bridge_Features_RF", 5, seed)
    cv_hybrid = _eval_grouped_cv_detailed(X_hybrid, y, groups, dataset.class_names, "Hybrid_TopoAE_Plus_Conv_RF", 5, seed)

    tr_idx, te_idx = _grouped_train_test_indices(y, groups, n_splits=5, seed=seed)
    ho_topo = _eval_holdout_detailed(X_topo, y, tr_idx, te_idx, dataset.class_names, "TopoAE_RandomForest", seed)
    ho_conv = _eval_holdout_detailed(X_conv, y, tr_idx, te_idx, dataset.class_names, "Conventional_Bridge_Features_RF", seed)
    ho_hybrid = _eval_holdout_detailed(X_hybrid, y, tr_idx, te_idx, dataset.class_names, "Hybrid_TopoAE_Plus_Conv_RF", seed)

    # 2. Ablations on 5-fold StratifiedGroupKFold CV
    ablation_slices = _build_topo_ablation_slices()
    ablation_results: Dict[str, Any] = {}
    for abl_name, col_idxs in ablation_slices.items():
        ablation_results[abl_name] = _eval_grouped_cv_detailed(
            X_topo[:, col_idxs], y, groups, dataset.class_names, f"Ablation_{abl_name}", 5, seed
        )

    # Run without RMS-radius normalization (both t_max=1.2 and t_max=3.5)
    logger.info("Diagnostic extraction without RMS-radius normalization (t_max=1.2 & t_max=3.5)...")
    ext_no_rms_12 = _extract_parallel(dataset, cfg, bands, band_params, scale_unit_rms=False, t_max=1.2, compute_conv=False, n_jobs=n_jobs)
    ablation_results["No_RMS_norm_tmax_1p2"] = _eval_grouped_cv_detailed(
        ext_no_rms_12["X_topo"], y, groups, dataset.class_names, "Ablation_No_RMS_norm_tmax_1p2", 5, seed
    )
    ext_no_rms_35 = _extract_parallel(dataset, cfg, bands, band_params, scale_unit_rms=False, t_max=3.5, compute_conv=False, n_jobs=n_jobs)
    ablation_results["No_RMS_norm_tmax_3p5"] = _eval_grouped_cv_detailed(
        ext_no_rms_35["X_topo"], y, groups, dataset.class_names, "Ablation_No_RMS_norm_tmax_3p5", 5, seed
    )

    # 3b. Temperature OOD split (Train 5-25 C -> Test <5 C, >25 C, Combined)
    tr_mask = (temps >= 5.0) & (temps <= 25.0)
    cold_mask = temps < 5.0
    hot_mask = temps > 25.0
    ext_mask = cold_mask | hot_mask
    assert set(groups[tr_mask]).isdisjoint(set(groups[ext_mask]))

    clf_t = build_rf_classifier(200, seed=seed).fit(X_topo[tr_mask], y[tr_mask])
    clf_c = build_rf_classifier(200, seed=seed).fit(X_conv[tr_mask], y[tr_mask])
    clf_h = build_rf_classifier(200, seed=seed).fit(X_hybrid[tr_mask], y[tr_mask])

    temp_ood: Dict[str, Any] = {}
    for rname, m in [("cold_lt_5C", cold_mask), ("hot_gt_25C", hot_mask), ("all_extremes", ext_mask)]:
        ym = y[m]
        temp_ood[rname] = {
            "n_windows": int(np.sum(m)),
            "TopoAE_RF_acc": round(float(accuracy_score(ym, clf_t.predict(X_topo[m]))), 4),
            "TopoAE_RF_f1": round(float(f1_score(ym, clf_t.predict(X_topo[m]), average="macro", zero_division=0)), 4),
            "Conventional_Bridge_RF_acc": round(float(accuracy_score(ym, clf_c.predict(X_conv[m]))), 4),
            "Conventional_Bridge_RF_f1": round(float(f1_score(ym, clf_c.predict(X_conv[m]), average="macro", zero_division=0)), 4),
            "Hybrid_RF_acc": round(float(accuracy_score(ym, clf_h.predict(X_hybrid[m]))), 4),
            "Hybrid_RF_f1": round(float(f1_score(ym, clf_h.predict(X_hybrid[m]), average="macro", zero_division=0)), 4),
        }

    # 4. BOCD across 30 independent simulated streams (trained ONLY on tr_idx!)
    logger.info("Running BOCD across %d independent simulated transition & healthy streams...", n_bocd_streams)
    bocd_clf = build_rf_classifier(200, seed=seed).fit(X_topo[tr_idx], y[tr_idx])
    bocd_cfg = sig_cfg.get("bocd", {})
    hazard_lambda = float(bocd_cfg.get("hazard_lambda", 50.0))
    alarm_thresh = float(bocd_cfg.get("alarm_threshold", 0.65))
    bocd_step = max(64, step_size // 2)
    max_cloud = int(takens_cfg.get("max_cloud_points", 120))

    bocd_runs = Parallel(n_jobs=n_jobs)(
        delayed(_eval_single_bocd_seed)(
            1000 + i,
            cfg,
            bands,
            band_params,
            bocd_clf,
            hazard_lambda,
            alarm_thresh,
            win_size,
            bocd_step,
            max_cloud,
            order,
        )
        for i in range(n_bocd_streams)
    )

    delays = [r["delay_sec"] for r in bocd_runs if r["detected"] and r["delay_sec"] is not None]
    missed = sum(1 for r in bocd_runs if not r["detected"])
    pre_alarm_streams = sum(1 for r in bocd_runs if r["n_pre_onset_alarms"] > 0)
    total_pre_alarms = sum(r["n_pre_onset_alarms"] for r in bocd_runs)
    total_pre_steps = sum(r["n_pre_onset_eval_steps"] for r in bocd_runs)

    healthy_alarm_streams = sum(1 for r in bocd_runs if r["n_healthy_drift_alarms"] > 0)
    total_healthy_alarms = sum(r["n_healthy_drift_alarms"] for r in bocd_runs)
    total_healthy_steps = sum(r["n_healthy_drift_eval_steps"] for r in bocd_runs)

    bocd_summary = {
        "is_synthetic": True,
        "n_streams": n_bocd_streams,
        "seeds": [1000 + i for i in range(n_bocd_streams)],
        "detected_count": len(delays),
        "missed_detections_count": missed,
        "missed_detection_rate": round(missed / float(n_bocd_streams), 4),
        "detection_delay_sec": {
            "mean": round(float(np.mean(delays)), 4) if delays else None,
            "std": round(float(np.std(delays)), 4) if delays else None,
            "min": round(float(np.min(delays)), 4) if delays else None,
            "max": round(float(np.max(delays)), 4) if delays else None,
        },
        "pre_onset_false_alarm_stream_rate": round(pre_alarm_streams / float(n_bocd_streams), 4),
        "pre_onset_step_false_alarm_rate": round(total_pre_alarms / float(max(1, total_pre_steps)), 4),
        "healthy_temp_drift_false_alarm_stream_rate": round(healthy_alarm_streams / float(n_bocd_streams), 4),
        "healthy_temp_drift_step_false_alarm_rate": round(total_healthy_alarms / float(max(1, total_healthy_steps)), 4),
        "per_stream": bocd_runs,
    }

    results = {
        "stage": "stage2_diagnostic",
        "is_synthetic": dataset.is_synthetic,
        "synthetic_notice": dataset.summary().get("synthetic_notice"),
        "seed": seed,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "band_params": {k: {"tau": v[0], "dim": v[1]} for k, v in band_params.items()},
        "per_class_cv_comparison": {
            "TopoAE_RandomForest": cv_topo,
            "Conventional_Bridge_Features_RF": cv_conv,
            "Hybrid_TopoAE_Plus_Conv_RF": cv_hybrid,
        },
        "per_class_holdout_comparison": {
            "TopoAE_RandomForest": ho_topo,
            "Conventional_Bridge_Features_RF": ho_conv,
            "Hybrid_TopoAE_Plus_Conv_RF": ho_hybrid,
        },
        "topoae_ablations_cv": ablation_results,
        "temperature_ood_hybrid_comparison": temp_ood,
        "bocd_30seed_benchmark": bocd_summary,
    }

    results_dir = resolve_repo_path(cfg.get("project", {}).get("results_dir", "results"))
    results_dir.mkdir(parents=True, exist_ok=True)
    out_path = results_dir / "SYNTHETIC_stage2_diagnostic.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
    results["saved_json_path"] = str(out_path)
    return results


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    res = run_diagnostic()
    print("\n=== STAGE 2 DIAGNOSTIC RESULTS ===")
    print(f"Elapsed: {res['elapsed_sec']}s | Saved: {res['saved_json_path']}")
    print("\n1) Grouped 5-Fold CV Per-Class F1:")
    for name, m in res["per_class_cv_comparison"].items():
        print(f"  {name:32s} | Macro F1={m['f1_macro']:.4f} | Per-Class={m['per_class_f1']}")
        print(f"    CM={m['confusion_matrix']}")
    print("\n2) TopoAE Feature & Normalization Ablations (5-Fold Grouped CV):")
    for abl, m in res["topoae_ablations_cv"].items():
        print(f"  {abl:34s} (dims={m['n_features']:3d}) | Acc={m['accuracy']:.4f} | Macro F1={m['f1_macro']:.4f}")
    print("\n3) Temperature OOD (Train 5-25 C -> Test Extremes):")
    for reg, rm in res["temperature_ood_hybrid_comparison"].items():
        print(f"  {reg:14s} | TopoAE F1={rm['TopoAE_RF_f1']:.4f} | Conv F1={rm['Conventional_Bridge_RF_f1']:.4f} | Hybrid F1={rm['Hybrid_RF_f1']:.4f}")
    print("\n4) BOCD 30-Seed Benchmark:")
    b = {k: v for k, v in res["bocd_30seed_benchmark"].items() if k != "per_stream"}
    print(json.dumps(b, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
