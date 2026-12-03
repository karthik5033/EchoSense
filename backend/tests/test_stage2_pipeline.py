"""Stage 2 Tests: Bridge Vibration Signal Pipeline, Baselines, Grouped Splits, and Temp Robustness."""

import logging
import numpy as np
import pytest

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.data import generate_synthetic_beam_dataset
from app.ml.autoencoder import evaluate_autoencoder_anomaly, train_healthy_autoencoder
from app.ml.baselines.bridge_features import extract_bridge_vibration_features
from app.ml.baselines.cnn_1d import train_and_eval_cnn
from app.ml.baselines.conventional_ae import benchmark_noise_resilience, evaluate_conventional_baseline
from app.ml.baselines.lstm_baseline import train_and_eval_lstm
from app.ml.bocd import BOCDetector
from app.ml.classifier import evaluate_rf_classifier, predict_crack_mode
from app.ml.feature_extraction import extract_topological_feature_vector
from app.ml.persistent_homology import compute_persistent_homology
from app.ml.preprocessing import preprocess_vibration_signal
from app.ml.segmentation import segment_vibration_windows
from app.ml.takens import reconstruct_phase_space, select_takens_parameters
from app.ml.vibration_pipeline import run_stage2_signal_pipeline


def test_hardcoded_and_gaussian_blob_paths_removed():
    with pytest.raises(RuntimeError):
        evaluate_rf_classifier()
    with pytest.raises(RuntimeError):
        predict_crack_mode(np.zeros(128))
    with pytest.raises(RuntimeError):
        evaluate_conventional_baseline()
    with pytest.raises(RuntimeError):
        benchmark_noise_resilience()


def test_vibration_preprocessing_takens_and_tda_empty_fix(caplog):
    cfg = load_bridge_config()
    set_global_seeds(42)
    ds = generate_synthetic_beam_dataset(cfg, seed=42)
    rec = ds.records[0]

    clean = preprocess_vibration_signal(rec.signal, sample_rate=rec.sample_rate_hz)
    assert abs(float(np.mean(clean))) < 1e-4
    assert float(np.std(clean)) == pytest.approx(1.0, abs=1e-2)

    wins = segment_vibration_windows(
        clean,
        sample_rate=rec.sample_rate_hz,
        window_size=512,
        step_size=256,
        record_id=rec.record_id,
        damage_label=rec.damage_label,
        is_synthetic=True,
    )
    assert len(wins) >= 5
    assert all(w["group_id"] == rec.record_id for w in wins)

    with caplog.at_level(logging.INFO, logger="topoae.takens"):
        sel = select_takens_parameters([w["window"] for w in wins[:4]], sample_rate=rec.sample_rate_hz, max_delay=30, max_dim=5)
    assert 1 <= sel["delay_lag_tau"] <= 30
    assert 2 <= sel["embedding_dimension"] <= 5
    assert "Takens parameters selected" in caplog.text

    emb = reconstruct_phase_space(wins[0]["window"], tau=sel["delay_lag_tau"], d=sel["embedding_dimension"], max_cloud_points=200)
    ph = compute_persistent_homology(emb["point_cloud"], max_dim=1)
    assert ph["entropy_h0"] > 0.0

    # Verify empty H1 diagram produces exact 128-dim vector without index-shift bug
    v_full = extract_topological_feature_vector(ph["h0_diagram"], ph["h1_diagram"])
    v_empty_h1 = extract_topological_feature_vector(ph["h0_diagram"], [])
    assert v_full.shape == (128,)
    assert v_empty_h1.shape == (128,)
    assert np.allclose(v_full[100:109], v_empty_h1[100:109])  # H0 stats stay at exact same indices

    # Verify persistent homology rejects tiny clouds instead of fabricating diagrams
    with pytest.raises(ValueError):
        compute_persistent_homology(np.zeros((5, 3), dtype=np.float32))


def test_bridge_features_and_baselines_on_real_waveforms():
    cfg = load_bridge_config()
    set_global_seeds(42)
    ds = generate_synthetic_beam_dataset(cfg, seed=42)
    # Take small balanced subset (4 records per state = 16 records)
    subset = []
    for lbl in range(4):
        subset.extend([r for r in ds.records if r.damage_label == lbl][:4])

    X_wins = []
    X_conv = []
    y = []
    for r in subset:
        clean = preprocess_vibration_signal(r.signal, sample_rate=r.sample_rate_hz)
        for w in segment_vibration_windows(clean, r.sample_rate_hz, window_size=512, step_size=256, record_id=r.record_id):
            X_wins.append(w["window"])
            X_conv.append(extract_bridge_vibration_features(w["window"], sample_rate=r.sample_rate_hz))
            y.append(r.damage_label)

    X_wins_arr = np.asarray(X_wins, dtype=np.float32)
    X_conv_arr = np.asarray(X_conv, dtype=np.float32)
    y_arr = np.asarray(y, dtype=np.int64)
    assert X_conv_arr.shape[1] == 22
    assert not np.isnan(X_conv_arr).any()

    # Healthy-only autoencoder
    ae_model, ae_stats = train_healthy_autoencoder(X_wins_arr[y_arr == 0], epochs=3, seed=42)
    ae_eval = evaluate_autoencoder_anomaly(ae_model, ae_stats, X_wins_arr, y_arr)
    assert "roc_auc" in ae_eval and 0.0 <= ae_eval["roc_auc"] <= 1.0

    # CNN & LSTM smoke run on actual waveforms
    cnn_res = train_and_eval_cnn(X_wins_arr, y_arr, X_wins_arr, y_arr, num_classes=4, epochs=2, seed=42)
    lstm_res = train_and_eval_lstm(X_wins_arr, y_arr, X_wins_arr, y_arr, num_classes=4, epochs=2, seed=42)
    assert 0.0 <= cnn_res["f1_macro"] <= 1.0
    assert 0.0 <= lstm_res["f1_macro"] <= 1.0


def test_bocd_detects_step_shift():
    det = BOCDetector(hazard_lambda=50.0, mu0=0.0, kappa0=1.0, alpha0=1.0, beta0=0.01, alarm_threshold=0.5)
    for _ in range(25):
        det.update(0.05)
    probs = []
    for _ in range(15):
        p, _, _ = det.update(1.5)
        probs.append(p)
    assert max(probs) > 0.5


def test_stage2_pipeline_grouped_end_to_end():
    res = run_stage2_signal_pipeline(source="synthetic_beam", save_json=False, max_records=32, epochs=2)
    assert res["is_synthetic"] is True
    assert res["grouped_split_info"]["train_test_group_overlap"] == 0
    assert "TopoAE_RandomForest" in res["grouped_5fold_cv"]
    assert "Conventional_Bridge_Features_RF" in res["grouped_5fold_cv"]
    assert "1D_Residual_CNN" in res["grouped_holdout_comparison"]
    assert "LSTM_Sequence_Baseline" in res["grouped_holdout_comparison"]
    assert "Conv1D_Autoencoder_HealthyOnly" in res["grouped_holdout_comparison"]
    assert "damage_transition" in res["bocd_evaluation"]
    assert "regimes" in res["temperature_robustness"]
