"""
LSTM Sequence Baseline for Bridge Vibration Classification (Stage 2).

Processes strided sequence patches of raw 1D vibration windows using a
2-layer LSTM + mean pooling head, trained and evaluated on grouped splits.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score


class VibrationLSTM(nn.Module):
    """2-layer LSTM sequence classifier operating on downsampled/patched vibration windows."""

    def __init__(self, input_dim: int = 8, hidden_dim: int = 64, num_layers: int = 2, num_classes: int = 4):
        super().__init__()
        self.input_dim = input_dim
        self.lstm = nn.LSTM(
            input_size=input_dim,
            hidden_size=hidden_dim,
            num_layers=num_layers,
            batch_first=True,
            dropout=0.2 if num_layers > 1 else 0.0,
        )
        self.head = nn.Sequential(
            nn.Linear(hidden_dim, 32),
            nn.ReLU(inplace=True),
            nn.Dropout(0.2),
            nn.Linear(32, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x shape: (B, L) -> reshape into non-overlapping patches (B, L // input_dim, input_dim)
        b, l = x.shape
        seq_len = l // self.input_dim
        seq = x[:, : seq_len * self.input_dim].view(b, seq_len, self.input_dim)
        out, _ = self.lstm(seq)
        pooled = out.mean(dim=1)
        return self.head(pooled)


def _prepare_lstm_tensor(windows: np.ndarray) -> torch.Tensor:
    arr = np.asarray(windows, dtype=np.float32)
    if arr.ndim == 1:
        arr = arr[None, :]
    peaks = np.max(np.abs(arr), axis=1, keepdims=True)
    peaks = np.where(peaks > 1e-8, peaks, 1.0)
    return torch.tensor(arr / peaks, dtype=torch.float32)


def train_and_eval_lstm(
    X_train: np.ndarray,
    y_train: np.ndarray,
    X_test: np.ndarray,
    y_test: np.ndarray,
    num_classes: int,
    class_names: Optional[List[str]] = None,
    epochs: int = 15,
    batch_size: int = 64,
    lr: float = 3e-3,
    seed: int = 42,
) -> Dict[str, Any]:
    """Train LSTM baseline on vibration train split and evaluate on grouped test split."""
    torch.manual_seed(seed)
    np.random.seed(seed)

    X_tr_t = _prepare_lstm_tensor(X_train)
    y_tr_t = torch.tensor(np.asarray(y_train, dtype=np.int64))
    X_te_t = _prepare_lstm_tensor(X_test)
    y_te = np.asarray(y_test, dtype=np.int64)

    gen = torch.Generator().manual_seed(seed)
    loader = torch.utils.data.DataLoader(
        torch.utils.data.TensorDataset(X_tr_t, y_tr_t),
        batch_size=min(batch_size, len(X_tr_t)),
        shuffle=True,
        generator=gen,
    )

    model = VibrationLSTM(input_dim=16, hidden_dim=64, num_layers=2, num_classes=num_classes)
    optimizer = optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss()

    model.train()
    for _ in range(epochs):
        for bx, by in loader:
            optimizer.zero_grad()
            loss = criterion(model(bx), by)
            loss.backward()
            optimizer.step()

    model.eval()
    with torch.no_grad():
        preds = model(X_te_t).argmax(dim=-1).cpu().numpy()

    return {
        "model": "LSTM_Sequence_Baseline",
        "accuracy": round(float(accuracy_score(y_te, preds)), 4),
        "precision_macro": round(float(precision_score(y_te, preds, average="macro", zero_division=0)), 4),
        "recall_macro": round(float(recall_score(y_te, preds, average="macro", zero_division=0)), 4),
        "f1_macro": round(float(f1_score(y_te, preds, average="macro", zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(y_te, preds).tolist(),
        "class_names": class_names or [str(c) for c in range(num_classes)],
        "trained_model": model,
    }
