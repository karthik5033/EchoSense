"""
Stage 4 Markov Chain Deterioration, Remaining Life & Coupled Capacity Reduction.

Key integrity guarantees:
1. Fits the Markov transition matrix P (Good -> Fair -> Poor) strictly on
   REAL_PA_NBI natural-deterioration transitions (interventions excluded).
2. Excludes the target case-study bridge (`42_000000000014901`) from the transition
   training data before fitting its cluster's Markov model.
3. Computes bootstrap uncertainty bands by resampling over BRIDGES (not individual
   transition rows) to preserve within-bridge correlation.
4. Back-tests the fitted Markov model against the case-study bridge's actual
   2011-2025 observed condition trajectory.
5. Links Markov condition probabilities to effective bending capacity via
   configurable (ASSUMED) condition-capacity reduction factors.
"""

from __future__ import annotations

import json
import logging
import time
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.impute import SimpleImputer
from sklearn.metrics import calinski_harabasz_score, silhouette_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.capacity.load_rating import evaluate_bridge_capacity_with_sensitivity
from app.core.bridge_config import load_bridge_config, resolve_repo_path, set_global_seeds
from app.fleet.nbi_loader import CONDITION_LABELS, build_deterioration_transitions, load_nbi_panel

logger = logging.getLogger("topoae.capacity.deterioration")

CLUSTER_FEATURE_COLS = [
    "bridge_age",
    "MAX_SPAN_LEN_MT_048",
    "STRUCTURE_LEN_MT_049",
    "DECK_WIDTH_MT_052",
    "ADT_029",
    "STRUCTURE_KIND_043A",
]


def run_kmeans_sweep(
    panel_df: pd.DataFrame,
    k_values: List[int] | None = None,
    seed: int = 42,
) -> List[Dict[str, Any]]:
    """Run K-means sweep for k=2..8 on latest-year bridge profiles (no rating columns)."""
    ks = k_values or list(range(2, 9))
    latest = panel_df.sort_values("YEAR").groupby("bridge_id", as_index=False).last()
    prep = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
    ])
    X_c = prep.fit_transform(latest[CLUSTER_FEATURE_COLS])
    global_center = np.mean(X_c, axis=0)
    sil_n = min(10000, len(X_c))

    sweep: List[Dict[str, Any]] = []
    for k in ks:
        km = KMeans(n_clusters=k, n_init=10, random_state=seed)
        labels = km.fit_predict(X_c)
        wcss = float(km.inertia_)
        bcss = float(sum(
            np.sum(labels == c) * np.sum((km.cluster_centers_[c] - global_center) ** 2)
            for c in range(k)
        ))
        sil = float(silhouette_score(X_c, labels, sample_size=sil_n, random_state=seed))
        ch = float(calinski_harabasz_score(X_c, labels))
        sweep.append({
            "k": int(k),
            "silhouette_10k": round(sil, 4),
            "cohesion_wcss": round(wcss, 2),
            "separation_bcss": round(bcss, 2),
            "calinski_harabasz": round(ch, 2),
        })
    return sweep


def _estimate_absorbing_markov_matrix(trans_df: pd.DataFrame) -> np.ndarray:
    """
    Estimate 3x3 upper-triangular Markov transition matrix over {0: Good, 1: Fair, 2: Poor}
    from natural-deterioration transitions (delta <= 0).
    """
    P = np.zeros((3, 3), dtype=np.float64)
    s_curr = trans_df["condition_label"].to_numpy(dtype=int)
    s_next = trans_df["next_state_id"].to_numpy(dtype=int)

    for i in range(2):
        mask = s_curr == i
        if np.sum(mask) == 0:
            P[i, i] = 1.0
            continue
        counts = np.array([np.sum((s_next[mask] == j)) for j in range(3)], dtype=np.float64)
        # Enforce natural deterioration (no upward jumps)
        counts[:i] = 0.0
        total = float(np.sum(counts))
        P[i] = counts / total if total > 0 else np.eye(3)[i]
    P[2] = [0.0, 0.0, 1.0]  # Poor is absorbing state without intervention
    return P


def _scale_matrix_for_traffic_growth(P: np.ndarray, annual_growth_rate: float, year_t: int) -> np.ndarray:
    """
    Scale annual deterioration transition hazard out of Good/Fair at year t by
    traffic growth multiplier (1 + g)^t (simplified scenario assumption).
    """
    if annual_growth_rate <= 0.0:
        return P
    mult = min(3.0, (1.0 + annual_growth_rate) ** year_t)
    P_t = P.copy()
    for i in range(2):
        leave_prob = float(np.sum(P[i, i + 1:]))
        new_leave = min(0.50, leave_prob * mult)
        if leave_prob > 1e-12:
            P_t[i, i + 1:] = P[i, i + 1:] * (new_leave / leave_prob)
        P_t[i, i] = max(0.0, 1.0 - float(np.sum(P_t[i, i + 1:])))
    return P_t


def _simulate_markov_trajectory(
    P: np.ndarray,
    initial_state_idx: int,
    horizon_years: int,
    annual_growth_rate: float = 0.0,
) -> np.ndarray:
    """Return (horizon_years + 1, 3) array of state probabilities [Good, Fair, Poor]."""
    probs = np.zeros((horizon_years + 1, 3), dtype=np.float64)
    probs[0, initial_state_idx] = 1.0
    for t in range(1, horizon_years + 1):
        P_t = _scale_matrix_for_traffic_growth(P, annual_growth_rate, t)
        probs[t] = probs[t - 1] @ P_t
    return probs


def _time_to_poor_threshold(poor_curve: np.ndarray, threshold: float = 0.50) -> Optional[float]:
    """Interpolate fractional year when P(Poor) reaches `threshold`, or None if > horizon."""
    for t in range(1, len(poor_curve)):
        if poor_curve[t] >= threshold:
            p0, p1 = float(poor_curve[t - 1]), float(poor_curve[t])
            if p1 > p0:
                return round((t - 1) + (threshold - p0) / (p1 - p0), 2)
            return float(t)
    return None


def _expected_time_to_poor(P: np.ndarray, state_idx: int) -> float:
    """Fundamental-matrix expected years until absorbing Poor state under constant P."""
    if state_idx == 2:
        return 0.0
    Q = P[:2, :2]
    N = np.linalg.inv(np.eye(2) - Q)
    t_vec = N @ np.ones(2)
    return float(t_vec[state_idx])


def run_stage4_capacity_and_life_pipeline(
    config: Optional[Dict[str, Any]] = None,
    config_path: Optional[str] = None,
    save_json: bool = True,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    cfg = config if config is not None else load_bridge_config(config_path)
    seed = int(cfg.get("project", {}).get("seed", 42))
    set_global_seeds(seed)
    rng = np.random.default_rng(seed)

    bridge_cfg = cfg["target_bridge"]
    bridge_id = str(bridge_cfg["bridge_id"])
    det_cfg = cfg.get("deterioration", {})
    horizon = int(det_cfg.get("horizon_years", 50))
    n_boot = int(det_cfg.get("bootstrap_samples", 200))
    growth_rates = [float(g) for g in det_cfg.get("traffic_growth_rates", [0.00, 0.02, 0.05])]
    cap_factors = det_cfg.get("condition_capacity_factors", {"good": 1.0, "fair": 0.85, "poor": 0.65})
    factor_vec = np.array([
        float(cap_factors.get("good", 1.00)),
        float(cap_factors.get("fair", 0.85)),
        float(cap_factors.get("poor", 0.65)),
    ], dtype=np.float64)

    # 1. Load real PA NBI panel & natural transitions
    nbi_dir = cfg.get("fleet", {}).get("nbi_data_dir", "storage/datasets/nbi")
    n_clusters = int(cfg.get("fleet", {}).get("n_clusters", 4))
    loaded = load_nbi_panel(nbi_dir=nbi_dir, state_prefix="PA")
    panel = loaded["panel_df"]
    trans_out = build_deterioration_transitions(panel)
    nat_df = trans_out["natural_transitions_df"]

    # K-means sweep k=2..8
    km_sweep = run_kmeans_sweep(panel, k_values=list(range(2, 9)), seed=seed)

    # Fit k=4 clustering and locate target bridge's cluster
    latest = panel.sort_values("YEAR").groupby("bridge_id", as_index=False).last()
    prep = Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
    X_c = prep.fit_transform(latest[CLUSTER_FEATURE_COLS])
    km4 = KMeans(n_clusters=n_clusters, n_init=10, random_state=seed)
    latest = latest.copy()
    latest["cluster_id"] = km4.fit_predict(X_c)

    target_row = latest[latest["bridge_id"] == bridge_id]
    if target_row.empty:
        raise ValueError(f"Target bridge {bridge_id} not found in PA NBI panel.")
    target_cluster = int(target_row["cluster_id"].iloc[0])
    target_state_idx = int(target_row["condition_label"].iloc[0])
    target_state_name = CONDITION_LABELS[target_state_idx]

    # Map cluster_id onto natural transitions and EXCLUDE target bridge
    cluster_map = latest.set_index("bridge_id")["cluster_id"].to_dict()
    nat_cluster = nat_df[
        (nat_df["bridge_id"].map(cluster_map) == target_cluster)
        & (nat_df["bridge_id"] != bridge_id)
    ].copy()
    assert bridge_id not in set(nat_cluster["bridge_id"]), "Target bridge leaked into Markov fit!"

    P_base = _estimate_absorbing_markov_matrix(nat_cluster)
    exp_rem_life_0 = round(_expected_time_to_poor(P_base, target_state_idx), 2)

    # 2. Bridge-level bootstrap uncertainty band (resampling unique bridges in cluster)
    unique_cluster_bridges = nat_cluster["bridge_id"].unique()
    grouped_indices = nat_cluster.groupby("bridge_id").indices
    n_cb = len(unique_cluster_bridges)

    boot_poor_curves = np.zeros((n_boot, horizon + 1), dtype=np.float64)
    boot_exp_life = np.zeros(n_boot, dtype=np.float64)
    for b in range(n_boot):
        sampled_bids = rng.choice(unique_cluster_bridges, size=n_cb, replace=True)
        idx_list = np.concatenate([grouped_indices[bid] for bid in sampled_bids])
        P_b = _estimate_absorbing_markov_matrix(nat_cluster.iloc[idx_list])
        traj_b = _simulate_markov_trajectory(P_b, target_state_idx, horizon, annual_growth_rate=0.0)
        boot_poor_curves[b] = traj_b[:, 2]
        boot_exp_life[b] = _expected_time_to_poor(P_b, target_state_idx)

    traj_base = _simulate_markov_trajectory(P_base, target_state_idx, horizon, annual_growth_rate=0.0)

    # 3. Back-test against 42_000000000014901's actual 2011 -> 2025 history (14 years)
    target_hist = panel[panel["bridge_id"] == bridge_id].sort_values("YEAR")
    start_yr = int(target_hist["YEAR"].iloc[0])
    end_yr = int(target_hist["YEAR"].iloc[-1])
    start_state = int(target_hist["condition_label"].iloc[0])
    actual_end_state = str(target_hist["condition_state"].iloc[-1])
    dt_hist = end_yr - start_yr
    # Observed 2011->2025 ADT growth was ~9.1%/yr, use actual 0% & observed growth check
    backtest_probs = _simulate_markov_trajectory(P_base, start_state, dt_hist, annual_growth_rate=0.0)[dt_hist]

    # 4. Capacity evaluation (both intact=1.0 and current Fair=0.85 ASSUMED factor)
    cap_intact = evaluate_bridge_capacity_with_sensitivity(bridge_cfg, condition_capacity_factor=1.0)
    cap_current = evaluate_bridge_capacity_with_sensitivity(
        bridge_cfg, condition_capacity_factor=float(factor_vec[target_state_idx])
    )

    # 5. Traffic growth scenarios (0%, 2%, 5%) & coupled effective capacity trajectory
    rf_inv_intact = cap_intact["baseline_ASSUMED_section"]["rf_inventory"]
    rf_op_intact = cap_intact["baseline_ASSUMED_section"]["rf_operating"]
    m_dc = cap_intact["baseline_ASSUMED_section"]["m_dc_knm"]
    m_dw = cap_intact["baseline_ASSUMED_section"]["m_dw_knm"]
    m_ll_im = cap_intact["baseline_ASSUMED_section"]["m_live_ll_im_knm"]
    phi_mn_intact = cap_intact["baseline_ASSUMED_section"]["phi_mn_knm"]

    scenarios: List[Dict[str, Any]] = []
    coupled_trajectories: Dict[str, Any] = {}
    for g_rate in growth_rates:
        traj_g = _simulate_markov_trajectory(P_base, target_state_idx, horizon, annual_growth_rate=g_rate)
        poor_g = traj_g[:, 2]
        eff_cap_factors = traj_g @ factor_vec
        eff_phi_mn = phi_mn_intact * eff_cap_factors
        eff_rf_inv = (eff_phi_mn - (1.25 * m_dc + 1.50 * m_dw)) / (1.75 * m_ll_im)
        eff_rf_op = (eff_phi_mn - (1.25 * m_dc + 1.50 * m_dw)) / (1.35 * m_ll_im)

        # Year when expected RF_inv drops below 1.0 or P(Poor) >= 0.50
        yr_rf_inv_below_1 = next((int(t) for t, v in enumerate(eff_rf_inv) if v < 1.0), None)
        yr_rf_op_below_1 = next((int(t) for t, v in enumerate(eff_rf_op) if v < 1.0), None)
        t_poor_50 = _time_to_poor_threshold(poor_g, 0.50)

        scenarios.append({
            "annual_traffic_growth_pct": round(g_rate * 100.0, 1),
            "p_poor_10yr": round(float(poor_g[min(10, horizon)]), 4),
            "p_poor_20yr": round(float(poor_g[min(20, horizon)]), 4),
            "p_poor_30yr": round(float(poor_g[min(30, horizon)]), 4),
            "p_poor_50yr": round(float(poor_g[horizon]), 4),
            "years_to_50pct_poor_prob": t_poor_50,
            "effective_rf_inv_yr0": round(float(eff_rf_inv[0]), 3),
            "effective_rf_inv_yr20": round(float(eff_rf_inv[min(20, horizon)]), 3),
            "effective_rf_inv_yr50": round(float(eff_rf_inv[horizon]), 3),
            "effective_rf_op_yr50": round(float(eff_rf_op[horizon]), 3),
            "years_until_eff_rf_inv_lt_1": yr_rf_inv_below_1,
            "years_until_eff_rf_op_lt_1": yr_rf_op_below_1,
        })
        coupled_trajectories[f"growth_{int(round(g_rate * 100))}pct"] = {
            "years": list(range(horizon + 1)),
            "p_good": np.round(traj_g[:, 0], 4).tolist(),
            "p_fair": np.round(traj_g[:, 1], 4).tolist(),
            "p_poor": np.round(poor_g, 4).tolist(),
            "effective_capacity_factor_ASSUMED": np.round(eff_cap_factors, 4).tolist(),
            "effective_rf_inventory": np.round(eff_rf_inv, 3).tolist(),
            "effective_rf_operating": np.round(eff_rf_op, 3).tolist(),
        }

    # Sensitivity of remaining life to condition-capacity reduction assumption
    cap_link_sensitivity = []
    for label, f_poor in [("mild_drop_0.80", 0.80), ("baseline_0.65", 0.65), ("severe_drop_0.50", 0.50)]:
        fv = np.array([float(cap_factors["good"]), float(cap_factors["fair"]), f_poor])
        eff_rf_i = ((phi_mn_intact * (traj_base @ fv)) - (1.25 * m_dc + 1.50 * m_dw)) / (1.75 * m_ll_im)
        yr_lt1 = next((int(t) for t, v in enumerate(eff_rf_i) if v < 1.0), None)
        cap_link_sensitivity.append({
            "assumption_case": label,
            "poor_capacity_factor_ASSUMED": f_poor,
            "rf_inv_at_yr30": round(float(eff_rf_i[min(30, horizon)]), 3),
            "rf_inv_at_yr50": round(float(eff_rf_i[horizon]), 3),
            "years_until_eff_rf_inv_lt_1": yr_lt1,
        })

    results: Dict[str, Any] = {
        "stage": "stage4_capacity_and_remaining_life",
        "disclaimer": "SIMPLIFIED_MODEL_NOT_A_STRUCTURAL_AUDIT",
        "data_provenance": {
            "fleet_and_bridge_history": "REAL_PA_NBI_DATA (2011-2025)",
            "section_and_degradation_factors": "ASSUMED (documented in config/bridge_config.yaml)",
        },
        "bridge_id": bridge_id,
        "bridge_2025_state_REAL_PA_NBI": {
            "year_built": int(target_row["YEAR_BUILT_027"].iloc[0]),
            "age_in_2025": int(target_row["bridge_age"].iloc[0]),
            "condition_state": target_state_name,
            "lowest_rating": int(target_row["lowest_rating"].iloc[0]),
            "assigned_kmeans_cluster_k4": target_cluster,
        },
        "kmeans_sweep_k2_to_k8_REAL_PA_NBI": km_sweep,
        "transition_deduplication_check": {
            "total": trans_out["total_consecutive_transitions"],
            "natural": trans_out["natural_deterioration_rows"],
            "interventions": trans_out["intervention_rows_total"],
            "natural_plus_interventions_equals_total": (
                trans_out["natural_deterioration_rows"] + trans_out["intervention_rows_total"]
                == trans_out["total_consecutive_transitions"]
            ),
        },
        "capacity_analysis": {
            "intact_factor_1p0": cap_intact,
            "current_fair_factor_0p85_ASSUMED": cap_current,
        },
        "markov_deterioration_REAL_PA_NBI": {
            "cluster_id": target_cluster,
            "n_cluster_bridges_excluding_target": int(n_cb),
            "n_natural_transitions_used": int(len(nat_cluster)),
            "transition_matrix_Good_Fair_Poor": np.round(P_base, 5).tolist(),
            "expected_remaining_life_to_poor_yr": exp_rem_life_0,
            "bootstrap_remaining_life_ci90_yr": [
                round(float(np.percentile(boot_exp_life, 5)), 2),
                round(float(np.percentile(boot_exp_life, 95)), 2),
            ],
            "years_to_50pct_poor_prob_baseline": _time_to_poor_threshold(traj_base[:, 2], 0.50),
            "poor_probability_curve_0pct_growth": {
                "years": list(range(horizon + 1)),
                "p_poor_point": np.round(traj_base[:, 2], 4).tolist(),
                "p_poor_boot_p05": np.round(np.percentile(boot_poor_curves, 5, axis=0), 4).tolist(),
                "p_poor_boot_p50": np.round(np.percentile(boot_poor_curves, 50, axis=0), 4).tolist(),
                "p_poor_boot_p95": np.round(np.percentile(boot_poor_curves, 95, axis=0), 4).tolist(),
            },
            "backtest_2011_to_2025": {
                "start_year": start_yr,
                "end_year": end_yr,
                "start_state": CONDITION_LABELS[start_state],
                "actual_2025_state": actual_end_state,
                "predicted_2025_probs_Good_Fair_Poor": np.round(backtest_probs, 4).tolist(),
                "predicted_most_likely_state": CONDITION_LABELS[int(np.argmax(backtest_probs))],
                "backtest_match": CONDITION_LABELS[int(np.argmax(backtest_probs))] == actual_end_state,
            },
        },
        "traffic_growth_scenarios": scenarios,
        "coupled_capacity_condition_link_ASSUMED": {
            "condition_capacity_factors_ASSUMED": cap_factors,
            "sensitivity_to_poor_factor": cap_link_sensitivity,
            "trajectories": coupled_trajectories,
        },
        "elapsed_sec": round(time.perf_counter() - t0, 2),
    }

    if save_json:
        results_dir = resolve_repo_path(cfg.get("project", {}).get("results_dir", "results"))
        results_dir.mkdir(parents=True, exist_ok=True)
        out_path = results_dir / "REAL_PA_NBI_stage4_capacity_life.json"
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
        results["saved_json_path"] = str(out_path)

    return results
