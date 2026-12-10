"""Build the bundled real-world bridge datasets from the public raw downloads.

Usage:
    python scripts/datasets/build_real_world.py <raw_dir> [--ponneri <xlsx>]

<raw_dir> must hold:
  - FHWA NBI delimited files  {ST}23.txt and {ST}24.txt  (https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm)
  - kw51_trackedmodes.zip     (Zenodo 3745914, KU Leuven KW51 railway bridge)
  - flood_CableStayedBridge_SHM_features_2026-03-27_2026-04-10.csv (Zenodo 20443860, FLOOD-SHAB)
Writes CSVs + manifest.json to data/real_world/ and mirrors them to frontend/public/datasets/
so the browser lab can load them. Every analysis downstream is computed from these files.
"""

from __future__ import annotations

import argparse
import json
import shutil
import zipfile
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "data" / "real_world"
PUBLIC = REPO / "frontend" / "public" / "datasets"
SEED = 42
BRIDGES_PER_STATE = 1200

STATES = {
    "PA": "Pennsylvania", "NY": "New York", "CA": "California", "TX": "Texas",
    "OH": "Ohio", "FL": "Florida", "WA": "Washington", "IL": "Illinois",
}

NBI_COLS = [
    "STATE_CODE_001", "STRUCTURE_NUMBER_008", "COUNTY_CODE_003", "LAT_016", "LONG_017",
    "YEAR_BUILT_027", "ADT_029", "DESIGN_LOAD_031", "STRUCTURE_KIND_043A", "STRUCTURE_TYPE_043B",
    "MAIN_UNIT_SPANS_045", "MAX_SPAN_LEN_MT_048", "STRUCTURE_LEN_MT_049", "DECK_WIDTH_MT_052",
    "DECK_COND_058", "SUPERSTRUCTURE_COND_059", "SUBSTRUCTURE_COND_060", "CULVERT_COND_062",
    "OPERATING_RATING_064", "INVENTORY_RATING_066", "YEAR_RECONSTRUCTED_106", "PERCENT_ADT_TRUCK_109",
    "BRIDGE_CONDITION", "LOWEST_RATING",
]


def _read_nbi(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path, dtype=str, encoding="latin-1", low_memory=False, on_bad_lines="skip")  # same as app.fleet.nbi_loader
    df.columns = [c.strip().strip("'\"") for c in df.columns]
    df = df.apply(lambda s: s.str.strip().str.strip("'\"") if s.dtype == object else s)
    if "RECORD_TYPE_005A" in df.columns:
        df = df[df["RECORD_TYPE_005A"] == "1"]  # on-record structures only
    return df[[c for c in NBI_COLS if c in df.columns]]


def build_nbi(raw: Path, rng: np.random.Generator) -> list[dict]:
    entries = []
    for st, name in STATES.items():
        y23, y24 = _read_nbi(raw / f"{st}23.txt"), _read_nbi(raw / f"{st}24.txt")
        both = sorted(set(y23["STRUCTURE_NUMBER_008"]) & set(y24["STRUCTURE_NUMBER_008"]))
        pick = set(rng.choice(both, size=min(BRIDGES_PER_STATE, len(both)), replace=False))
        parts = []
        for year, df in ((2023, y23), (2024, y24)):
            d = df[df["STRUCTURE_NUMBER_008"].isin(pick)].drop_duplicates("STRUCTURE_NUMBER_008").copy()
            d.insert(0, "DATA_YEAR", year)
            parts.append(d)
        out = pd.concat(parts).sort_values(["STRUCTURE_NUMBER_008", "DATA_YEAR"])
        fname = f"nbi_{st.lower()}_2023_2024.csv"
        out.to_csv(OUT / fname, index=False)
        entries.append({
            "id": f"nbi_{st.lower()}", "file": fname, "kind": "inventory",
            "title": f"{name} bridge inventory (FHWA NBI 2023–2024)",
            "region": f"{name}, USA", "rows": int(len(out)), "bridges": int(out["STRUCTURE_NUMBER_008"].nunique()),
            "source": "FHWA National Bridge Inventory, delimited state files",
            "url": "https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm", "license": "US public domain",
            "note": f"Random sample (seed {SEED}) of {BRIDGES_PER_STATE} on-record bridges present in both years.",
        })
        print(fname, len(out))
    return entries


def _datenum_to_iso(dn: float) -> str:
    return (datetime.fromordinal(int(dn)) + timedelta(days=dn % 1) - timedelta(days=366)).strftime("%Y-%m-%dT%H:%M:%S")


def build_kw51(raw: Path) -> dict:
    import scipy.io as sio

    with zipfile.ZipFile(raw / "kw51_trackedmodes.zip") as z:
        z.extract("trackedmodes/trackedmodes.mat", raw / "kw51")
    m = sio.loadmat(raw / "kw51" / "trackedmodes" / "trackedmodes.mat", squeeze_me=True, struct_as_record=False)["modes"]
    env_labels = list(m.labels_env)
    df = pd.DataFrame({"timestamp": [_datenum_to_iso(t) for t in m.sdn]})
    for i in range(m.f.shape[1]):
        df[f"freq_mode_{i + 1:02d}_Hz"] = np.round(m.f[:, i], 5)
    df["temperature_C"] = np.round(m.env[:, env_labels.index("tVL")], 3)  # air temperature at the bridge
    df["temp_deck_C"] = np.round(m.env[:, env_labels.index("tBD31A")], 3)
    df["event_window"] = np.where(df["timestamp"] < "2019-05-15", "before_retrofit",
                                  np.where(df["timestamp"] <= "2019-09-27", "during_retrofit", "after_retrofit"))
    df = df.iloc[::2].reset_index(drop=True)  # 2-hourly keeps the file small; modes are tracked hourly
    fname = "kw51_railway_bridge_modes_2018_2020.csv"
    df.to_csv(OUT / fname, index=False)
    print(fname, len(df))
    return {
        "id": "kw51", "file": fname, "kind": "monitoring",
        "title": "KW51 steel railway bridge, Leuven (tracked modes 2018–2020)",
        "region": "Leuven, Belgium", "rows": int(len(df)),
        "source": "Maes & Lombaert, KU Leuven, Zenodo 10.5281/zenodo.3745914",
        "url": "https://zenodo.org/records/3745914", "license": "CC BY-NC-SA 4.0",
        "note": "14 automatically tracked natural frequencies plus air/deck temperature; retrofit 15 May–27 Sep 2019 is a known structural change.",
    }


def build_flood(raw: Path) -> dict:
    src = pd.read_csv(raw / "flood_CableStayedBridge_SHM_features_2026-03-27_2026-04-10.csv")
    keep = ["timestamp"] + [c for c in src.columns if c.startswith("freq_mode_")]
    keep += ["temp_air_C", "temp_slab_intrados_C", "water_level_proxy_m"] + [c for c in src.columns if c.startswith("rms_")]
    df = src[keep].rename(columns={"temp_air_C": "temperature_C"}).copy()
    df["timestamp"] = pd.to_datetime(df["timestamp"], format="%d-%b-%Y %H:%M:%S").dt.strftime("%Y-%m-%dT%H:%M:%S")
    df["event_window"] = np.select(
        [src["pre_event_window"] == 1, src["april_2026_hydrometric_event_window"] == 1, src["post_event_window"] == 1],
        ["pre_event", "flood_event", "post_event"], default="")
    fname = "flood_shab_cable_stayed_bridge_2026.csv"
    df.to_csv(OUT / fname, index=False)
    print(fname, len(df))
    return {
        "id": "flood_shab", "file": fname, "kind": "monitoring",
        "title": "Cable-stayed bridge over the Saline River during the April 2026 flood",
        "region": "Italy (FLOOD-SHAB case study)", "rows": int(len(df)),
        "source": "FLOOD-SHAB project 101154316, Zenodo 10.5281/zenodo.20443860",
        "url": "https://zenodo.org/records/20443860", "license": "CC BY 4.0",
        "note": "30-minute records: tracked modal frequencies, RMS accelerations, temperature and river level across a flood.",
    }


def build_acceleration_xlsx(xlsx: Path, dataset_id: str, title: str, region: str, url: str) -> dict:
    """Convert a raw accelerometer workbook (e.g. Ponneri bridge, India) into time_s + channel columns."""
    df = pd.read_excel(xlsx).apply(pd.to_numeric, errors="coerce").dropna(axis=1, how="all").dropna()
    tcol = next((c for c in df.columns if "time" in str(c).lower()), df.columns[0])
    out = pd.DataFrame({"time_s": df[tcol] - df[tcol].iloc[0]})
    for c in df.columns:
        if c != tcol:
            out[str(c).strip().replace(" ", "_")] = df[c]
    fname = f"{dataset_id}.csv"
    out.to_csv(OUT / fname, index=False)
    print(fname, len(out))
    return {"id": dataset_id, "file": fname, "kind": "acceleration", "title": title, "region": region,
            "rows": int(len(out)), "source": url, "url": url, "license": "CC BY 4.0",
            "note": "Raw accelerations; sampling rate inferred from time_s."}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("raw_dir", type=Path)
    ap.add_argument("--ponneri", type=Path, help="'8 am local train.XLSX' from Mendeley hh52mhtndg (manual download)")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = build_nbi(a.raw_dir, np.random.default_rng(SEED)) + [build_kw51(a.raw_dir), build_flood(a.raw_dir)]
    if a.ponneri:
        manifest.append(build_acceleration_xlsx(
            a.ponneri, "ponneri_bridge_india_local_train", "Ponneri bridge, Tamil Nadu, under a local train",
            "Ponneri, Tamil Nadu, India", "https://data.mendeley.com/datasets/hh52mhtndg/2"))
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    PUBLIC.mkdir(parents=True, exist_ok=True)
    for e in manifest:
        shutil.copy2(OUT / e["file"], PUBLIC / e["file"])
    shutil.copy2(OUT / "manifest.json", PUBLIC / "manifest.json")
    print(f"{len(manifest)} datasets -> {OUT} (mirrored to {PUBLIC})")


if __name__ == "__main__":
    main()
