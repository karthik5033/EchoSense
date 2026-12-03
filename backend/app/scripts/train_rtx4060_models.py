"""
[LEGACY - Quarantined Acoustic Emission Training Script]

This legacy script previously trained models on synthetic Gaussian feature blobs
(`generate_synthetic_benchmark_dataset`) and unseeded synthetic kHz acoustic bursts.
All synthetic-Gaussian-blob training and hardcoded AE generators have been removed.

For bridge vibration training and evaluation on real Z24 or SYNTHETIC Euler-Bernoulli
beam waveforms, use:
    python -m app.scripts.run_stage2_pipeline --source auto
"""

import sys


def main() -> int:
    raise RuntimeError(
        "[LEGACY] train_rtx4060_models.py has been quarantined because it relied on "
        "synthetic-Gaussian-blob training and acoustic emission burst synthesis. "
        "Run `python -m app.scripts.run_stage2_pipeline --source auto` instead."
    )


if __name__ == "__main__":
    sys.exit(main())
