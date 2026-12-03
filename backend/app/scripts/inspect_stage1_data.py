"""
Stage 1 CLI Script: Inspect Pluggable Bridge Vibration Data Layer.

Usage:
    python -m app.scripts.inspect_stage1_data --source auto
    python -m app.scripts.inspect_stage1_data --source synthetic_beam
    python -m app.scripts.inspect_stage1_data --source z24 --z24-dir storage/datasets/z24
"""

from __future__ import annotations

import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.data import Z24DataNotFoundError, load_vibration_dataset


def main() -> int:
    parser = argparse.ArgumentParser(description="Inspect TopoAE Stage 1 Bridge Vibration Data Layer")
    parser.add_argument("--config", type=str, default=None, help="Path to bridge_config.yaml")
    parser.add_argument("--source", type=str, default="auto", choices=["auto", "z24", "synthetic_beam", "legacy_ae"])
    parser.add_argument("--z24-dir", type=str, default=None, help="Optional local Z24 data directory")
    parser.add_argument("--legacy-ae-mode", action="store_true", help="Required flag to run [LEGACY] AE loader")
    args = parser.parse_args()

    cfg = load_bridge_config(args.config)
    set_global_seeds(cfg.get("project", {}).get("seed", 42))

    try:
        dataset = load_vibration_dataset(
            source=args.source,
            config=cfg,
            z24_dir=args.z24_dir,
            legacy_ae_mode=args.legacy_ae_mode,
        )
    except Z24DataNotFoundError as exc:
        print(f"Z24 ERROR: {exc}", file=sys.stderr)
        return 2

    print(json.dumps(dataset.summary(), indent=2))
    if dataset.records:
        sample = dataset.records[0]
        nyquist = 0.5 * sample.sample_rate_hz
        freqs = sample.metadata.get("natural_frequencies_hz") or []
        max_f = max(freqs) if freqs else 0.0
        labels = np.array([r.damage_label for r in dataset.records], dtype=float)
        temps = np.array([r.temperature_c for r in dataset.records if r.temperature_c is not None], dtype=float)
        corr = float(np.corrcoef(labels, temps)[0, 1]) if len(temps) == len(labels) and np.std(temps) > 0 else None
        print(
            f"\nSample Record: {sample.record_id} | state={sample.damage_state} | "
            f"sr={sample.sample_rate_hz} Hz (Nyquist={nyquist} Hz) | len={len(sample.signal)} | "
            f"temp={sample.temperature_c} C | freqs={freqs} (max_f/Nyquist={max_f/nyquist:.2%})"
        )
        if corr is not None:
            print(f"Damage-Temperature Pearson r = {corr:.6f} (independent across full temperature range)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
