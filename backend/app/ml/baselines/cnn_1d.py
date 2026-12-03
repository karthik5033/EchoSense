"""
1D Residual CNN Baseline for Bridge Vibration Classification (Stage 2).

Trained and evaluated strictly on actual bridge vibration windows (Z24 or SYNTHETIC
Euler-Bernoulli beam) using grouped splits.

Removed from legacy prototype:
- `generate_synthetic_waveforms()` (unseeded 50-180 kHz acoustic burst generator)
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score


class ResidualBlock1D(nn.Module):
    def __init__(self, in_channels: int, out_channels: int, stride: int = 1):
        super().__init__()
        self.conv1 = nn.Conv1d(in_channels, out_channels, kernel_size=7, stride=stride, padding=3)
        self.bn1 = nn.BatchNorm1d(out_channels)
        self.relu = nn.ReLU(inplace=True)
        self.dropout = nn.Dropout(0.25)
        self.conv2 = nn.Conv1d(out_channels, out_channels, kernel_size=7, stride=1, padding=3)
        self.bn2 = nn.BatchNorm1d(out_channels)

        self.shortcut = nn.Sequential()
        if stride != 1 or in_channels != out_channels:
            self.shortcut = nn.Sequential(
                nn.Conv1d(in_channels, out_channels, kernel_size=1, stride=stride),
                nn.BatchNorm1d(out_channels),
            )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        res = self.shortcut(x)
        out = self.relu(self.bn1(self.conv1(x)))
        out = self.dropout(out)
        out = self.bn2(self.conv2(out))
        out += res
        return self.relu(out)


class Vibration1DCNN(nn.Module):
    """4-layer 1D Residual CNN operating on raw vibration windows."""

    def __init__(self, num_classes: int = 4):
        super().__init__()
        self.stem = nn.Sequential(
            nn.Conv1d(1, 32, kernel_size=15, stride=2, padding=7),
            nn.BatchNorm1d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool1d(2),
            nn.Dropout(0.2),
        )
        self.layer1 = ResidualBlock1D(32, 64, stride=2)
        self.layer2 = ResidualBlock1D(64, 128, stride=2)
        self.gap = nn.AdaptiveAvgPool1d(1)
        self.fc = nn.Sequential(
            nn.Linear(128, 64),
            nn.ReLU(inplace=True),
            nn.Dropout(0.25),
            nn.Linear(64, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        feat = self.stem(x)
        feat = self.layer1(feat)
        feat = self.layer2(feat)
        pooled = self.gap(feat).squeeze(-1)
        return self.fc(pooled)


# Alias preserved for backwards-compatible imports
AcousticEmission1DCNN = Vibration1DCNN


def _normalize_windows_tensor(windows: np.ndarray) -> torch.Tensor:
    arr = np.asarray(windows, dtype=np.float32)
    if arr.ndim == 1:
        arr = arr[None, :]
    peaks = np.max(np.abs(arr), axis=1, keepdims=True)
    peaks = np.where(peaks > 1e-8, peaks, 1.0)
    return torch.tensor((arr / peaks)[:, np.newaxis, :], dtype=torch.float32)


def train_and_eval_cnn(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_test: np.ndarray,
    y_test: np.ndarray,
    num_classes: int,
    class_names: Optional[List[str]] = None,
    epochs: int = 15,
    batch_size: int = 64,
    lr: float = 1.5e-3,
    seed: int = 42,
) -> Dict[str, Any]:
    """Train 1D-CNN on vibration train split and evaluate on held-out grouped test split."""
    torch.manual_seed(seed)
    np.random.seed(seed)

    X_tr_t = _normalize_windows_tensor(X_train)
    y_tr_t = torch.tensor(np.asarray(y_train, dtype=np.int64))
    X_te_t = _normalize_windows_tensor(X_test)
    y_te = np.asarray(y_test, dtype=np.int64)

    gen = torch.Generator().manual_seed(seed)
    loader = torch.utils.data.DataLoader(
        torch.utils.data.TensorDataset(X_tr_t, y_tr_t),
        batch_size=min(batch_size, len(X_tr_t)),
        shuffle=True,
        generator=gen,
    )

    model = Vibration1DCNN(num_classes=num_classes)
    optimizer = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss()
    scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, epochs))

    model.train()
    for _ in range(epochs):
        for bx, by in loader:
            optimizer.zero_grad()
            loss = criterion(model(bx), by)
            loss.backward()
            optimizer.step()
        scheduler.step()

    model.eval()
    with torch.no_grad():
        logits = model(X_te_t)
        preds = logits.argmax(dim=-1).cpu().numpy()

    return {
        "model": "1D_Residual_CNN",
        "accuracy": round(float(accuracy_score(y_te, preds)), 4),
        "precision_macro": round(float(precision_score(y_te, preds, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_te, preds, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_te, preds, average="macro", zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(y_te, preds).tolist(),
        "class_names": class_names or [str(c) for c in range(num_classes)],
        "trained_model": model,
    }


def predict_cnn_waveform(waveform: np.ndarray) -> Dict[str, Any]:
    """[LEGACY] Disabled without a waveform-trained bridge model."""
    raise RuntimeError(
        "[LEGACY] Synthetic AE burst 1D-CNN checkpoint loading was removed. "
        "Train and evaluate via `train_and_eval_cnn` on actual vibration waveforms."
    )
