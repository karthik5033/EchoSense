"""
Pluggable Bridge Vibration Data Layer (Stage 1).

Supported sources:
- 'auto':           Loads real Z24 files if present in config['data']['z24']['data_dir'];
                    otherwise falls back to the SYNTHETIC Euler-Bernoulli beam simulator.
- 'z24':            Requires real local Z24 benchmark files (never fabricates Z24 data).
- 'synthetic_beam': Generates SYNTHETIC Euler-Bernoulli beam recordings from config.
- 'legacy_ae':      [LEGACY] Smartphone acoustic emission loader, gated behind
                    `legacy_ae_mode=True` (in config or explicit argument).
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.data.beam_simulator import (
    compute_beam_modal_properties,
    generate_synthetic_beam_dataset,
    generate_synthetic_transition_stream,
)
from app.data.schemas import BridgeDataset, BridgeVibrationRecord
from app.data.z24_loader import Z24DataNotFoundError, has_z24_files, load_z24_dataset

logger = logging.getLogger("topoae.data")


def _load_legacy_smartphone_ae(config: Dict[str, Any], seed: int) -> BridgeDataset:
    """
    [LEGACY] Smartphone / Acoustic Emission synthetic burst loader.
    Disabled by default; requires `legacy_ae_mode=True`.
    """
    from app.scripts.import_benchmarks import generate_synthetic_ae_burst

    rng = np.random.default_rng(seed)
    sr = 48000.0
    records = []
    specs = [
        ("LEGACY_AE_TENSILE", 0, 148.6, 1.18),
        ("LEGACY_AE_SHEAR", 1, 95.0, 1.35),
    ]
    for idx, (name, label, freq_khz, amp) in enumerate(specs):
        # Generate deterministic legacy burst
        np.random.seed(seed + idx)
        sig = generate_synthetic_ae_burst(
            duration_sec=0.02,
            sample_rate=int(sr),
            peak_amp=amp,
            freq_khz=freq_khz,
        )
        records.append(
            BridgeVibrationRecord(
                record_id=f"SYNTHETIC_{name}_{idx:02d}",
                dataset_name="LEGACY_SMARTPHONE_AE_SYNTHETIC",
                is_synthetic=True,
                signal=sig,
                sample_rate_hz=sr,
                damage_label=label,
                damage_state=f"SYNTHETIC_{name}",
                time_block=idx,
                channel_id="LEGACY_PHONE_MIC",
                metadata={"legacy": True, "is_synthetic": True, "group_id": f"LEGACY_{idx}"},
            )
        )
    return BridgeDataset(
        records=records,
        dataset_name="LEGACY_SMARTPHONE_AE_SYNTHETIC",
        is_synthetic=True,
        source_type="legacy_ae",
        class_names=[s[0] for s in specs],
        metadata={"legacy": True, "is_synthetic": True},
    )


def load_vibration_dataset(
    source: Optional[str] = None,
    config: Optional[Dict[str, Any]] = None,
    config_path: Optional[str | Path] = None,
    z24_dir: Optional[str | Path] = None,
    legacy_ae_mode: Optional[bool] = None,
    seed: Optional[int] = None,
) -> BridgeDataset:
    """
    Unified pluggable entry point for loading bridge vibration datasets.
    """
    cfg = config if config is not None else load_bridge_config(config_path)
    proj_cfg = cfg.get("project", {})
    use_seed = int(seed if seed is not None else proj_cfg.get("seed", 42))
    set_global_seeds(use_seed)

    selected_source = (source or cfg.get("data", {}).get("source", "auto")).lower().strip()
    allow_legacy = bool(
        legacy_ae_mode if legacy_ae_mode is not None else proj_cfg.get("legacy_ae_mode", False)
    )

    if selected_source == "legacy_ae":
        if not allow_legacy:
            raise PermissionError(
                "The smartphone acoustic emission loader is marked [LEGACY] and disabled by default. "
                "Pass legacy_ae_mode=True (or set project.legacy_ae_mode: true) to use it."
            )
        logger.warning("[LEGACY] Loading legacy smartphone/AE dataset (synthetic AE bursts).")
        return _load_legacy_smartphone_ae(cfg, seed=use_seed)

    if selected_source == "z24":
        return load_z24_dataset(cfg, z24_dir_override=z24_dir)

    if selected_source == "auto":
        z24_path = z24_dir or cfg.get("data", {}).get("z24", {}).get("data_dir", "storage/datasets/z24")
        if has_z24_files(z24_path):
            logger.info("Loading real Z24 bridge benchmark dataset from %s", z24_path)
            return load_z24_dataset(cfg, z24_dir_override=z24_dir)
        logger.warning(
            "Z24 benchmark files not found at '%s'. Falling back to SYNTHETIC Euler-Bernoulli beam simulator.",
            z24_path,
        )
        return generate_synthetic_beam_dataset(cfg, seed=use_seed)

    if selected_source == "synthetic_beam":
        return generate_synthetic_beam_dataset(cfg, seed=use_seed)

    raise ValueError(
        f"Unknown data source '{selected_source}'. Expected 'auto', 'z24', 'synthetic_beam', or 'legacy_ae'."
    )


__all__ = [
    "BridgeDataset",
    "BridgeVibrationRecord",
    "Z24DataNotFoundError",
    "compute_beam_modal_properties",
    "generate_synthetic_beam_dataset",
    "generate_synthetic_transition_stream",
    "has_z24_files",
    "load_vibration_dataset",
    "load_z24_dataset",
]
