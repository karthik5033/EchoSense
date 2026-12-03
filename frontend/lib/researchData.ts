import fs from "fs";
import path from "path";

export interface Stage2PipelineData {
  stage: string;
  is_synthetic: boolean;
  dataset_summary: {
    dataset_name: string;
    source_type: string;
    is_synthetic: boolean;
    n_records: number;
    sample_rates_hz: number[];
    class_names: string[];
    class_record_counts: Record<string, number>;
    temperature_range_c: [number, number];
    synthetic_notice: string;
  };
  seed: number;
  elapsed_sec: number;
  takens_parameters: {
    primary_full_band: {
      band_hz: [number, number];
      delay_lag_tau: number;
      embedding_dimension: number;
      tau_time_ms: number;
      ami_at_tau: number;
      fnn_at_dim: number;
    };
    per_band: Record<
      string,
      {
        band_hz: [number, number];
        delay_lag_tau: number;
        embedding_dimension: number;
        tau_time_ms: number;
        ami_at_tau: number;
        fnn_at_dim: number;
      }
    >;
  };
  grouped_split_info: {
    total_windows: number;
    total_records: number;
    train_windows: number;
    test_windows: number;
    train_test_group_overlap: number;
  };
  grouped_5fold_cv: Record<
    string,
    {
      model: string;
      cv_strategy: string;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      confusion_matrix: number[][];
      class_names: string[];
      feature_count?: number;
    }
  >;
  grouped_holdout_comparison: Record<
    string,
    {
      model: string;
      accuracy?: number;
      precision_macro?: number;
      recall_macro?: number;
      f1_macro?: number;
      roc_auc?: number;
      binary_f1?: number;
      binary_precision?: number;
      binary_recall?: number;
      confusion_matrix?: number[][];
      threshold_p95?: number;
    }
  >;
  temperature_robustness: {
    train_temp_range_c?: [number, number];
    n_train_windows?: number;
    regimes: Record<
      string,
      {
        regime?: string;
        n_windows?: number;
        n_records?: number;
        TopoAE_RF_f1?: number;
        TopoAE_RF_acc?: number;
        Conventional_Bridge_RF_f1?: number;
        Conventional_Bridge_RF_acc?: number;
        CNN_1D_f1?: number;
        CNN_1D_acc?: number;
        LSTM_f1?: number;
        LSTM_acc?: number;
        Autoencoder_roc_auc?: number;
      }
    >;
  };
}

export interface Stage2DiagnosticData {
  stage: string;
  is_synthetic: boolean;
  synthetic_notice: string;
  seed: number;
  elapsed_sec: number;
  per_class_cv_comparison: Record<
    string,
    {
      model: string;
      n_features: number;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      per_class_f1: Record<string, number>;
      confusion_matrix: number[][];
      class_names: string[];
    }
  >;
  topoae_ablations_cv: Record<
    string,
    {
      model: string;
      n_features: number;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      per_class_f1: Record<string, number>;
    }
  >;
  temperature_ood_hybrid_comparison: Record<
    string,
    {
      n_windows: number;
      TopoAE_RF_acc: number;
      TopoAE_RF_f1: number;
      Conventional_Bridge_RF_acc: number;
      Conventional_Bridge_RF_f1: number;
      Hybrid_RF_acc: number;
      Hybrid_RF_f1: number;
    }
  >;
  bocd_30seed_benchmark: {
    is_synthetic: boolean;
    n_streams: number;
    detected_count: number;
    missed_detections_count: number;
    missed_detection_rate: number;
    detection_delay_sec: {
      mean: number;
      std: number;
      min: number;
      max: number;
    };
    pre_onset_false_alarm_stream_rate: number;
    pre_onset_step_false_alarm_rate: number;
    healthy_temp_drift_false_alarm_stream_rate: number;
    healthy_temp_drift_step_false_alarm_rate: number;
  };
}

export interface Stage3FleetData {
  stage: string;
  is_synthetic: boolean;
  data_source: string;
  seed: number;
  elapsed_sec: number;
  id_continuity: {
    scheme_breaks: Array<{
      from_year: number;
      to_year: number;
      prev_count: number;
      curr_count: number;
      matched_bridges: number;
      match_rate: number;
      reason: string;
    }>;
  };
  label_crosscheck_2019_2025: {
    compared_rows: number;
    exact_matches: number;
    agreement_rate: number;
  };
  panel_summary: {
    years_used: [number, number];
    total_rows: number;
    unique_bridges: number;
    class_distribution: Record<string, number>;
    train_rows: number;
    test_rows: number;
    train_unique_bridges: number;
    test_unique_bridges: number;
    bridge_overlap_count: number;
    features_used: string[];
    excluded_leakage_columns: string[];
  };
  deterioration_transitions_summary: {
    is_synthetic: boolean;
    data_source: string;
    total_consecutive_transitions: number;
    natural_deterioration_rows: number;
    intervention_rows_total: number;
    rating_improved_rows: number;
    reconstructed_changed_rows: number;
    intervention_fraction: number;
  };
  classification_models: Record<
    string,
    {
      model: string;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      delta_accuracy_vs_age_only?: number;
      delta_f1_vs_age_only?: number;
      per_class: Record<string, { precision: number; recall: number; f1: number }>;
      confusion_matrix: number[][];
      class_names: string[];
    }
  >;
  kmeans_clustering: {
    n_unique_bridges: number;
    n_clusters: number;
    features_used: string[];
    silhouette_score_sampled_10k: number;
    cohesion_wcss: number;
    separation_bcss: number;
    calinski_harabasz: number;
    cluster_profiles: Array<{
      cluster_id: number;
      n_bridges: number;
      mean_age_yr: number;
      median_age_yr: number;
      mean_max_span_m: number;
      mean_deck_width_m: number;
      median_adt: number;
      top_materials: Record<string, number>;
      condition_share: Record<string, number>;
    }>;
  };
}

export interface Stage4CapacityData {
  stage: string;
  disclaimer: string;
  data_provenance: Record<string, string>;
  bridge_id: string;
  bridge_2025_state_REAL_PA_NBI: {
    year_built: number;
    age_in_2025: number;
    condition_state: string;
    lowest_rating: number;
    assigned_kmeans_cluster_k4: number;
  };
  kmeans_sweep_k2_to_k8_REAL_PA_NBI: Array<{
    k: number;
    silhouette_10k: number;
    cohesion_wcss: number;
    separation_bcss: number;
    calinski_harabasz: number;
  }>;
  transition_deduplication_check: {
    total: number;
    natural: number;
    interventions: number;
    natural_plus_interventions_equals_total: boolean;
  };
  capacity_analysis: {
    intact_factor_1p0: CapacityScenarioBlock;
    current_fair_factor_0p85_ASSUMED: CapacityScenarioBlock;
  };
  markov_model_selection_and_persistence_backtest: {
    n_train_bridges: number;
    n_test_bridges: number;
    n_test_1yr_transitions: number;
    heldout_1yr_log_likelihood_3state: number;
    heldout_1yr_log_likelihood_4state_collapsed: number;
    selected_markov_states: number;
    multi_year_heldout_backtest: {
      n_non_rehab_test_bridges: number;
      naive_persistence: { accuracy: number; f1_macro: number };
      markov_model: { n_states: number; accuracy: number; f1_macro: number; log_loss: number };
      markov_beats_persistence_accuracy: boolean;
    };
  };
  markov_deterioration_REAL_PA_NBI: {
    cluster_id: number;
    n_states_selected: number;
    state_labels: string[];
    n_cluster_bridges_excluding_target: number;
    n_natural_transitions_used: number;
    transition_matrix: number[][];
    expected_time_to_poor_condition_display: string;
    expected_time_to_poor_condition_raw_yr: number;
    bootstrap_expected_time_to_poor_ci90_yr: [number, number];
    extrapolation_warning: string;
    poor_probability_curve_0pct_growth: {
      years: number[];
      p_poor_point: number[];
      p_poor_ci90_lower?: number[];
      p_poor_ci90_upper?: number[];
    };
    case_study_backtest_2011_to_2025: {
      start_year: number;
      end_year: number;
      start_state: string;
      actual_2025_state: string;
      predicted_2025_probs_Good_Fair_Poor: [number, number, number];
      predicted_most_likely_state: string;
      backtest_match: boolean;
    };
  };
  traffic_growth_scenarios: Array<{
    annual_traffic_growth_pct: number;
    traffic_growth_model_note: string;
    p_poor_10yr: number;
    p_poor_20yr: number;
    p_poor_30yr: number;
    p_poor_50yr: number;
    expected_time_to_poor_50pct_yr: number | string;
    uncalibrated_eff_rf_inv_yr0: number;
    uncalibrated_eff_rf_inv_yr50: number;
    calibrated_eff_rf_inv_yr0: number;
    calibrated_eff_rf_inv_yr20: number;
    calibrated_eff_rf_inv_yr50: number;
    calibrated_eff_rf_op_yr50: number;
    calibrated_years_until_eff_rf_inv_lt_1: string | number;
  }>;
}

export interface CapacityScenarioBlock {
  disclaimer: string;
  uncalibrated_conclusion: string;
  bridge_id: string;
  span_m_REAL_PA_NBI: number;
  design_vehicle: string;
  condition_capacity_factor_ASSUMED: number;
  baseline_ASSUMED_section: {
    m_dc_knm: number;
    m_dw_knm: number;
    m_dead_total_knm: number;
    m_hs20_truck_raw_knm: number;
    m_hl93_raw_knm: number;
    girder_dist_factor: number;
    m_live_ll_im_knm: number;
    phi_mn_knm: number;
    rf_inventory: number;
    rf_operating: number;
  };
  CALIBRATED_SECTION_SCENARIO: {
    calibration_target: string;
    calibrated_plastic_z_m3: number;
    ratings: {
      phi_mn_knm: number;
      rf_inventory: number;
      rf_operating: number;
    };
  };
  sensitivity_n_combinations: number;
  sensitivity_ranges_ASSUMED_uncalibrated: Record<
    string,
    { min: number; p25: number; median: number; p75: number; max: number }
  >;
  nbi_sanity_check_REAL_PA_NBI?: {
    nbi_item_066_inventory_tons: number;
    nbi_item_064_operating_tons: number;
    nbi_implied_rf_inventory_vs_hs20: number;
    nbi_implied_rf_operating_vs_hs20: number;
  };
}

export interface ResearchFigureMeta {
  id: string;
  src: string;
  title: string;
  provenance: "SYNTHETIC" | "REAL PA NBI";
  jsonSource: string;
  caption: string;
}

function readJsonArtifact<T>(filename: string): T {
  const candidates = [
    path.resolve(process.cwd(), "..", "results", filename),
    path.resolve(process.cwd(), "results", filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return JSON.parse(fs.readFileSync(candidate, "utf-8")) as T;
    }
  }
  throw new Error(`Results artifact not found: ${filename}`);
}

export function loadAllResearchData() {
  const stage2Pipeline = readJsonArtifact<Stage2PipelineData>("SYNTHETIC_stage2_signal_pipeline.json");
  const stage2Diagnostic = readJsonArtifact<Stage2DiagnosticData>("SYNTHETIC_stage2_diagnostic.json");
  const stage3Fleet = readJsonArtifact<Stage3FleetData>("REAL_PA_NBI_stage3_fleet.json");
  const stage4Capacity = readJsonArtifact<Stage4CapacityData>("REAL_PA_NBI_stage4_capacity_life.json");

  const figures: ResearchFigureMeta[] = [
    {
      id: "fig1",
      src: "/figures/fig1_SYNTHETIC_takens_ami_fnn.png",
      title: "Takens AMI Delay & FNN Embedding Selection",
      provenance: "SYNTHETIC",
      jsonSource: "SYNTHETIC_stage2_signal_pipeline.json -> takens_parameters",
      caption:
        "Average Mutual Information (AMI) first minimum and Kennel False Nearest Neighbors (FNN) curves used on healthy training windows to choose delay lag tau and embedding dimension d per modal band.",
    },
    {
      id: "fig2",
      src: "/figures/fig2_SYNTHETIC_stage2_confusion_matrices.png",
      title: "Stage 2 Confusion Matrices (5-Fold Grouped CV)",
      provenance: "SYNTHETIC",
      jsonSource: "SYNTHETIC_stage2_diagnostic.json -> per_class_cv_comparison",
      caption:
        "5-fold StratifiedGroupKFold (grouped by record_id, zero window leakage) confusion matrices comparing TopoAE RF, Conventional Bridge RF, and Hybrid TopoAE+Conv RF.",
    },
    {
      id: "fig3",
      src: "/figures/fig3_SYNTHETIC_topoae_vs_baselines.png",
      title: "TopoAE vs Spectral/Neural Baselines & TDA Ablations",
      provenance: "SYNTHETIC",
      jsonSource: "SYNTHETIC_stage2_diagnostic.json & SYNTHETIC_stage5_comparison_table.json",
      caption:
        "Honest benchmark comparison showing TopoAE RF (F1 0.5350) trailing Conventional Bridge RF (0.9065), 1D-CNN (0.9193), and LSTM (0.9163), alongside 13 topological feature ablations.",
    },
    {
      id: "fig4",
      src: "/figures/fig4_SYNTHETIC_temperature_ood.png",
      title: "Out-of-Distribution Temperature Robustness",
      provenance: "SYNTHETIC",
      jsonSource: "SYNTHETIC_stage2_signal_pipeline.json & SYNTHETIC_stage2_diagnostic.json",
      caption:
        "Macro F1 when training on moderate ambient temperatures [5, 25] C and testing out-of-distribution on cold (< 5 C) and hot (> 25 C) synthetic beam regimes.",
    },
    {
      id: "fig5",
      src: "/figures/fig5_SYNTHETIC_bocd_30seed_delays.png",
      title: "BOCD 30-Seed Detection Delays & False Alarms",
      provenance: "SYNTHETIC",
      jsonSource: "SYNTHETIC_stage2_diagnostic.json -> bocd_30seed_benchmark",
      caption:
        "Bayesian Online Changepoint Detection (short-run-length collapse mass P(r_t <= 3)) evaluated across 30 seeded step-shift streams (5/30 detected; 10.21 s mean delay) and 30 healthy thermal-drift streams.",
    },
    {
      id: "fig6",
      src: "/figures/fig6_REAL_PA_NBI_fleet_models.png",
      title: "Pennsylvania NBI Fleet Condition Classifiers",
      provenance: "REAL PA NBI",
      jsonSource: "REAL_PA_NBI_stage3_fleet.json -> classification_models",
      caption:
        "Anti-leakage grouped-by-bridge Good/Fair/Poor classification accuracy and Macro F1 on 343,511 PA NBI rows (2011-2025) relative to the Age-Only baseline (F1 0.5681).",
    },
    {
      id: "fig7",
      src: "/figures/fig7_REAL_PA_NBI_kmeans_sweep.png",
      title: "PA NBI Fleet K-Means Cluster Sweep (k = 2..8)",
      provenance: "REAL PA NBI",
      jsonSource: "REAL_PA_NBI_stage4_capacity_life.json -> kmeans_sweep_k2_to_k8_REAL_PA_NBI",
      caption:
        "Silhouette score and WCSS/BCSS cohesion-separation sweep over 26,828 unique Pennsylvania bridges showing peak silhouette at k = 4 (0.3122).",
    },
    {
      id: "fig8",
      src: "/figures/fig8_REAL_PA_NBI_markov_poor_curves.png",
      title: "Cluster 1 Markov Poor-Condition Probability Curves",
      provenance: "REAL PA NBI",
      jsonSource: "REAL_PA_NBI_stage4_capacity_life.json -> markov_deterioration_REAL_PA_NBI & traffic_growth_scenarios",
      caption:
        "50-year extrapolated Poor-condition probability curves for Cluster 1 (excluding target bridge 42_000000000014901) under 0%, 2%, and 5% ASSUMED traffic growth multipliers.",
    },
    {
      id: "fig9",
      src: "/figures/fig9_REAL_PA_NBI_capacity_rating_range.png",
      title: "Bridge 42_000000000014901 Rating Factor Range vs PennDOT NBI",
      provenance: "REAL PA NBI",
      jsonSource: "REAL_PA_NBI_stage4_capacity_life.json -> capacity_analysis",
      caption:
        "486-combination uncalibrated single-span HS20-44 sensitivity range vs PennDOT Items 064/066 (RF_inv=1.751, RF_op=2.945) and CALIBRATED_SECTION_SCENARIO.",
    },
  ];

  return {
    stage2Pipeline,
    stage2Diagnostic,
    stage3Fleet,
    stage4Capacity,
    figures,
  };
}
