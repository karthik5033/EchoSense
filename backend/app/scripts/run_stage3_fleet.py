"""
Stage 3 CLI Runner: Real Pennsylvania NBI Fleet Modeling & Deterioration Extraction.

Usage:
    python -m app.scripts.run_stage3_fleet
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.fleet.fleet_models import run_stage3_fleet_pipeline


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
    parser = argparse.ArgumentParser(description="Run TopoAE Stage 3 Fleet Model on Real PA NBI Data")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    args = parser.parse_args()

    res = run_stage3_fleet_pipeline(config_path=args.config, save_json=True)
    print("\n=== STAGE 3 SUMMARY (REAL PA NBI DATA) ===")
    ps = res["panel_summary"]
    print(f"Panel: {ps['years_used'][0]}-{ps['years_used'][1]} | rows={ps['total_rows']} | unique_bridges={ps['unique_bridges']} | overlap={ps['bridge_overlap_count']}")
    print(f"2019-2025 Label Cross-Check Agreement: {res['label_crosscheck_2019_2025']['agreement_rate']*100:.2f}%")
    print("Deterioration Transitions:", json.dumps(res["deterioration_transitions_summary"], indent=2))
    print("\nClassification Models (Grouped by bridge_id):")
    for m, d in res["classification_models"].items():
        d_f1 = d.get("delta_f1_vs_age_only", 0.0)
        print(f"  {m:22s} | Acc={d['accuracy']:.4f} | Macro-F1={d['f1_macro']:.4f} (vs Age={d_f1:+.4f})")
    print(f"\nK-Means (k={res['kmeans_clustering']['n_clusters']}): sil={res['kmeans_clustering']['silhouette_score_sampled_10k']} | WCSS={res['kmeans_clustering']['cohesion_wcss']} | BCSS={res['kmeans_clustering']['separation_bcss']}")
    print(f"Saved -> {res.get('saved_json_path')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
