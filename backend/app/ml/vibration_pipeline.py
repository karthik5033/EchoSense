"""
Stage 2 Bridge Vibration Topological ML Pipeline.

Executes end-to-end training and evaluation strictly on actual vibration waveforms
(Z24 benchmark or SYNTHETIC Euler-Bernoulli beam), enforcing grouped splits by
`record_id` so windows from the same recording never leak across train and test.

Pipeline:
1. Vibration preprocessing (detrend + zero-phase Butterworth + z-score) across
   the full band and modal sub-bands (adaptively bounded below Nyquist)
2. Sliding-window segmentation with record/group metadata
3. AMI & FNN Takens parameter selection per band on healthy training windows (logged)
4. Ripser persistent homology + topological feature vectorization
5. Grouped 5-fold CV and grouped 80/20 hold-out comparison:
   - TopoAE Random Forest
   - Conventional Bridge Features RF (natural frequencies, RMS, kurtosis, spectral)
   - 1D Residual CNN
   - LSTM Sequence Baseline
   - Healthy-only Conv1D Autoencoder
6. BOCD damage-onset detection on TopoAE precursor stream + temperature-drift control
7. Environmental temperature-variation robustness (train 5-25 C, test <5 C & >25 C)
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold

from app.core.bridge_config import load_bridge_config, resolve_repo_path, set_global_seeds
from app.data import (
    BridgeDataset,
    generate_synthetic_transition_stream,
    load_vibration_dataset,
)
from app.data.beam_simulator import simulate_beam_acceleration
from app.ml.autoencoder import evaluate_autoencoder_anomaly, train_healthy_autoencoder
from app.ml.baselines.bridge_features import (
    evaluate_grouped_bridge_features_rf,
    extract_bridge_vibration_features,
)
from app.ml.baselines.cnn_1d import train_and_eval_cnn
from app.ml.baselines.lstm_baseline import train_and_eval_lstm
from app.ml.bocd import run_bocd_on_stream
from app.ml.classifier import build_rf_classifier, evaluate_grouped_rf
from app.ml.feature_extraction import extract_topological_feature_vector
from app.ml.persistent_homology import compute_persistent_homology
from app.ml.preprocessing import preprocess_vibration_signal
from app.ml.segmentation import segment_vibration_windows
from app.ml.takens import reconstruct_phase_space, select_takens_parameters

logger = logging.getLogger("topoae.pipeline")


def _get_modal_bands(sample_rate_hz: float, config: Dict[str, Any]) -> List[Tuple[str, float, float]]:
    """Define full-band and modal sub-bands safely bounded below Nyquist."""
    sig_cfg = config.get("signal_pipeline", {})
    low_hz = float(sig_cfg.get("bandpass_low_hz", 0.5))
    high_hz = min(float(sig_cfg.get("bandpass_high_hz", 60.0)), 0.42 * float(sample_rate_hz))
    mid_lo = min(8.0, 0.25 * high_hz)
    mid_hi = min(28.0, 0.65 * high_hz)
    return [
        ("full", low_hz, high_hz),
        ("modal_low", low_hz, mid_lo),
        ("modal_mid", mid_lo, mid_hi),
        ("modal_high", mid_hi, high_hz),
    ]


def _compute_multiband_topo_vector(
    band_windows: Dict[str, np.ndarray],
    band_params: Dict[str, Tuple[int, int]],
    sample_rate_hz: float,
    max_cloud_points: int,
) -> Tuple[np.ndarray, float, float, int]:
    """Compute Takens embedding + Ripser PH + 128-dim vector per modal band and concatenate."""
    parts: List[np.ndarray] = []
    full_h0_ent = 0.0
    full_h1_ent = 0.0
    full_b1_peak = 0

    for band_name, win in band_windows.items():
        tau, dim = band_params[band_name]
        emb = reconstruct_phase_space(
            win,
            tau=tau,
            d=dim,
            sample_rate=int(sample_rate_hz),
            max_cloud_points=max_cloud_points,
            scale_unit_rms=True,
        )
        ph = compute_persistent_homology(emb["point_cloud"], max_dim=1)
        vec = extract_topological_feature_vector(ph["h0_diagram"], ph["h1_diagram"], t_max=1.2)
        parts.append(vec)
        if band_name == "full":
            full_h0_ent = float(ph["entropy_h0"])
            full_h1_ent = float(ph["entropy_h1"])
            full_b1_peak = int(ph["betti_1_peak"])

    return np.concatenate(parts).astype(np.float32), full_h0_ent, full_h1_ent, full_b1_peak


def extract_dataset_features(
    dataset: BridgeDataset,
    config: Dict[str, Any],
    max_records: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Preprocess across full + modal sub-bands, segment into windows, select Takens
    (tau, d) via AMI & FNN on healthy training windows, and extract TDA + conventional
    bridge vibration features.
    """
    sig_cfg = config.get("signal_pipeline", {})
    order = int(sig_cfg.get("filter_order", 4))
    win_size = int(sig_cfg.get("window_size_samples", 512))
    step_size = int(sig_cfg.get("window_step_samples", 256))

    takens_cfg = sig_cfg.get("takens", {})
    max_delay = int(takens_cfg.get("max_delay", 40))
    max_dim = int(takens_cfg.get("max_dimension", 6))
    max_cloud_points = int(takens_cfg.get("max_cloud_points", 120))

    records = dataset.records[:max_records] if max_records else dataset.records
    sr_main = float(records[0].sample_rate_hz) if records else 200.0
    bands = _get_modal_bands(sr_main, config)

    band_windows_all: Dict[str, List[np.ndarray]] = {b[0]: [] for b in bands}
    labels: List[int] = []
    groups: List[str] = []
    temps: List[float] = []
    sample_rates: List[float] = []

    for rec in records:
        sr = float(rec.sample_rate_hz)
        per_band_wins: Dict[str, List[Dict[str, Any]]] = {}
        for b_name, lo_hz, hi_hz in bands:
            clean = preprocess_vibration_signal(
                rec.signal,
                sample_rate=sr,
                low_cut_hz=lo_hz,
                high_cut_hz=hi_hz,
                order=order,
                norm_mode="zscore",
            )
            per_band_wins[b_name] = segment_vibration_windows(
                clean,
                sample_rate=sr,
                window_size=win_size,
                step_size=step_size,
                record_id=rec.record_id,
                damage_label=rec.damage_label,
                damage_state=rec.damage_state,
                temperature_c=rec.temperature_c,
                is_synthetic=rec.is_synthetic,
            )

        n_w = len(per_band_wins[bands[0][0]])
        for i in range(n_w):
            for b_name, _, _ in bands:
                band_windows_all[b_name].append(per_band_wins[b_name][i]["window"])
            labels.append(int(rec.damage_label))
            groups.append(str(rec.record_id))
            temps.append(float(rec.temperature_c) if rec.temperature_c is not None else np.nan)
            sample_rates.append(sr)

    X_raw = np.asarray(band_windows_all["full"], dtype=np.float32)
    y = np.asarray(labels, dtype=np.int64)
    g = np.asarray(groups)
    t_arr = np.asarray(temps, dtype=np.float64)

    # Select Takens (tau, d) per band via AMI & FNN on healthy windows only
    healthy_indices = np.where(y == 0)[0]
    if len(healthy_indices) == 0:
        healthy_indices = np.arange(min(24, len(X_raw)))
    sample_idx = healthy_indices[:: max(1, len(healthy_indices) // 20)][:20]

    band_params: Dict[str, Tuple[int, int]] = {}
    takens_details: Dict[str, Any] = {}
    for b_name, lo_hz, hi_hz in bands:
        sel = select_takens_parameters(
            [band_windows_all[b_name][i] for i in sample_idx],
            sample_rate=sr_main,
            max_delay=max_delay,
            max_dim=max_dim,
        )
        band_params[b_name] = (int(sel["delay_lag_tau"]), int(sel["embedding_dimension"]))
        takens_details[b_name] = {
            "band_hz": [round(lo_hz, 2), round(hi_hz, 2)],
            "delay_lag_tau": int(sel["delay_lag_tau"]),
            "embedding_dimension": int(sel["embedding_dimension"]),
            "tau_time_ms": sel["tau_time_ms"],
            "ami_at_tau": sel["ami_at_tau"],
            "fnn_at_dim": sel["fnn_at_dim"],
        }

    X_topo_list: List[np.ndarray] = []
    X_conv_list: List[np.ndarray] = []
    h0_entropies: List[float] = []
    h1_entropies: List[float] = []
    betti1_peaks: List[int] = []

    for i in range(len(X_raw)):
        win_dict = {b_name: band_windows_all[b_name][i] for b_name, _, _ in bands}
        v_topo, e0, e1, b1p = _compute_multiband_topo_vector(
            win_dict, band_params, sample_rates[i], max_cloud_points
        )
        v_conv = extract_bridge_vibration_features(X_raw[i], sample_rate=sample_rates[i])

        X_topo_list.append(v_topo)
        X_conv_list.append(v_conv)
        h0_entropies.append(e0)
        h1_entropies.append(e1)
        betti1_peaks.append(b1p)

    return {
        "X_raw": X_raw,
        "X_topo": np.asarray(X_topo_list, dtype=np.float32),
        "X_conv": np.asarray(X_conv_list, dtype=np.float32),
        "y": y,
        "groups": g,
        "temperatures_c": t_arr,
        "h0_entropy": np.asarray(h0_entropies, dtype=np.float32),
        "h1_entropy": np.asarray(h1_entropies, dtype=np.float32),
        "betti1_peak": np.asarray(betti1_peaks, dtype=np.int32),
        "takens_selection": {
            "primary_full_band": takens_details["full"],
            "per_band": takens_details,
        },
        "band_params": band_params,
        "bands": bands,
        "sample_rate_hz": sr_main,
    }


def _grouped_train_test_indices(
    y: np.ndarray,
    groups: np.ndarray,
    n_splits: int = 5,
    seed: int = 42,
) -> Tuple[np.ndarray, np.ndarray]:
    """Return one leakage-free stratified grouped train/test split (80/20)."""
    unique_per_class = min(len(np.unique(groups[y == c])) for c in np.unique(y))
    k = max(2, min(n_splits, int(unique_per_class)))
    splitter = StratifiedGroupKFold(n_splits=k, shuffle=True, random_state=seed)
    tr_idx, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))
    assert set(groups[tr_idx]).isdisjoint(set(groups[te_idx])), "Group leakage detected!"
    return tr_idx, te_idx


def _eval_rf_on_split(
    X_tr: np.ndarray,
    y_tr: np.ndarray,
    X_te: np.ndarray,
    y_te: np.ndarray,
    model_name: str,
    class_names: List[str],
    seed: int = 42,
) -> Dict[str, Any]:
    clf = build_rf_classifier(n_estimators=200, seed=seed)
    clf.fit(X_tr, y_tr)
    preds = clf.predict(X_te)
    return {
        "model": model_name,
        "accuracy": round(float(accuracy_score(y_te, preds)), 4),
        "precision_macro": round(float(precision_score(y_te, preds, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_te, preds, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_te, preds, average="macro", zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(y_te, preds).tolist(),
        "class_names": class_names,
        "n_test_windows": int(len(y_te)),
    }


def _stream_to_precursor_series(
    signal: np.ndarray,
    sample_rate_hz: float,
    bands: List[Tuple[str, float, float]],
    band_params: Dict[str, Tuple[int, int]],
    topo_clf: Any,
    filter_order: int = 4,
    win_size: int = 400,
    step: int = 100,
    max_cloud_points: int = 120,
) -> Tuple[np.ndarray, List[float]]:
    """Compute sliding-window TopoAE damage precursor probability stream 1 - P(healthy)."""
    per_band_clean = {
        b_name: preprocess_vibration_signal(
            signal, sample_rate=sample_rate_hz, low_cut_hz=lo_hz, high_cut_hz=hi_hz, order=filter_order, norm_mode="zscore"
        )
        for b_name, lo_hz, hi_hz in bands
    }
    n = len(per_band_clean[bands[0][0]])
    scores: List[float] = []
    end_times: List[float] = []

    for start in range(0, n - win_size + 1, step):
        win_dict = {b_name: arr[start: start + win_size] for b_name, arr in per_band_clean.items()}
        v_topo, _, _, _ = _compute_multiband_topo_vector(win_dict, band_params, sample_rate_hz, max_cloud_points)
        probs = topo_clf.predict_proba(v_topo.reshape(1, -1))[0]
        # Healthy class index is 0 -> precursor damage probability = 1 - P(class == 0)
        p_dmg = float(1.0 - probs[0])
        scores.append(p_dmg)
        end_times.append((start + win_size) / float(sample_rate_hz))

    return np.asarray(scores, dtype=np.float64), end_times


def evaluate_bocd_damage_and_temperature(
    config: Dict[str, Any],
    bands: List[Tuple[str, float, float]],
    band_params: Dict[str, Tuple[int, int]],
    topo_clf: Any,
    seed: int = 42,
) -> Dict[str, Any]:
    """
    Evaluate BOCD on the TopoAE damage-precursor stream across:
    1. A transition stream (20s healthy -> 20s 25% stiffness reduction)
    2. An undamaged temperature-sweep stream (-5 C -> +35 C)
    """
    sig_cfg = config.get("signal_pipeline", {})
    bocd_cfg = sig_cfg.get("bocd", {})
    hazard_lambda = float(bocd_cfg.get("hazard_lambda", 50.0))
    alarm_thresh = float(bocd_cfg.get("alarm_threshold", 0.65))
    max_cloud_points = int(sig_cfg.get("takens", {}).get("max_cloud_points", 120))
    filter_order = int(sig_cfg.get("filter_order", 4))
    win_size = int(sig_cfg.get("window_size_samples", 512))
    step = max(64, int(sig_cfg.get("window_step_samples", 256)) // 2)

    trans = generate_synthetic_transition_stream(
        config=config,
        pre_damage_sec=20.0,
        post_damage_sec=20.0,
        stiffness_reduction=0.25,
        temperature_c=20.0,
        seed=seed,
    )
    sr = float(trans["sample_rate_hz"])
    dmg_series, win_end_times = _stream_to_precursor_series(
        trans["signal"], sr, bands, band_params, topo_clf,
        filter_order=filter_order, win_size=win_size, step=step, max_cloud_points=max_cloud_points,
    )

    bocd_dmg = run_bocd_on_stream(dmg_series, hazard_lambda=hazard_lambda, alarm_threshold=alarm_thresh)
    onset_t = float(trans["onset_time_sec"])
    alarm_times = [win_end_times[s] for s in bocd_dmg["alarm_steps"] if s < len(win_end_times)]
    pre_onset_alarms = [t for t in alarm_times if t < onset_t]
    post_onset_alarms = [t for t in alarm_times if t >= onset_t]
    delay_sec = round(post_onset_alarms[0] - onset_t, 3) if post_onset_alarms else None

    # Undamaged temperature drift control stream (-5 C -> +35 C, zero damage)
    beam_cfg = config["data"]["synthetic_beam"]["beam"]
    rng = np.random.default_rng(seed + 777)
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
    drift_series, _ = _stream_to_precursor_series(
        np.concatenate(drift_segs), sr, bands, band_params, topo_clf,
        filter_order=filter_order, win_size=win_size, step=step, max_cloud_points=max_cloud_points,
    )
    bocd_temp = run_bocd_on_stream(drift_series, hazard_lambda=hazard_lambda, alarm_threshold=alarm_thresh)

    return {
        "is_synthetic": True,
        "stream_signal": "TopoAE 1 - P(healthy | v_topo)",
        "damage_transition": {
            "onset_time_sec": onset_t,
            "stiffness_reduction": 0.25,
            "healthy_f1_hz": trans["healthy_natural_freqs_hz"][0],
            "damaged_f1_hz": trans["damaged_natural_freqs_hz"][0],
            "n_steps": bocd_dmg["total_steps"],
            "pre_onset_mean_score": round(float(np.mean(dmg_series[:len(dmg_series) // 2])), 4),
            "post_onset_mean_score": round(float(np.mean(dmg_series[len(dmg_series) // 2:])), 4),
            "alarm_triggered": bocd_dmg["alarm_triggered"],
            "first_post_onset_alarm_sec": round(post_onset_alarms[0], 3) if post_onset_alarms else None,
            "detection_delay_sec": delay_sec,
            "pre_onset_false_alarms": len(pre_onset_alarms),
            "max_changepoint_prob": bocd_dmg["max_changepoint_prob"],
        },
        "healthy_temperature_drift_control": {
            "temperature_sweep_c": [-5.0, 5.0, 15.0, 25.0, 35.0],
            "n_steps": bocd_temp["total_steps"],
            "mean_score": round(float(np.mean(drift_series)), 4),
            "false_alarms_count": len(bocd_temp["alarm_steps"]),
            "max_changepoint_prob": bocd_temp["max_changepoint_prob"],
        },
    }


def evaluate_temperature_robustness(
    extracted: Dict[str, Any],
    class_names: List[str],
    seed: int = 42,
    epochs: int = 12,
) -> Dict[str, Any]:
    """
    Environmental-variation robustness test (inspired by Z24 temperature shifts):
    Train all models ONLY on moderate ambient temperatures [5 C, 25 C], then
    evaluate on unseen extreme Cold (<5 C, freeze stiffening) and Hot (>25 C) records.
    """
    temps = extracted["temperatures_c"]
    valid_temp = ~np.isnan(temps)
    if not np.any(valid_temp):
        return {"skipped": True, "reason": "No temperature metadata available."}

    tr_mask = valid_temp & (temps >= 5.0) & (temps <= 25.0)
    cold_mask = valid_temp & (temps < 5.0)
    hot_mask = valid_temp & (temps > 25.0)
    ext_mask = cold_mask | hot_mask

    if np.sum(tr_mask) == 0 or np.sum(ext_mask) == 0:
        return {"skipped": True, "reason": "Insufficient temperature range for OOD split."}

    assert set(extracted["groups"][tr_mask]).isdisjoint(set(extracted["groups"][ext_mask]))

    X_topo, X_conv, X_raw, y = (
        extracted["X_topo"],
        extracted["X_conv"],
        extracted["X_raw"],
        extracted["y"],
    )
    num_classes = len(np.unique(y))

    topo_clf = build_rf_classifier(n_estimators=200, seed=seed)
    topo_clf.fit(X_topo[tr_mask], y[tr_mask])

    conv_clf = build_rf_classifier(n_estimators=200, seed=seed)
    conv_clf.fit(X_conv[tr_mask], y[tr_mask])

    cnn_ext = train_and_eval_cnn(
        X_raw[tr_mask], y[tr_mask], X_raw[ext_mask], y[ext_mask],
        num_classes=num_classes, class_names=class_names, epochs=epochs, seed=seed,
    )
    cnn_model = cnn_ext["trained_model"]

    lstm_ext = train_and_eval_lstm(
        X_raw[tr_mask], y[tr_mask], X_raw[ext_mask], y[ext_mask],
        num_classes=num_classes, class_names=class_names, epochs=epochs, seed=seed,
    )
    lstm_model = lstm_ext["trained_model"]

    ae_healthy_tr = X_raw[tr_mask & (y == 0)]
    ae_model, ae_stats = train_healthy_autoencoder(ae_healthy_tr, epochs=epochs, seed=seed)

    import torch
    from app.ml.baselines.cnn_1d import _normalize_windows_tensor
    from app.ml.baselines.lstm_baseline import _prepare_lstm_tensor

    def _score_regime(mask: np.ndarray, regime_name: str) -> Dict[str, Any]:
        if np.sum(mask) == 0:
            return {"regime": regime_name, "n_windows": 0}
        y_m = y[mask]
        p_topo = topo_clf.predict(X_topo[mask])
        p_conv = conv_clf.predict(X_conv[mask])

        cnn_model.eval()
        lstm_model.eval()
        with torch.no_grad():
            p_cnn = cnn_model(_normalize_windows_tensor(X_raw[mask])).argmax(dim=-1).cpu().numpy()
            p_lstm = lstm_model(_prepare_lstm_tensor(X_raw[mask])).argmax(dim=-1).cpu().numpy()

        ae_res = evaluate_autoencoder_anomaly(ae_model, ae_stats, X_raw[mask], y_m)
        return {
            "regime": regime_name,
            "n_windows": int(np.sum(mask)),
            "n_records": int(len(np.unique(extracted["groups"][mask]))),
            "TopoAE_RF_f1": round(float(f1_score(y_m, p_topo, average="macro", zero_division=0)), 4),
            "TopoAE_RF_acc": round(float(accuracy_score(y_m, p_topo)), 4),
            "Conventional_Bridge_RF_f1": round(float(f1_score(y_m, p_conv, average="macro", zero_division=0)), 4),
            "Conventional_Bridge_RF_acc": round(float(accuracy_score(y_m, p_conv)), 4),
            "CNN_1D_f1": round(float(f1_score(y_m, p_cnn, average="macro", zero_division=0)), 4),
            "CNN_1D_acc": round(float(accuracy_score(y_m, p_cnn)), 4),
            "LSTM_f1": round(float(f1_score(y_m, p_lstm, average="macro", zero_division=0)), 4),
            "LSTM_acc": round(float(accuracy_score(y_m, p_lstm)), 4),
            "Autoencoder_roc_auc": ae_res["roc_auc"],
        }

    return {
        "train_temp_range_c": [5.0, 25.0],
        "n_train_windows": int(np.sum(tr_mask)),
        "regimes": {
            "cold_extremes_lt_5C": _score_regime(cold_mask, "cold_<5C"),
            "hot_extremes_gt_25C": _score_regime(hot_mask, "hot_>25C"),
            "all_extremes_combined": _score_regime(ext_mask, "all_extremes"),
        },
    }


def run_stage2_signal_pipeline(
    config: Optional[Dict[str, Any]] = None,
    config_path: Optional[str] = None,
    source: Optional[str] = None,
    save_json: bool = True,
    max_records: Optional[int] = None,
    epochs: int = 15,
) -> Dict[str, Any]:
    """
    Run the complete Stage 2 bridge vibration signal pipeline and return
    reproducible, leakage-free evaluation results.
    """
    t0 = time.perf_counter()
    cfg = config if config is not None else load_bridge_config(config_path)
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)

    dataset = load_vibration_dataset(source=source, config=cfg, seed=seed)
    extracted = extract_dataset_features(dataset, cfg, max_records=max_records)

    X_raw = extracted["X_raw"]
    X_topo = extracted["X_topo"]
    X_conv = extracted["X_conv"]
    y = extracted["y"]
    groups = extracted["groups"]
    num_classes = len(np.unique(y))

    # 1. Grouped 5-fold CV for RF models
    cv_topo = evaluate_grouped_rf(X_topo, y, groups, class_names=dataset.class_names, n_splits=5, seed=seed)
    cv_conv = evaluate_grouped_bridge_features_rf(X_conv, y, groups, class_names=dataset.class_names, n_splits=5, seed=seed)

    # 2. Common grouped 80/20 split across all models (zero window leakage)
    tr_idx, te_idx = _grouped_train_test_indices(y, groups, n_splits=5, seed=seed)
    topo_clf = build_rf_classifier(n_estimators=200, seed=seed)
    topo_clf.fit(X_topo[tr_idx], y[tr_idx])

    holdout_topo = _eval_rf_on_split(
        X_topo[tr_idx], y[tr_idx], X_topo[te_idx], y[te_idx],
        "TopoAE_RandomForest", dataset.class_names, seed=seed,
    )
    holdout_conv = _eval_rf_on_split(
        X_conv[tr_idx], y[tr_idx], X_conv[te_idx], y[te_idx],
        "Conventional_Bridge_Features_RF", dataset.class_names, seed=seed,
    )
    holdout_cnn = train_and_eval_cnn(
        X_raw[tr_idx], y[tr_idx], X_raw[te_idx], y[te_idx],
        num_classes=num_classes, class_names=dataset.class_names, epochs=epochs, seed=seed,
    )
    holdout_cnn.pop("trained_model", None)

    holdout_lstm = train_and_eval_lstm(
        X_raw[tr_idx], y[tr_idx], X_raw[te_idx], y[te_idx],
        num_classes=num_classes, class_names=dataset.class_names, epochs=epochs, seed=seed,
    )
    holdout_lstm.pop("trained_model", None)

    # Healthy-only Autoencoder: split healthy training groups into 80% fit / 20% calibration
    tr_healthy_mask = y[tr_idx] == 0
    tr_healthy_groups = np.unique(groups[tr_idx][tr_healthy_mask])
    n_cal_groups = max(1, len(tr_healthy_groups) // 5)
    cal_group_set = set(tr_healthy_groups[:n_cal_groups])
    is_cal = np.array([grp in cal_group_set for grp in groups[tr_idx]])

    ae_fit_wins = X_raw[tr_idx][tr_healthy_mask & (~is_cal)]
    ae_cal_wins = X_raw[tr_idx][tr_healthy_mask & is_cal]
    ae_model, ae_stats = train_healthy_autoencoder(ae_fit_wins, ae_cal_wins, epochs=epochs, seed=seed)
    holdout_ae = evaluate_autoencoder_anomaly(ae_model, ae_stats, X_raw[te_idx], y[te_idx])

    # 3. BOCD evaluation on TopoAE precursor stream
    bocd_eval = evaluate_bocd_damage_and_temperature(
        cfg,
        bands=extracted["bands"],
        band_params=extracted["band_params"],
        topo_clf=topo_clf,
        seed=seed,
    )

    # 4. Environmental temperature-variation robustness
    temp_robust = evaluate_temperature_robustness(
        extracted, class_names=dataset.class_names, seed=seed, epochs=max(10, epochs - 3)
    )

    elapsed_sec = round(time.perf_counter() - t0, 2)
    results: Dict[str, Any] = {
        "stage": "stage2_signal_pipeline",
        "is_synthetic": dataset.is_synthetic,
        "dataset_summary": dataset.summary(),
        "seed": seed,
        "elapsed_sec": elapsed_sec,
        "takens_parameters": extracted["takens_selection"],
        "grouped_split_info": {
            "total_windows": int(len(y)),
            "total_records": int(len(np.unique(groups))),
            "train_windows": int(len(tr_idx)),
            "test_windows": int(len(te_idx)),
            "train_test_group_overlap": 0,
        },
        "grouped_5fold_cv": {
            "TopoAE_RandomForest": cv_topo,
            "Conventional_Bridge_Features_RF": cv_conv,
        },
        "grouped_holdout_comparison": {
            "TopoAE_RandomForest": holdout_topo,
            "Conventional_Bridge_Features_RF": holdout_conv,
            "1D_Residual_CNN": holdout_cnn,
            "LSTM_Sequence_Baseline": holdout_lstm,
            "Conv1D_Autoencoder_HealthyOnly": holdout_ae,
        },
        "bocd_evaluation": bocd_eval,
        "temperature_robustness": temp_robust,
    }

    if save_json:
        results_dir = resolve_repo_path(cfg.get("project", {}).get("results_dir", "results"))
        results_dir.mkdir(parents=True, exist_ok=True)
        prefix = "SYNTHETIC_" if dataset.is_synthetic else ""
        out_path = results_dir / f"{prefix}stage2_signal_pipeline.json"
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
        results["saved_json_path"] = str(out_path)

    return results
