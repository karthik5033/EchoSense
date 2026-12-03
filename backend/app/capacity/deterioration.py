"""
Stage 4 Markov Chain Deterioration, Expected Time to Poor Condition & Coupled Capacity.

Includes Stage 5 fixes:
1. Explicitly documents the ASSUMED traffic growth scenario multiplier
   `min(3.0, (1 + g)^t)` (not fitted from historical ADT data).
2. Compares 3-state (Good/Fair/Poor) vs 4-state (Good/Fair-high[6]/Fair-low[5]/Poor)
   Markov chains on held-out Cluster 1 bridges by held-out log-likelihood, selecting
   the higher-likelihood model.
3. Back-tests across ALL held-out Cluster 1 bridges against a Naive Persistence
   baseline (always predict no change) over their full multi-year span.
4. Uses "expected time to Poor condition" (never "remaining life"), flags all
   horizons >50 yr, and labels values >14 yr as extrapolated beyond the data span.
5. Couples condition trajectory to both uncalibrated and CALIBRATED_SECTION_SCENARIO.
"""

from __future__ import annotations

import logging
import time
import json
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.impute import SimpleImputer
from sklearn.metrics import accuracy_score, calinski_harabasz_score, f1_score, log_loss, silhouette_score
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

STATE_LABELS_4 = ["Good (>=7)", "Fair-high (6)", "Fair-low (5)", "Poor (<=4)"]


def _map_rating_to_4state(rating: pd.Series) -> np.ndarray:
    r = rating.to_numpy(dtype=float)
    return np.where(r >= 7, 0, np.where(r == 6, 1, np.where(r == 5, 2, 3))).astype(int)


def run_kmeans_sweep(
    panel_df: pd.DataFrame,
    k_values: List[int] | None = None,
    seed: int = 42,
) -> List[Dict[str, Any]]:
    """Run K-means sweep for k=2..8 on latest-year bridge profiles (no rating columns)."""
    ks = k_values or list(range(2, 9))
    latest = panel_df.sort_values("YEAR").groupby("bridge_id", as_index=False).last()
    prep = Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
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


def _estimate_absorbing_markov_matrix(trans_df: pd.DataFrame, n_states: int = 3) -> np.ndarray:
    """
    Estimate upper-triangular absorbing Markov transition matrix over `n_states`
    (3-state: Good/Fair/Poor; 4-state: Good/Fair-high/Fair-low/Poor) with Laplace
    smoothing (+1e-6) on reachable transitions to avoid infinite log-loss.
    """
    P = np.zeros((n_states, n_states), dtype=np.float64)
    if n_states == 3:
        s_curr = trans_df["condition_label"].to_numpy(dtype=int)
        s_next = trans_df["next_state_id"].to_numpy(dtype=int)
    else:
        s_curr = _map_rating_to_4state(trans_df["lowest_rating"])
        s_next = _map_rating_to_4state(trans_df["next_rating"])

    for i in range(n_states - 1):
        mask = s_curr == i
        if np.sum(mask) == 0:
            P[i, i] = 1.0
            continue
        counts = np.array([np.sum(s_next[mask] == j) for j in range(n_states)], dtype=np.float64)
        counts[:i] = 0.0
        counts[i:] += 1e-6
        P[i] = counts / float(np.sum(counts))
    P[n_states - 1, n_states - 1] = 1.0
    return P


def _scale_matrix_for_traffic_growth(P: np.ndarray, annual_growth_rate: float, year_t: int) -> np.ndarray:
    """
    ASSUMED scenario model (not fitted from ADT data):
    Scales annual outward deterioration probability from each non-Poor state i by
    `mult = min(3.0, (1 + g)^t)`, capping total annual exit probability at 0.50.
    """
    if annual_growth_rate <= 0.0:
        return P
    n_states = P.shape[0]
    mult = min(3.0, (1.0 + annual_growth_rate) ** year_t)
    P_t = P.copy()
    for i in range(n_states - 1):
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
    n_states = P.shape[0]
    probs = np.zeros((horizon_years + 1, n_states), dtype=np.float64)
    probs[0, initial_state_idx] = 1.0
    for t in range(1, horizon_years + 1):
        P_t = _scale_matrix_for_traffic_growth(P, annual_growth_rate, t)
        probs[t] = probs[t - 1] @ P_t
    return probs


def _collapse_4_to_3_probs(probs_4: np.ndarray) -> np.ndarray:
    """Collapse [Good, Fair-high, Fair-low, Poor] -> [Good, Fair, Poor]."""
    return np.column_stack([probs_4[:, 0], probs_4[:, 1] + probs_4[:, 2], probs_4[:, 3]])


def _expected_time_to_poor(P: np.ndarray, state_idx: int) -> float:
    n_states = P.shape[0]
    if state_idx == n_states - 1:
        return 0.0
    Q = P[: n_states - 1, : n_states - 1]
    N = np.linalg.inv(np.eye(n_states - 1) - Q)
    return float((N @ np.ones(n_states - 1))[state_idx])


def _format_capped_horizon(years_val: float, cap: float = 50.0, data_span: int = 14) -> str:
    if years_val > cap:
        return f">{int(cap)} yr (raw={years_val:.1f} yr; EXTRAPOLATED BEYOND {data_span}-YR DATA SPAN)"
    if years_val > data_span:
        return f"{years_val:.1f} yr (EXTRAPOLATED BEYOND {data_span}-YR DATA SPAN)"
    return f"{years_val:.1f} yr"


def _time_to_poor_threshold(poor_curve: np.ndarray, threshold: float = 0.50) -> Optional[float]:
    for t in range(1, len(poor_curve)):
        if poor_curve[t] >= threshold:
            p0, p1 = float(poor_curve[t - 1]), float(poor_curve[t])
            if p1 > p0:
                return round((t - 1) + (threshold - p0) / (p1 - p0), 2)
            return float(t)
    return None


def _compare_3_vs_4_and_backtest_persistence(
    nat_cluster: pd.DataFrame,
    panel_cluster: pd.DataFrame,
    seed: int = 42,
) -> Dict[str, Any]:
    """
    Split Cluster 1 bridges into 80% train / 20% held-out test bridges:
    1. Compare 3-state vs 4-state Markov held-out 1-year transition log-likelihood.
    2. Back-test multi-year horizon predictions across ALL held-out bridges against
       a Naive Persistence baseline (always predict no change).
    """
    rng = np.random.default_rng(seed)
    bridges = np.sort(nat_cluster["bridge_id"].unique())
    perm = rng.permutation(bridges)
    split = int(0.8 * len(perm))
    tr_set = set(perm[:split])
    te_set = set(perm[split:])

    tr_df = nat_cluster[nat_cluster["bridge_id"].isin(tr_set)]
    te_df = nat_cluster[nat_cluster["bridge_id"].isin(te_set)]

    P3 = _estimate_absorbing_markov_matrix(tr_df, n_states=3)
    P4 = _estimate_absorbing_markov_matrix(tr_df, n_states=4)

    # Held-out 1-year log-likelihood on 3-state test targets (Good/Fair/Poor)
    y_te_3 = te_df["next_state_id"].to_numpy(dtype=int)
    s_te_3 = te_df["condition_label"].to_numpy(dtype=int)
    probs_3 = np.clip(P3[s_te_3], 1e-12, 1.0)
    ll_3 = float(np.sum(np.log(probs_3[np.arange(len(y_te_3)), y_te_3])))

    s_te_4 = _map_rating_to_4state(te_df["lowest_rating"])
    p4_next = P4[s_te_4]
    probs_4_collapsed = np.clip(_collapse_4_to_3_probs(p4_next), 1e-12, 1.0)
    ll_4_collapsed = float(np.sum(np.log(probs_4_collapsed[np.arange(len(y_te_3)), y_te_3])))

    selected_n_states = 4 if ll_4_collapsed > ll_3 else 3

    # Multi-year bridge-level back-test across ALL held-out bridges (earliest -> latest year)
    te_panel = panel_cluster[panel_cluster["bridge_id"].isin(te_set)].sort_values(["bridge_id", "YEAR"])
    # Exclude interventions during back-test horizon or evaluate over natural-deterioration held-out bridges
    te_grouped = te_panel.groupby("bridge_id")
    y_true_end: List[int] = []
    y_pred_persist: List[int] = []
    y_pred_markov: List[int] = []
    p_pred_markov: List[np.ndarray] = []

    P_sel = P4 if selected_n_states == 4 else P3
    for _, bdf in te_grouped:
        if len(bdf) < 2:
            continue
        dt = int(bdf["YEAR"].iloc[-1] - bdf["YEAR"].iloc[0])
        if dt <= 0:
            continue
        s0_3 = int(bdf["condition_label"].iloc[0])
        s_end_3 = int(bdf["condition_label"].iloc[-1])
        # Skip bridges that improved due to rehab/reconstruction during the window
        if float(bdf["lowest_rating"].iloc[-1]) > float(bdf["lowest_rating"].iloc[0]):
            continue
        s0 = int(_map_rating_to_4state(bdf["lowest_rating"].iloc[:1])[0]) if selected_n_states == 4 else s0_3
        traj = _simulate_markov_trajectory(P_sel, s0, dt, annual_growth_rate=0.0)[dt]
        p3 = _collapse_4_to_3_probs(traj[None, :])[0] if selected_n_states == 4 else traj
        y_true_end.append(s_end_3)
        y_pred_persist.append(s0_3)
        y_pred_markov.append(int(np.argmax(p3)))
        p_pred_markov.append(p3)

    yt = np.asarray(y_true_end, dtype=int)
    yp_pers = np.asarray(y_pred_persist, dtype=int)
    yp_mk = np.asarray(y_pred_markov, dtype=int)
    pp_mk = np.asarray(p_pred_markov, dtype=float)

    return {
        "n_train_bridges": len(tr_set),
        "n_test_bridges": len(te_set),
        "n_test_1yr_transitions": int(len(te_df)),
        "heldout_1yr_log_likelihood_3state": round(ll_3, 2),
        "heldout_1yr_log_likelihood_4state_collapsed": round(ll_4_collapsed, 2),
        "selected_markov_states": selected_n_states,
        "multi_year_heldout_backtest": {
            "n_non_rehab_test_bridges": int(len(yt)),
            "naive_persistence": {
                "accuracy": round(float(accuracy_score(yt, yp_pers)), 4),
                "f1_macro": round(float(f1_score(yt, yp_pers, average="macro", zero_division=0)), 4),
            },
            "markov_model": {
                "n_states": selected_n_states,
                "accuracy": round(float(accuracy_score(yt, yp_mk)), 4),
                "f1_macro": round(float(f1_score(yt, yp_mk, average="macro", zero_division=0)), 4),
                "log_loss": round(float(log_loss(yt, np.clip(pp_mk, 1e-12, 1.0), labels=[0, 1, 2])), 4),
            },
            "markov_beats_persistence_accuracy": bool(accuracy_score(yt, yp_mk) > accuracy_score(yt, yp_pers)),
        },
    }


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
    factor_vec_3 = np.array([
        float(cap_factors.get("good", 1.00)),
        float(cap_factors.get("fair", 0.85)),
        float(cap_factors.get("poor", 0.65)),
    ], dtype=np.float64)

    nbi_dir = cfg.get("fleet", {}).get("nbi_data_dir", "storage/datasets/nbi")
    n_clusters = int(cfg.get("fleet", {}).get("n_clusters", 4))
    loaded = load_nbi_panel(nbi_dir=nbi_dir, state_prefix="PA")
    panel = loaded["panel_df"]
    trans_out = build_deterioration_transitions(panel)
    nat_df = trans_out["natural_transitions_df"]

    km_sweep = run_kmeans_sweep(panel, k_values=list(range(2, 9)), seed=seed)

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
    target_state_3 = int(target_row["condition_label"].iloc[0])
    target_state_4 = int(_map_rating_to_4state(target_row["lowest_rating"])[0])
    target_state_name = CONDITION_LABELS[target_state_3]

    cluster_map = latest.set_index("bridge_id")["cluster_id"].to_dict()
    nat_cluster = nat_df[
        (nat_df["bridge_id"].map(cluster_map) == target_cluster)
        & (nat_df["bridge_id"] != bridge_id)
    ].copy()
    panel_cluster = panel[
        (panel["bridge_id"].map(cluster_map) == target_cluster)
        & (panel["bridge_id"] != bridge_id)
    ].copy()
    assert bridge_id not in set(nat_cluster["bridge_id"])

    # Compare 3-state vs 4-state Markov & back-test against naive persistence
    model_comp = _compare_3_vs_4_and_backtest_persistence(nat_cluster, panel_cluster, seed=seed)
    n_states = int(model_comp["selected_markov_states"])
    init_state = target_state_4 if n_states == 4 else target_state_3

    P_sel = _estimate_absorbing_markov_matrix(nat_cluster, n_states=n_states)
    exp_time_to_poor = _expected_time_to_poor(P_sel, init_state)

    # Bootstrap over bridges in cluster
    unique_cb = nat_cluster["bridge_id"].unique()
    grouped_idx = nat_cluster.groupby("bridge_id").indices
    n_cb = len(unique_cb)
    boot_poor = np.zeros((n_boot, horizon + 1), dtype=np.float64)
    boot_exp_ttp = np.zeros(n_boot, dtype=np.float64)

    for b in range(n_boot):
        sampled = rng.choice(unique_cb, size=n_cb, replace=True)
        idx_list = np.concatenate([grouped_idx[bid] for bid in sampled])
        P_b = _estimate_absorbing_markov_matrix(nat_cluster.iloc[idx_list], n_states=n_states)
        traj_b = _simulate_markov_trajectory(P_b, init_state, horizon, annual_growth_rate=0.0)
        boot_poor[b] = traj_b[:, -1]
        boot_exp_ttp[b] = _expected_time_to_poor(P_b, init_state)

    traj_base_raw = _simulate_markov_trajectory(P_sel, init_state, horizon, annual_growth_rate=0.0)
    traj_base_3 = _collapse_4_to_3_probs(traj_base_raw) if n_states == 4 else traj_base_raw

    # Case-study bridge 2011 -> 2025 backtest
    target_hist = panel[panel["bridge_id"] == bridge_id].sort_values("YEAR")
    dt_hist = int(target_hist["YEAR"].iloc[-1] - target_hist["YEAR"].iloc[0])
    s0_hist = int(_map_rating_to_4state(target_hist["lowest_rating"].iloc[:1])[0]) if n_states == 4 else int(target_hist["condition_label"].iloc[0])
    bt_raw = _simulate_markov_trajectory(P_sel, s0_hist, dt_hist, annual_growth_rate=0.0)[dt_hist]
    bt_3 = _collapse_4_to_3_probs(bt_raw[None, :])[0] if n_states == 4 else bt_raw

    # Capacity analysis (both intact and current Fair=0.85 ASSUMED factor)
    cap_intact = evaluate_bridge_capacity_with_sensitivity(bridge_cfg, condition_capacity_factor=1.0)
    cap_current = evaluate_bridge_capacity_with_sensitivity(
        bridge_cfg, condition_capacity_factor=float(factor_vec_3[target_state_3])
    )

    # Use CALIBRATED_SECTION_SCENARIO + uncalibrated baseline for coupled trajectories
    cal_ratings = cap_intact["CALIBRATED_SECTION_SCENARIO"]["ratings"]
    uncal_ratings = cap_intact["baseline_ASSUMED_section"]

    scenarios: List[Dict[str, Any]] = []
    coupled_trajectories: Dict[str, Any] = {}
    for g_rate in growth_rates:
        traj_raw = _simulate_markov_trajectory(P_sel, init_state, horizon, annual_growth_rate=g_rate)
        traj_3 = _collapse_4_to_3_probs(traj_raw) if n_states == 4 else traj_raw
        poor_g = traj_3[:, 2]
        eff_factors = traj_3 @ factor_vec_3

        # Uncalibrated
        eff_mn_uncal = uncal_ratings["phi_mn_knm"] * eff_factors
        eff_rf_inv_uncal = (eff_mn_uncal - (1.25 * uncal_ratings["m_dc_knm"] + 1.50 * uncal_ratings["m_dw_knm"])) / (1.75 * uncal_ratings["m_live_ll_im_knm"])

        # Calibrated (matched to NBI 066 at intact/current)
        eff_mn_cal = cal_ratings["phi_mn_knm"] * eff_factors
        eff_rf_inv_cal = (eff_mn_cal - (1.25 * cal_ratings["m_dc_knm"] + 1.50 * cal_ratings["m_dw_knm"])) / (1.75 * cal_ratings["m_live_ll_im_knm"])
        eff_rf_op_cal = (eff_mn_cal - (1.25 * cal_ratings["m_dc_knm"] + 1.50 * cal_ratings["m_dw_knm"])) / (1.35 * cal_ratings["m_live_ll_im_knm"])

        t_poor_50 = _time_to_poor_threshold(poor_g, 0.50)
        yr_cal_inv_lt1 = next((int(t) for t, v in enumerate(eff_rf_inv_cal) if v < 1.0), None)

        scenarios.append({
            "annual_traffic_growth_pct": round(g_rate * 100.0, 1),
            "traffic_growth_model_note": "ASSUMED scenario multiplier min(3.0, (1+g)^t); NOT fitted from historical ADT.",
            "p_poor_10yr": round(float(poor_g[min(10, horizon)]), 4),
            "p_poor_20yr": round(float(poor_g[min(20, horizon)]), 4),
            "p_poor_30yr": round(float(poor_g[min(30, horizon)]), 4),
            "p_poor_50yr": round(float(poor_g[horizon]), 4),
            "expected_time_to_poor_50pct_yr": t_poor_50 if t_poor_50 is not None else ">50 yr (EXTRAPOLATED BEYOND 14-YR DATA SPAN)",
            "uncalibrated_eff_rf_inv_yr0": round(float(eff_rf_inv_uncal[0]), 3),
            "uncalibrated_eff_rf_inv_yr50": round(float(eff_rf_inv_uncal[horizon]), 3),
            "calibrated_eff_rf_inv_yr0": round(float(eff_rf_inv_cal[0]), 3),
            "calibrated_eff_rf_inv_yr20": round(float(eff_rf_inv_cal[min(20, horizon)]), 3),
            "calibrated_eff_rf_inv_yr50": round(float(eff_rf_inv_cal[horizon]), 3),
            "calibrated_eff_rf_op_yr50": round(float(eff_rf_op_cal[horizon]), 3),
            "calibrated_years_until_eff_rf_inv_lt_1": yr_cal_inv_lt1 if yr_cal_inv_lt1 is not None else ">50 yr",
        })
        coupled_trajectories[f"growth_{int(round(g_rate * 100))}pct"] = {
            "years": list(range(horizon + 1)),
            "p_good": np.round(traj_3[:, 0], 4).tolist(),
            "p_fair": np.round(traj_3[:, 1], 4).tolist(),
            "p_poor": np.round(poor_g, 4).tolist(),
            "effective_capacity_factor_ASSUMED": np.round(eff_factors, 4).tolist(),
            "calibrated_eff_rf_inventory": np.round(eff_rf_inv_cal, 3).tolist(),
            "calibrated_eff_rf_operating": np.round(eff_rf_op_cal, 3).tolist(),
        }

    cap_link_sensitivity = []
    for label, f_poor in [("mild_drop_0.80", 0.80), ("baseline_0.65", 0.65), ("severe_drop_0.50", 0.50)]:
        fv = np.array([float(cap_factors["good"]), float(cap_factors["fair"]), f_poor])
        eff_rf_cal = ((cal_ratings["phi_mn_knm"] * (traj_base_3 @ fv)) - (1.25 * cal_ratings["m_dc_knm"] + 1.50 * cal_ratings["m_dw_knm"])) / (1.75 * cal_ratings["m_live_ll_im_knm"])
        yr_lt1 = next((int(t) for t, v in enumerate(eff_rf_cal) if v < 1.0), None)
        cap_link_sensitivity.append({
            "assumption_case": label,
            "poor_capacity_factor_ASSUMED": f_poor,
            "calibrated_rf_inv_at_yr30": round(float(eff_rf_cal[min(30, horizon)]), 3),
            "calibrated_rf_inv_at_yr50": round(float(eff_rf_cal[horizon]), 3),
            "years_until_calibrated_eff_rf_inv_lt_1": yr_lt1 if yr_lt1 is not None else ">50 yr",
        })

    ci_lo = float(np.percentile(boot_exp_ttp, 5))
    ci_hi = float(np.percentile(boot_exp_ttp, 95))

    results: Dict[str, Any] = {
        "stage": "stage4_capacity_and_remaining_life",
        "disclaimer": "SIMPLIFIED_MODEL_NOT_A_STRUCTURAL_AUDIT",
        "data_provenance": {
            "fleet_and_bridge_history": "REAL_PA_NBI_DATA (2011-2025)",
            "section_and_degradation_factors": "ASSUMED (documented in config/bridge_config.yaml)",
            "traffic_growth_transition_scaling": "ASSUMED scenario multiplier min(3.0, (1+g)^t); NOT fitted from historical ADT.",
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
        "markov_model_selection_and_persistence_backtest": model_comp,
        "markov_deterioration_REAL_PA_NBI": {
            "cluster_id": target_cluster,
            "n_states_selected": n_states,
            "state_labels": STATE_LABELS_4 if n_states == 4 else CONDITION_LABELS,
            "n_cluster_bridges_excluding_target": int(n_cb),
            "n_natural_transitions_used": int(len(nat_cluster)),
            "transition_matrix": np.round(P_sel, 5).tolist(),
            "expected_time_to_poor_condition_display": _format_capped_horizon(exp_time_to_poor, horizon, dt_hist),
            "expected_time_to_poor_condition_raw_yr": round(exp_time_to_poor, 2),
            "bootstrap_expected_time_to_poor_ci90_yr": [round(ci_lo, 2), round(ci_hi, 2)],
            "extrapolation_warning": f"Horizons beyond {dt_hist} yr (2011-2025) are extrapolated beyond the observed data span; values >50 yr are capped/flagged.",
            "poor_probability_curve_0pct_growth": {
                "years": list(range(horizon + 1)),
                "p_poor_point": np.round(traj_base_3[:, 2], 4).tolist(),
                "p_poor_boot_p05": np.round(np.percentile(boot_poor, 5, axis=0), 4).tolist(),
                "p_poor_boot_p50": np.round(np.percentile(boot_poor, 50, axis=0), 4).tolist(),
                "p_poor_boot_p95": np.round(np.percentile(boot_poor, 95, axis=0), 4).tolist(),
            },
            "case_study_backtest_2011_to_2025": {
                "start_year": int(target_hist["YEAR"].iloc[0]),
                "end_year": int(target_hist["YEAR"].iloc[-1]),
                "start_state": CONDITION_LABELS[int(target_hist["condition_label"].iloc[0])],
                "actual_2025_state": str(target_hist["condition_state"].iloc[-1]),
                "predicted_2025_probs_Good_Fair_Poor": np.round(bt_3, 4).tolist(),
                "predicted_most_likely_state": CONDITION_LABELS[int(np.argmax(bt_3))],
                "backtest_match": CONDITION_LABELS[int(np.argmax(bt_3))] == str(target_hist["condition_state"].iloc[-1]),
            },
        },
        "traffic_growth_scenarios": scenarios,
        "coupled_capacity_condition_link_ASSUMED": {
            "condition_capacity_factors_ASSUMED": cap_factors,
            "sensitivity_to_poor_factor_calibrated": cap_link_sensitivity,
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
