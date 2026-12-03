"""
[LEGACY - Quarantined Acoustic Emission Launch Validation Script]

Previously validated the 10-stage smartphone/piezo acoustic emission pipeline
with hardcoded 340.0 ms lead time targets and legacy AE endpoints.

For bridge vibration validation, run:
    pytest backend/tests/test_data_layer.py backend/tests/test_stage2_pipeline.py -v
    python -m app.scripts.run_stage2_pipeline --source auto
"""

import sys


def main() -> int:
    raise RuntimeError(
        "[LEGACY] validate_e2e_launch.py is quarantined (smartphone AE legacy). "
        "Use `python -m app.scripts.run_stage2_pipeline --source auto` instead."
    )


if __name__ == "__main__":
    sys.exit(main())
