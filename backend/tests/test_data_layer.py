"""Stage 1 Tests: Pluggable Bridge Data Layer (Z24 + SYNTHETIC Euler-Bernoulli Beam + Legacy Flag)."""

import numpy as np
import pytest

from app.core.bridge_config import load_bridge_config, set_global_seeds
from app.data import (
    Z24DataNotFoundError,
    compute_beam_modal_properties,
    generate_synthetic_beam_dataset,
    generate_synthetic_transition_stream,
    load_vibration_dataset,
)


def test_config_loads_and_seeds():
    cfg = load_bridge_config()
    assert "TopoAE" in cfg["project"]["name"]
    assert cfg["project"]["legacy_ae_mode"] is False
    assert set_global_seeds(cfg["project"]["seed"]) == 42


def test_synthetic_beam_physics_and_labels():
    cfg = load_bridge_config()
    beam_cfg = cfg["data"]["synthetic_beam"]["beam"]

    # Healthy vs damaged natural frequencies must decrease monotonically with stiffness reduction
    healthy = compute_beam_modal_properties(beam_cfg, stiffness_reduction=0.0, temperature_c=20.0)
    damaged = compute_beam_modal_properties(beam_cfg, stiffness_reduction=0.35, temperature_c=20.0)
    assert damaged["natural_frequencies_hz"][0] < healthy["natural_frequencies_hz"][0]

    # Temperature variation changes modulus and frequencies
    cold = compute_beam_modal_properties(beam_cfg, stiffness_reduction=0.0, temperature_c=-5.0)
    hot = compute_beam_modal_properties(beam_cfg, stiffness_reduction=0.0, temperature_c=35.0)
    assert cold["natural_frequencies_hz"][0] > hot["natural_frequencies_hz"][0]

    # Dataset generation tags everything SYNTHETIC, uses >=150 records/state,
    # crosses every damage state with the full temperature range independently,
    # and keeps all modal frequencies well below Nyquist.
    ds = generate_synthetic_beam_dataset(cfg, seed=42)
    assert ds.is_synthetic is True
    assert "SYNTHETIC" in ds.dataset_name
    summary = ds.summary()
    assert summary["is_synthetic"] is True
    assert "synthetic_notice" in summary
    assert beam_cfg["records_per_state"] >= 150
    assert len(ds.records) == 4 * beam_cfg["records_per_state"]

    nyquist_hz = 0.5 * beam_cfg["sample_rate_hz"]
    group_ids = [r.metadata["group_id"] for r in ds.records]
    assert len(set(group_ids)) == len(ds.records)

    temps_by_label = {}
    all_labels = []
    all_temps = []
    for rec in ds.records:
        assert rec.is_synthetic is True
        assert "SYNTHETIC" in rec.damage_state
        assert "SYNTHETIC" in rec.record_id
        assert len(rec.signal) == int(beam_cfg["sample_rate_hz"] * beam_cfg["record_duration_sec"])
        assert not np.isnan(rec.signal).any()
        assert max(rec.metadata["natural_frequencies_hz"]) < 0.55 * nyquist_hz
        temps_by_label.setdefault(rec.damage_label, []).append(rec.temperature_c)
        all_labels.append(rec.damage_label)
        all_temps.append(rec.temperature_c)

    # Every state must span the exact same full temperature range (zero confounding)
    for lbl, t_list in temps_by_label.items():
        assert min(t_list) == pytest.approx(-5.0, abs=0.05)
        assert max(t_list) == pytest.approx(35.0, abs=0.05)
    corr = float(np.corrcoef(all_labels, all_temps)[0, 1])
    assert abs(corr) < 1e-3


def test_auto_falls_back_to_synthetic_and_z24_raises_when_missing(tmp_path):
    cfg = load_bridge_config()

    with pytest.raises(Z24DataNotFoundError):
        load_vibration_dataset(source="z24", config=cfg, z24_dir=tmp_path)

    ds_auto = load_vibration_dataset(source="auto", config=cfg, z24_dir=tmp_path)
    assert ds_auto.source_type == "synthetic_beam"
    assert ds_auto.is_synthetic is True


def test_z24_loader_reads_local_npy_and_manifest(tmp_path):
    cfg = load_bridge_config()
    sr = 100.0
    t = np.linspace(0, 5.0, int(5.0 * sr), endpoint=False)
    sig_h = np.sin(2 * np.pi * 4.0 * t).astype(np.float32)
    sig_d = np.sin(2 * np.pi * 3.4 * t).astype(np.float32)
    np.save(tmp_path / "pdt_01_ref.npy", sig_h)
    np.save(tmp_path / "pdt_12_dmg.npy", sig_d)

    ds = load_vibration_dataset(source="z24", config=cfg, z24_dir=tmp_path)
    assert ds.is_synthetic is False
    assert ds.source_type == "z24"
    assert len(ds.records) == 2
    labels = {r.record_id: r.damage_label for r in ds.records}
    assert labels["Z24_pdt_01_ref_ch0"] == 0
    assert labels["Z24_pdt_12_dmg_ch0"] == 1


def test_legacy_ae_requires_flag():
    cfg = load_bridge_config()
    with pytest.raises(PermissionError):
        load_vibration_dataset(source="legacy_ae", config=cfg, legacy_ae_mode=False)

    ds_legacy = load_vibration_dataset(source="legacy_ae", config=cfg, legacy_ae_mode=True)
    assert ds_legacy.source_type == "legacy_ae"
    assert ds_legacy.metadata["legacy"] is True


def test_transition_stream_reproducible():
    cfg = load_bridge_config()
    s1 = generate_synthetic_transition_stream(cfg, seed=42)
    s2 = generate_synthetic_transition_stream(cfg, seed=42)
    assert s1["is_synthetic"] is True
    assert np.allclose(s1["signal"], s2["signal"])
    assert s1["damaged_natural_freqs_hz"][0] < s1["healthy_natural_freqs_hz"][0]
