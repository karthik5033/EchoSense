# TopoAE Results Summary & Exact JSON Provenance

Every citable metric below is traced directly to its saved JSON artifact in `results/`.
- **SYNTHETIC** files: `SYNTHETIC_stage2_signal_pipeline.json`, `SYNTHETIC_stage2_diagnostic.json`, `SYNTHETIC_stage5_comparison_table.json`
- **REAL PA NBI** files: `REAL_PA_NBI_stage3_fleet.json`, `REAL_PA_NBI_stage4_capacity_life.json`

---

## 1. Stage 2 — Vibration Signal Pipeline (`SYNTHETIC_EULER_BERNOULLI_BEAM`)

| Metric / Finding | Value | JSON File | JSON Key Path |
|:---|:---|:---|:---|
| Total records / windows | 640 records (160/state), 3,840 windows | `SYNTHETIC_stage2_signal_pipeline.json` | `dataset_summary.n_records`, `grouped_split_info.total_windows` |
| Train/Test group overlap | `0` (grouped by `record_id`) | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_split_info.train_test_group_overlap` |
| Takens full-band `(tau, d)` | `tau=1` (5.0 ms), `d=3` | `SYNTHETIC_stage2_signal_pipeline.json` | `takens_parameters.primary_full_band` |
| Takens modal bands `(tau, d)` | low `(12, 3)`, mid `(3, 4)`, high `(1, 3)` | `SYNTHETIC_stage2_signal_pipeline.json` | `takens_parameters.per_band` |
| TopoAE RF (5-fold grouped CV) | Acc `0.5422`, Macro F1 `0.5350` | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_5fold_cv.TopoAE_RandomForest` |
| Conventional Bridge RF (5-fold CV) | Acc `0.9070`, Macro F1 `0.9065` | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_5fold_cv.Conventional_Bridge_Features_RF` |
| 1D Residual CNN (grouped holdout) | Acc `0.9193`, Macro F1 `0.9193` | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_holdout_comparison.1D_Residual_CNN` |
| LSTM Baseline (grouped holdout) | Acc `0.9167`, Macro F1 `0.9163` | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_holdout_comparison.LSTM_Sequence_Baseline` |
| Healthy-Only Autoencoder (holdout) | ROC-AUC `0.8648`, Binary F1 `0.7400` | `SYNTHETIC_stage2_signal_pipeline.json` | `grouped_holdout_comparison.Conv1D_Autoencoder_HealthyOnly` |
| TopoAE per-class F1 (5-fold CV) | Healthy `0.5357`, Minor `0.3482`, Mod `0.4572`, Severe `0.7988` | `SYNTHETIC_stage2_diagnostic.json` | `per_class_cv_comparison.TopoAE_RandomForest.per_class_f1` |
| Hybrid TopoAE+Conv RF (5-fold CV) | Acc `0.8474`, Macro F1 `0.8461` | `SYNTHETIC_stage2_diagnostic.json` | `per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF` |
| Ablation: Betti curves only | Macro F1 `0.5307` | `SYNTHETIC_stage2_diagnostic.json` | `topoae_ablations_cv.Betti_curves_only.f1_macro` |
| Ablation: Landscapes only | Macro F1 `0.4695` | `SYNTHETIC_stage2_diagnostic.json` | `topoae_ablations_cv.Landscapes_only.f1_macro` |
| Ablation: No RMS-radius norm | Macro F1 `0.4879` (`t_max=1.2`), `0.4843` (`3.5`) | `SYNTHETIC_stage2_diagnostic.json` | `topoae_ablations_cv.No_RMS_norm_tmax_1p2`, `..._3p5` |
| Temp OOD (`all_extremes` F1) | TopoAE `0.5172`, Conv `0.8509`, CNN `0.8721`, LSTM `0.8278` | `SYNTHETIC_stage2_signal_pipeline.json` | `temperature_robustness.regimes.all_extremes_combined` |
| Temp OOD Hybrid F1 (`all_extremes`) | `0.7817` | `SYNTHETIC_stage2_diagnostic.json` | `temperature_ood_hybrid_comparison.all_extremes.Hybrid_RF_f1` |
| BOCD 30-seed detection / missed | `5 / 30` detected (`83.33%` missed) | `SYNTHETIC_stage2_diagnostic.json` | `bocd_30seed_benchmark.detected_count`, `missed_detection_rate` |
| BOCD 30-seed delay (detected) | mean `10.208 s`, std `8.18 s` | `SYNTHETIC_stage2_diagnostic.json` | `bocd_30seed_benchmark.detection_delay_sec` |
| BOCD pre-onset / temp-drift FA | `0.0%` pre-onset; `16.67%` stream / `0.49%` step temp-drift | `SYNTHETIC_stage2_diagnostic.json` | `bocd_30seed_benchmark.pre_onset_false_alarm_stream_rate`, `healthy_temp_drift_*` |

---

## 2. Stage 3 — Fleet Modeling (`REAL_PA_NBI_DATA`, 2011–2025)

| Metric / Finding | Value | JSON File | JSON Key Path |
|:---|:---|:---|:---|
| ID scheme break year | `2010->2011` (`64/22,362` = `0.3%` match) | `REAL_PA_NBI_stage3_fleet.json` | `id_continuity.scheme_breaks[0]` |
| Panel size (2011–2025) | `343,511` rows, `26,828` unique bridges | `REAL_PA_NBI_stage3_fleet.json` | `panel_summary.total_rows`, `panel_summary.unique_bridges` |
| 2019–2025 label cross-check | `99.9938%` agreement (`162,135` rows) | `REAL_PA_NBI_stage3_fleet.json` | `label_crosscheck_2019_2025` |
| Transitions: natural vs intervention | `308,527` natural + `8,082` interventions = `316,609` | `REAL_PA_NBI_stage3_fleet.json` | `deterioration_transitions_summary` |
| Age-Only Baseline | Acc `0.5778`, Macro F1 `0.5681` | `REAL_PA_NBI_stage3_fleet.json` | `classification_models.Age_Only_Baseline` |
| Boosting (`HistGB`) | Acc `0.7169` (`+0.1391`), Macro F1 `0.7091` (`+0.1410`) | `REAL_PA_NBI_stage3_fleet.json` | `classification_models.Boosting_HistGB` |
| Random Forest | Acc `0.7133` (`+0.1355`), Macro F1 `0.7041` (`+0.1360`) | `REAL_PA_NBI_stage3_fleet.json` | `classification_models.Random_Forest` |
| Bagging DT | Acc `0.7121`, Macro F1 `0.7002` | `REAL_PA_NBI_stage3_fleet.json` | `classification_models.Bagging_DT` |
| Logistic Regression / DT / kNN / NB | F1: `0.6664` / `0.6614` / `0.6571` / `0.4248` | `REAL_PA_NBI_stage3_fleet.json` | `classification_models` |
| K-Means (`k=4`) | Sil `0.3122`, WCSS `91,575.19`, BCSS `69,356.32` | `REAL_PA_NBI_stage3_fleet.json` | `kmeans_clustering` |

---

## 3. Stage 4 — Capacity & Markov Expected Time to Poor (`42_000000000014901`)

| Metric / Finding | Value | JSON File | JSON Key Path |
|:---|:---|:---|:---|
| K-means sweep (`k=2..8`) peak | `k=4` (`sil=0.3122`) | `REAL_PA_NBI_stage4_capacity_life.json` | `kmeans_sweep_k2_to_k8_REAL_PA_NBI` |
| Uncalibrated RF ranges (Fair `0.85`) | `RF_inv` `[0.064, 2.109]` (med `0.681`); `RF_op` `[0.083, 2.734]` (med `0.883`) | `REAL_PA_NBI_stage4_capacity_life.json` | `capacity_analysis.current_fair_factor_0p85_ASSUMED.sensitivity_ranges_ASSUMED_uncalibrated` |
| NBI Items `066` / `064` implied RF | `RF_inv=1.751` (`57.2 t`), `RF_op=2.945` (`96.2 t`) | `REAL_PA_NBI_stage4_capacity_life.json` | `capacity_analysis.current_fair_factor_0p85_ASSUMED.nbi_sanity_check_REAL_PA_NBI` |
| `CALIBRATED_SECTION_SCENARIO` | `Z_x=0.05201 m^3` → `RF_inv=1.751`, `RF_op=2.270` | `REAL_PA_NBI_stage4_capacity_life.json` | `capacity_analysis.current_fair_factor_0p85_ASSUMED.CALIBRATED_SECTION_SCENARIO` |
| 3-state vs 4-state held-out LL | 3-state `-318.39` vs 4-state `-316.94` (4-state selected) | `REAL_PA_NBI_stage4_capacity_life.json` | `markov_model_selection_and_persistence_backtest` |
| Multi-year backtest vs Persistence | Both Acc `0.8217`, F1 `0.8049` (Markov `log_loss=0.3713`) | `REAL_PA_NBI_stage4_capacity_life.json` | `markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest` |
| Expected time to Poor (0% growth) | `>50 yr (raw=82.6 yr)` (90% CI `[74.66, 93.78]`) | `REAL_PA_NBI_stage4_capacity_life.json` | `markov_deterioration_REAL_PA_NBI.expected_time_to_poor_condition_display` |
| Case-study 2011→2025 backtest | Predicted `Fair` (`93.14%`), Actual `Fair` (`match=true`) | `REAL_PA_NBI_stage4_capacity_life.json` | `markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025` |
| Traffic growth `P(Poor)` @ 50 yr | `0%`: `0.3761` \| `2%`: `0.6353` \| `5%`: `0.8045` (ASSUMED) | `REAL_PA_NBI_stage4_capacity_life.json` | `traffic_growth_scenarios` |
