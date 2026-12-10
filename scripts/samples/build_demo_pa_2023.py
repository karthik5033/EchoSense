"""Build data/samples/demo_pa_bridges_2023.csv & demo_pa_bridges_2023_no_labels.csv
from REAL PA NBI 2023 data (Stage 3 test split, excluding sample_pa_bridges.csv, seed=7).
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

from app.fleet.nbi_loader import load_nbi_panel
from src.topoae.api.app import REQUIRED_RAW_COLS

RATING_COLS = [
    "DECK_COND_058",
    "SUPERSTRUCTURE_COND_059",
    "SUBSTRUCTURE_COND_060",
    "CULVERT_COND_062",
    "BRIDGE_CONDITION",
]

PA_2023_PATH = REPO_ROOT / "storage" / "datasets" / "nbi" / "PA_2023.txt"
EXISTING_SAMPLE_PATH = REPO_ROOT / "data" / "samples" / "sample_pa_bridges.csv"
OUT_DIR = REPO_ROOT / "data" / "samples"
SPLIT_SEED = 42
SAMPLE_SEED = 7
N_SAMPLE = 30


def main() -> int:
    # 1. Run Stage 3 loader on 2011-2025 panel to reconstruct exact Stage 3 split (seed=42)
    loaded = load_nbi_panel(nbi_dir="storage/datasets/nbi", state_prefix="PA")
    panel = loaded["panel_df"]

    y = panel["condition_label"].to_numpy(dtype=np.int64)
    groups = panel["bridge_id"].to_numpy()
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SPLIT_SEED)
    tr_idx, te_idx = next(splitter.split(np.zeros(len(y)), y, groups))

    train_bridge_ids = set(groups[tr_idx])
    test_bridge_ids = set(groups[te_idx])
    assert train_bridge_ids.isdisjoint(test_bridge_ids)

    # Report malformed lines skipped specifically in PA_2023.txt from loader and raw read
    malformed_2023 = [m for m in loaded["malformed_rows_skipped"] if m.get("year") == 2023]
    with open(PA_2023_PATH, "r", encoding="latin-1") as fh:
        raw_lines_2023 = sum(1 for _ in fh) - 1

    raw_2023 = pd.read_csv(
        PA_2023_PATH,
        dtype=str,
        encoding="latin-1",
        low_memory=False,
        on_bad_lines="skip",
    )
    skipped_2023 = int(raw_lines_2023 - len(raw_2023))
    print(f"PA_2023.txt raw_lines={raw_lines_2023:,}, parsed_rows={len(raw_2023):,}, skipped={skipped_2023}, loader_malformed_2023={malformed_2023}")

    raw_2023["bridge_id"] = (
        raw_2023["STATE_CODE_001"].fillna("").str.strip()
        + "_"
        + raw_2023["STRUCTURE_NUMBER_008"].fillna("").str.strip()
    )
    pa2023_all_ids = set(raw_2023["bridge_id"])

    # Load existing 50 bridges from sample_pa_bridges.csv to exclude them
    existing_sample = pd.read_csv(EXISTING_SAMPLE_PATH, dtype=str)
    existing_ids = set(existing_sample["bridge_id"].astype(str).str.strip())

    # Valid bridge_ids present in PA_2023 according to Stage 3 loader (YEAR == 2023)
    panel_2023_ids = set(panel.loc[panel["YEAR"] == 2023, "bridge_id"].astype(str))

    # Filter PA_2023 raw rows:
    # - bridge_id in Stage 3 test split AND in panel YEAR==2023
    # - bridge_id NOT in existing 50 sample bridges
    # - valid non-empty STRUCTURE_NUMBER_008
    # - no missing/empty values in any REQUIRED_RAW_COLS
    no_missing_raw = raw_2023[REQUIRED_RAW_COLS].apply(
        lambda s: s.notna() & s.astype(str).str.strip().ne("")
    ).all(axis=1)

    eligible = raw_2023[
        raw_2023["bridge_id"].isin(test_bridge_ids)
        & raw_2023["bridge_id"].isin(panel_2023_ids)
        & ~raw_2023["bridge_id"].isin(existing_ids)
        & no_missing_raw
    ].drop_duplicates(subset=["bridge_id"]).sort_values("bridge_id").reset_index(drop=True)

    print(f"Eligible PA_2023 test-split rows (no missing required raw cols, excluding sample_pa_bridges.csv): {len(eligible):,}")
    if len(eligible) < N_SAMPLE:
        print(f"ERROR: Fewer than {N_SAMPLE} eligible rows exist ({len(eligible)}).", file=sys.stderr)
        return 1

    sampled = eligible.sample(n=N_SAMPLE, random_state=SAMPLE_SEED).reset_index(drop=True)

    cols_labelled = ["bridge_id"] + REQUIRED_RAW_COLS + RATING_COLS
    cols_unlabelled = ["bridge_id"] + REQUIRED_RAW_COLS

    # Confirm exact column format match with sample_pa_bridges.csv
    assert list(existing_sample.columns) == cols_labelled, (
        f"Column mismatch: {list(existing_sample.columns)} vs {cols_labelled}"
    )

    df_labelled = sampled[cols_labelled].copy()
    df_unlabelled = sampled[cols_unlabelled].copy()

    labelled_path = OUT_DIR / "demo_pa_bridges_2023.csv"
    unlabelled_path = OUT_DIR / "demo_pa_bridges_2023_no_labels.csv"
    df_labelled.to_csv(labelled_path, index=False)
    df_unlabelled.to_csv(unlabelled_path, index=False)

    # Verification checks
    new_ids = set(df_labelled["bridge_id"])
    inter_test = len(new_ids & test_bridge_ids)
    inter_train = len(new_ids & train_bridge_ids)
    inter_existing = len(new_ids & existing_ids)
    all_in_pa2023 = new_ids.issubset(pa2023_all_ids)
    ids_identical = df_labelled["bridge_id"].equals(df_unlabelled["bridge_id"])

    size_labelled = labelled_path.stat().st_size
    size_unlabelled = unlabelled_path.stat().st_size

    print(f"Row count: {len(df_labelled)}")
    print(f"Intersection with Stage 3 test set: {inter_test}/{N_SAMPLE}")
    print(f"Intersection with Stage 3 training set: {inter_train}")
    print(f"Intersection with sample_pa_bridges.csv: {inter_existing}")
    print(f"bridge_id identical between labelled & no_labels: {ids_identical}")
    print(f"Every bridge_id appears in PA_2023.txt: {all_in_pa2023}")
    print(f"demo_pa_bridges_2023.csv size: {size_labelled:,} bytes ({size_labelled / 1024:.2f} KB)")
    print(f"demo_pa_bridges_2023_no_labels.csv size: {size_unlabelled:,} bytes ({size_unlabelled / 1024:.2f} KB)")

    assert len(df_labelled) == N_SAMPLE
    assert inter_test == N_SAMPLE
    assert inter_train == 0
    assert inter_existing == 0
    assert ids_identical
    assert all_in_pa2023
    assert size_labelled < 100 * 1024
    assert size_unlabelled < 100 * 1024

    sampled_ids = df_labelled["bridge_id"].tolist()
    readme_lines = [
        "# PA NBI 2023 Demo CSV Files",
        "",
        "- **Source file:** `storage/datasets/nbi/PA_2023.txt` (FHWA NBI 2023 Pennsylvania delimited ASCII; `0` bad lines skipped by `on_bad_lines=\"skip\"`)",
        "- **Loader:** `backend/app/fleet/nbi_loader.py` (`load_nbi_panel`, `on_bad_lines=\"skip\"`)",
        f"- **Selection seed:** `{SAMPLE_SEED}` (`pandas.DataFrame.sample(n={N_SAMPLE}, random_state={SAMPLE_SEED})` after sorting eligible rows by `bridge_id`)",
        f"- **Split rule:** Stage 3 `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state={SPLIT_SEED})` grouped by `bridge_id` on the 2011–2025 PA NBI panel; sampled strictly from `YEAR == 2023` held-out TEST bridges (`0` overlap with training bridges).",
        "- **Exclusion:** Excluded all 50 `bridge_id`s present in `data/samples/sample_pa_bridges.csv` (`0` overlap), and required non-empty values across all 17 raw NBI columns required by `POST /api/predict/bridges`.",
        f"- **Selection count:** `{N_SAMPLE}` rows (`{len(eligible):,}` eligible rows found).",
        f"- **`demo_pa_bridges_2023.csv`:** {len(df_labelled)} rows, {size_labelled:,} bytes ({size_labelled / 1024:.2f} KB) — verbatim `PA_2023.txt` values with rating/label columns (`DECK_COND_058`, `SUPERSTRUCTURE_COND_059`, `SUBSTRUCTURE_COND_060`, `CULVERT_COND_062`, `BRIDGE_CONDITION`).",
        f"- **`demo_pa_bridges_2023_no_labels.csv`:** {len(df_unlabelled)} rows, {size_unlabelled:,} bytes ({size_unlabelled / 1024:.2f} KB) — identical 30 rows minus rating/label columns.",
        "",
        "## Upload Instruction",
        "- Because these rows are a **2023** PA NBI snapshot, upload them with **`reference_year=2023`** (in the `/upload/bridges` UI Reference Year field or `-F \"reference_year=2023\"` via API).",
        "",
        "## Verification Summary",
        f"- Intersection with Stage 3 test `bridge_id`s: `{inter_test}/{N_SAMPLE}`",
        f"- Intersection with Stage 3 training `bridge_id`s: `{inter_train}`",
        f"- Intersection with `data/samples/sample_pa_bridges.csv`: `{inter_existing}`",
        f"- All `bridge_id`s present in `PA_2023.txt`: `{all_in_pa2023}`",
        "",
        "## Selected `bridge_id` List (30 bridges)",
        "",
    ]
    for i, bid in enumerate(sampled_ids, start=1):
        readme_lines.append(f"{i}. `{bid}`")

    readme_path = OUT_DIR / "README_demo_pa_bridges_2023.md"
    readme_path.write_text("\n".join(readme_lines) + "\n", encoding="utf-8")
    print(f"Wrote {readme_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
