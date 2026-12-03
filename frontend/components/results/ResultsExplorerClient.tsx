"use client";

import React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  ResearchFigureMeta,
  Stage2DiagnosticData,
  Stage2PipelineData,
  Stage3FleetData,
  Stage4CapacityData,
} from "@/lib/researchData";
import {
  MarkovPoorCurveChart,
  Stage2ModelBarChart,
  Stage3FleetBarChart,
} from "@/components/results/ResultsCharts";

interface ResultsExplorerProps {
  stage2Pipeline: Stage2PipelineData;
  stage2Diagnostic: Stage2DiagnosticData;
  stage3Fleet: Stage3FleetData;
  stage4Capacity: Stage4CapacityData;
  figures: ResearchFigureMeta[];
}

function fmt(val: number | undefined | null, digits = 4): string {
  if (val === undefined || val === null || Number.isNaN(val)) return "—";
  return val.toFixed(digits);
}

function ConfusionMatrixTable({
  title,
  subtitle,
  labels,
  matrix,
}: {
  title: string;
  subtitle: string;
  labels: string[];
  matrix: number[][];
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        <CardDescription className="text-xs">{subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">True \ Pred</TableHead>
              {labels.map((lbl) => (
                <TableHead key={lbl} className="text-right text-xs font-mono">
                  {lbl.replace("SYNTHETIC_", "")}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {matrix.map((row, idx) => (
              <TableRow key={labels[idx] || idx}>
                <TableCell className="py-2 text-xs font-mono font-medium">
                  {(labels[idx] || `C${idx}`).replace("SYNTHETIC_", "")}
                </TableCell>
                {row.map((cell, cIdx) => (
                  <TableCell
                    key={cIdx}
                    className={`py-2 text-right font-mono text-xs tabular-nums ${
                      idx === cIdx ? "font-bold text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ResultsExplorerClient({
  stage2Pipeline,
  stage2Diagnostic,
  stage3Fleet,
  stage4Capacity,
  figures,
}: ResultsExplorerProps) {
  const stage2HoldoutRows = [
    {
      name: "1D Residual CNN",
      key: "1D_Residual_CNN",
      evalType: "Grouped 80/20 Holdout (3,072 / 768 windows)",
      acc: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.accuracy,
      prec: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.precision_macro,
      rec: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.recall_macro,
      f1: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.f1_macro,
    },
    {
      name: "LSTM Baseline",
      key: "LSTM_Sequence_Baseline",
      evalType: "Grouped 80/20 Holdout",
      acc: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.accuracy,
      prec: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.precision_macro,
      rec: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.recall_macro,
      f1: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.f1_macro,
    },
    {
      name: "Conventional Bridge RF",
      key: "Conventional_Bridge_Features_RF",
      evalType: "5-Fold StratifiedGroupKFold (22 spectral/modal features)",
      acc: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.accuracy,
      prec: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.precision_macro,
      rec: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.recall_macro,
      f1: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.f1_macro,
    },
    {
      name: "Hybrid TopoAE + Conv RF",
      key: "Hybrid_TopoAE_Plus_Conv_RF",
      evalType: "5-Fold StratifiedGroupKFold (534 combined features)",
      acc: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.accuracy,
      prec: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.precision_macro,
      rec: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.recall_macro,
      f1: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.f1_macro,
    },
    {
      name: "TopoAE Random Forest",
      key: "TopoAE_RandomForest",
      evalType: "5-Fold StratifiedGroupKFold (512 topological features)",
      acc: stage2Diagnostic.per_class_cv_comparison["TopoAE_RandomForest"]?.accuracy,
      prec: stage2Diagnostic.per_class_cv_comparison["TopoAE_RandomForest"]?.precision_macro,
      rec: stage2Diagnostic.per_class_cv_comparison["TopoAE_RandomForest"]?.recall_macro,
      f1: stage2Diagnostic.per_class_cv_comparison["TopoAE_RandomForest"]?.f1_macro,
    },
  ];

  const stage2ChartData = stage2HoldoutRows.map((r) => ({
    name: r.name,
    accuracy: Number((r.acc ?? 0).toFixed(4)),
    f1_macro: Number((r.f1 ?? 0).toFixed(4)),
  }));

  const stage3ModelsOrder = [
    "Boosting_HistGB",
    "Random_Forest",
    "Bagging_DT",
    "Logistic_Regression",
    "Decision_Tree",
    "kNN_k15",
    "Age_Only_Baseline",
    "Naive_Bayes",
  ];

  const stage3Rows = stage3ModelsOrder
    .filter((k) => stage3Fleet.classification_models[k])
    .map((k) => stage3Fleet.classification_models[k]);

  const stage3ChartData = stage3Rows.map((m) => ({
    name: m.model.replace(/_/g, " "),
    accuracy: m.accuracy,
    f1_macro: m.f1_macro,
  }));

  const g0 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === 0);
  const g2 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === 2);
  const g5 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === 5);

  const markovPlotData = [
    { year: 0, g0: 0, g2: 0, g5: 0 },
    { year: 10, g0: g0?.p_poor_10yr ?? 0, g2: g2?.p_poor_10yr ?? 0, g5: g5?.p_poor_10yr ?? 0 },
    { year: 20, g0: g0?.p_poor_20yr ?? 0, g2: g2?.p_poor_20yr ?? 0, g5: g5?.p_poor_20yr ?? 0 },
    { year: 30, g0: g0?.p_poor_30yr ?? 0, g2: g2?.p_poor_30yr ?? 0, g5: g5?.p_poor_30yr ?? 0 },
    { year: 50, g0: g0?.p_poor_50yr ?? 0, g2: g2?.p_poor_50yr ?? 0, g5: g5?.p_poor_50yr ?? 0 },
  ];

  const aeHoldout = stage2Pipeline.grouped_holdout_comparison["Conv1D_Autoencoder_HealthyOnly"];
  const fairCap = stage4Capacity.capacity_analysis.current_fair_factor_0p85_ASSUMED;
  const intactCap = stage4Capacity.capacity_analysis.intact_factor_1p0;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;
  const markovSel = stage4Capacity.markov_model_selection_and_persistence_backtest;

  return (
    <Tabs defaultValue="stage2" className="space-y-6">
      <TabsList className="flex flex-wrap h-auto gap-1 p-1">
        <TabsTrigger value="stage2">Stage 2: Vibration TDA (SYNTHETIC)</TabsTrigger>
        <TabsTrigger value="stage3">Stage 3: PA NBI Fleet (REAL)</TabsTrigger>
        <TabsTrigger value="stage4">Stage 4: Capacity & Markov</TabsTrigger>
        <TabsTrigger value="figures">Publication Figures (9)</TabsTrigger>
      </TabsList>

      {/* STAGE 2 */}
      <TabsContent value="stage2" className="space-y-6">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold text-foreground">
            Provenance & Negative Result Notice ({stage2Pipeline.dataset_summary.dataset_name})
          </p>
          <p className="mt-1 text-muted-foreground">
            {stage2Pipeline.dataset_summary.synthetic_notice} Across{" "}
            <span className="font-mono">{stage2Pipeline.dataset_summary.n_records}</span> simulated
            records (<span className="font-mono">{stage2Pipeline.grouped_split_info.total_windows}</span>{" "}
            windows, zero train/test record overlap), TopoAE Random Forest achieves Macro F1{" "}
            <span className="font-mono font-semibold text-foreground">
              {fmt(stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.f1_macro)}
            </span>{" "}
            and <strong>underperforms</strong> Conventional Bridge RF (
            <span className="font-mono font-semibold text-foreground">
              {fmt(stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.f1_macro)}
            </span>
            ), 1D Residual CNN (
            <span className="font-mono font-semibold text-foreground">
              {fmt(stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"].f1_macro)}
            </span>
            ), and LSTM (
            <span className="font-mono font-semibold text-foreground">
              {fmt(stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"].f1_macro)}
            </span>
            ).
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Model Comparison (SYNTHETIC Beam)</CardTitle>
              <CardDescription>
                Accuracy and Macro F1 with grouped-by-record splits (zero window leakage)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Stage2ModelBarChart data={stage2ChartData} />
              <p className="mt-3 text-xs text-muted-foreground">
                Healthy-Only Conv1D Autoencoder binary damage detection (grouped holdout): ROC-AUC{" "}
                <span className="font-mono text-foreground">{fmt(aeHoldout?.roc_auc)}</span>, Binary F1{" "}
                <span className="font-mono text-foreground">{fmt(aeHoldout?.binary_f1)}</span>.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Detailed Benchmark Metrics</CardTitle>
              <CardDescription>
                Source: SYNTHETIC_stage2_signal_pipeline.json &amp; SYNTHETIC_stage2_diagnostic.json
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Acc</TableHead>
                    <TableHead className="text-right">Prec</TableHead>
                    <TableHead className="text-right">Recall</TableHead>
                    <TableHead className="text-right">Macro F1</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage2HoldoutRows.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>
                        <div className="font-medium text-sm">{row.name}</div>
                        <div className="text-xs text-muted-foreground">{row.evalType}</div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {fmt(row.acc)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {fmt(row.prec)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {fmt(row.rec)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                        {fmt(row.f1)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <ConfusionMatrixTable
            title="TopoAE RF Confusion Matrix"
            subtitle="5-fold CV (Severe F1 0.7988; Minor F1 0.3482)"
            labels={stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.confusion_matrix}
          />
          <ConfusionMatrixTable
            title="Conventional Bridge RF Matrix"
            subtitle="5-fold CV (22 PSD/modal & time features)"
            labels={stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.confusion_matrix}
          />
          <ConfusionMatrixTable
            title="Hybrid TopoAE + Conv RF Matrix"
            subtitle="5-fold CV (Macro F1 0.8461 — trails Conv RF)"
            labels={stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.confusion_matrix}
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>TopoAE Feature-Group &amp; Normalization Ablations</CardTitle>
              <CardDescription>
                5-fold StratifiedGroupKFold CV across all 13 feature/band subsets
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ablation Variant</TableHead>
                    <TableHead className="text-right">Dims</TableHead>
                    <TableHead className="text-right">Accuracy</TableHead>
                    <TableHead className="text-right">Macro F1</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(stage2Diagnostic.topoae_ablations_cv).map(([key, item]) => (
                    <TableRow key={key}>
                      <TableCell className="py-2 font-mono text-xs">{key}</TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {item.n_features}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {fmt(item.accuracy)}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-semibold tabular-nums">
                        {fmt(item.f1_macro)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Temperature Out-of-Distribution Robustness</CardTitle>
                <CardDescription>
                  Trained on ambient [5, 25] C; tested on unseen temperature extremes
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>OOD Regime</TableHead>
                      <TableHead className="text-right">TopoAE F1</TableHead>
                      <TableHead className="text-right">Hybrid F1</TableHead>
                      <TableHead className="text-right">Conv RF F1</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(stage2Diagnostic.temperature_ood_hybrid_comparison).map(
                      ([regime, vals]) => (
                        <TableRow key={regime}>
                          <TableCell className="py-2 font-mono text-xs">
                            {regime} ({vals.n_windows})
                          </TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                            {fmt(vals.TopoAE_RF_f1)}
                          </TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                            {fmt(vals.Hybrid_RF_f1)}
                          </TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-semibold tabular-nums">
                            {fmt(vals.Conventional_Bridge_RF_f1)}
                          </TableCell>
                        </TableRow>
                      )
                    )}
                  </TableBody>
                </Table>
                <p className="mt-3 text-xs text-muted-foreground">
                  Neural OOD (all_extremes_combined Macro F1): 1D-CNN{" "}
                  <span className="font-mono text-foreground">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.CNN_1D_f1
                    )}
                  </span>
                  , LSTM{" "}
                  <span className="font-mono text-foreground">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.LSTM_f1
                    )}
                  </span>
                  , Conv1D Autoencoder ROC-AUC{" "}
                  <span className="font-mono text-foreground">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.Autoencoder_roc_auc
                    )}
                  </span>
                  .
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>30-Seed BOCD Transition Benchmark (SYNTHETIC)</CardTitle>
                <CardDescription>
                  Adams &amp; MacKay deviation: collapse mass P(r_t &lt;= 3 | x_1:t) &gt;= 0.65 (t &gt;= 5)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground">Streams Detected</div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {stage2Diagnostic.bocd_30seed_benchmark.detected_count} /{" "}
                      {stage2Diagnostic.bocd_30seed_benchmark.n_streams}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Missed: {(stage2Diagnostic.bocd_30seed_benchmark.missed_detection_rate * 100).toFixed(2)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground">Delay (Detected Streams)</div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.mean.toFixed(2)} s
                    </div>
                    <div className="text-xs text-muted-foreground">
                      std {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.std.toFixed(2)} s (0.48–19.04 s)
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground">Pre-Onset False Alarms</div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {(stage2Diagnostic.bocd_30seed_benchmark.pre_onset_false_alarm_stream_rate * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <div className="text-xs text-muted-foreground">Healthy Temp-Drift FA</div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {(stage2Diagnostic.bocd_30seed_benchmark.healthy_temp_drift_false_alarm_stream_rate * 100).toFixed(2)}%
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Step rate: {(stage2Diagnostic.bocd_30seed_benchmark.healthy_temp_drift_step_false_alarm_rate * 100).toFixed(2)}%
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </TabsContent>

      {/* STAGE 3 */}
      <TabsContent value="stage3" className="space-y-6">
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
          <p className="font-semibold text-foreground">
            Real FHWA Pennsylvania NBI Fleet Panel (2011–2025)
          </p>
          <p className="mt-1 text-muted-foreground">
            <span className="font-mono text-foreground">
              {stage3Fleet.panel_summary.total_rows.toLocaleString()}
            </span>{" "}
            bridge-year records across{" "}
            <span className="font-mono text-foreground">
              {stage3Fleet.panel_summary.unique_bridges.toLocaleString()}
            </span>{" "}
            unique bridges (bridge_overlap_count = {stage3Fleet.panel_summary.bridge_overlap_count}).
            PA_2010.txt was excluded after verifying a{" "}
            <span className="font-mono">2010-&gt;2011</span> PennDOT ID scheme break (64 / 22,362 = 0.3% match).
            2019–2025 label check matches BRIDGE_CONDITION on{" "}
            <span className="font-mono">
              {(stage3Fleet.label_crosscheck_2019_2025.agreement_rate * 100).toFixed(4)}%
            </span>{" "}
            of rows.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Fleet Condition Models vs Age-Only Baseline</CardTitle>
              <CardDescription>
                80/20 grouped-by-bridge split ({stage3Fleet.panel_summary.train_unique_bridges.toLocaleString()} train /{" "}
                {stage3Fleet.panel_summary.test_unique_bridges.toLocaleString()} test bridges)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Stage3FleetBarChart data={stage3ChartData} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Classifier Metrics (REAL_PA_NBI_stage3_fleet.json)</CardTitle>
              <CardDescription>
                Strict anti-leakage: rating items (058, 059, 060, 062, BRIDGE_CONDITION, SUFFICIENCY_RATING) excluded
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Acc</TableHead>
                    <TableHead className="text-right">Macro F1</TableHead>
                    <TableHead className="text-right">Δ F1 vs Age</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage3Rows.map((m) => (
                    <TableRow key={m.model}>
                      <TableCell className="py-2 font-medium text-sm">
                        {m.model.replace(/_/g, " ")}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {fmt(m.accuracy)}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-semibold tabular-nums">
                        {fmt(m.f1_macro)}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {m.delta_f1_vs_age_only !== undefined
                          ? `${m.delta_f1_vs_age_only >= 0 ? "+" : ""}${fmt(m.delta_f1_vs_age_only)}`
                          : "baseline"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>K-Means Fleet Clustering (k = 4)</CardTitle>
              <CardDescription>
                Silhouette (10k sample): {stage3Fleet.kmeans_clustering.silhouette_score_sampled_10k} | WCSS:{" "}
                {stage3Fleet.kmeans_clustering.cohesion_wcss.toLocaleString()} | BCSS:{" "}
                {stage3Fleet.kmeans_clustering.separation_bcss.toLocaleString()}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cluster</TableHead>
                    <TableHead className="text-right">Bridges</TableHead>
                    <TableHead className="text-right">Mean Age</TableHead>
                    <TableHead className="text-right">Mean Span</TableHead>
                    <TableHead className="text-right">Poor Share</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage3Fleet.kmeans_clustering.cluster_profiles.map((c) => (
                    <TableRow key={c.cluster_id}>
                      <TableCell className="py-2 font-mono text-xs font-semibold">
                        Cluster {c.cluster_id}
                        {c.cluster_id === stage4Capacity.bridge_2025_state_REAL_PA_NBI.assigned_kmeans_cluster_k4
                          ? " (Case Study)"
                          : ""}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {c.n_bridges.toLocaleString()}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {c.mean_age_yr} yr
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {c.mean_max_span_m} m
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {((c.condition_share?.Poor ?? 0) * 100).toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Natural Deterioration vs Interventions</CardTitle>
              <CardDescription>
                Year-to-year NBI condition transitions (2011–2025)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-border py-2">
                <span className="text-muted-foreground">Total Consecutive Transitions</span>
                <span className="font-mono font-semibold">
                  {stage3Fleet.deterioration_transitions_summary.total_consecutive_transitions.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-2">
                <span className="text-muted-foreground">Natural Deterioration Transitions</span>
                <span className="font-mono font-semibold">
                  {stage3Fleet.deterioration_transitions_summary.natural_deterioration_rows.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-2">
                <span className="text-muted-foreground">Flagged Interventions (Excluded from Markov)</span>
                <span className="font-mono font-semibold">
                  {stage3Fleet.deterioration_transitions_summary.intervention_rows_total.toLocaleString()} (
                  {(stage3Fleet.deterioration_transitions_summary.intervention_fraction * 100).toFixed(2)}%)
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-muted-foreground">Breakdown of Interventions</span>
                <span className="font-mono text-xs">
                  {stage3Fleet.deterioration_transitions_summary.rating_improved_rows.toLocaleString()} rating jumps /{" "}
                  {stage3Fleet.deterioration_transitions_summary.reconstructed_changed_rows.toLocaleString()} rehab changes
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      {/* STAGE 4 */}
      <TabsContent value="stage4" className="space-y-6">
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold text-foreground">
            Simplified Single-Span Model &amp; Extrapolation Caveat ({stage4Capacity.bridge_id})
          </p>
          <p className="mt-1 text-muted-foreground">
            NBI does not report girder depth, spacing, or steel section modulus. Using ASSUMED W36
            section defaults underestimates PennDOT Items 064/066 (RF_inv = 1.751, RF_op = 2.945);
            therefore both the <strong>486-combination uncalibrated range</strong> and a{" "}
            <strong>CALIBRATED_SECTION_SCENARIO</strong> matching Item 066 are reported. Traffic growth
            scenarios use an ASSUMED multiplier min(3.0, (1+g)^t) rather than ADT regression.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Capacity Rating Sensitivity (Current Fair Factor 0.85)</CardTitle>
              <CardDescription>
                {fairCap.sensitivity_n_combinations} combinations vs FHWA HS20-44 (32.66 t)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Metric / Scenario</TableHead>
                    <TableHead className="text-right">Min</TableHead>
                    <TableHead className="text-right">Median</TableHead>
                    <TableHead className="text-right">Max</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="py-2 text-xs font-medium">Uncalibrated RF_inv (Fair 0.85)</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.min}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.median}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.max}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 text-xs font-medium">Uncalibrated RF_op (Fair 0.85)</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_operating.min}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_operating.median}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_operating.max}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 text-xs font-medium">Uncalibrated RF_inv (Intact 1.0)</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {intactCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.min}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      {intactCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.median}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {intactCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.max}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 text-xs font-medium">
                      CALIBRATED_SECTION (Z_x={fairCap.CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3} m³)
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-muted-foreground">—</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      RF_inv {fairCap.CALIBRATED_SECTION_SCENARIO.ratings.rf_inventory} / RF_op{" "}
                      {fairCap.CALIBRATED_SECTION_SCENARIO.ratings.rf_operating}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-muted-foreground">—</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 text-xs font-medium">PennDOT NBI Items 066 / 064 (REAL)</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-muted-foreground">—</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      RF_inv {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_inventory_vs_hs20} / RF_op{" "}
                      {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_operating_vs_hs20}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-muted-foreground">—</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cluster 1 Markov Poor-Condition Trajectories</CardTitle>
              <CardDescription>
                {markov.n_natural_transitions_used.toLocaleString()} natural transitions (target bridge excluded)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MarkovPoorCurveChart data={markovPlotData} />
              <p className="mt-3 text-xs text-muted-foreground">
                3-state vs 4-state held-out LL: <span className="font-mono">{markovSel.heldout_1yr_log_likelihood_3state}</span> vs{" "}
                <span className="font-mono">{markovSel.heldout_1yr_log_likelihood_4state_collapsed}</span> (4-state selected). Multi-year
                backtest ties Naive Persistence (Acc <span className="font-mono">{markovSel.multi_year_heldout_backtest.markov_model.accuracy}</span>, F1{" "}
                <span className="font-mono">{markovSel.multi_year_heldout_backtest.markov_model.f1_macro}</span>).
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Traffic Growth Scenarios (ASSUMED Hazard Scaling)</CardTitle>
            <CardDescription>
              0% expected time to Poor: {markov.expected_time_to_poor_condition_display} (90% CI:{" "}
              {markov.bootstrap_expected_time_to_poor_ci90_yr[0]}–{markov.bootstrap_expected_time_to_poor_ci90_yr[1]} yr)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Growth Rate</TableHead>
                  <TableHead className="text-right">P(Poor) 10yr</TableHead>
                  <TableHead className="text-right">P(Poor) 30yr</TableHead>
                  <TableHead className="text-right">P(Poor) 50yr</TableHead>
                  <TableHead className="text-right">Calibrated Eff RF_inv (Yr 50)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stage4Capacity.traffic_growth_scenarios.map((sc) => (
                  <TableRow key={sc.annual_traffic_growth_pct}>
                    <TableCell className="py-2 font-mono text-xs font-semibold">
                      {sc.annual_traffic_growth_pct}% / yr{" "}
                      {sc.annual_traffic_growth_pct > 0 ? "(ASSUMED)" : "(Baseline)"}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                      {fmt(sc.p_poor_10yr)}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                      {fmt(sc.p_poor_30yr)}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold tabular-nums">
                      {fmt(sc.p_poor_50yr)}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                      {sc.calibrated_eff_rf_inv_yr50}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </TabsContent>

      {/* FIGURES */}
      <TabsContent value="figures" className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          {figures.map((fig) => (
            <Card key={fig.id} className="overflow-hidden">
              <div className="border-b border-border bg-white p-2">
                <img
                  src={fig.src}
                  alt={fig.title}
                  className="h-auto w-full object-contain"
                  loading="lazy"
                />
              </div>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{fig.title}</CardTitle>
                  <span className="font-mono text-xs text-muted-foreground shrink-0">
                    [{fig.provenance}]
                  </span>
                </div>
                <CardDescription className="text-xs font-mono">{fig.jsonSource}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground leading-relaxed">{fig.caption}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </TabsContent>
    </Tabs>
  );
}
