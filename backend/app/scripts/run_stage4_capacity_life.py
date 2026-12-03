"""
Stage 4 CLI Runner: Bridge Capacity Rating & Markov Remaining Life.

Usage:
    python -m app.scripts.run_stage4_capacity_life
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.capacity.deterioration import run_stage4_capacity_and_life_pipeline


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Run TopoAE Stage 4 Capacity & Remaining Life")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    args = parser.parse_args()

    res = run_stage4_capacity_and_life_pipeline(config_path=args.config, save_json=True)
    print("\n=== STAGE 4 SUMMARY (REAL_PA_NBI + ASSUMED SECTION) ===")
    print(f"Bridge: {res['bridge_id']} | Disclaimer: {res['disclaimer']}")
    print("2025 State:", res["bridge_2025_state_REAL_PA_NBI"])
    print("Deduplication:", res["transition_deduplication_check"])

    print("\nK-Means Sweep k=2..8:")
    for row in res["kmeans_sweep_k2_to_k8_REAL_PA_NBI"]:
        print(f"  k={row['k']} | sil={row['silhouette_10k']:.4f} | WCSS={row['cohesion_wcss']:.1f} | BCSS={row['separation_bcss']:.1f}")

    cap = res["capacity_analysis"]["current_fair_factor_0p85_ASSUMED"]
    print("\nCapacity Sensitivity Ranges (Current Fair=0.85 factor):")
    print(json.dumps(cap["sensitivity_ranges_ASSUMED"], indent=2))
    print("NBI Sanity Check:", json.dumps(cap["nbi_sanity_check_REAL_PA_NBI"], indent=2))
    print("Traffic & Truck Margin:", json.dumps(cap["traffic_and_truck_margin"], indent=2))

    mk = res["markov_deterioration_REAL_PA_NBI"]
    print(f"\nMarkov Deterioration (Cluster {mk['cluster_id']}, n_bridges={mk['n_cluster_bridges_excluding_target']}):")
    print("  P =", mk["transition_matrix_Good_Fair_Poor"])
    print(f"  Expected Remaining Life to Poor: {mk['expected_remaining_life_to_poor_yr']} yr (90% CI: {mk['bootstrap_remaining_life_ci90_yr']})")
    print("  Backtest 2011->2025:", mk["backtest_2011_to_2025"])

    print("\nTraffic Growth Scenarios (0%, 2%, 5%):")
    for sc in res["traffic_growth_scenarios"]:
        print(" ", sc)
    print("\nCoupled Capacity-Condition Link Sensitivity:", res["coupled_capacity_condition_link_ASSUMED"]["sensitivity_to_poor_factor"])
    print(f"Saved -> {res.get('saved_json_path')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
