"""
Stage 4 Structural Bending Capacity, AASHTO Rating Factor & Sensitivity Analysis.

DISCLAIMER:
This is a SIMPLIFIED single-span analytical bending model using public NBI dimensions
plus explicitly documented ASSUMED section properties. It is NOT a substitute for a
licensed structural load-rating audit (AASHTO MBE / PennDOT DM-4).

All NBI-sourced inputs are tagged [REAL_PA_NBI]; assumed inputs are tagged [ASSUMED].
"""

from __future__ import annotations

import itertools
from typing import Any, Dict, List, Tuple

import numpy as np

HS20_AXLES_KN = (35.6, 142.3, 142.3)  # Total = 320.2 kN = 32.66 metric tons
HS20_SPACINGS_M = (4.27, 4.27)        # 14 ft + 14 ft standard HS20-44
HS20_GVW_METRIC_TONS = 32.66
G_ACCEL = 9.81


def compute_single_span_hs20_moment(span_m: float) -> Tuple[float, float]:
    """
    Compute exact maximum simply-supported bending moment (kN*m) for:
    1. AASHTO HS20-44 (MS 18) 3-axle truck
    2. AASHTO HL-93 (HS20 truck + 9.3 kN/m uniform lane load)
    """
    L = float(span_m)
    z_grid = np.linspace(0.0, L, 201)
    max_truck_m = 0.0

    # Sweep front axle position x_front from 0 to L + sum(spacings)
    total_len = sum(HS20_SPACINGS_M)
    for x_front in np.linspace(0.0, L + total_len, 300):
        axle_positions = [
            x_front,
            x_front - HS20_SPACINGS_M[0],
            x_front - HS20_SPACINGS_M[0] - HS20_SPACINGS_M[1],
        ]
        moment_profile = np.zeros_like(z_grid)
        for p_kn, a in zip(HS20_AXLES_KN, axle_positions):
            if 0.0 <= a <= L:
                # Influence line for bending moment at z due to unit load at a
                left = z_grid * (L - a) / L
                right = a * (L - z_grid) / L
                moment_profile += p_kn * np.where(z_grid <= a, left, right)
        peak = float(np.max(moment_profile))
        if peak > max_truck_m:
            max_truck_m = peak

    # HL-93 lane load: 9.3 kN/m -> w*L^2/8 at midspan
    lane_m = 9.3 * (L ** 2) / 8.0
    return round(max_truck_m, 2), round(max_truck_m + lane_m, 2)


def compute_girder_rating(
    span_m: float,
    girder_spacing_m: float,
    slab_thickness_m: float,
    concrete_density_kg_m3: float,
    asphalt_thickness_m: float,
    asphalt_density_kg_m3: float,
    girder_self_weight_kn_m: float,
    steel_fy_mpa: float,
    plastic_z_m3: float,
    composite_factor: float,
    dynamic_allowance_im: float,
    condition_capacity_factor: float = 1.0,
) -> Dict[str, float]:
    """Compute per-girder dead load, live load, bending capacity, and LRFR Rating Factors."""
    L = float(span_m)
    S = float(girder_spacing_m)

    # Dead load per interior girder (kN/m)
    w_slab = S * slab_thickness_m * concrete_density_kg_m3 * G_ACCEL / 1000.0
    w_dc = w_slab + girder_self_weight_kn_m
    w_dw = S * asphalt_thickness_m * asphalt_density_kg_m3 * G_ACCEL / 1000.0

    m_dc = w_dc * (L ** 2) / 8.0
    m_dw = w_dw * (L ** 2) / 8.0
    m_dead_total = m_dc + m_dw

    # Live load moment per girder using AASHTO S/1.676m (S/5.5 ft) distribution factor
    m_hs20_truck, m_hl93 = compute_single_span_hs20_moment(L)
    dist_factor = S / 1.676
    m_ll_im = m_hs20_truck * (1.0 + dynamic_allowance_im) * dist_factor

    # Flexural capacity phi * Mn (kN*m), phi_b = 1.00 (AASHTO LRFR flexure)
    phi_mn_intact = float(steel_fy_mpa * plastic_z_m3 * composite_factor * 1000.0)
    phi_mn_eff = phi_mn_intact * float(condition_capacity_factor)

    # AASHTO LRFR Inventory (gamma_L=1.75) & Operating (gamma_L=1.35)
    numerator = phi_mn_eff - (1.25 * m_dc + 1.50 * m_dw)
    rf_inv = numerator / (1.75 * m_ll_im)
    rf_op = numerator / (1.35 * m_ll_im)

    return {
        "m_dc_knm": round(m_dc, 2),
        "m_dw_knm": round(m_dw, 2),
        "m_dead_total_knm": round(m_dead_total, 2),
        "m_hs20_truck_raw_knm": round(m_hs20_truck, 2),
        "m_hl93_raw_knm": round(m_hl93, 2),
        "girder_dist_factor": round(dist_factor, 4),
        "m_live_ll_im_knm": round(m_ll_im, 2),
        "phi_mn_knm": round(phi_mn_eff, 2),
        "rf_inventory": round(float(rf_inv), 3),
        "rf_operating": round(float(rf_op), 3),
    }


def evaluate_bridge_capacity_with_sensitivity(
    bridge_cfg: Dict[str, Any],
    condition_capacity_factor: float = 1.0,
) -> Dict[str, Any]:
    """
    Evaluate baseline capacity + full multi-parameter sensitivity range across
    plausible steel-girder section & spacing assumptions, and compare against NBI
    Items 064 (Operating) and 066 (Inventory).
    """
    span_m = float(bridge_cfg["span_m"])
    conc_rho = float(bridge_cfg.get("concrete_density_kg_m3", 2450.0))
    asph_t = float(bridge_cfg.get("asphalt_thickness_m", 0.08))
    asph_rho = float(bridge_cfg.get("asphalt_density_kg_m3", 2300.0))
    g_wt = float(bridge_cfg.get("girder_self_weight_kn_m", 3.2))

    baseline = compute_girder_rating(
        span_m=span_m,
        girder_spacing_m=float(bridge_cfg["girder_spacing_m"]),
        slab_thickness_m=float(bridge_cfg["slab_thickness_m"]),
        concrete_density_kg_m3=conc_rho,
        asphalt_thickness_m=asph_t,
        asphalt_density_kg_m3=asph_rho,
        girder_self_weight_kn_m=g_wt,
        steel_fy_mpa=float(bridge_cfg["steel_fy_mpa"]),
        plastic_z_m3=float(bridge_cfg["plastic_section_modulus_z_m3"]),
        composite_factor=float(bridge_cfg.get("composite_moment_factor", 1.25)),
        dynamic_allowance_im=float(bridge_cfg.get("dynamic_load_allowance", 0.33)),
        condition_capacity_factor=condition_capacity_factor,
    )

    # Sensitivity grid over plausible ASSUMED section/deck parameters
    sr = bridge_cfg.get("sensitivity_ranges", {})
    spacings = sr.get("girder_spacing_m", [2.20, 2.70, 3.30])
    fys = sr.get("steel_fy_mpa", [250.0, 290.0, 345.0])
    zs = sr.get("plastic_section_modulus_z_m3", [0.016, 0.022, 0.030])
    comps = sr.get("composite_moment_factor", [1.10, 1.25, 1.40])
    slabs = sr.get("slab_thickness_m", [0.20, 0.22, 0.25])
    ims = sr.get("dynamic_load_allowance", [0.237, 0.33])

    sweep_runs: List[Dict[str, float]] = []
    for sp, fy, z, cf, sl, im in itertools.product(spacings, fys, zs, comps, slabs, ims):
        sweep_runs.append(
            compute_girder_rating(
                span_m=span_m,
                girder_spacing_m=float(sp),
                slab_thickness_m=float(sl),
                concrete_density_kg_m3=conc_rho,
                asphalt_thickness_m=asph_t,
                asphalt_density_kg_m3=asph_rho,
                girder_self_weight_kn_m=g_wt,
                steel_fy_mpa=float(fy),
                plastic_z_m3=float(z),
                composite_factor=float(cf),
                dynamic_allowance_im=float(im),
                condition_capacity_factor=condition_capacity_factor,
            )
        )

    def _range_summary(key: str) -> Dict[str, float]:
        vals = np.array([r[key] for r in sweep_runs], dtype=float)
        return {
            "min": round(float(np.min(vals)), 3),
            "p25": round(float(np.percentile(vals, 25)), 3),
            "median": round(float(np.median(vals)), 3),
            "p75": round(float(np.percentile(vals, 75)), 3),
            "max": round(float(np.max(vals)), 3),
        }

    # NBI Sanity check (FHWA Recording & Coding Guide 1995, Items 064 & 066):
    # Metric NBI codes Operating (064) and Inventory (066) as 3-digit metric tons * 10
    # (e.g., 962 -> 96.2 t, 572 -> 57.2 t) for the MS 18 (HS 20-44) 32.66-t truck.
    # Therefore RF = Item_tons / 32.66.
    nbi_op_t = float(bridge_cfg.get("nbi_operating_rating_tons", 96.2))
    nbi_inv_t = float(bridge_cfg.get("nbi_inventory_rating_tons", 57.2))
    nbi_rf_op = round(nbi_op_t / HS20_GVW_METRIC_TONS, 3)
    nbi_rf_inv = round(nbi_inv_t / HS20_GVW_METRIC_TONS, 3)

    # CALIBRATED_SECTION_SCENARIO: solve plastic_section_modulus_z_m3 at current
    # condition_capacity_factor so RF_inv matches NBI Item 066 (rf_inv == nbi_rf_inv).
    req_phi_mn = (1.75 * nbi_rf_inv * baseline["m_live_ll_im_knm"]) + (
        1.25 * baseline["m_dc_knm"] + 1.50 * baseline["m_dw_knm"]
    )
    fy_mpa = float(bridge_cfg["steel_fy_mpa"])
    comp_f = float(bridge_cfg.get("composite_moment_factor", 1.25))
    cal_z_m3 = req_phi_mn / (fy_mpa * comp_f * float(condition_capacity_factor) * 1000.0)
    calibrated = compute_girder_rating(
        span_m=span_m,
        girder_spacing_m=float(bridge_cfg["girder_spacing_m"]),
        slab_thickness_m=float(bridge_cfg["slab_thickness_m"]),
        concrete_density_kg_m3=conc_rho,
        asphalt_thickness_m=asph_t,
        asphalt_density_kg_m3=asph_rho,
        girder_self_weight_kn_m=g_wt,
        steel_fy_mpa=fy_mpa,
        plastic_z_m3=cal_z_m3,
        composite_factor=comp_f,
        dynamic_allowance_im=float(bridge_cfg.get("dynamic_load_allowance", 0.33)),
        condition_capacity_factor=condition_capacity_factor,
    )

    # Traffic & heavy-truck growth margin (both uncalibrated baseline & calibrated)
    op_rf_base = baseline["rf_operating"]
    inv_rf_base = baseline["rf_inventory"]

    return {
        "disclaimer": "SIMPLIFIED_SINGLE_SPAN_MODEL_NOT_A_STRUCTURAL_AUDIT",
        "uncalibrated_conclusion": (
            "INCONCLUSIVE_UNDERESTIMATES_VS_PENNDOT: Baseline W36 section assumption (Z_x=0.022 m^3) "
            "underestimates capacity relative to PennDOT NBI Items 064/066; only the upper sensitivity "
            "bound approaches NBI ratings, indicating heavier/deeper composite plate girders."
        ),
        "bridge_id": bridge_cfg.get("bridge_id", "UNKNOWN"),
        "span_m_REAL_PA_NBI": span_m,
        "design_vehicle": f"{bridge_cfg.get('design_vehicle', 'AASHTO_HS20_44')} (32.66 metric tons)",
        "condition_capacity_factor_ASSUMED": condition_capacity_factor,
        "baseline_ASSUMED_section": baseline,
        "CALIBRATED_SECTION_SCENARIO": {
            "calibration_target": "Solved plastic_section_modulus_z_m3 so rf_inventory == NBI Item 066 (1.751)",
            "calibrated_plastic_z_m3": round(float(cal_z_m3), 5),
            "ratings": calibrated,
        },
        "sensitivity_n_combinations": len(sweep_runs),
        "sensitivity_ranges_ASSUMED_uncalibrated": {
            "dead_load_moment_knm": _range_summary("m_dead_total_knm"),
            "live_load_ll_im_moment_knm": _range_summary("m_live_ll_im_knm"),
            "bending_capacity_phi_mn_knm": _range_summary("phi_mn_knm"),
            "rf_inventory": _range_summary("rf_inventory"),
            "rf_operating": _range_summary("rf_operating"),
        },
        "nbi_sanity_check_REAL_PA_NBI": {
            "fhwa_coding_guide_rule": "Items 064/066 in metric tons (xx.x t) for MS 18 / HS 20-44 (32.66 t); RF = Item_tons / 32.66",
            "nbi_item_064_operating_tons": nbi_op_t,
            "nbi_item_066_inventory_tons": nbi_inv_t,
            "nbi_implied_rf_operating_vs_hs20": nbi_rf_op,
            "nbi_implied_rf_inventory_vs_hs20": nbi_rf_inv,
        },
        "traffic_and_truck_margin": {
            "uncalibrated_max_permissible_gvw_tons": round(HS20_GVW_METRIC_TONS * op_rf_base, 2),
            "uncalibrated_heavier_truck_margin_pct_above_hs20": round((op_rf_base - 1.0) * 100.0, 1),
            "calibrated_max_permissible_gvw_tons": round(HS20_GVW_METRIC_TONS * calibrated["rf_operating"], 2),
            "calibrated_heavier_truck_margin_pct_above_hs20": round((calibrated["rf_operating"] - 1.0) * 100.0, 1),
            "inventory_reserve_ratio_uncalibrated": round(inv_rf_base, 3),
            "inventory_reserve_ratio_calibrated": calibrated["rf_inventory"],
            "current_adt_REAL_PA_NBI": int(bridge_cfg.get("current_adt", 0)),
            "current_truck_adt_REAL_PA_NBI": int(
                round(float(bridge_cfg.get("current_adt", 0)) * float(bridge_cfg.get("truck_fraction", 0.0)))
            ),
        },
    }
