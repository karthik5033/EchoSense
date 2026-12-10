"""
[LEGACY - Acoustic Emission Conventional Baseline]

Kept only for legacy ASTM E1316 AE feature extraction compatibility.
For bridge vibration monitoring, use `app.ml.baselines.bridge_features`.

Removed/quarantined hardcoded/synthetic items:
- Deleted `generate_conventional_benchmark_dataset()` (synthetic uniform feature blobs)
- Deleted `benchmark_noise_resilience()` hardcoded curves
  (`tda_f1_curve = [0.985, 0.962, 0.938, 0.892]`, `conv_f1_curve = [0.941, 0.835, 0.710, 0.524]`,
   and hardcoded `"+70.2%"` string).
"""

import warnings
import numpy as np
from typing import Dict, Any
from scipy import stats as sp_stats

LEGACY_CONVENTIONAL_AE = True

FEATURE_NAMES_18 = [
    "peak_amplitude_v",
    "rise_time_us",
    "duration_us",
    "energy_marse",
    "counts",
    "average_frequency_khz",
    "reverberation_frequency_khz",
    "initiation_frequency_khz",
    "ra_value_ms_v",
    "peak_frequency_khz",
    "centroid_frequency_khz",
    "weighted_peak_frequency_khz",
    "partial_power_low",
    "partial_power_mid",
    "partial_power_high",
    "crest_factor",
    "kurtosis",
    "skewness",
]


def extract_18_conventional_ae_features(
    data: np.ndarray,
    sample_rate: int = 500000,
    threshold_v: float = 0.05
) -> np.ndarray:
    """
    [LEGACY AE] Extracts 18 ASTM E1316 acoustic emission descriptors.
    For bridge vibration, use `extract_bridge_vibration_features`.
    """
    warnings.warn(
        "extract_18_conventional_ae_features is [LEGACY AE]; use bridge_features for bridge vibration.",
        DeprecationWarning,
        stacklevel=2,
    )
    if len(data) == 0:
        return np.zeros(18, dtype=np.float32)

    abs_data = np.abs(data)
    peak_idx = int(np.argmax(abs_data))
    peak_amp = float(abs_data[peak_idx])

    crossings = np.where((data[:-1] < threshold_v) & (data[1:] >= threshold_v))[0]
    first_cross = crossings[0] if len(crossings) > 0 else 0
    last_cross = crossings[-1] if len(crossings) > 0 else len(data) - 1

    dt_us = 1.0e6 / float(sample_rate)
    rise_samples = max(1, peak_idx - first_cross) if peak_idx >= first_cross else 1
    duration_samples = max(1, last_cross - first_cross)

    rise_time_us = float(rise_samples * dt_us)
    duration_us = float(duration_samples * dt_us)
    energy_marse = float(np.sum(abs_data[first_cross:last_cross + 1]) * (1.0 / sample_rate) * 1e3)
    counts = float(len(crossings))

    avg_freq_khz = float((counts / (duration_us * 1e-6)) / 1000.0) if duration_us > 0 else 0.0
    post_peak_crossings = np.sum(crossings > peak_idx)
    post_peak_us = float(max(1, last_cross - peak_idx) * dt_us)
    rev_freq_khz = float((post_peak_crossings / (post_peak_us * 1e-6)) / 1000.0) if post_peak_us > 0 else 0.0

    pre_peak_crossings = np.sum(crossings <= peak_idx)
    init_freq_khz = float((pre_peak_crossings / (rise_time_us * 1e-6)) / 1000.0) if rise_time_us > 0 else 0.0
    ra_value = float((rise_time_us * 1e-3) / peak_amp) if peak_amp > 0 else 0.0

    fft_vals = np.abs(np.fft.rfft(data))
    fft_freqs = np.fft.rfftfreq(len(data), d=1.0 / sample_rate) / 1000.0

    peak_freq_idx = np.argmax(fft_vals[1:]) + 1 if len(fft_vals) > 1 else 0
    peak_freq_khz = float(fft_freqs[peak_freq_idx])

    total_fft_power = np.sum(fft_vals ** 2) + 1e-12
    centroid_freq_khz = float(np.sum(fft_freqs * (fft_vals ** 2)) / total_fft_power)
    weighted_peak_khz = float(np.sqrt(max(0.0, peak_freq_khz * centroid_freq_khz)))

    power_low = float(np.sum(fft_vals[(fft_freqs >= 20) & (fft_freqs < 100)] ** 2) / total_fft_power)
    power_mid = float(np.sum(fft_vals[(fft_freqs >= 100) & (fft_freqs < 200)] ** 2) / total_fft_power)
    power_high = float(np.sum(fft_vals[(fft_freqs >= 200) & (fft_freqs < 400)] ** 2) / total_fft_power)

    rms = float(np.sqrt(np.mean(data ** 2)))
    crest_factor = float(peak_amp / rms) if rms > 0 else 0.0
    kurt = float(sp_stats.kurtosis(data)) if len(data) > 4 else 0.0
    skew = float(sp_stats.skew(data)) if len(data) > 4 else 0.0

    return np.array([
        peak_amp, rise_time_us, duration_us, energy_marse, counts,
        avg_freq_khz, rev_freq_khz, init_freq_khz, ra_value,
        peak_freq_khz, centroid_freq_khz, weighted_peak_khz,
        power_low, power_mid, power_high, crest_factor, kurt, skew,
    ], dtype=np.float32)


def evaluate_conventional_baseline() -> Dict[str, Any]:
    """[LEGACY] Removed synthetic uniform blob evaluation."""
    raise RuntimeError(
        "[LEGACY] Synthetic uniform-blob conventional AE evaluation removed. "
        "Use `app.ml.baselines.bridge_features` on real/simulated vibration waveforms."
    )


def train_or_load_conventional_rf():
    """[LEGACY] Synthetic-blob conventional RF removed; stub kept so app.api.analysis imports."""
    raise RuntimeError(
        "[LEGACY] Synthetic-blob conventional AE random forest was removed. "
        "Use `app.ml.baselines.bridge_features` on real/simulated vibration waveforms."
    )


def benchmark_noise_resilience() -> Dict[str, Any]:
    """[LEGACY] Hardcoded noise resilience curve deleted."""
    raise RuntimeError(
        "[LEGACY] Hardcoded noise-resilience F1 curves were removed. "
        "Run real SNR robustness evaluation via `app.ml.vibration_pipeline`."
    )
