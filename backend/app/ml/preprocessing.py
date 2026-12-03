"""
Signal Preprocessing for Bridge Vibration & (Legacy) Acoustic Signals.

For bridge acceleration time series, `preprocess_vibration_signal` applies:
1. DC offset / linear drift removal
2. Zero-phase 4th-order Butterworth bandpass filtering (default 0.5-60 Hz, safely
   clamped below 0.42 * sample_rate to stay well clear of the Nyquist limit)
3. Amplitude normalization (z-score by default so Takens attractors reflect
   dynamical geometry rather than raw excitation loudness)
"""

import numpy as np
from scipy import signal as sp_signal
from typing import Tuple


def remove_dc_bias(data: np.ndarray) -> np.ndarray:
    """
    Removes DC bias using mean subtraction.
    """
    if len(data) == 0:
        return data
    return (data - np.mean(data)).astype(np.float32)


def butterworth_bandpass(
    data: np.ndarray,
    low_cut_hz: float,
    high_cut_hz: float,
    sample_rate: float,
    order: int = 4
) -> np.ndarray:
    """
    Applies zero-phase forward-backward Butterworth bandpass filter.
    Guarantees zero phase distortion for subsequent Takens delay embedding.
    """
    if len(data) == 0:
        return data

    nyquist = 0.5 * float(sample_rate)
    if nyquist <= 0:
        return data

    # Keep upper cutoff safely below Nyquist (<= 0.85 * Nyquist = 0.425 * fs)
    safe_high_hz = min(float(high_cut_hz), 0.85 * nyquist)
    low = max(1e-4, float(low_cut_hz) / nyquist)
    high = min(0.95, safe_high_hz / nyquist)

    if low >= high or len(data) < max(16, 3 * (2 * order + 1)):
        return np.asarray(data, dtype=np.float32)

    sos = sp_signal.butter(order, [low, high], btype="bandpass", output="sos")
    filtered = sp_signal.sosfiltfilt(sos, np.asarray(data, dtype=np.float64))
    return filtered.astype(np.float32)


def polyphase_resample(
    data: np.ndarray,
    orig_sample_rate: int,
    target_sample_rate: int
) -> np.ndarray:
    """
    Resamples signals using polyphase rational filtering (scipy.signal.resample_poly).
    """
    if orig_sample_rate == target_sample_rate or len(data) == 0:
        return data

    from math import gcd
    g = gcd(int(target_sample_rate), int(orig_sample_rate))
    up = int(target_sample_rate // g)
    down = int(orig_sample_rate // g)

    resampled = sp_signal.resample_poly(data, up, down)
    return resampled.astype(np.float32)


def normalize_signal(data: np.ndarray, mode: str = "peak") -> np.ndarray:
    """
    Normalizes signal amplitudes either by peak value ([-1, 1]) or z-score.
    """
    if len(data) == 0:
        return data
    if mode == "zscore":
        std = float(np.std(data))
        if std < 1e-12:
            return np.zeros_like(data, dtype=np.float32)
        return ((data - np.mean(data)) / std).astype(np.float32)
    else:
        max_abs = float(np.max(np.abs(data)))
        if max_abs < 1e-12:
            return np.zeros_like(data, dtype=np.float32)
        return (data / max_abs).astype(np.float32)


def preprocess_vibration_signal(
    data: np.ndarray,
    sample_rate: float,
    low_cut_hz: float = 0.5,
    high_cut_hz: float = 60.0,
    order: int = 4,
    norm_mode: str = "zscore",
) -> np.ndarray:
    """
    End-to-end preprocessing tuned for continuous bridge acceleration time series:
    DC removal -> detrend -> zero-phase Butterworth bandpass -> normalization.
    """
    arr = np.asarray(data, dtype=np.float64)
    if len(arr) == 0:
        return arr.astype(np.float32)
    detrended = sp_signal.detrend(arr, type="linear")
    filtered = butterworth_bandpass(
        detrended,
        low_cut_hz=low_cut_hz,
        high_cut_hz=high_cut_hz,
        sample_rate=sample_rate,
        order=order,
    )
    return normalize_signal(filtered, mode=norm_mode)
