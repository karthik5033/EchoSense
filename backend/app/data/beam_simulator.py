"""
SYNTHETIC Euler-Bernoulli Beam Vibration Simulator (Stage 1 Fallback).

Simulates transverse bridge-deck/girder acceleration signals from physical dimensions
and material properties defined in `config/bridge_config.yaml`:
- Span L, width b, depth h, Young's modulus E, mass density rho, boundary conditions
- Stepwise flexural stiffness reduction (damage stages) with optional localized curvature weighting
- Temperature-dependent modulus E(T) including optional sub-zero freeze stiffening
  (reflecting environmental variability known in real benchmarks like Z24)
- Additive white Gaussian measurement noise at configured SNR (dB)

ALL records, labels, and metadata produced by this module are explicitly tagged SYNTHETIC.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from scipy import optimize, signal as sp_signal

from app.data.schemas import BridgeDataset, BridgeVibrationRecord


# ------------------------------------------------------------------------------
# Euler-Bernoulli Modal Eigenvalues & Mode Shapes
# ------------------------------------------------------------------------------

def _solve_beam_eigenvalues(boundary_condition: str, n_modes: int) -> np.ndarray:
    """
    Compute dimensionless modal wavenumbers (beta_n * L) for Euler-Bernoulli beam
    boundary conditions:
    - 'simply_supported': sin(beta*L) = 0  =>  beta_n*L = n * pi
    - 'cantilever':       cos(bL)*cosh(bL) + 1 = 0
    - 'clamped_clamped':  cos(bL)*cosh(bL) - 1 = 0
    """
    bc = boundary_condition.lower().strip()
    if bc == "simply_supported":
        return np.array([(n + 1) * np.pi for n in range(n_modes)], dtype=np.float64)

    if bc not in {"cantilever", "clamped_clamped"}:
        raise ValueError(
            f"Unsupported boundary_condition '{boundary_condition}'. "
            "Expected 'simply_supported', 'cantilever', or 'clamped_clamped'."
        )

    sign = 1.0 if bc == "cantilever" else -1.0

    def char_eq(bl: float) -> float:
        return float(np.cos(bl) * np.cosh(bl) + sign)

    roots: List[float] = []
    # Scan finely spaced intervals above 0.5 to bracket the first n_modes roots
    grid = np.linspace(0.5, (n_modes + 2) * np.pi, num=2000)
    vals = [char_eq(g) for g in grid]
    for i in range(len(grid) - 1):
        if vals[i] * vals[i + 1] <= 0:
            root = optimize.brentq(char_eq, grid[i], grid[i + 1])
            if not roots or abs(root - roots[-1]) > 1e-3:
                roots.append(float(root))
                if len(roots) == n_modes:
                    break

    if len(roots) < n_modes:
        raise RuntimeError(f"Failed to bracket {n_modes} eigenvalues for '{bc}'.")
    return np.array(roots, dtype=np.float64)


def _evaluate_mode_shape_and_curvature(
    boundary_condition: str,
    beta_l: float,
    xi: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Evaluate normalized mode shape phi(xi) and dimensionless second derivative
    phi''(xi) / (beta_l^2) along xi = x / L in [0, 1].
    """
    bc = boundary_condition.lower().strip()
    arg = beta_l * xi

    if bc == "simply_supported":
        phi = np.sin(arg)
        # d^2/dxi^2 sin(bL*xi) / (bL)^2 = -sin(bL*xi)
        curv = -np.sin(arg)
    elif bc == "cantilever":
        sigma = (np.cos(beta_l) + np.cosh(beta_l)) / (np.sin(beta_l) + np.sinh(beta_l))
        phi = (np.cosh(arg) - np.cos(arg)) - sigma * (np.sinh(arg) - np.sin(arg))
        curv = (np.cosh(arg) + np.cos(arg)) - sigma * (np.sinh(arg) + np.sin(arg))
    else:  # clamped_clamped
        sigma = (np.cosh(beta_l) - np.cos(beta_l)) / (np.sinh(beta_l) - np.sin(beta_l))
        phi = (np.cosh(arg) - np.cos(arg)) - sigma * (np.sinh(arg) - np.sin(arg))
        curv = (np.cosh(arg) + np.cos(arg)) - sigma * (np.sinh(arg) + np.sin(arg))

    # Unit-L2 normalize mode shape over [0, 1] so modal mass M_n = rho * A * L
    norm = np.sqrt(np.trapezoid(phi ** 2, xi))
    if norm > 0:
        phi = phi / norm
        curv = curv / norm
    return phi, curv


def compute_temperature_adjusted_modulus(
    base_e_pa: float,
    temperature_c: float,
    reference_temp_c: float = 20.0,
    temp_coeff_per_c: float = -0.0025,
    freeze_stiffening_per_c: float = 0.012,
) -> float:
    """
    Model environmental temperature effect on effective Young's modulus E(T):
    - Linear thermal softening/stiffening around reference_temp_c.
    - Additional non-linear stiffening below 0 C (as observed in Z24 asphalt/deck freezing).
    """
    delta_t = temperature_c - reference_temp_c
    freeze_bonus = freeze_stiffening_per_c * max(0.0, -temperature_c)
    factor = max(0.5, 1.0 + temp_coeff_per_c * delta_t + freeze_bonus)
    return float(base_e_pa * factor)


def compute_beam_modal_properties(
    beam_cfg: Dict[str, Any],
    stiffness_reduction: float = 0.0,
    temperature_c: float = 20.0,
) -> Dict[str, Any]:
    """
    Compute natural frequencies (Hz) and sensor/load mode weights for a configured
    Euler-Bernoulli beam under temperature and stepwise stiffness reduction.
    """
    span_m = float(beam_cfg["span_m"])
    width_m = float(beam_cfg["width_m"])
    depth_m = float(beam_cfg["depth_m"])
    base_e = float(beam_cfg["youngs_modulus_pa"])
    density = float(beam_cfg["density_kg_m3"])
    bc = str(beam_cfg.get("boundary_condition", "simply_supported"))
    n_modes = int(beam_cfg.get("n_modes", 4))
    xi_sensor = float(beam_cfg.get("sensor_position_ratio", 0.37))
    xi_load = float(beam_cfg.get("load_position_ratio", 0.43))

    temp_cfg = beam_cfg.get("temperature_variation", {})
    if temp_cfg.get("enabled", True):
        e_temp = compute_temperature_adjusted_modulus(
            base_e_pa=base_e,
            temperature_c=temperature_c,
            reference_temp_c=float(temp_cfg.get("reference_temp_c", 20.0)),
            temp_coeff_per_c=float(temp_cfg.get("modulus_temp_coeff_per_c", -0.0025)),
            freeze_stiffening_per_c=float(temp_cfg.get("freeze_stiffening_per_c", 0.012)),
        )
    else:
        e_temp = base_e

    area_m2 = width_m * depth_m
    inertia_m4 = (width_m * (depth_m ** 3)) / 12.0
    mu = density * area_m2  # mass per unit length (kg/m)
    modal_mass = mu * span_m

    beta_ls = _solve_beam_eigenvalues(bc, n_modes)
    xi_grid = np.linspace(0.0, 1.0, 501)

    dmg_cfg = beam_cfg.get("damage_zone", {})
    dmg_mode = str(dmg_cfg.get("mode", "localized")).lower()
    dmg_center = float(dmg_cfg.get("center_ratio", 0.40))
    dmg_half_w = 0.5 * float(dmg_cfg.get("width_ratio", 0.15))
    zone_mask = (xi_grid >= max(0.0, dmg_center - dmg_half_w)) & (
        xi_grid <= min(1.0, dmg_center + dmg_half_w)
    )

    natural_freqs_hz: List[float] = []
    phi_sensor: List[float] = []
    phi_load: List[float] = []

    stiffness_reduction = float(np.clip(stiffness_reduction, 0.0, 0.90))

    for bl in beta_ls:
        phi, curv = _evaluate_mode_shape_and_curvature(bc, float(bl), xi_grid)

        if dmg_mode == "localized" and np.any(zone_mask) and stiffness_reduction > 0.0:
            # First-order Rayleigh modal strain energy reduction across the damaged zone
            curv_sq = curv ** 2
            total_strain = float(np.trapezoid(curv_sq, xi_grid))
            zone_strain = float(np.trapezoid(curv_sq[zone_mask], xi_grid[zone_mask]))
            strain_fraction = zone_strain / max(total_strain, 1e-12)
            # Amplify localized loss factor so 10-45% zone loss yields clear modal shift
            eff_reduction = min(0.85, stiffness_reduction * (0.35 + 2.5 * strain_fraction))
        else:
            eff_reduction = stiffness_reduction

        e_eff = e_temp * (1.0 - eff_reduction)
        omega_n = ((bl ** 2) / (span_m ** 2)) * np.sqrt((e_eff * inertia_m4) / mu)
        natural_freqs_hz.append(float(omega_n / (2.0 * np.pi)))

        phi_sensor.append(float(np.interp(xi_sensor, xi_grid, phi)))
        phi_load.append(float(np.interp(xi_load, xi_grid, phi)))

    return {
        "natural_frequencies_hz": natural_freqs_hz,
        "phi_sensor": phi_sensor,
        "phi_load": phi_load,
        "modal_mass_kg": float(modal_mass),
        "e_temp_pa": float(e_temp),
        "area_m2": float(area_m2),
        "inertia_m4": float(inertia_m4),
    }


def simulate_beam_acceleration(
    beam_cfg: Dict[str, Any],
    stiffness_reduction: float,
    temperature_c: float,
    snr_db: Optional[float],
    rng: np.random.Generator,
    duration_sec: Optional[float] = None,
) -> Tuple[np.ndarray, Dict[str, Any]]:
    """
    Simulate 1D bridge acceleration response at the configured sensor location
    by exciting the Euler-Bernoulli modal oscillators with ambient turbulence
    plus random vehicle-axle impulses, followed by calibrated Gaussian noise.
    """
    sr = float(beam_cfg.get("sample_rate_hz", 100.0))
    dur = float(duration_sec if duration_sec is not None else beam_cfg.get("record_duration_sec", 20.0))
    zeta = float(beam_cfg.get("damping_ratio", 0.02))
    n_samples = max(128, int(round(sr * dur)))
    dt = 1.0 / sr

    modal = compute_beam_modal_properties(
        beam_cfg=beam_cfg,
        stiffness_reduction=stiffness_reduction,
        temperature_c=temperature_c,
    )

    # Ambient broadband excitation + intermittent traffic axle pulses
    excitation = rng.normal(0.0, 1200.0, size=n_samples)
    n_pulses = max(2, int(dur / 3.0))
    pulse_indices = rng.integers(low=int(0.1 * sr), high=max(int(0.1 * sr) + 1, n_samples - int(0.5 * sr)), size=n_pulses)
    for p_idx in pulse_indices:
        width = max(3, int(0.06 * sr))
        end_idx = min(n_samples, p_idx + width)
        half_sine = np.sin(np.linspace(0, np.pi, end_idx - p_idx))
        excitation[p_idx:end_idx] += rng.uniform(6000.0, 12000.0) * half_sine

    # Simulate each modal SDOF oscillator using discrete bilinear/state-space lsim
    accel_clean = np.zeros(n_samples, dtype=np.float64)
    modal_mass = modal["modal_mass_kg"]

    for f_n, ps, pl in zip(modal["natural_frequencies_hz"], modal["phi_sensor"], modal["phi_load"]):
        omega_n = 2.0 * np.pi * f_n
        # Require at least 2.5x margin below Nyquist (f_n < 0.4 * sr / 2 = 0.2 * sr? Wait: Nyquist is 0.5*sr, 0.35*sr = 0.7*Nyquist)
        if f_n >= 0.35 * sr:
            continue
        # Transfer function from modal force to modal acceleration: s^2 / (s^2 + 2*zeta*w*s + w^2)
        num = [1.0, 0.0, 0.0]
        den = [1.0, 2.0 * zeta * omega_n, omega_n ** 2]
        sys_d = sp_signal.cont2discrete((num, den), dt, method="bilinear")
        b_d, a_d = sys_d[0].ravel(), sys_d[1].ravel()
        modal_force = (pl / modal_mass) * excitation
        q_ddot = sp_signal.lfilter(b_d, a_d, modal_force)
        accel_clean += ps * q_ddot

    # Discard initial 0.5s transient if long enough, or keep clean length with smooth fade-in
    ramp = min(n_samples // 10, int(0.5 * sr))
    if ramp > 1:
        accel_clean[:ramp] *= np.linspace(0.0, 1.0, ramp)

    # Add measurement noise at requested SNR (dB)
    sig_power = float(np.mean(accel_clean ** 2))
    if snr_db is not None and sig_power > 0:
        noise_power = sig_power / (10.0 ** (float(snr_db) / 10.0))
        noise = rng.normal(0.0, np.sqrt(noise_power), size=n_samples)
        accel = accel_clean + noise
    else:
        accel = accel_clean

    return accel.astype(np.float32), modal


def generate_synthetic_beam_dataset(
    config: Dict[str, Any],
    seed: Optional[int] = None,
    snr_db_override: Optional[float] = None,
    temperatures_override: Optional[List[float]] = None,
) -> BridgeDataset:
    """
    Generate a full multi-state SYNTHETIC bridge vibration dataset from config.

    Multiple independent recordings (`records_per_state`) are produced per damage
    stage across varied ambient temperatures so grouped train/test splits by
    `record_id` never leak overlapping windows between train and test.
    """
    base_seed = int(seed if seed is not None else config.get("project", {}).get("seed", 42))
    beam_cfg = config["data"]["synthetic_beam"]["beam"]
    sr = float(beam_cfg.get("sample_rate_hz", 200.0))
    records_per_state = int(beam_cfg.get("records_per_state", 160))
    snr_db = float(snr_db_override if snr_db_override is not None else beam_cfg.get("noise_snr_db", 20.0))

    temp_cfg = beam_cfg.get("temperature_variation", {})
    temp_enabled = bool(temp_cfg.get("enabled", True))
    t_min, t_max = temp_cfg.get("ambient_range_c", [-5.0, 35.0])

    # Build an identical full-range temperature schedule used across EVERY damage state
    # so damage state and temperature are strictly independent (zero confounding).
    if temperatures_override is not None:
        base_temps = [float(temperatures_override[i % len(temperatures_override)]) for i in range(records_per_state)]
    elif temp_enabled:
        base_temps = np.linspace(float(t_min), float(t_max), records_per_state).tolist()
    else:
        ref_t = float(temp_cfg.get("reference_temp_c", 20.0))
        base_temps = [ref_t] * records_per_state

    stages = beam_cfg.get("damage_stages", [])
    records: List[BridgeVibrationRecord] = []
    class_names: List[str] = []

    time_block = 0
    for stage in stages:
        raw_name = str(stage["name"])
        state_name = raw_name if "SYNTHETIC" in raw_name.upper() else f"SYNTHETIC_{raw_name}"
        label_id = int(stage["label_id"])
        stiff_red = float(stage["stiffness_reduction_ratio"])
        if state_name not in class_names:
            class_names.append(state_name)

        # Independently permute the identical full-range temperature grid per state
        state_temp_rng = np.random.default_rng(base_seed + 500 + label_id)
        stage_temps = np.array(base_temps, dtype=np.float64)
        state_temp_rng.shuffle(stage_temps)

        for rep in range(records_per_state):
            # Deterministic per-record RNG
            rec_seed = base_seed + label_id * 10000 + rep
            rng = np.random.default_rng(rec_seed)
            temp_c = float(stage_temps[rep])

            sig, modal = simulate_beam_acceleration(
                beam_cfg=beam_cfg,
                stiffness_reduction=stiff_red,
                temperature_c=temp_c,
                snr_db=snr_db,
                rng=rng,
            )

            rec_id = f"SYNTHETIC_EB_{raw_name}_rep{rep:02d}"
            records.append(
                BridgeVibrationRecord(
                    record_id=rec_id,
                    dataset_name="SYNTHETIC_EULER_BERNOULLI_BEAM",
                    is_synthetic=True,
                    signal=sig,
                    sample_rate_hz=sr,
                    damage_label=label_id,
                    damage_state=state_name,
                    stiffness_reduction=stiff_red,
                    temperature_c=round(temp_c, 2),
                    snr_db=snr_db,
                    time_block=time_block,
                    channel_id="SYNTHETIC_ACC_01",
                    metadata={
                        "is_synthetic": True,
                        "group_id": rec_id,
                        "beam_name": beam_cfg.get("name", "SYNTHETIC_EulerBernoulli_Beam"),
                        "span_m": float(beam_cfg["span_m"]),
                        "boundary_condition": str(beam_cfg.get("boundary_condition", "simply_supported")),
                        "natural_frequencies_hz": [round(f, 3) for f in modal["natural_frequencies_hz"]],
                        "e_temp_gpa": round(modal["e_temp_pa"] / 1e9, 3),
                        "stiffness_reduction_ratio": stiff_red,
                    },
                )
            )
            time_block += 1

    return BridgeDataset(
        records=records,
        dataset_name="SYNTHETIC_EULER_BERNOULLI_BEAM",
        is_synthetic=True,
        source_type="synthetic_beam",
        class_names=class_names,
        metadata={
            "is_synthetic": True,
            "seed": base_seed,
            "snr_db": snr_db,
            "span_m": float(beam_cfg["span_m"]),
            "boundary_condition": str(beam_cfg.get("boundary_condition", "simply_supported")),
        },
    )


def generate_synthetic_transition_stream(
    config: Dict[str, Any],
    pre_damage_sec: float = 20.0,
    post_damage_sec: float = 20.0,
    stiffness_reduction: float = 0.25,
    temperature_c: float = 20.0,
    seed: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Generate a continuous SYNTHETIC beam vibration stream containing an explicit
    stepwise stiffness-reduction damage onset (for BOCD changepoint evaluation).
    """
    base_seed = int(seed if seed is not None else config.get("project", {}).get("seed", 42))
    rng = np.random.default_rng(base_seed + 9999)
    beam_cfg = config["data"]["synthetic_beam"]["beam"]
    sr = float(beam_cfg.get("sample_rate_hz", 100.0))
    snr_db = float(beam_cfg.get("noise_snr_db", 20.0))

    healthy_sig, modal_healthy = simulate_beam_acceleration(
        beam_cfg=beam_cfg,
        stiffness_reduction=0.0,
        temperature_c=temperature_c,
        snr_db=snr_db,
        rng=rng,
        duration_sec=pre_damage_sec,
    )
    damaged_sig, modal_damaged = simulate_beam_acceleration(
        beam_cfg=beam_cfg,
        stiffness_reduction=stiffness_reduction,
        temperature_c=temperature_c,
        snr_db=snr_db,
        rng=rng,
        duration_sec=post_damage_sec,
    )

    full_sig = np.concatenate([healthy_sig, damaged_sig]).astype(np.float32)
    onset_sample = len(healthy_sig)
    return {
        "is_synthetic": True,
        "dataset_name": "SYNTHETIC_EULER_BERNOULLI_TRANSITION",
        "signal": full_sig,
        "sample_rate_hz": sr,
        "onset_sample": onset_sample,
        "onset_time_sec": onset_sample / sr,
        "stiffness_reduction": stiffness_reduction,
        "temperature_c": temperature_c,
        "healthy_natural_freqs_hz": [round(f, 3) for f in modal_healthy["natural_frequencies_hz"]],
        "damaged_natural_freqs_hz": [round(f, 3) for f in modal_damaged["natural_frequencies_hz"]],
    }
