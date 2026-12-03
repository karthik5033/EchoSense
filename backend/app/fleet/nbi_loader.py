"""
Real US National Bridge Inventory (NBI) Loader & Deterioration Transition Builder (Stage 3).

Data provenance: Official FHWA NBI delimited ASCII files (`storage/datasets/nbi/`).
All outputs are explicitly labeled as REAL_PA_NBI_DATA.

Key safeguards:
1. Detects the 2010 -> 2011 Pennsylvania `STRUCTURE_NUMBER_008` scheme change
   (only 64/22,362 = 0.3% match across 2010->2011 vs >=98% across 2011-2025)
   and restricts the multi-year panel to consecutive consistent years (2011-2025).
2. Builds Good/Fair/Poor labels from min(Deck 058, Superstructure 059, Substructure 060),
   using Culvert Condition (062) for culverts, and cross-checks against FHWA's
   `BRIDGE_CONDITION` column on 2019-2025.
3. Enforces strict anti-target-leakage: `FORBIDDEN_LEAKAGE_COLS` are never allowed
   in model feature matrices.
4. Separates natural year-to-year deterioration transitions from maintenance/rehab
   interventions (rating improvements or `YEAR_RECONSTRUCTED_106` / `YEAR_BUILT_027` changes).
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from app.core.bridge_config import resolve_repo_path

logger = logging.getLogger("topoae.fleet.nbi")

CONDITION_LABELS: List[str] = ["Good", "Fair", "Poor"]

# Columns that MUST NEVER be used as ML input features (target or direct proxies)
FORBIDDEN_LEAKAGE_COLS = {
    "DECK_COND_058",
    "SUPERSTRUCTURE_COND_059",
    "SUBSTRUCTURE_COND_060",
    "CULVERT_COND_062",
    "BRIDGE_CONDITION",
    "LOWEST_RATING",
    "SUFFICIENCY_RATING",
    "lowest_rating",
    "condition_label",
    "condition_state",
}

MATERIAL_MAP: Dict[int, str] = {
    1: "Concrete",
    2: "Concrete Continuous",
    3: "Steel",
    4: "Steel Continuous",
    5: "Prestressed Concrete",
    6: "Prestressed Concrete Continuous",
    7: "Wood or Timber",
    8: "Masonry",
    9: "Aluminum/Wrought Iron/Cast Iron",
    0: "Other",
}

HARMONIZED_READ_COLS = [
    "STATE_CODE_001",
    "STRUCTURE_NUMBER_008",
    "LAT_016",
    "LONG_017",
    "YEAR_BUILT_027",
    "ADT_029",
    "DESIGN_LOAD_031",
    "STRUCTURE_KIND_043A",
    "STRUCTURE_TYPE_043B",
    "MAIN_UNIT_SPANS_045",
    "MAX_SPAN_LEN_MT_048",
    "STRUCTURE_LEN_MT_049",
    "DECK_WIDTH_MT_052",
    "DECK_COND_058",
    "SUPERSTRUCTURE_COND_059",
    "SUBSTRUCTURE_COND_060",
    "CULVERT_COND_062",
    "OPERATING_RATING_064",
    "INVENTORY_RATING_066",
    "YEAR_RECONSTRUCTED_106",
    "PERCENT_ADT_TRUCK_109",
    "BRIDGE_CONDITION",  # Present 2019-2025 only; used for label cross-check
]


def _parse_nbi_rating(series: pd.Series) -> pd.Series:
    """Convert NBI condition rating strings ('0'..'9', 'N', '') to float (NaN if non-numeric)."""
    s = series.astype(str).str.strip()
    num = pd.to_numeric(s, errors="coerce")
    return num.where((num >= 0) & (num <= 9))


def _parse_dms_coord(series: pd.Series, is_lon: bool = False) -> pd.Series:
    """
    Parse FHWA NBI DDMMSSSS (lat, 8 digits) or DDDMMSSSS (lon, 9 digits) into decimal degrees.
    Returns NaN for missing/zero entries.
    """
    s = series.astype(str).str.strip().str.replace(r"[^0-9]", "", regex=True)
    vals = pd.to_numeric(s, errors="coerce")
    vals = vals.where(vals > 0)

    # Extract DD, MM, SS.SS using integer division
    sec_hundredths = vals % 10000
    rem = (vals // 10000)
    minutes = rem % 100
    degrees = rem // 100

    valid = (minutes < 60) & (sec_hundredths < 6000) & (degrees > 0) & (degrees <= (180 if is_lon else 90))
    dec = degrees + (minutes / 60.0) + ((sec_hundredths / 100.0) / 3600.0)
    dec = dec.where(valid)
    return -dec if is_lon else dec


def inspect_id_scheme_continuity(nbi_dir: Path, state_prefix: str = "PA") -> Dict[str, Any]:
    """
    Check year-to-year `STATE_CODE_001 + STRUCTURE_NUMBER_008` overlap across all
    annual files to detect any structure-number scheme breaks.
    """
    files = sorted(nbi_dir.glob(f"{state_prefix}_*.txt"))
    if not files:
        raise FileNotFoundError(f"No {state_prefix}_*.txt files found in {nbi_dir}")

    transitions: List[Dict[str, Any]] = []
    prev_yr: Optional[int] = None
    prev_ids: Optional[set] = None
    consistent_years: List[int] = []
    break_events: List[Dict[str, Any]] = []

    for f in files:
        yr = int(f.stem.split("_")[1])
        df_id = pd.read_csv(
            f,
            dtype=str,
            encoding="latin-1",
            low_memory=False,
            on_bad_lines="skip",
            usecols=lambda c: c in {"STATE_CODE_001", "STRUCTURE_NUMBER_008"},
        )
        ids = set(df_id["STATE_CODE_001"].fillna("").str.strip() + "_" + df_id["STRUCTURE_NUMBER_008"].fillna("").str.strip())
        ids.discard("_")

        if prev_ids is not None and prev_yr is not None:
            overlap = len(ids & prev_ids)
            rate = overlap / float(max(1, len(prev_ids)))
            transitions.append({
                "from_year": prev_yr,
                "to_year": yr,
                "prev_count": len(prev_ids),
                "curr_count": len(ids),
                "matched_bridges": overlap,
                "match_rate": round(rate, 4),
            })
            if rate < 0.5:
                break_events.append({
                    "break_between": f"{prev_yr}->{yr}",
                    "matched_bridges": overlap,
                    "prev_count": len(prev_ids),
                    "match_rate": round(rate, 4),
                })
                # Reset consecutive consistent run starting at `yr`
                consistent_years = [yr]
            else:
                consistent_years.append(yr)
        else:
            consistent_years = [yr]

        prev_yr = yr
        prev_ids = ids

    return {
        "all_years": [int(f.stem.split("_")[1]) for f in files],
        "year_to_year_overlap": transitions,
        "scheme_breaks": break_events,
        "selected_consistent_years": consistent_years,
    }


def load_nbi_panel(
    nbi_dir: str | Path = "storage/datasets/nbi",
    state_prefix: str = "PA",
    year_range: Optional[Tuple[int, int]] = None,
) -> Dict[str, Any]:
    """
    Load and harmonize real FHWA NBI ASCII files for consecutive consistent years.
    Returns dict with `panel_df`, `schema_audit`, `id_continuity`, `label_crosscheck`.
    """
    nbi_path = resolve_repo_path(nbi_dir)
    id_continuity = inspect_id_scheme_continuity(nbi_path, state_prefix=state_prefix)

    if year_range is not None:
        use_years = [y for y in id_continuity["selected_consistent_years"] if year_range[0] <= y <= year_range[1]]
    else:
        use_years = list(id_continuity["selected_consistent_years"])

    frames: List[pd.DataFrame] = []
    malformed_notes: List[Dict[str, Any]] = []
    crosscheck_matches = 0
    crosscheck_total = 0

    for yr in use_years:
        fpath = nbi_path / f"{state_prefix}_{yr}.txt"
        with open(fpath, "r", encoding="latin-1") as fh:
            raw_lines = sum(1 for _ in fh) - 1

        df = pd.read_csv(
            fpath,
            dtype=str,
            encoding="latin-1",
            low_memory=False,
            on_bad_lines="skip",
            usecols=lambda c: c in HARMONIZED_READ_COLS,
        )
        if len(df) != raw_lines:
            malformed_notes.append({"year": yr, "file": fpath.name, "skipped_rows": int(raw_lines - len(df))})

        df["YEAR"] = yr
        df["bridge_id"] = (
            df["STATE_CODE_001"].fillna("").str.strip()
            + "_"
            + df["STRUCTURE_NUMBER_008"].fillna("").str.strip()
        )

        # Numeric parsing
        for col in [
            "YEAR_BUILT_027", "YEAR_RECONSTRUCTED_106", "ADT_029", "PERCENT_ADT_TRUCK_109",
            "MAIN_UNIT_SPANS_045", "MAX_SPAN_LEN_MT_048", "STRUCTURE_LEN_MT_049",
            "DECK_WIDTH_MT_052", "STRUCTURE_KIND_043A", "STRUCTURE_TYPE_043B",
            "OPERATING_RATING_064", "INVENTORY_RATING_066",
        ]:
            if col in df.columns:
                df[col] = pd.to_numeric(df[col].astype(str).str.strip(), errors="coerce")

        df["lat_deg"] = _parse_dms_coord(df["LAT_016"], is_lon=False)
        df["lon_deg"] = _parse_dms_coord(df["LONG_017"], is_lon=True)
        df["design_load_code"] = df["DESIGN_LOAD_031"].fillna("").astype(str).str.strip()

        # Ratings (strictly for label construction, NEVER features)
        deck_r = _parse_nbi_rating(df["DECK_COND_058"])
        sup_r = _parse_nbi_rating(df["SUPERSTRUCTURE_COND_059"])
        sub_r = _parse_nbi_rating(df["SUBSTRUCTURE_COND_060"])
        culv_r = _parse_nbi_rating(df["CULVERT_COND_062"])

        bridge_min = pd.concat([deck_r, sup_r, sub_r], axis=1).min(axis=1, skipna=True)
        is_culvert = (df["STRUCTURE_TYPE_043B"] == 19) | (bridge_min.isna() & culv_r.notna())
        lowest_rating = np.where(is_culvert & culv_r.notna(), culv_r, bridge_min)
        df["lowest_rating"] = pd.to_numeric(lowest_rating, errors="coerce")
        df["is_culvert"] = is_culvert.astype(int)

        # Good (0): >=7, Fair (1): 5-6, Poor (2): <=4
        cond_label = np.where(
            df["lowest_rating"] >= 7,
            0,
            np.where(df["lowest_rating"] >= 5, 1, np.where(df["lowest_rating"].notna(), 2, np.nan)),
        )
        df["condition_label"] = cond_label
        df["condition_state"] = df["condition_label"].map({0.0: "Good", 1.0: "Fair", 2.0: "Poor"})

        # Cross-check against BRIDGE_CONDITION on 2019-2025
        if "BRIDGE_CONDITION" in df.columns:
            bc = df["BRIDGE_CONDITION"].fillna("").astype(str).str.strip().map({"G": 0.0, "F": 1.0, "P": 2.0})
            valid_cc = bc.notna() & df["condition_label"].notna()
            crosscheck_total += int(valid_cc.sum())
            crosscheck_matches += int((bc[valid_cc] == df.loc[valid_cc, "condition_label"]).sum())

        # Derived physical/traffic features (non-leaking)
        df["bridge_age"] = df["YEAR"] - df["YEAR_BUILT_027"]
        rehab_yr = df["YEAR_RECONSTRUCTED_106"].where(df["YEAR_RECONSTRUCTED_106"] > 1800)
        df["has_rehab"] = rehab_yr.notna().astype(int)
        df["years_since_rehab"] = np.where(rehab_yr.notna(), df["YEAR"] - rehab_yr, df["bridge_age"])
        df["truck_adt"] = df["ADT_029"] * (df["PERCENT_ADT_TRUCK_109"].fillna(0.0) / 100.0)
        df["material_name"] = df["STRUCTURE_KIND_043A"].map(MATERIAL_MAP).fillna("Unknown")

        frames.append(df)

    panel = pd.concat(frames, ignore_index=True)
    # Keep rows with valid Good/Fair/Poor label and valid bridge_age
    panel = panel[panel["condition_label"].notna() & panel["bridge_age"].notna()].copy()
    panel["condition_label"] = panel["condition_label"].astype(int)

    agreement_rate = round(crosscheck_matches / float(max(1, crosscheck_total)), 6)
    logger.info(
        "Loaded REAL PA NBI panel (%d-%d): %d rows, %d unique bridges, 2019-2025 label agreement=%.4f%%",
        min(use_years),
        max(use_years),
        len(panel),
        panel["bridge_id"].nunique(),
        agreement_rate * 100.0,
    )

    return {
        "is_synthetic": False,
        "data_source": "REAL_PA_NBI_DATA",
        "panel_df": panel,
        "id_continuity": id_continuity,
        "malformed_rows_skipped": malformed_notes,
        "label_crosscheck_2019_2025": {
            "compared_rows": crosscheck_total,
            "exact_matches": crosscheck_matches,
            "agreement_rate": agreement_rate,
        },
    }


def build_deterioration_transitions(panel_df: pd.DataFrame) -> Dict[str, Any]:
    """
    Build consecutive year-to-year rating transitions (t -> t+1) per bridge_id,
    flagging and separating maintenance/rehab interventions:
    - rating_improved: lowest_rating(t+1) > lowest_rating(t)
    - reconstructed: YEAR_RECONSTRUCTED_106 changed or YEAR_BUILT_027 changed
    """
    df = panel_df.sort_values(["bridge_id", "YEAR"]).copy()
    g = df.groupby("bridge_id", sort=False)

    df["next_year"] = g["YEAR"].shift(-1)
    df["next_rating"] = g["lowest_rating"].shift(-1)
    df["next_state"] = g["condition_state"].shift(-1)
    df["next_state_id"] = g["condition_label"].shift(-1)
    df["next_rehab_yr"] = g["YEAR_RECONSTRUCTED_106"].shift(-1)
    df["next_built_yr"] = g["YEAR_BUILT_027"].shift(-1)

    consec = df[df["next_year"] == (df["YEAR"] + 1)].copy()
    consec["rating_delta"] = consec["next_rating"] - consec["lowest_rating"]
    consec["rating_improved"] = consec["rating_delta"] > 0

    rehab_changed = (
        consec["next_rehab_yr"].fillna(0) != consec["YEAR_RECONSTRUCTED_106"].fillna(0)
    ) & (consec["next_rehab_yr"].fillna(0) > 0)
    built_changed = consec["next_built_yr"].fillna(0) != consec["YEAR_BUILT_027"].fillna(0)
    consec["reconstructed_flag"] = rehab_changed | built_changed
    consec["is_intervention"] = consec["rating_improved"] | consec["reconstructed_flag"]

    interventions = consec[consec["is_intervention"]].copy()
    natural = consec[~consec["is_intervention"]].copy()

    return {
        "is_synthetic": False,
        "data_source": "REAL_PA_NBI_DATA",
        "total_consecutive_transitions": int(len(consec)),
        "natural_deterioration_rows": int(len(natural)),
        "intervention_rows_total": int(len(interventions)),
        "rating_improved_rows": int(consec["rating_improved"].sum()),
        "reconstructed_changed_rows": int(consec["reconstructed_flag"].sum()),
        "intervention_fraction": round(len(interventions) / float(max(1, len(consec))), 4),
        "natural_transitions_df": natural,
        "interventions_df": interventions,
    }
