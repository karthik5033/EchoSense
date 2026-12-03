"""
Stage 4 CLI Runner: Bridge Capacity Rating & Markov Expected Time to Poor Condition.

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
    parser = argparse.ArgumentParser(description="Run TopoAE Stage 4 Capacity & Expected Time to Poor Condition")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    args = parser.parse_args()

    res = run_stage4_capacity_and_life_pipeline(config_path=args.config, save_json=True)
    print("\n=== STAGE 4 SUMMARY (REAL_PA_NBI + ASSUMED/CALIBRATED SECTION) ===")
    print(f"Bridge: {res['bridge_id']} | Disclaimer: {res['disclaimer']}")
    print("2025 State:", res["bridge_2025_state_REAL_PA_NBI"])

    cap = res["capacity_analysis"]["current_fair_factor_0p85_ASSUMED"]
    print("\nUncalibrated Conclusion:", cap["uncalibrated_conclusion"])
    print("Uncalibrated RF Ranges:", json.dumps(cap["sensitivity_ranges_ASSUMED_uncalibrated"], indent=2))
    print("CALIBRATED_SECTION_SCENARIO:", json.dumps(cap["CALIBRATED_SECTION_SCENARIO"], indent=2))
    print("NBI Sanity Check:", json.dumps(cap["nbi_sanity_check_REAL_PA_NBI"], indent=2))

    comp = res["markov_model_selection_and_persistence_backtest"]
    print("\n3-State vs 4-State Markov & Persistence Backtest:", json.dumps(comp, indent=2))

    mk = res["markov_deterioration_REAL_PA_NBI"]
    print(f"\nSelected {mk['n_states_selected']}-State Markov (Cluster {mk['cluster_id']}):")
    print(f"  Expected Time to Poor Condition: {mk['expected_time_to_poor_condition_display']} (90% CI: {mk['bootstrap_expected_time_to_poor_ci90_yr']})")
    print("  Case-Study Backtest 2011->2025:", mk["case_study_backtest_2011_to_2025"])

    print("\nTraffic Growth Scenarios (0%, 2%, 5% — ASSUMED multiplier):")
    for sc in res["traffic_growth_scenarios"]:
        print(" ", sc)
    print(f"Saved -> {res.get('saved_json_path')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
