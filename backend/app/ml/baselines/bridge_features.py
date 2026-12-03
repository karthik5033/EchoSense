"""
Conventional Bridge Vibration Feature Baseline (Stage 2).

Extracts time-domain and modal/spectral features suited to civil bridge health
monitoring (natural frequencies from Welch PSD peaks, RMS, kurtosis, crest factor,
spectral centroid, bandwidth, entropy, rolloff, and low-frequency band power ratios),
then trains/evaluates a Random Forest baseline using grouped cross-validation.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
from scipy import signal as sp_signal, stats as sp_stats
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedGroupKFold

BRIDGE_FEATURE_NAMES: List[str] = [
    "rms",
    "peak_abs",
    "crest_factor",
    "kurtosis",
    "skewness",
    "zero_crossing_rate",
    "hjorth_mobility",
    "hjorth_complexity",
    "dominant_freq_1_hz",
    "dominant_freq_2_hz",
    "dominant_freq_3_hz",
    "psd_peak_1",
    "psd_peak_2",
    "psd_peak_3",
    "spectral_centroid_hz",
    "spectral_bandwidth_hz",
    "spectral_entropy",
    "spectral_rolloff_85_hz",
    "band_power_0p5_5hz",
    "band_power_5_15hz",
    "band_power_15_35hz",
    "band_power_35_60hz",
]


def extract_bridge_vibration_features(
    window: np.ndarray,
    sample_rate: float = 200.0,
) -> np.ndarray:
    """
    Extract 22 conventional time-domain and modal/spectral vibration features
    from a 1D bridge acceleration window.
    """
    x = np.asarray(window, dtype=np.float64).ravel()
    if len(x) < 16:
        return np.zeros(len(BRIDGE_FEATURE_NAMES), dtype=np.float32)

    # Time-domain statistics
    rms = float(np.sqrt(np.mean(x ** 2)))
    peak_abs = float(np.max(np.abs(x)))
    crest = float(peak_abs / rms) if rms > 1e-12 else 0.0
    kurt = float(sp_stats.kurtosis(x, fisher=True))
    skew = float(sp_stats.skew(x))
    zcr = float(np.mean(np.diff(np.signbit(x)).astype(np.float64)))

    # Hjorth mobility & complexity (standard vibration signal descriptors)
    dx = np.diff(x)
    ddx = np.diff(dx)
    var_x = float(np.var(x)) + 1e-12
    var_dx = float(np.var(dx)) + 1e-12
    var_ddx = float(np.var(ddx)) + 1e-12
    mobility = float(np.sqrt(var_dx / var_x))
    complexity = float(np.sqrt(var_ddx / var_dx) / max(mobility, 1e-12))

    # Welch PSD for modal peak frequencies and spectral distribution
    nperseg = min(len(x), 256)
    freqs, psd = sp_signal.welch(x, fs=sample_rate, nperseg=nperseg, nfft=max(512, nperseg))
    psd_norm = psd / (float(np.sum(psd)) + 1e-12)

    # Top-3 spectral peaks (natural frequency proxies)
    peak_indices, _ = sp_signal.find_peaks(psd, distance=max(1, len(freqs) // 32))
    if len(peak_indices) == 0:
        peak_indices = np.argsort(psd)[::-1][:3]
    else:
        peak_indices = peak_indices[np.argsort(psd[peak_indices])[::-1]]

    dom_freqs = [0.0, 0.0, 0.0]
    dom_pows = [0.0, 0.0, 0.0]
    for i in range(min(3, len(peak_indices))):
        idx = int(peak_indices[i])
        dom_freqs[i] = float(freqs[idx])
        dom_pows[i] = float(psd_norm[idx])

    centroid = float(np.sum(freqs * psd_norm))
    bandwidth = float(np.sqrt(np.sum(((freqs - centroid) ** 2) * psd_norm)))
    p_nz = psd_norm[psd_norm > 1e-15]
    spec_entropy = float(-np.sum(p_nz * np.log2(p_nz)))

    cum_p = np.cumsum(psd_norm)
    rolloff_idx = int(np.searchsorted(cum_p, 0.85))
    rolloff_hz = float(freqs[min(rolloff_idx, len(freqs) - 1)])

    def _band_ratio(lo: float, hi: float) -> float:
        mask = (freqs >= lo) & (freqs < hi)
        return float(np.sum(psd_norm[mask])) if np.any(mask) else 0.0

    feats = [
        rms, peak_abs, crest, kurt, skew, zcr, mobility, complexity,
        dom_freqs[0], dom_freqs[1], dom_freqs[2],
        dom_pows[0], dom_pows[1], dom_pows[2],
        centroid, bandwidth, spec_entropy, rolloff_hz,
        _band_ratio(0.5, 5.0),
        _band_ratio(5.0, 15.0),
        _band_ratio(15.0, 35.0),
        _band_ratio(35.0, 60.0),
    ]
    return np.array(feats, dtype=np.float32)


def evaluate_grouped_bridge_features_rf(
    X_conv: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
    class_names: Optional[List[str]] = None,
    n_splits: int = 5,
    seed: int = 42,
    n_estimators: int = 200,
) -> Dict[str, Any]:
    """Evaluate conventional bridge vibration features + RF under StratifiedGroupKFold."""
    X_arr = np.asarray(X_conv, dtype=np.float32)
    y_arr = np.asarray(y, dtype=np.int64)
    g_arr = np.asarray(groups)

    unique_groups_per_class = min(len(np.unique(g_arr[y_arr == c])) for c in np.unique(y_arr))
    k = max(2, min(int(n_splits), int(unique_groups_per_class)))
    cv = StratifiedGroupKFold(n_splits=k, shuffle=True, random_state=seed)

    y_true_all: List[np.ndarray] = []
    y_pred_all: List[np.ndarray] = []

    for fold_idx, (tr_idx, te_idx) in enumerate(cv.split(X_arr, y_arr, g_arr)):
        assert set(g_arr[tr_idx]).isdisjoint(set(g_arr[te_idx])), "Group leakage detected!"
        rf = RandomForestClassifier(
            n_estimators=n_estimators,
            max_depth=16,
            min_samples_split=3,
            class_weight="balanced",
            random_state=seed + fold_idx,
            n_jobs=-1,
        )
        rf.fit(X_arr[tr_idx], y_arr[tr_idx])
        preds = rf.predict(X_arr[te_idx])
        y_true_all.append(y_arr[te_idx])
        y_pred_all.append(preds)

    y_true = np.concatenate(y_true_all)
    y_pred = np.concatenate(y_pred_all)
    return {
        "model": "Conventional_Bridge_Features_RF",
        "cv_strategy": f"StratifiedGroupKFold(n_splits={k})",
        "feature_count": len(BRIDGE_FEATURE_NAMES),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision_macro": round(float(precision_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_true, y_pred, average="macro", zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(y_true, y_pred).tolist(),
        "class_names": class_names or [str(c) for c in sorted(np.unique(y_arr))],
    }
