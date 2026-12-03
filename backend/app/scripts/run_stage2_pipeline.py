"""
Stage 2 CLI Runner: Bridge Vibration Topological Signal Pipeline.

Usage:
    python -m app.scripts.run_stage2_pipeline --source auto
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.ml.vibration_pipeline import run_stage2_signal_pipeline


def main() -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    parser = argparse.ArgumentParser(description="Run TopoAE Stage 2 Bridge Vibration Pipeline")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    parser.add_argument("--source", type=str, default=None, choices=["auto", "z24", "synthetic_beam"])
    parser.add_argument("--max-records", type=int, default=None, help="Optional cap on records for quick debug")
    parser.add_argument("--epochs", type=int, default=15, help="Training epochs for PyTorch baselines/AE")
    args = parser.parse_args()

    res = run_stage2_signal_pipeline(
        config_path=args.config,
        source=args.source,
        save_json=True,
        max_records=args.max_records,
        epochs=args.epochs,
    )

    print("\n=== STAGE 2 SUMMARY ===")
    print(f"Dataset: {res['dataset_summary']['dataset_name']} | is_synthetic={res['is_synthetic']}")
    tp = res["takens_parameters"]["primary_full_band"]
    print(f"Takens (full band): tau={tp['delay_lag_tau']} ({tp['tau_time_ms']} ms), d={tp['embedding_dimension']}")
    for bname, binfo in res["takens_parameters"]["per_band"].items():
        print(f"  Band {bname:10s} {binfo['band_hz']} Hz -> tau={binfo['delay_lag_tau']}, d={binfo['embedding_dimension']}")
    print("\nGrouped 5-Fold CV:")
    for name, m in res["grouped_5fold_cv"].items():
        print(f"  {name:32s} | Acc={m['accuracy']:.4f} | F1={m['f1_macro']:.4f}")
    print("\nGrouped Holdout (80/20 by record):")
    for name, m in res["grouped_holdout_comparison"].items():
        if "roc_auc" in m:
            print(f"  {name:32s} | ROC-AUC={m['roc_auc']:.4f} | Bin-F1={m['binary_f1']:.4f}")
        else:
            print(f"  {name:32s} | Acc={m['accuracy']:.4f} | F1={m['f1_macro']:.4f}")
    print("\nTemperature OOD Robustness (Train 5-25 C -> Test Extremes):")
    for reg, rm in res["temperature_robustness"].get("regimes", {}).items():
        print(
            f"  {reg:24s} | TopoAE F1={rm.get('TopoAE_RF_f1')} | "
            f"Conv F1={rm.get('Conventional_Bridge_RF_f1')} | "
            f"CNN F1={rm.get('CNN_1D_f1')} | LSTM F1={rm.get('LSTM_f1')}"
        )
    print("\nBOCD Damage Onset & Temp Drift:")
    print(json.dumps(res["bocd_evaluation"], indent=2))
    print(f"\nSaved metrics JSON -> {res.get('saved_json_path')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
