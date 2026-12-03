"""
Z24 Bridge Benchmark Loader (Stage 1).

Note on data acquisition:
- Download URLs are intentionally NOT guessed.
- Place local Z24 benchmark files (.mat, .csv, .txt, .npy, .npz) in the configured
  `data.z24.data_dir` (default: `storage/datasets/z24/`).
- If no files are present, `Z24DataNotFoundError` is raised with clear instructions,
  allowing `load_vibration_dataset(source="auto")` to fall back cleanly to the
  SYNTHETIC Euler-Bernoulli beam simulator.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy.io import loadmat

from app.core.bridge_config import resolve_repo_path
from app.data.schemas import BridgeDataset, BridgeVibrationRecord


SUPPORTED_Z24_EXTENSIONS = {".mat", ".csv", ".txt", ".npy", ".npz"}


class Z24DataNotFoundError(FileNotFoundError):
    """Raised when local Z24 benchmark files are absent or unreadable."""


def _infer_state_from_filename(
    filename: str,
    healthy_keywords: List[str],
) -> Tuple[int, str]:
    """
    Infer coarse health state (0=Healthy, 1=Damaged) from Z24 scenario filenames
    when no explicit metadata manifest is supplied.
    """
    low = filename.lower()
    for kw in healthy_keywords:
        if kw.lower() in low:
            return 0, "Z24_HEALTHY"

    # Z24 progressive damage scenarios PDT_01..PDT_17 or DMG_*
    match = re.search(r"(?:pdt|dmg|damage|scenario)[_-]?(\d+)", low)
    if match:
        code = int(match.group(1))
        if code <= 2:
            return 0, f"Z24_HEALTHY_SCENARIO_{code:02d}"
        return 1, f"Z24_DAMAGED_SCENARIO_{code:02d}"

    return 1, "Z24_DAMAGED_OR_UNKNOWN"


def _extract_array_from_mat(mat_path: Path, channel_idx: int) -> Tuple[np.ndarray, Optional[float]]:
    """Extract 1D acceleration array and optional temperature from a MATLAB .mat file."""
    try:
        mat = loadmat(str(mat_path))
    except NotImplementedError as exc:
        raise ValueError(
            f"{mat_path.name} appears to be MATLAB v7.3 (HDF5). "
            "Convert to .npy/.csv or install h5py to load v7.3 .mat files."
        ) from exc

    temp_c: Optional[float] = None
    for k, v in mat.items():
        if k.startswith("__"):
            continue
        if "temp" in k.lower() and isinstance(v, np.ndarray) and v.size > 0:
            temp_c = float(np.mean(v))

    # Pick the largest numeric 1D/2D array as the vibration time series
    candidates: List[Tuple[int, np.ndarray]] = []
    for k, v in mat.items():
        if k.startswith("__"):
            continue
        if isinstance(v, np.ndarray) and np.issubdtype(v.dtype, np.number) and v.size >= 64:
            candidates.append((v.size, v))

    if not candidates:
        raise ValueError(f"No numeric vibration array (>=64 samples) found in {mat_path}")

    _, arr = max(candidates, key=lambda item: item[0])
    arr = np.asarray(arr, dtype=np.float32)
    if arr.ndim == 2:
        # Assume longer axis is time
        if arr.shape[0] < arr.shape[1]:
            arr = arr.T
        ch = min(channel_idx, arr.shape[1] - 1)
        arr = arr[:, ch]
    return arr.ravel(), temp_c


def _extract_array_from_file(path: Path, channel_idx: int) -> Tuple[np.ndarray, Optional[float]]:
    """Load vibration array and optional temperature from .mat, .csv, .txt, .npy, or .npz."""
    ext = path.suffix.lower()
    temp_c: Optional[float] = None

    if ext == ".mat":
        return _extract_array_from_mat(path, channel_idx)

    if ext == ".npy":
        arr = np.load(str(path))
        arr = np.asarray(arr, dtype=np.float32)
        if arr.ndim == 2:
            if arr.shape[0] < arr.shape[1]:
                arr = arr.T
            arr = arr[:, min(channel_idx, arr.shape[1] - 1)]
        return arr.ravel(), None

    if ext == ".npz":
        npz = np.load(str(path))
        if "temperature_c" in npz:
            temp_c = float(np.mean(npz["temperature_c"]))
        key = "signal" if "signal" in npz else ("data" if "data" in npz else list(npz.files)[0])
        arr = np.asarray(npz[key], dtype=np.float32)
        if arr.ndim == 2:
            if arr.shape[0] < arr.shape[1]:
                arr = arr.T
            arr = arr[:, min(channel_idx, arr.shape[1] - 1)]
        return arr.ravel(), temp_c

    # CSV or whitespace-delimited TXT
    sep = "," if ext == ".csv" else r"\s+"
    df = pd.read_csv(path, sep=sep, engine="python")
    for col in df.columns:
        if "temp" in str(col).lower():
            temp_c = float(pd.to_numeric(df[col], errors="coerce").mean())
    num_df = df.select_dtypes(include=[np.number])
    if num_df.empty:
        raise ValueError(f"No numeric vibration columns found in {path}")
    # Drop time/temperature columns if clearly named
    vib_cols = [
        c for c in num_df.columns
        if not any(tok in str(c).lower() for tok in ("time", "temp", "timestamp", "index"))
    ]
    use_cols = vib_cols if vib_cols else list(num_df.columns)
    col = use_cols[min(channel_idx, len(use_cols) - 1)]
    return num_df[col].to_numpy(dtype=np.float32), temp_c


def _load_optional_manifest(z24_dir: Path) -> Dict[str, Dict[str, Any]]:
    """
    Load optional `metadata.csv` or `labels.json` mapping filenames to
    {damage_label, damage_state, temperature_c, sample_rate_hz, time_block}.
    """
    manifest: Dict[str, Dict[str, Any]] = {}
    json_path = z24_dir / "labels.json"
    csv_path = z24_dir / "metadata.csv"

    if json_path.exists():
        with open(json_path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            manifest.update(raw)
        elif isinstance(raw, list):
            for entry in raw:
                if "filename" in entry:
                    manifest[entry["filename"]] = entry
    elif csv_path.exists():
        df = pd.read_csv(csv_path)
        if "filename" in df.columns:
            for _, row in df.iterrows():
                manifest[str(row["filename"])] = row.to_dict()
    return manifest


def has_z24_files(z24_dir: str | Path) -> bool:
    """Return True if the Z24 directory exists and contains at least one supported data file."""
    path = resolve_repo_path(z24_dir)
    if not path.exists() or not path.is_dir():
        return False
    for p in path.rglob("*"):
        if p.is_file() and p.suffix.lower() in SUPPORTED_Z24_EXTENSIONS:
            if p.name.lower() in {"metadata.csv", "labels.json"}:
                continue
            return True
    return False


def load_z24_dataset(config: Dict[str, Any], z24_dir_override: Optional[str | Path] = None) -> BridgeDataset:
    """
    Load real Z24 Bridge benchmark recordings from a local directory.

    Raises Z24DataNotFoundError if the directory or supported measurement files
    are missing (never fabricates Z24 measurements or guesses external URLs).
    """
    z24_cfg = config.get("data", {}).get("z24", {})
    z24_dir = resolve_repo_path(z24_dir_override or z24_cfg.get("data_dir", "storage/datasets/z24"))

    if not has_z24_files(z24_dir):
        raise Z24DataNotFoundError(
            f"Z24 benchmark files not found in '{z24_dir}'. "
            "Download URLs are not guessed automatically. Please place local Z24 "
            "(.mat, .csv, .txt, .npy, or .npz) files in that directory, or set "
            "data.source='synthetic_beam' / 'auto' to use the SYNTHETIC Euler-Bernoulli beam fallback."
        )

    default_sr = float(z24_cfg.get("sample_rate_hz", 100.0))
    channels = [int(c) for c in z24_cfg.get("channels", [0])]
    healthy_keywords = list(z24_cfg.get("healthy_keywords", ["healthy", "undamaged", "ref", "baseline", "01", "02"]))
    manifest = _load_optional_manifest(z24_dir)

    data_files = sorted(
        p for p in z24_dir.rglob("*")
        if p.is_file()
        and p.suffix.lower() in SUPPORTED_Z24_EXTENSIONS
        and p.name.lower() not in {"metadata.csv", "labels.json"}
    )

    records: List[BridgeVibrationRecord] = []
    seen_states: Dict[int, str] = {}

    for block_idx, fpath in enumerate(data_files):
        meta_entry = manifest.get(fpath.name, {})
        for ch in channels:
            sig, file_temp = _extract_array_from_file(fpath, ch)
            if len(sig) < 64:
                continue

            if "damage_label" in meta_entry and pd.notna(meta_entry["damage_label"]):
                label = int(meta_entry["damage_label"])
                state = str(meta_entry.get("damage_state", f"Z24_STATE_{label}"))
            else:
                label, state = _infer_state_from_filename(fpath.name, healthy_keywords)

            temp_c = meta_entry.get("temperature_c", file_temp)
            temp_c = float(temp_c) if temp_c is not None and not pd.isna(temp_c) else None
            sr = float(meta_entry.get("sample_rate_hz", default_sr))
            t_block = int(meta_entry.get("time_block", block_idx))

            seen_states[label] = state
            rec_id = f"Z24_{fpath.stem}_ch{ch}"
            records.append(
                BridgeVibrationRecord(
                    record_id=rec_id,
                    dataset_name="Z24_REAL",
                    is_synthetic=False,
                    signal=sig,
                    sample_rate_hz=sr,
                    damage_label=label,
                    damage_state=state,
                    stiffness_reduction=None,
                    temperature_c=temp_c,
                    snr_db=None,
                    time_block=t_block,
                    channel_id=f"CH-{ch}",
                    metadata={
                        "source_file": str(fpath),
                        "is_synthetic": False,
                        "group_id": f"Z24_{fpath.stem}",
                    },
                )
            )

    if not records:
        raise Z24DataNotFoundError(
            f"Found files in '{z24_dir}', but none yielded valid >=64-sample vibration series."
        )

    class_names = [seen_states[k] for k in sorted(seen_states.keys())]
    return BridgeDataset(
        records=records,
        dataset_name="Z24_REAL",
        is_synthetic=False,
        source_type="z24",
        class_names=class_names,
        metadata={"data_dir": str(z24_dir), "n_files": len(data_files)},
    )
