"""
Takens Phase-Space Delay Embedding with AMI & False Nearest Neighbors (FNN).

Selects optimal delay lag `tau` via the first local minimum of Average Mutual
Information (AMI) and minimal embedding dimension `d` via Kennel's FNN algorithm,
logging both parameter choices and their full diagnostic curves.
"""

from __future__ import annotations

import logging
from typing import Dict, List, Optional, Tuple

import numpy as np

logger = logging.getLogger("topoae.takens")


def compute_mutual_information(
    signal: np.ndarray,
    max_delay: int = 40,
    n_bins: int = 32
) -> Tuple[int, List[float]]:
    """
    Computes Average Mutual Information (AMI) across delays tau = 1 ... max_delay.
    Finds the first local minimum (or elbow if monotonic) so embedded coordinates
    are maximally independent without losing dynamical correlation.
    """
    arr = np.asarray(signal, dtype=np.float64).ravel()
    effective_max = min(int(max_delay), max(2, len(arr) // 4))
    if len(arr) < 32:
        raise ValueError(f"Signal too short ({len(arr)} samples) for AMI delay estimation.")

    s_min, s_max = float(np.min(arr)), float(np.max(arr))
    if s_max - s_min < 1e-12:
        return 1, [0.0] * effective_max

    norm_s = (arr - s_min) / (s_max - s_min)
    ami_values: List[float] = []

    for tau in range(1, effective_max + 1):
        x = norm_s[:-tau]
        y = norm_s[tau:]

        hist2d, _, _ = np.histogram2d(x, y, bins=n_bins, range=[[0.0, 1.0], [0.0, 1.0]])
        total = float(np.sum(hist2d))
        if total <= 0:
            ami_values.append(0.0)
            continue
        p_xy = hist2d / total
        p_x = np.sum(p_xy, axis=1, keepdims=True)
        p_y = np.sum(p_xy, axis=0, keepdims=True)

        mask = (p_xy > 0) & (p_x > 0) & (p_y > 0)
        mi = float(np.sum(p_xy[mask] * np.log2(p_xy[mask] / (p_x * p_y)[mask])))
        ami_values.append(round(mi, 5))

    # First local minimum (check tau=1 boundary if AMI already rises at tau=2)
    optimal_tau: Optional[int] = None
    if len(ami_values) >= 2 and ami_values[0] < ami_values[1]:
        optimal_tau = 1
    else:
        for i in range(1, len(ami_values) - 1):
            if ami_values[i] < ami_values[i - 1] and ami_values[i] <= ami_values[i + 1]:
                optimal_tau = i + 1
                break

    # Fallback if AMI decays monotonically: first tau dropping below 1/e of AMI(1)
    if optimal_tau is None:
        thresh = ami_values[0] / np.e if ami_values[0] > 0 else 0.0
        for i, val in enumerate(ami_values):
            if val <= thresh:
                optimal_tau = i + 1
                break
        if optimal_tau is None:
            optimal_tau = int(np.argmin(ami_values)) + 1

    return int(optimal_tau), ami_values


def compute_false_nearest_neighbors(
    signal: np.ndarray,
    delay: int = 4,
    max_dim: int = 6,
    r_tol: float = 15.0,
    a_tol: float = 2.0,
    fnn_threshold: float = 0.05,
) -> Tuple[int, List[float]]:
    """
    Kennel, Brown, and Abarbanel (1992) False Nearest Neighbors (FNN) algorithm.
    Finds the minimal embedding dimension d >= 2 where false neighbor ratio < fnn_threshold.
    """
    arr = np.asarray(signal, dtype=np.float64).ravel()
    if len(arr) < 64:
        raise ValueError(f"Signal too short ({len(arr)} samples) for FNN estimation.")

    ra = float(np.std(arr))
    if ra < 1e-12:
        return 3, [0.0] * max_dim

    fnn_ratios: List[float] = []
    for d in range(1, max_dim + 1):
        n_vectors = len(arr) - d * delay
        if n_vectors < 30:
            break

        emb_d = np.column_stack([arr[i * delay: i * delay + n_vectors] for i in range(d)])
        sub_n = min(300, n_vectors)
        sub_indices = np.linspace(0, n_vectors - 1, sub_n, dtype=int)

        false_count = 0
        valid_count = 0
        for idx in sub_indices:
            diffs = emb_d - emb_d[idx]
            dists = np.linalg.norm(diffs, axis=1)
            dists[idx] = np.inf
            nn_idx = int(np.argmin(dists))
            r_d = float(dists[nn_idx])
            if r_d <= 1e-12:
                continue

            valid_count += 1
            diff_next = abs(float(arr[idx + d * delay] - arr[nn_idx + d * delay]))
            cond1 = (diff_next / r_d) > r_tol
            r_next = np.sqrt(r_d ** 2 + diff_next ** 2)
            cond2 = (r_next / ra) > a_tol
            if cond1 or cond2:
                false_count += 1

        ratio = float(round(false_count / max(1, valid_count), 4))
        fnn_ratios.append(ratio)

    if not fnn_ratios:
        return 3, []

    optimal_d: Optional[int] = None
    for i, r in enumerate(fnn_ratios):
        dim_candidate = i + 1
        if dim_candidate >= 2 and r < fnn_threshold:
            optimal_d = dim_candidate
            break

    if optimal_d is None:
        # Choose dimension >= 2 with lowest false-neighbor ratio
        if len(fnn_ratios) >= 2:
            optimal_d = int(np.argmin(fnn_ratios[1:])) + 2
        else:
            optimal_d = 2

    return int(optimal_d), fnn_ratios


def takens_embedding(signal: np.ndarray, delay: int = 4, dim: int = 3) -> np.ndarray:
    """
    Constructs the reconstructed state-space trajectory:
    x_n = [s(n), s(n + tau), s(n + 2*tau), ..., s(n + (d-1)*tau)]
    """
    arr = np.asarray(signal, dtype=np.float32).ravel()
    n_pts = len(arr) - (dim - 1) * delay
    if n_pts <= 0:
        raise ValueError(
            f"Signal length {len(arr)} too short for Takens embedding with delay={delay}, dim={dim}."
        )

    trajectory = np.column_stack([arr[i * delay: i * delay + n_pts] for i in range(dim)])
    return trajectory.astype(np.float32)


def farthest_point_subsampling(point_cloud: np.ndarray, n_samples: int = 400) -> np.ndarray:
    """
    Deterministic Min-Max Landmark Farthest Point Sampling (FPS) starting from index 0
    to bound Vietoris-Rips filtration complexity.
    """
    n_pts = len(point_cloud)
    if n_pts <= n_samples:
        return point_cloud

    if n_pts > 3000:
        stride = n_pts // 2500
        point_cloud = point_cloud[::stride]
        n_pts = len(point_cloud)
        if n_pts <= n_samples:
            return point_cloud

    sampled_indices = np.empty(n_samples, dtype=np.int32)
    sampled_indices[0] = 0
    diff = point_cloud - point_cloud[0]
    distances = np.sum(diff * diff, axis=1)

    for i in range(1, n_samples):
        farthest_idx = int(np.argmax(distances))
        sampled_indices[i] = farthest_idx
        diff = point_cloud - point_cloud[farthest_idx]
        new_dists = np.sum(diff * diff, axis=1)
        distances = np.minimum(distances, new_dists)

    return point_cloud[sampled_indices]


def select_takens_parameters(
    signals: List[np.ndarray],
    sample_rate: float = 200.0,
    max_delay: int = 40,
    max_dim: int = 6,
) -> Dict[str, object]:
    """
    Select global Takens (tau, d) across a collection of healthy training windows
    using median AMI first-minimum and median FNN minimal dimension, logging choices.
    """
    taus: List[int] = []
    dims: List[int] = []
    ami_curves: List[List[float]] = []
    fnn_curves: List[List[float]] = []

    for sig in signals:
        t_opt, ami_vals = compute_mutual_information(sig, max_delay=max_delay)
        d_opt, fnn_vals = compute_false_nearest_neighbors(sig, delay=t_opt, max_dim=max_dim)
        taus.append(t_opt)
        dims.append(d_opt)
        ami_curves.append(ami_vals)
        fnn_curves.append(fnn_vals)

    chosen_tau = int(np.median(taus))
    chosen_dim = int(np.median(dims))
    chosen_dim = max(2, min(chosen_dim, max_dim))

    mean_ami = np.mean(ami_curves, axis=0).round(5).tolist() if ami_curves else []
    min_len = min((len(c) for c in fnn_curves), default=0)
    mean_fnn = (
        np.mean([c[:min_len] for c in fnn_curves], axis=0).round(4).tolist()
        if min_len > 0 else []
    )

    logger.info(
        "Takens parameters selected from %d healthy windows @ %.1f Hz: tau=%d (%.1f ms), dim=%d "
        "(per-window tau range=[%d, %d], dim range=[%d, %d])",
        len(signals),
        sample_rate,
        chosen_tau,
        (chosen_tau / float(sample_rate)) * 1000.0,
        chosen_dim,
        min(taus),
        max(taus),
        min(dims),
        max(dims),
    )

    return {
        "delay_lag_tau": chosen_tau,
        "embedding_dimension": chosen_dim,
        "tau_time_ms": round((chosen_tau / float(sample_rate)) * 1000.0, 2),
        "n_windows_evaluated": len(signals),
        "mean_ami_curve": mean_ami,
        "mean_fnn_curve": mean_fnn,
        "ami_at_tau": float(mean_ami[chosen_tau - 1]) if 0 <= chosen_tau - 1 < len(mean_ami) else None,
        "fnn_at_dim": float(mean_fnn[chosen_dim - 1]) if 0 <= chosen_dim - 1 < len(mean_fnn) else None,
    }


def reconstruct_phase_space(
    signal: np.ndarray,
    tau: int | None = None,
    d: int | None = None,
    sample_rate: float = 200.0,
    max_cloud_points: int = 400,
    max_delay: int = 40,
    max_dim: int = 6,
    scale_unit_rms: bool = True,
) -> dict:
    """
    Takens delay-coordinate embedding with optional AMI/FNN parameter selection,
    RMS-radius normalization (for scale-invariant Vietoris-Rips persistence), and FPS.
    """
    ami_vals: Optional[List[float]] = None
    fnn_vals: Optional[List[float]] = None

    if tau is None or tau <= 0:
        opt_tau, ami_vals = compute_mutual_information(signal, max_delay=max_delay)
        tau = opt_tau
        ami_min: Optional[float] = float(ami_vals[opt_tau - 1]) if opt_tau - 1 < len(ami_vals) else None
    else:
        ami_min = None

    if d is None or d <= 0:
        opt_d, fnn_vals = compute_false_nearest_neighbors(signal, delay=tau, max_dim=max_dim)
        d = opt_d
        fnn_ratio: Optional[float] = float(fnn_vals[opt_d - 1]) if opt_d - 1 < len(fnn_vals) else None
    else:
        fnn_ratio = None

    trajectory = takens_embedding(signal, delay=int(tau), dim=int(d))

    # Normalize attractor radius by RMS norm across coordinates so filtration scale
    # reflects attractor topology rather than arbitrary sensor gain.
    if scale_unit_rms and len(trajectory) > 0:
        centered = trajectory - np.mean(trajectory, axis=0, keepdims=True)
        rms_rad = float(np.sqrt(np.mean(np.sum(centered ** 2, axis=1))))
        if rms_rad > 1e-8:
            trajectory = (centered / rms_rad).astype(np.float32)

    if len(trajectory) > max_cloud_points:
        point_cloud = farthest_point_subsampling(trajectory, n_samples=max_cloud_points)
    else:
        point_cloud = trajectory

    tau_us = float((tau / float(sample_rate)) * 1e6)
    sample_3d = trajectory[:, :3] if trajectory.shape[1] >= 3 else np.pad(trajectory, ((0, 0), (0, 3 - trajectory.shape[1])))
    sample_3d_list = sample_3d[:200].round(4).tolist()

    return {
        "embedding_dimension": int(d),
        "delay_lag_tau": int(tau),
        "tau_time_microsec": round(tau_us, 2),
        "ami_first_min": round(ami_min, 5) if ami_min is not None else None,
        "fnn_false_ratio": round(fnn_ratio, 4) if fnn_ratio is not None else None,
        "ami_curve": ami_vals,
        "fnn_curve": fnn_vals,
        "point_cloud": point_cloud,
        "sample_trajectory_3d": sample_3d_list,
    }
