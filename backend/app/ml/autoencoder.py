"""
1D Convolutional Autoencoder for Unsupervised Bridge Anomaly Detection.

Trained STRICTLY on healthy baseline vibration windows (`y == 0`) from the
training groups. Baseline reconstruction MSE mean, std, and p95/p99 thresholds
are measured empirically on held-out healthy calibration windows (never hardcoded).

Removed from legacy prototype:
- Hardcoded `_BASELINE_LOSS_STATS = {"mean": 0.000628, "std": 0.000103, "p99": 0.000898}`
- Hardcoded `precursor_confidence = 0.12`
- `generate_baseline_healthy_signals()` (unseeded 32/54 kHz acoustic synthesizer)
"""

from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from sklearn.metrics import f1_score, precision_score, recall_score, roc_auc_score


class Conv1DAutoencoder(nn.Module):
    """
    3-Stage Symmetrical Conv1D Autoencoder trained ONLY on undamaged bridge windows.
    Works for any input sequence length divisible by 8 (e.g. 512 or 2048).
    """

    def __init__(self):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv1d(1, 16, kernel_size=9, stride=2, padding=4),
            nn.BatchNorm1d(16),
            nn.ReLU(inplace=True),
            nn.Conv1d(16, 32, kernel_size=7, stride=2, padding=3),
            nn.BatchNorm1d(32),
            nn.ReLU(inplace=True),
            nn.Conv1d(32, 64, kernel_size=5, stride=2, padding=2),
            nn.BatchNorm1d(64),
            nn.ReLU(inplace=True),
        )
        self.decoder = nn.Sequential(
            nn.ConvTranspose1d(64, 32, kernel_size=5, stride=2, padding=2, output_padding=1),
            nn.BatchNorm1d(32),
            nn.ReLU(inplace=True),
            nn.ConvTranspose1d(32, 16, kernel_size=7, stride=2, padding=3, output_padding=1),
            nn.BatchNorm1d(16),
            nn.ReLU(inplace=True),
            nn.ConvTranspose1d(16, 1, kernel_size=9, stride=2, padding=4, output_padding=1),
            nn.Tanh(),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.decoder(self.encoder(x))


def _prepare_windows_for_ae(windows: np.ndarray) -> torch.Tensor:
    """Scale each window independently to [-1, 1] and reshape to (N, 1, L)."""
    arr = np.asarray(windows, dtype=np.float32)
    if arr.ndim == 1:
        arr = arr[None, :]
    peaks = np.max(np.abs(arr), axis=1, keepdims=True)
    peaks = np.where(peaks > 1e-8, peaks, 1.0)
    normed = arr / peaks
    return torch.tensor(normed[:, np.newaxis, :], dtype=torch.float32)


def compute_window_mse(model: Conv1DAutoencoder, windows: np.ndarray) -> np.ndarray:
    """Compute per-window MSE reconstruction loss."""
    model.eval()
    inp = _prepare_windows_for_ae(windows)
    with torch.no_grad():
        recon = model(inp)
        mse = torch.mean((recon - inp) ** 2, dim=(1, 2)).cpu().numpy()
    return mse.astype(np.float64)


def train_healthy_autoencoder(
    healthy_train_windows: np.ndarray,
    healthy_cal_windows: Optional[np.ndarray] = None,
    epochs: int = 25,
    batch_size: int = 32,
    lr: float = 1e-3,
    seed: int = 42,
) -> Tuple[Conv1DAutoencoder, Dict[str, float]]:
    """
    Train Conv1DAutoencoder strictly on healthy vibration windows and compute
    empirical baseline MSE statistics (mean, std, p95, p99) on held-out healthy
    calibration windows (or healthy_train_windows if cal set is omitted).
    """
    torch.manual_seed(seed)
    np.random.seed(seed)

    X_tensor = _prepare_windows_for_ae(healthy_train_windows)
    generator = torch.Generator().manual_seed(seed)
    loader = torch.utils.data.DataLoader(
        torch.utils.data.TensorDataset(X_tensor),
        batch_size=min(batch_size, len(X_tensor)),
        shuffle=True,
        generator=generator,
    )

    model = Conv1DAutoencoder()
    optimizer = optim.Adam(model.parameters(), lr=lr, weight_decay=1e-5)
    criterion = nn.MSELoss()

    model.train()
    for _ in range(epochs):
        for (bx,) in loader:
            optimizer.zero_grad()
            recon = model(bx)
            loss = criterion(recon, bx)
            loss.backward()
            optimizer.step()

    cal_data = healthy_cal_windows if healthy_cal_windows is not None and len(healthy_cal_windows) > 0 else healthy_train_windows
    cal_losses = compute_window_mse(model, cal_data)

    baseline_stats = {
        "mean": float(np.mean(cal_losses)),
        "std": float(max(np.std(cal_losses), 1e-8)),
        "p95": float(np.percentile(cal_losses, 95.0)),
        "p99": float(np.percentile(cal_losses, 99.0)),
        "n_train_healthy_windows": int(len(healthy_train_windows)),
        "n_cal_healthy_windows": int(len(cal_data)),
    }
    return model, baseline_stats


def evaluate_autoencoder_anomaly(
    model: Conv1DAutoencoder,
    baseline_stats: Dict[str, float],
    test_windows: np.ndarray,
    test_labels: np.ndarray,
) -> Dict[str, Any]:
    """
    Evaluate healthy-trained Autoencoder on binary anomaly detection
    (healthy=0 vs damaged>0) using empirical p95 threshold and ROC-AUC.
    """
    losses = compute_window_mse(model, test_windows)
    y_bin = (np.asarray(test_labels) > 0).astype(int)
    threshold = float(baseline_stats["p95"])
    preds = (losses > threshold).astype(int)

    roc_auc = float(roc_auc_score(y_bin, losses)) if len(np.unique(y_bin)) > 1 else 0.0
    healthy_losses = losses[y_bin == 0]
    damaged_losses = losses[y_bin == 1]

    return {
        "model": "Conv1D_Autoencoder_HealthyOnly",
        "threshold_p95": round(threshold, 6),
        "baseline_mean_mse": round(baseline_stats["mean"], 6),
        "baseline_std_mse": round(baseline_stats["std"], 6),
        "healthy_test_mean_mse": round(float(np.mean(healthy_losses)), 6) if len(healthy_losses) else None,
        "damaged_test_mean_mse": round(float(np.mean(damaged_losses)), 6) if len(damaged_losses) else None,
        "roc_auc": round(roc_auc, 4),
        "binary_f1": round(float(f1_score(y_bin, preds, zero_division=0)), 4),
        "binary_precision": round(float(precision_score(y_bin, preds, zero_division=0)), 4),
        "binary_recall": round(float(recall_score(y_bin, preds, zero_division=0)), 4),
        "n_test_windows": int(len(y_bin)),
    }


def score_window_anomaly(
    model: Conv1DAutoencoder,
    baseline_stats: Dict[str, float],
    waveform: np.ndarray,
) -> Dict[str, Any]:
    """Score a single waveform window against empirically measured healthy baseline stats."""
    loss_val = float(compute_window_mse(model, waveform[None, :])[0])
    mu = float(baseline_stats["mean"])
    sigma = float(max(baseline_stats["std"], 1e-8))
    z_score = (loss_val - mu) / sigma
    is_anomaly = bool(loss_val > baseline_stats["p95"])
    return {
        "model": "Conv1D_Autoencoder_HealthyOnly",
        "mse_reconstruction_loss": round(loss_val, 6),
        "baseline_loss_threshold_p95": round(float(baseline_stats["p95"]), 6),
        "z_score": round(float(z_score), 3),
        "is_anomaly": is_anomaly,
    }


def compute_reconstruction_anomaly(waveform: np.ndarray) -> Dict[str, Any]:
    """[LEGACY] Standalone uncalibrated entrypoint disabled; use train_healthy_autoencoder + score_window_anomaly."""
    raise RuntimeError(
        "[LEGACY] Hardcoded autoencoder baseline stats and synthetic AE signal generator were removed. "
        "Train with `train_healthy_autoencoder` on healthy vibration data and call `score_window_anomaly`."
    )
