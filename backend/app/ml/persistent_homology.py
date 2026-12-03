"""
Vietoris-Rips Persistent Homology via Ripser.

Computes H0 (connected components) and H1 (1-dimensional loops/cycles),
persistent entropy, and true Betti peaks across the filtration scale.
Removed hardcoded dummy fallback pairs from the previous acoustic prototype.
"""

from __future__ import annotations

from typing import Any, Dict, List

import numpy as np
import ripser


def _compute_persistence_entropy(dgm: np.ndarray) -> float:
    """Compute normalized Shannon entropy of topological lifetimes (death - birth)."""
    if len(dgm) == 0:
        return 0.0
    lifetimes = np.maximum(0.0, dgm[:, 1] - dgm[:, 0])
    total = float(np.sum(lifetimes))
    if total <= 1e-12:
        return 0.0
    p = lifetimes / total
    p = p[p > 0]
    return float(round(float(-np.sum(p * np.log2(p))), 5))


def _compute_betti_peak(dgm: np.ndarray, n_grid: int = 64) -> int:
    """Compute true maximum Betti number over finite filtration radii."""
    if len(dgm) == 0:
        return 0
    lo = float(np.min(dgm[:, 0]))
    hi = float(np.max(dgm[:, 1]))
    if hi <= lo:
        return len(dgm)
    eps_grid = np.linspace(lo, hi, n_grid)
    counts = [int(np.sum((dgm[:, 0] <= eps) & (eps < dgm[:, 1]))) for eps in eps_grid]
    return max(counts) if counts else 0


def compute_persistent_homology(
    point_cloud: np.ndarray,
    max_dim: int = 1,
    max_pairs: int = 200,
) -> Dict[str, Any]:
    """
    Compute Vietoris-Rips persistent homology across dimensions H0 and H1.

    Raises ValueError if point_cloud has fewer than 10 vertices (never returns
    fabricated persistence pairs).
    """
    cloud = np.asarray(point_cloud, dtype=np.float32)
    if cloud.ndim != 2 or len(cloud) < 10:
        raise ValueError(
            f"Point cloud requires at least 10 points for persistent homology; got shape {cloud.shape}."
        )

    res = ripser.ripser(cloud, maxdim=max_dim)
    dgms = res["dgms"]

    dgm_h0 = dgms[0]
    dgm_h1 = dgms[1] if len(dgms) > 1 else np.empty((0, 2), dtype=np.float32)

    finite_h0 = dgm_h0[np.isfinite(dgm_h0[:, 1])] if len(dgm_h0) > 0 else np.empty((0, 2), dtype=np.float32)
    finite_h1 = dgm_h1[np.isfinite(dgm_h1[:, 1])] if len(dgm_h1) > 0 else np.empty((0, 2), dtype=np.float32)

    # Sort by descending persistence lifetime so top features are preserved if capped
    if len(finite_h0) > 0:
        order0 = np.argsort(finite_h0[:, 1] - finite_h0[:, 0])[::-1]
        finite_h0 = finite_h0[order0]
    if len(finite_h1) > 0:
        order1 = np.argsort(finite_h1[:, 1] - finite_h1[:, 0])[::-1]
        finite_h1 = finite_h1[order1]

    entropy_0 = _compute_persistence_entropy(finite_h0)
    entropy_1 = _compute_persistence_entropy(finite_h1)

    betti_0_peak = _compute_betti_peak(finite_h0)
    betti_1_peak = _compute_betti_peak(finite_h1)

    h0_list: List[List[float]] = [
        [float(round(float(b), 5)), float(round(float(d), 5))]
        for b, d in finite_h0[:max_pairs]
    ]
    h1_list: List[List[float]] = [
        [float(round(float(b), 5)), float(round(float(d), 5))]
        for b, d in finite_h1[:max_pairs]
    ]

    return {
        "h0_diagram": h0_list,
        "h1_diagram": h1_list,
        "entropy_h0": entropy_0,
        "entropy_h1": entropy_1,
        "betti_0_peak": betti_0_peak,
        "betti_1_peak": betti_1_peak,
    }
