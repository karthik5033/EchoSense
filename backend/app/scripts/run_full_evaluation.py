"""
Stage 5 Master Evaluation Script: Reproducible Pipeline + 300 DPI Publication Figures.

Regenerates Stage 2, Stage 2 Diagnostic, Stage 3 (Real PA NBI), and Stage 4
(Capacity & Markov Expected Time to Poor Condition) from `config/bridge_config.yaml`
and global seed, builds the Stage 5 comparison & ablation table, and saves all
figures at 300 dpi in `results/figures/`.

Usage:
    python -m app.scripts.run_full_evaluation                  # Full end-to-end run + plots
    python -m app.scripts.run_full_evaluation --plots-only     # Re-render plots from existing JSONs
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from pathlib import Path
from typing import Any, Dict

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.capacity.deterioration import run_stage4_capacity_and_life_pipeline
from app.core.bridge_config import load_bridge_config, resolve_repo_path, set_global_seeds
from app.data import load_vibration_dataset
from app.fleet.fleet_models import run_stage3_fleet_pipeline
from app.ml.preprocessing import preprocess_vibration_signal
from app.ml.takens import compute_false_nearest_neighbors, compute_mutual_information
from app.ml.vibration_pipeline import _get_modal_bands, run_stage2_signal_pipeline
from app.scripts.run_stage2_diagnostic import run_diagnostic

logger = logging.getLogger("topoae.eval")


def _generate_all_figures(cfg: Dict[str, Any], results_dir: Path) -> Dict[str, str]:
    """Generate all 9 figures at 300 dpi from saved JSONs and config."""
    fig_dir = results_dir / "figures"
    fig_dir.mkdir(parents=True, exist_ok=True)
    saved: Dict[str, str] = {}

    s2_path = results_dir / "SYNTHETIC_stage2_signal_pipeline.json"
    s2d_path = results_dir / "SYNTHETIC_stage2_diagnostic.json"
    s3_path = results_dir / "REAL_PA_NBI_stage3_fleet.json"
    s4_path = results_dir / "REAL_PA_NBI_stage4_capacity_life.json"

    with open(s2_path, "r", encoding="utf-8") as f:
        s2 = json.load(f)
    with open(s2d_path, "r", encoding="utf-8") as f:
        s2d = json.load(f)
    with open(s3_path, "r", encoding="utf-8") as f:
        s3 = json.load(f)
    with open(s4_path, "r", encoding="utf-8") as f:
        s4 = json.load(f)

    # --- Fig 1: Takens AMI & FNN curves (SYNTHETIC beam) ---
    ds = load_vibration_dataset(source="synthetic_beam", config=cfg, seed=cfg["project"]["seed"])
    r0 = ds.records[0]
    bands = _get_modal_bands(r0.sample_rate_hz, cfg)
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    for bname, lo, hi in bands:
        c = preprocess_vibration_signal(r0.signal, r0.sample_rate_hz, lo, hi, norm_mode="zscore")[:512]
        tau_opt, ami = compute_mutual_information(c, max_delay=30)
        d_opt, fnn = compute_false_nearest_neighbors(c, delay=tau_opt, max_dim=6)
        axes[0].plot(range(1, len(ami) + 1), ami, marker="o", ms=3, label=f"{bname} (tau={tau_opt})")
        axes[1].plot(range(1, len(fnn) + 1), fnn, marker="s", ms=4, label=f"{bname} (d={d_opt})")
    axes[0].set_title("Average Mutual Information (SYNTHETIC Beam)")
    axes[0].set_xlabel("Delay Lag tau (samples @ 200 Hz)")
    axes[0].set_ylabel("AMI (bits)")
    axes[0].legend(fontsize=8)
    axes[0].grid(alpha=0.3)
    axes[1].axhline(0.05, color="red", ls="--", lw=1, label="FNN 5% threshold")
    axes[1].set_title("False Nearest Neighbors (SYNTHETIC Beam)")
    axes[1].set_xlabel("Embedding Dimension d")
    axes[1].set_ylabel("False Neighbor Ratio")
    axes[1].legend(fontsize=8)
    axes[1].grid(alpha=0.3)
    fig.tight_layout()
    p1 = fig_dir / "fig1_SYNTHETIC_takens_ami_fnn.png"
    fig.savefig(p1, dpi=300)
    plt.close(fig)
    saved["fig1_takens_ami_fnn"] = str(p1)

    # --- Fig 2: Stage 2 Confusion Matrices (SYNTHETIC) ---
    fig, axes = plt.subplots(1, 3, figsize=(14, 4.3))
    short_cls = ["Healthy", "Minor 10%", "Mod 25%", "Severe 45%"]
    for ax, (mkey, title) in zip(
        axes,
        [
            ("TopoAE_RandomForest", "TopoAE RF"),
            ("Conventional_Bridge_Features_RF", "Conventional Bridge RF"),
            ("Hybrid_TopoAE_Plus_Conv_RF", "Hybrid (TopoAE + Conv) RF"),
        ],
    ):
        cm = np.array(s2d["per_class_cv_comparison"][mkey]["confusion_matrix"])
        im = ax.imshow(cm, cmap="Blues")
        ax.set_xticks(range(4))
        ax.set_yticks(range(4))
        ax.set_xticklabels(short_cls, rotation=30, ha="right", fontsize=8)
        ax.set_yticklabels(short_cls, fontsize=8)
        ax.set_title(f"{title}\n(SYNTHETIC, Macro F1={s2d['per_class_cv_comparison'][mkey]['f1_macro']:.3f})", fontsize=9)
        for i in range(4):
            for j in range(4):
                ax.text(j, i, str(cm[i, j]), ha="center", va="center", color="white" if cm[i, j] > cm.max() * 0.5 else "black", fontsize=8)
    fig.tight_layout()
    p2 = fig_dir / "fig2_SYNTHETIC_stage2_confusion_matrices.png"
    fig.savefig(p2, dpi=300)
    plt.close(fig)
    saved["fig2_stage2_confusion_matrices"] = str(p2)

    # --- Fig 3: TopoAE vs Baselines & Ablations (SYNTHETIC) ---
    ho = s2["grouped_holdout_comparison"]
    abl = s2d["topoae_ablations_cv"]
    labels = [
        "1D CNN",
        "LSTM",
        "Conv. Bridge RF\n(No-TDA Ablation)",
        "Hybrid RF",
        "TopoAE RF\n(Full 4-Band)",
        "TopoAE\n(Betti Only)",
        "TopoAE\n(Landscapes Only)",
        "TopoAE\n(No RMS Norm)",
    ]
    vals = [
        ho["1D_Residual_CNN"]["f1_macro"],
        ho["LSTM_Sequence_Baseline"]["f1_macro"],
        ho["Conventional_Bridge_Features_RF"]["f1_macro"],
        s2d["per_class_holdout_comparison"]["Hybrid_TopoAE_Plus_Conv_RF"]["f1_macro"],
        ho["TopoAE_RandomForest"]["f1_macro"],
        abl["Betti_curves_only"]["f1_macro"],
        abl["Landscapes_only"]["f1_macro"],
        abl["No_RMS_norm_tmax_3p5"]["f1_macro"],
    ]
    fig, ax = plt.subplots(figsize=(10.5, 4.6))
    bars = ax.bar(range(len(labels)), vals, color=["#2563eb", "#3b82f6", "#059669", "#8b5cf6", "#ea580c", "#f97316", "#fb923c", "#94a3b8"])
    ax.set_xticks(range(len(labels)))
    ax.set_xticklabels(labels, rotation=20, ha="right", fontsize=8)
    ax.set_ylim(0, 1.05)
    ax.set_ylabel("Macro F1 Score (Grouped Split)")
    ax.set_title("Stage 2 Model Comparison & Ablations (SYNTHETIC Euler-Bernoulli Beam)")
    ax.grid(axis="y", alpha=0.3)
    for b, v in zip(bars, vals):
        ax.text(b.get_x() + b.get_width() / 2, v + 0.015, f"{v:.3f}", ha="center", fontsize=8)
    fig.tight_layout()
    p3 = fig_dir / "fig3_SYNTHETIC_topoae_vs_baselines.png"
    fig.savefig(p3, dpi=300)
    plt.close(fig)
    saved["fig3_topoae_vs_baselines"] = str(p3)

    # --- Fig 4: Temperature OOD Robustness (SYNTHETIC) ---
    regimes = s2["temperature_robustness"]["regimes"]
    reg_keys = ["cold_extremes_lt_5C", "hot_extremes_gt_25C", "all_extremes_combined"]
    reg_names = ["Cold (<5 C)", "Hot (>25 C)", "All Extremes"]
    x = np.arange(len(reg_keys))
    w = 0.2
    fig, ax = plt.subplots(figsize=(8.5, 4.3))
    for idx, (m_key, m_lbl) in enumerate([
        ("TopoAE_RF_f1", "TopoAE RF"),
        ("Conventional_Bridge_RF_f1", "Conventional Bridge RF"),
        ("CNN_1D_f1", "1D CNN"),
        ("LSTM_f1", "LSTM"),
    ]):
        ax.bar(x + (idx - 1.5) * w, [regimes[k][m_key] for k in reg_keys], width=w, label=m_lbl)
    ax.set_xticks(x)
    ax.set_xticklabels(reg_names)
    ax.set_ylim(0, 1.05)
    ax.set_ylabel("Macro F1 Score")
    ax.set_title("Temperature OOD Robustness (Train 5-25 C -> Test Extremes, SYNTHETIC)")
    ax.legend(fontsize=8)
    ax.grid(axis="y", alpha=0.3)
    fig.tight_layout()
    p4 = fig_dir / "fig4_SYNTHETIC_temperature_ood.png"
    fig.savefig(p4, dpi=300)
    plt.close(fig)
    saved["fig4_temperature_ood"] = str(p4)

    # --- Fig 5: BOCD 30-Seed Delays & Detection Outcomes (SYNTHETIC) ---
    b30 = s2d["bocd_30seed_benchmark"]
    delays = [r["delay_sec"] for r in b30["per_stream"] if r["detected"] and r["delay_sec"] is not None]
    fig, axes = plt.subplots(1, 2, figsize=(10, 4.0))
    axes[0].bar(["Detected\n(25% Drop)", "Missed\n(25% Drop)", "Pre-Onset\nFalse Alarms"],
                [b30["detected_count"], b30["missed_detections_count"], int(round(b30["pre_onset_false_alarm_stream_rate"] * b30["n_streams"]))],
                color=["#16a34a", "#dc2626", "#f59e0b"])
    axes[0].set_ylabel("Stream Count (out of 30)")
    axes[0].set_title("BOCD 30-Seed Outcomes (SYNTHETIC)")
    axes[0].grid(axis="y", alpha=0.3)
    if delays:
        axes[1].hist(delays, bins=min(8, max(3, len(delays))), color="#2563eb", edgecolor="black", alpha=0.8)
        axes[1].axvline(np.mean(delays), color="red", ls="--", label=f"Mean={np.mean(delays):.2f}s")
        axes[1].legend(fontsize=8)
    axes[1].set_xlabel("Detection Delay After Onset (s)")
    axes[1].set_ylabel("Streams")
    axes[1].set_title("BOCD Detection Delay Distribution (Detected Streams)")
    axes[1].grid(alpha=0.3)
    fig.tight_layout()
    p5 = fig_dir / "fig5_SYNTHETIC_bocd_30seed_delays.png"
    fig.savefig(p5, dpi=300)
    plt.close(fig)
    saved["fig5_bocd_30seed_delays"] = str(p5)

    # --- Fig 6: Real PA NBI Fleet Models vs Age-Only Baseline ---
    cm_models = s3["classification_models"]
    m_names = list(cm_models.keys())
    accs = [cm_models[m]["accuracy"] for m in m_names]
    f1s = [cm_models[m]["f1_macro"] for m in m_names]
    x = np.arange(len(m_names))
    fig, ax = plt.subplots(figsize=(10.5, 4.5))
    ax.bar(x - 0.18, accs, width=0.36, label="Accuracy", color="#0284c7")
    ax.bar(x + 0.18, f1s, width=0.36, label="Macro F1", color="#0d9488")
    ax.axhline(cm_models["Age_Only_Baseline"]["f1_macro"], color="red", ls="--", lw=1, label="Age-Only F1 Baseline")
    ax.set_xticks(x)
    ax.set_xticklabels(m_names, rotation=20, ha="right", fontsize=8)
    ax.set_ylim(0, 0.85)
    ax.set_ylabel("Score (Grouped by bridge_id)")
    ax.set_title("Stage 3 Fleet Classification vs Age-Only Baseline (REAL PA NBI 2011-2025)")
    ax.legend(fontsize=8)
    ax.grid(axis="y", alpha=0.3)
    fig.tight_layout()
    p6 = fig_dir / "fig6_REAL_PA_NBI_fleet_models.png"
    fig.savefig(p6, dpi=300)
    plt.close(fig)
    saved["fig6_fleet_models"] = str(p6)

    # --- Fig 7: Real PA NBI K-Means Sweep k=2..8 ---
    sweep = s4["kmeans_sweep_k2_to_k8_REAL_PA_NBI"]
    ks = [r["k"] for r in sweep]
    sils = [r["silhouette_10k"] for r in sweep]
    wcss = [r["cohesion_wcss"] for r in sweep]
    fig, ax1 = plt.subplots(figsize=(8.2, 4.2))
    ax1.plot(ks, sils, "o-", color="#2563eb", label="Silhouette (10k sample)")
    ax1.set_xlabel("Number of Clusters k")
    ax1.set_ylabel("Silhouette Score", color="#2563eb")
    ax2 = ax1.twinx()
    ax2.plot(ks, wcss, "s--", color="#ea580c", label="Cohesion (WCSS)")
    ax2.set_ylabel("WCSS (Inertia)", color="#ea580c")
    ax1.set_title("K-Means Fleet Clustering Sweep k=2..8 (REAL PA NBI, 26,828 Bridges)")
    ax1.grid(alpha=0.3)
    fig.tight_layout()
    p7 = fig_dir / "fig7_REAL_PA_NBI_kmeans_sweep.png"
    fig.savefig(p7, dpi=300)
    plt.close(fig)
    saved["fig7_kmeans_sweep"] = str(p7)

    # --- Fig 8: Markov Poor-Probability Curves (0%, 2%, 5% Growth + 90% Bootstrap CI) ---
    mk = s4["markov_deterioration_REAL_PA_NBI"]["poor_probability_curve_0pct_growth"]
    yrs = mk["years"]
    trajs = s4["coupled_capacity_condition_link_ASSUMED"]["trajectories"]
    fig, ax = plt.subplots(figsize=(9, 4.4))
    ax.fill_between(yrs, mk["p_poor_boot_p05"], mk["p_poor_boot_p95"], color="#93c5fd", alpha=0.4, label="0% Growth 90% Bootstrap CI")
    ax.plot(yrs, trajs["growth_0pct"]["p_poor"], lw=2, color="#1d4ed8", label="0% Growth (Baseline REAL PA NBI)")
    ax.plot(yrs, trajs["growth_2pct"]["p_poor"], lw=2, ls="--", color="#d97706", label="2% Growth (ASSUMED multiplier)")
    ax.plot(yrs, trajs["growth_5pct"]["p_poor"], lw=2, ls=":", color="#dc2626", label="5% Growth (ASSUMED multiplier)")
    ax.axvline(14, color="gray", ls="-.", lw=1, label="Observed Data Span Limit (14 yr)")
    ax.axhline(0.50, color="black", ls="--", lw=0.8, alpha=0.6, label="50% Poor Threshold")
    ax.set_xlabel("Horizon (Years from 2025; >14 yr Extrapolated)")
    ax.set_ylabel("Probability of Poor Condition")
    ax.set_title("Markov P(Poor) Trajectory for Cluster 1 / 42_000000000014901 (REAL PA NBI)")
    ax.set_ylim(0, 0.85)
    ax.legend(fontsize=8)
    ax.grid(alpha=0.3)
    fig.tight_layout()
    p8 = fig_dir / "fig8_REAL_PA_NBI_markov_poor_curves.png"
    fig.savefig(p8, dpi=300)
    plt.close(fig)
    saved["fig8_markov_poor_curves"] = str(p8)

    # --- Fig 9: Uncalibrated Rating Factor Range vs Calibrated & NBI Items 064/066 ---
    cap = s4["capacity_analysis"]["current_fair_factor_0p85_ASSUMED"]
    sr = cap["sensitivity_ranges_ASSUMED_uncalibrated"]
    cal = cap["CALIBRATED_SECTION_SCENARIO"]["ratings"]
    nbi = cap["nbi_sanity_check_REAL_PA_NBI"]
    fig, ax = plt.subplots(figsize=(8.5, 4.3))
    cats = ["Inventory RF\n(Uncalibrated Range)", "Operating RF\n(Uncalibrated Range)"]
    mins = [sr["rf_inventory"]["min"], sr["rf_operating"]["min"]]
    maxs = [sr["rf_inventory"]["max"], sr["rf_operating"]["max"]]
    meds = [sr["rf_inventory"]["median"], sr["rf_operating"]["median"]]
    x = np.array([0, 1])
    ax.vlines(x, mins, maxs, lw=8, color="#cbd5e1", label="Uncalibrated ASSUMED Section Range [min..max]")
    ax.scatter(x, meds, color="#334155", s=70, zorder=4, label="Uncalibrated Median (Inconclusive)")
    ax.scatter(x, [cal["rf_inventory"], cal["rf_operating"]], color="#059669", marker="D", s=80, zorder=5, label="CALIBRATED_SECTION_SCENARIO")
    ax.scatter(x, [nbi["nbi_implied_rf_inventory_vs_hs20"], nbi["nbi_implied_rf_operating_vs_hs20"]], color="#dc2626", marker="*", s=130, zorder=6, label="REAL PA NBI (Items 066 / 064)")
    ax.axhline(1.0, color="black", ls="--", lw=0.9, label="RF = 1.0 Legal HS-20 Limit")
    ax.set_xticks(x)
    ax.set_xticklabels(cats)
    ax.set_ylabel("Rating Factor (vs AASHTO HS-20 32.66 t)")
    ax.set_title("Load Rating Sensitivity vs Calibrated & PennDOT NBI (42_000000000014901)")
    ax.legend(fontsize=8)
    ax.grid(axis="y", alpha=0.3)
    fig.tight_layout()
    p9 = fig_dir / "fig9_REAL_PA_NBI_capacity_rating_range.png"
    fig.savefig(p9, dpi=300)
    plt.close(fig)
    saved["fig9_capacity_rating_range"] = str(p9)

    return saved


def _build_stage5_comparison_table(results_dir: Path) -> Dict[str, Any]:
    with open(results_dir / "SYNTHETIC_stage2_signal_pipeline.json", "r", encoding="utf-8") as f:
        s2 = json.load(f)
    with open(results_dir / "SYNTHETIC_stage2_diagnostic.json", "r", encoding="utf-8") as f:
        s2d = json.load(f)

    ho = s2["grouped_holdout_comparison"]
    cv_d = s2d["per_class_cv_comparison"]
    b30 = s2d["bocd_30seed_benchmark"]

    table = {
        "is_synthetic": True,
        "dataset": "SYNTHETIC_EULER_BERNOULLI_BEAM",
        "models_comparison_grouped_holdout": {
            "TopoAE_RandomForest": ho["TopoAE_RandomForest"],
            "Conventional_Bridge_Features_RF_NoTDA_Ablation": ho["Conventional_Bridge_Features_RF"],
            "Hybrid_TopoAE_Plus_Conv_RF": s2d["per_class_holdout_comparison"]["Hybrid_TopoAE_Plus_Conv_RF"],
            "1D_Residual_CNN": ho["1D_Residual_CNN"],
            "LSTM_Sequence_Baseline": ho["LSTM_Sequence_Baseline"],
            "Conv1D_Autoencoder_HealthyOnly": ho["Conv1D_Autoencoder_HealthyOnly"],
        },
        "ablations_5fold_grouped_cv": {
            "TopoAE_Full_4bands": cv_d["TopoAE_RandomForest"]["f1_macro"],
            "No_TDA_Conventional_Bridge_RF": cv_d["Conventional_Bridge_Features_RF"]["f1_macro"],
            "No_Changepoint_TopoAE_RF_Classification_Only": cv_d["TopoAE_RandomForest"]["f1_macro"],
            "With_BOCD_30seed_Detection_Rate": round(b30["detected_count"] / float(b30["n_streams"]), 4),
            "TopoAE_Betti_Curves_Only": s2d["topoae_ablations_cv"]["Betti_curves_only"]["f1_macro"],
            "TopoAE_Landscapes_Only": s2d["topoae_ablations_cv"]["Landscapes_only"]["f1_macro"],
            "TopoAE_No_RMS_Norm_tmax3p5": s2d["topoae_ablations_cv"]["No_RMS_norm_tmax_3p5"]["f1_macro"],
        },
    }
    out_path = results_dir / "SYNTHETIC_stage5_comparison_table.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(table, f, indent=2)
    return table


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Run full Stage 2-5 evaluation and generate 300 dpi figures")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    parser.add_argument("--plots-only", action="store_true", help="Skip re-running pipelines and regenerate plots/tables from JSONs")
    args = parser.parse_args()

    cfg = load_bridge_config(args.config)
    set_global_seeds(int(cfg.get("project", {}).get("seed", 42)))
    results_dir = resolve_repo_path(cfg.get("project", {}).get("results_dir", "results"))
    results_dir.mkdir(parents=True, exist_ok=True)

    if not args.plots_only:
        logger.info("Running Stage 2 Signal Pipeline...")
        run_stage2_signal_pipeline(config=cfg, save_json=True)
        logger.info("Running Stage 2 Diagnostic...")
        run_diagnostic()
        logger.info("Running Stage 3 Fleet Pipeline...")
        run_stage3_fleet_pipeline(config=cfg, save_json=True)
        logger.info("Running Stage 4 Capacity & Deterioration Pipeline...")
        run_stage4_capacity_and_life_pipeline(config=cfg, save_json=True)

    comp = _build_stage5_comparison_table(results_dir)
    figs = _generate_all_figures(cfg, results_dir)
    print(f"Generated Stage 5 comparison table and {len(figs)} figures at 300 dpi in {results_dir / 'figures'}")
    for k, v in figs.items():
        print(f"  {k}: {v}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
