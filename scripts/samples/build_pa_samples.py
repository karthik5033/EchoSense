"""Stage C: Build data/samples/sample_pa_bridges.csv & sample_pa_bridges_no_labels.csv
from Stage 3 held-out test bridges (seed=42, PA_2025 rows only).
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(REPO_ROOT / "backend") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.fleet.fleet_models import CATEGORICAL_FEATURE_COLS, NUMERIC_FEATURE_COLS
from app.fleet.nbi_loader import load_nbi_panel
from src.topoae.api.app import REQUIRED_RAW_COLS

RATING_COLS = [
    "DECK_COND_058",
    "SUPERSTRUCTURE_COND_059",
    "SUBSTRUCTURE_COND_060",
    "CULVERT_COND_062",
    "BRIDGE_CONDITION",
]

PA_2025_PATH = REPO_ROOT / "storage" / "datasets" / "nbi" / "PA_2025.txt"
OUT_DIR = REPO_ROOT / "data" / "samples"
SEED = 42
N_SAMPLE = 50


def main() -> int:
    loaded = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")
    panel = loaded["panel_df"]

    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED)
    tr_idx, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))

    train_bridge_ids = set(groups[tr_idx])
    test_bridge_ids = set(groups[te_idx])
    assert train_bridge_ids.isdisjoint(test_bridge_ids)

    # Filter to held-out TEST bridges in PA_2025 with valid structure number & no missing required features
    test_panel = panel.iloc[te_idx].copy()
    feat_cols = NUMERIC_FEATURE_COLS + CATEGORICAL_FEATURE_COLS
    test_2025 = test_panel[test_panel["YEAR"] == 2025].copy()
    test_2025 = test_2025[
        test_2025["STRUCTURE_NUMBER_008"].fillna("").astype(str).str.strip().ne("")
        & test_2025[feat_cols].notna().all(axis=1)
        & test_2025["design_load_code"].fillna("").astype(str).str.strip().ne("")
    ].copy()

    # Deterministic sort before sampling with fixed seed=42
    test_2025 = test_2025.sort_values("bridge_id").reset_index(drop=True)
    sampled_panel = test_2025.sample(n=N_SAMPLE, random_state=SEED).reset_index(drop=True)
    sampled_ids = sampled_panel["bridge_id"].tolist()

    # Load exact raw rows from PA_2025.txt
    raw_2025 = pd.read_csv(
        PA_2025_PATH,
        dtype=str,
        encoding="latin-1",
        low_memory=False,
        on_bad_lines="skip",
        usecols=lambda c: c in set(REQUIRED_RAW_COLS + RATING_COLS),
    )
    raw_2025["bridge_id"] = (
        raw_2025["STATE_CODE_001"].fillna("").str.strip()
        + "_"
        + raw_2025["STRUCTURE_NUMBER_008"].fillna("").str.strip()
    )
    raw_pa2025_ids = set(raw_2025["bridge_id"])

    # Keep exact sampled order and ensure no missing raw required columns
    raw_by_id = raw_2025.drop_duplicates(subset=["bridge_id"]).set_index("bridge_id")
    sampled_raw = raw_by_id.loc[sampled_ids].reset_index()

    cols_labelled = ["bridge_id"] + REQUIRED_RAW_COLS + RATING_COLS
    cols_unlabelled = ["bridge_id"] + REQUIRED_RAW_COLS

    df_labelled = sampled_raw[cols_labelled].copy()
    df_unlabelled = sampled_raw[cols_unlabelled].copy()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    labelled_path = OUT_DIR / "sample_pa_bridges.csv"
    unlabelled_path = OUT_DIR / "sample_pa_bridges_no_labels.csv"

    df_labelled.to_csv(labelled_path, index=False)
    df_unlabelled.to_csv(unlabelled_path, index=False)

    # Verification checks
    sample_id_set = set(df_labelled["bridge_id"])
    inter_test = len(sample_id_set & test_bridge_ids)
    inter_train = len(sample_id_set & train_bridge_ids)
    ids_equal = df_labelled["bridge_id"].equals(df_unlabelled["bridge_id"])
    all_in_pa2025 = sample_id_set.issubset(raw_pa2025_ids)

    size_labelled = labelled_path.stat().st_size
    size_unlabelled = unlabelled_path.stat().st_size

    print(f"Sample rows: {len(df_labelled)}")
    print(f"Intersection with Stage 3 test bridge_ids: {inter_test}/{N_SAMPLE}")
    print(f"Intersection with Stage 3 train bridge_ids: {inter_train}")
    print(f"bridge_id column identical between both files: {ids_equal}")
    print(f"Every bridge_id present in PA_2025.txt: {all_in_pa2025}")
    print(f"sample_pa_bridges.csv size: {size_labelled:,} bytes ({size_labelled / 1024:.2f} KB)")
    print(f"sample_pa_bridges_no_labels.csv size: {size_unlabelled:,} bytes ({size_unlabelled / 1024:.2f} KB)")

    assert inter_test == N_SAMPLE, f"Expected {N_SAMPLE} test bridge matches, got {inter_test}"
    assert inter_train == 0, f"Expected 0 train bridge overlaps, got {inter_train}"
    assert ids_equal, "bridge_id mismatch between labelled and unlabelled sample files"
    assert all_in_pa2025, "Some sample bridge_ids missing from PA_2025.txt"
    assert size_labelled < 100 * 1024, f"Labelled sample >= 100 KB ({size_labelled} bytes)"
    assert size_unlabelled < 100 * 1024, f"Unlabelled sample >= 100 KB ({size_unlabelled} bytes)"

    readme_lines = [
        "# PA NBI Held-Out Test Sample Files",
        "",
        "- **Source file:** `storage/datasets/nbi/PA_2025.txt` (FHWA NBI 2025 Pennsylvania delimited ASCII)",
        f"- **Seed:** `{SEED}` (`pandas.DataFrame.sample(n={N_SAMPLE}, random_state={SEED})` after sorting by `bridge_id`)",
        "- **Split rule:** Stage 3 `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)` grouped by `bridge_id` on the 2011–2025 PA NBI panel; sampled strictly from `YEAR == 2025` rows of the held-out test fold (`0` overlap with training `bridge_id`s) with valid `STRUCTURE_NUMBER_008` and zero missing required features.",
        f"- **`sample_pa_bridges.csv`:** {len(df_labelled)} rows, {size_labelled:,} bytes ({size_labelled / 1024:.2f} KB) — includes raw NBI columns + rating/condition columns (`DECK_COND_058`, `SUPERSTRUCTURE_COND_059`, `SUBSTRUCTURE_COND_060`, `CULVERT_COND_062`, `BRIDGE_CONDITION`) for post-prediction validation.",
        f"- **`sample_pa_bridges_no_labels.csv`:** {len(df_unlabelled)} rows, {size_unlabelled:,} bytes ({size_unlabelled / 1024:.2f} KB) — identical 50 rows without rating/label columns (demonstrates skipped validation).",
        "",
        "## Verification Summary",
        f"- Sample `bridge_id` intersection with Stage 3 test set: `{inter_test}/{N_SAMPLE}`",
        f"- Sample `bridge_id` intersection with Stage 3 train set: `{inter_train}`",
        f"- All `bridge_id`s present in `PA_2025.txt`: `{all_in_pa2025}`",
        "",
        "## Sampled `bridge_id` List (50 bridges)",
        "",
    ]
    for i, bid in enumerate(sampled_ids, start=1):
        readme_lines.append(f"{i}. `{bid}`")

    readme_path = OUT_DIR / "README.md"
    readme_path.write_text("\n".join(readme_lines) + "\n", encoding="utf-8")
    print(f"Wrote {readme_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
