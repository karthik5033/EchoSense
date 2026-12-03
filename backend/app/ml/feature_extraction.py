"""
Topological Feature Vectorization: Persistence Landscapes, Betti Curves,
Persistence Entropy, and Lifetime Summary Statistics.

Fixes the empty-diagram dimension mismatch bug from the legacy version and
produces a deterministic 128-dimensional topological descriptor vector `v_topo`.
"""

from __future__ import annotations

from typing import List, Optional

import numpy as np


def compute_persistence_landscape(
    dgm: np.ndarray,
    n_layers: int = 5,
    n_bins: int = 50,
    t_min: float = 0.0,
    t_max: float = 1.2,
) -> np.ndarray:
    """
    Compute Bubenik (2015) Persistence Landscapes lambda_k(t) for layers k=1..n_layers.
    """
    t_grid = np.linspace(t_min, t_max, n_bins)
    if len(dgm) == 0:
        return np.zeros((n_layers, n_bins), dtype=np.float32)

    evals = []
    for b, d in dgm:
        if d <= b:
            continue
        curve = np.maximum(0.0, np.minimum(t_grid - b, d - t_grid))
        evals.append(curve)

    if not evals:
        return np.zeros((n_layers, n_bins), dtype=np.float32)

    eval_matrix = np.array(evals, dtype=np.float32)
    sorted_layers = np.sort(eval_matrix, axis=0)[::-1]

    if len(sorted_layers) < n_layers:
        padding = np.zeros((n_layers - len(sorted_layers), n_bins), dtype=np.float32)
        landscape = np.vstack([sorted_layers, padding])
    else:
        landscape = sorted_layers[:n_layers]

    return landscape.astype(np.float32)


def compute_betti_curve(
    dgm: np.ndarray,
    n_bins: int = 20,
    eps_min: float = 0.0,
    eps_max: float = 1.2,
) -> np.ndarray:
    """Compute Betti curve beta(eps) = count of features alive at filtration scale eps."""
    eps_grid = np.linspace(eps_min, eps_max, n_bins)
    if len(dgm) == 0:
        return np.zeros(n_bins, dtype=np.float32)
    births = dgm[:, 0][:, None]
    deaths = dgm[:, 1][:, None]
    counts = np.sum((births <= eps_grid[None, :]) & (eps_grid[None, :] < deaths), axis=0)
    return counts.astype(np.float32)


def _diagram_lifetime_stats(dgm: np.ndarray) -> np.ndarray:
    """
    Return fixed 9-element topological summary for one homological dimension:
    [mean_life, std_life, max_life, sum_life, birth_mean, death_mean, count,
     persistence_entropy, top2_to_top1_ratio].
    """
    if len(dgm) == 0:
        return np.zeros(9, dtype=np.float32)

    lifetimes = np.sort(np.maximum(0.0, dgm[:, 1] - dgm[:, 0]))[::-1]
    total = float(np.sum(lifetimes))
    if total > 1e-12:
        p = lifetimes / total
        p = p[p > 0]
        entropy = float(-np.sum(p * np.log2(p)))
    else:
        entropy = 0.0

    top_ratio = float(lifetimes[1] / lifetimes[0]) if len(lifetimes) >= 2 and lifetimes[0] > 1e-12 else 0.0
    return np.array([
        float(np.mean(lifetimes)),
        float(np.std(lifetimes)),
        float(np.max(lifetimes)),
        total,
        float(np.mean(dgm[:, 0])),
        float(np.mean(dgm[:, 1])),
        float(len(dgm)),
        entropy,
        top_ratio,
    ], dtype=np.float32)


def extract_topological_feature_vector(
    h0_pairs: List[List[float]],
    h1_pairs: List[List[float]],
    t_max: Optional[float] = None,
) -> np.ndarray:
    """
    Combine Persistence Landscapes, Betti curves, Persistence Entropy, and
    lifetime moments into a fixed-length 128-dimensional topological vector:
    - H1 Persistence Landscapes (3 layers x 20 bins = 60 dims)
    - H0 Betti Curve (20 bins = 20 dims)
    - H1 Betti Curve (20 bins = 20 dims)
    - H0 Stats + Entropy (9 dims)
    - H1 Stats + Entropy (9 dims)
    - Betti-0 AUC, Betti-1 AUC, H1/H0 lifetime ratio, total H1 landscape L1/L2 norms + zero-pad -> 128 dims
    """
    dgm0 = np.asarray(h0_pairs, dtype=np.float32) if h0_pairs else np.empty((0, 2), dtype=np.float32)
    dgm1 = np.asarray(h1_pairs, dtype=np.float32) if h1_pairs else np.empty((0, 2), dtype=np.float32)

    # On RMS-normalized Takens clouds, finite deaths typically span [0, 1.2].
    scale_max = float(t_max) if t_max is not None else 1.2

    l1 = compute_persistence_landscape(dgm1, n_layers=3, n_bins=20, t_min=0.0, t_max=scale_max).flatten()  # 60
    b0 = compute_betti_curve(dgm0, n_bins=20, eps_min=0.0, eps_max=scale_max)  # 20
    b1 = compute_betti_curve(dgm1, n_bins=20, eps_min=0.0, eps_max=scale_max)  # 20

    s0 = _diagram_lifetime_stats(dgm0)  # 9
    s1 = _diagram_lifetime_stats(dgm1)  # 9

    b0_auc = float(np.trapezoid(b0, np.linspace(0.0, scale_max, 20)))
    b1_auc = float(np.trapezoid(b1, np.linspace(0.0, scale_max, 20)))
    l1_norm_l1 = float(np.sum(np.abs(l1)))
    l1_norm_l2 = float(np.linalg.norm(l1))
    h1_h0_ratio = float(s1[3] / max(s0[3], 1e-8))

    extras = np.array([b0_auc, b1_auc, l1_norm_l1, l1_norm_l2, h1_h0_ratio], dtype=np.float32)  # 5
    # Total so far: 60 + 20 + 20 + 9 + 9 + 5 = 123 dims; pad cleanly to 128
    v_topo = np.concatenate([l1, b0, b1, s0, s1, extras])
    if len(v_topo) < 128:
        v_topo = np.pad(v_topo, (0, 128 - len(v_topo)), mode="constant")
    else:
        v_topo = v_topo[:128]
    return v_topo.astype(np.float32)
