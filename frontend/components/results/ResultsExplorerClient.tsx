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
import type { ResearchDesignValues, ResearchResultValues } from "@/lib/researchValues";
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
  design: ResearchDesignValues;
  results: ResearchResultValues;
}

function fmt(val: number | undefined | null, digits = 4): string {
  if (val === undefined || val === null || Number.isNaN(val)) return "—";
  return val.toFixed(digits);
}

function SrcKey({ k }: { k: string }) {
  return <span className="ml-1 font-mono text-[10px] text-slate-500">[{k}]</span>;
}

function ConfusionMatrixTable({
  title,
  subtitle,
  sourceKey,
  labels,
  matrix,
}: {
  title: string;
  subtitle: string;
  sourceKey: string;
  labels: string[];
  matrix: number[][];
}) {
  const rows = matrix.map((cells, rIdx) => {
    const rowLabel = labels[rIdx] || `C${rIdx}`;
    return {
      rowLabel,
      cells: cells.map((val, cIdx) => ({
        colLabel: labels[cIdx] || `Col${cIdx}`,
        val,
        diag: rIdx === cIdx,
      })),
    };
  });

  return (
    <Card className="border-slate-200 bg-white">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold text-slate-900">{title}</CardTitle>
        <CardDescription className="text-xs text-slate-600">
          {subtitle}
          <SrcKey k={sourceKey} />
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow className="border-slate-200">
              <TableHead className="text-xs text-slate-700">True \ Pred</TableHead>
              {labels.map((lbl) => (
                <TableHead key={lbl} className="text-right font-mono text-xs text-slate-700">
                  {lbl.replace("SYNTHETIC_", "")}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.rowLabel} className="border-slate-200">
                <TableCell className="py-2 font-mono text-xs font-medium text-slate-900">
                  {row.rowLabel.replace("SYNTHETIC_", "")}
                </TableCell>
                {row.cells.map((cell) => (
                  <TableCell
                    key={`${row.rowLabel}-${cell.colLabel}`}
                    className={`py-2 text-right font-mono text-xs tabular-nums ${
                      cell.diag ? "font-bold text-slate-900" : "text-slate-500"
                    }`}
                  >
                    {cell.val}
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
  design,
  results,
}: ResultsExplorerProps) {
  const trainPct = results.stage2.trainSplitPct;
  const testPct = results.stage2.testSplitPct;
  const stage2HoldoutRows = [
    {
      name: "1D Residual CNN",
      key: "1D_Residual_CNN",
      evalType: `Grouped ${trainPct}/${testPct} Holdout (${results.stage2.trainWindows.toLocaleString("en-US")} / ${results.stage2.testWindows.toLocaleString("en-US")} windows)`,
      acc: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.accuracy,
      prec: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.precision_macro,
      rec: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.recall_macro,
      f1: stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"]?.f1_macro,
    },
    {
      name: "LSTM Baseline",
      key: "LSTM_Sequence_Baseline",
      evalType: `Grouped ${trainPct}/${testPct} Holdout`,
      acc: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.accuracy,
      prec: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.precision_macro,
      rec: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.recall_macro,
      f1: stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"]?.f1_macro,
    },
    {
      name: "Conventional Bridge RF",
      key: "Conventional_Bridge_Features_RF",
      evalType: `5-Fold StratifiedGroupKFold (${results.stage2.convFeatureCount} spectral/modal features)`,
      acc: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.accuracy,
      prec: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.precision_macro,
      rec: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.recall_macro,
      f1: stage2Diagnostic.per_class_cv_comparison["Conventional_Bridge_Features_RF"]?.f1_macro,
    },
    {
      name: "Hybrid TopoAE + Conv RF",
      key: "Hybrid_TopoAE_Plus_Conv_RF",
      evalType: `5-Fold StratifiedGroupKFold (${results.stage2.hybridFeatureCount} combined features)`,
      acc: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.accuracy,
      prec: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.precision_macro,
      rec: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.recall_macro,
      f1: stage2Diagnostic.per_class_cv_comparison["Hybrid_TopoAE_Plus_Conv_RF"]?.f1_macro,
    },
    {
      name: "TopoAE Random Forest",
      key: "TopoAE_RandomForest",
      evalType: `5-Fold StratifiedGroupKFold (${results.stage2.topoFeatureDim} topological features)`,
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

  const [growth0, growth2, growth5] = design.deterioration.trafficGrowthPcts;
  const g0 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === growth0);
  const g2 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === growth2);
  const g5 = stage4Capacity.traffic_growth_scenarios.find((s) => s.annual_traffic_growth_pct === growth5);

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
  const trainTempRange = stage2Pipeline.temperature_robustness.train_temp_range_c;

  return (
    <Tabs defaultValue="stage2" className="space-y-6">
      <TabsList className="flex h-auto flex-wrap gap-1 border border-slate-200 bg-slate-100 p-1 text-slate-700">
        <TabsTrigger value="stage2" className="data-[state=active]:bg-white data-[state=active]:text-blue-900">
          Stage 2: Vibration TDA (SYNTHETIC)
        </TabsTrigger>
        <TabsTrigger value="stage3" className="data-[state=active]:bg-white data-[state=active]:text-blue-900">
          Stage 3: PA NBI Fleet (REAL)
        </TabsTrigger>
        <TabsTrigger value="stage4" className="data-[state=active]:bg-white data-[state=active]:text-blue-900">
          Stage 4: Capacity &amp; Markov
        </TabsTrigger>
        <TabsTrigger value="figures" className="data-[state=active]:bg-white data-[state=active]:text-blue-900">
          Publication Figures ({figures.length})
        </TabsTrigger>
      </TabsList>

      {/* STAGE 2 */}
      <TabsContent value="stage2" className="space-y-6">
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-amber-900">
            Provenance &amp; Negative Result Notice ({stage2Pipeline.dataset_summary.dataset_name})
          </p>
          <p className="mt-1 text-slate-700">
            {stage2Pipeline.dataset_summary.synthetic_notice} Across{" "}
            <span className="font-mono text-slate-900">{stage2Pipeline.dataset_summary.n_records}</span>{" "}
            <SrcKey k="dataset_summary.n_records" /> simulated records (
            <span className="font-mono text-slate-900">{stage2Pipeline.grouped_split_info.total_windows}</span>{" "}
            windows
            <SrcKey k="grouped_split_info.total_windows" />, zero train/test record overlap), TopoAE Random
            Forest achieves Macro F1{" "}
            <span className="font-mono font-semibold text-slate-900">
              {fmt(stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.f1_macro)}
            </span>
            <SrcKey k="per_class_cv_comparison.TopoAE_RandomForest.f1_macro" /> and{" "}
            <strong>underperforms</strong> Conventional Bridge RF (
            <span className="font-mono font-semibold text-slate-900">
              {fmt(stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.f1_macro)}
            </span>
            ), 1D Residual CNN (
            <span className="font-mono font-semibold text-slate-900">
              {fmt(stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"].f1_macro)}
            </span>
            ), and LSTM (
            <span className="font-mono font-semibold text-slate-900">
              {fmt(stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"].f1_macro)}
            </span>
            ).
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">Model Comparison (SYNTHETIC Beam)</CardTitle>
              <CardDescription className="text-slate-600">
                Accuracy and Macro F1 with grouped-by-record splits (zero window leakage)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Stage2ModelBarChart data={stage2ChartData} />
              <p className="mt-3 text-xs text-slate-600">
                Healthy-Only Conv1D Autoencoder binary damage detection (grouped holdout): ROC-AUC{" "}
                <span className="font-mono text-slate-900">{fmt(aeHoldout?.roc_auc)}</span>, Binary F1{" "}
                <span className="font-mono text-slate-900">{fmt(aeHoldout?.binary_f1)}</span>
                <SrcKey k="grouped_holdout_comparison.Conv1D_Autoencoder_HealthyOnly" />.
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">Detailed Benchmark Metrics</CardTitle>
              <CardDescription className="text-slate-600">
                Source: SYNTHETIC_stage2_signal_pipeline.json &amp; SYNTHETIC_stage2_diagnostic.json
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Model</TableHead>
                    <TableHead className="text-right text-slate-700">Acc</TableHead>
                    <TableHead className="text-right text-slate-700">Prec</TableHead>
                    <TableHead className="text-right text-slate-700">Recall</TableHead>
                    <TableHead className="text-right text-slate-700">Macro F1</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage2HoldoutRows.map((row) => (
                    <TableRow key={row.key} className="border-slate-200">
                      <TableCell>
                        <div className="text-sm font-medium text-slate-900">{row.name}</div>
                        <div className="text-xs text-slate-500">{row.evalType}</div>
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
            subtitle={`5-fold CV (Severe F1 ${fmt(results.stage2.topoSevereF1)}; Minor F1 ${fmt(results.stage2.topoMinorF1)})`}
            sourceKey="per_class_cv_comparison.TopoAE_RandomForest"
            labels={stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest.confusion_matrix}
          />
          <ConfusionMatrixTable
            title="Conventional Bridge RF Matrix"
            subtitle={`5-fold CV (${results.stage2.convFeatureCount} spectral/modal features)`}
            sourceKey="per_class_cv_comparison.Conventional_Bridge_Features_RF"
            labels={stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF.confusion_matrix}
          />
          <ConfusionMatrixTable
            title="Hybrid TopoAE + Conv RF Matrix"
            subtitle={`5-fold CV (Macro F1 ${fmt(results.stage2.hybridCvF1)} — trails Conv RF)`}
            sourceKey="per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF"
            labels={stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.class_names}
            matrix={stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.confusion_matrix}
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">TopoAE Feature-Group &amp; Normalization Ablations</CardTitle>
              <CardDescription className="text-slate-600">
                5-fold StratifiedGroupKFold CV across{" "}
                {Object.keys(stage2Diagnostic.topoae_ablations_cv).length} feature/band variants
                <SrcKey k="topoae_ablations_cv" />
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Ablation Variant</TableHead>
                    <TableHead className="text-right text-slate-700">Dims</TableHead>
                    <TableHead className="text-right text-slate-700">Accuracy</TableHead>
                    <TableHead className="text-right text-slate-700">Macro F1</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {Object.entries(stage2Diagnostic.topoae_ablations_cv).map(([key, item]) => (
                    <TableRow key={key} className="border-slate-200">
                      <TableCell className="py-2 font-mono text-xs text-slate-900">{key}</TableCell>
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
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-slate-900">Temperature Out-of-Distribution Robustness</CardTitle>
                <CardDescription className="text-slate-600">
                  Trained on ambient {trainTempRange ? `[${trainTempRange[0]}, ${trainTempRange[1]}] C` : "ambient"}
                  <SrcKey k="temperature_robustness.train_temp_range_c" />; tested on unseen temperature extremes
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-200">
                      <TableHead className="text-slate-700">OOD Regime</TableHead>
                      <TableHead className="text-right text-slate-700">TopoAE F1</TableHead>
                      <TableHead className="text-right text-slate-700">Hybrid F1</TableHead>
                      <TableHead className="text-right text-slate-700">Conv RF F1</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(stage2Diagnostic.temperature_ood_hybrid_comparison).map(
                      ([regime, vals]) => (
                        <TableRow key={regime} className="border-slate-200">
                          <TableCell className="py-2 font-mono text-xs text-slate-900">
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
                <p className="mt-3 text-xs text-slate-600">
                  Neural OOD (all_extremes_combined Macro F1): 1D-CNN{" "}
                  <span className="font-mono text-slate-900">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.CNN_1D_f1
                    )}
                  </span>
                  , LSTM{" "}
                  <span className="font-mono text-slate-900">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.LSTM_f1
                    )}
                  </span>
                  , Conv1D Autoencoder ROC-AUC{" "}
                  <span className="font-mono text-slate-900">
                    {fmt(
                      stage2Pipeline.temperature_robustness.regimes.all_extremes_combined?.Autoencoder_roc_auc
                    )}
                  </span>
                  <SrcKey k="temperature_robustness.regimes.all_extremes_combined" />.
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-slate-900">30-Seed BOCD Transition Benchmark (SYNTHETIC)</CardTitle>
                <CardDescription className="text-slate-600">
                  Adams &amp; MacKay deviation: alarm_threshold {design.signalPipeline.bocdAlarmThreshold}
                  <SrcKey k="bridge_config.yaml:signal_pipeline.bocd.alarm_threshold" />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs text-slate-600">Streams Detected</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                      {stage2Diagnostic.bocd_30seed_benchmark.detected_count} /{" "}
                      {stage2Diagnostic.bocd_30seed_benchmark.n_streams}
                    </div>
                    <div className="text-xs text-slate-600">
                      Missed: {(stage2Diagnostic.bocd_30seed_benchmark.missed_detection_rate * 100).toFixed(2)}%
                      <SrcKey k="bocd_30seed_benchmark.missed_detection_rate" />
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs text-slate-600">Delay (Detected Streams)</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                      {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.mean.toFixed(2)} s
                    </div>
                    <div className="text-xs text-slate-600">
                      std {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.std.toFixed(2)} s (
                      {results.stage2.bocdDelayMinSec.toFixed(2)}–{results.stage2.bocdDelayMaxSec.toFixed(2)} s)
                      <SrcKey k="bocd_30seed_benchmark.detection_delay_sec" />
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs text-slate-600">Pre-Onset False Alarms</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                      {(stage2Diagnostic.bocd_30seed_benchmark.pre_onset_false_alarm_stream_rate * 100).toFixed(1)}%
                    </div>
                    <SrcKey k="bocd_30seed_benchmark.pre_onset_false_alarm_stream_rate" />
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs text-slate-600">Healthy Temp-Drift FA</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                      {(stage2Diagnostic.bocd_30seed_benchmark.healthy_temp_drift_false_alarm_stream_rate * 100).toFixed(2)}%
                    </div>
                    <div className="text-xs text-slate-600">
                      Step rate:{" "}
                      {(stage2Diagnostic.bocd_30seed_benchmark.healthy_temp_drift_step_false_alarm_rate * 100).toFixed(2)}%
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
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm">
          <p className="font-semibold text-emerald-950">
            Real FHWA Pennsylvania NBI Fleet Panel (2011–2025)
          </p>
          <p className="mt-1 text-slate-700">
            <span className="font-mono text-slate-900">
              {stage3Fleet.panel_summary.total_rows.toLocaleString("en-US")}
            </span>{" "}
            bridge-year records across{" "}
            <span className="font-mono text-slate-900">
              {stage3Fleet.panel_summary.unique_bridges.toLocaleString("en-US")}
            </span>{" "}
            unique bridges (bridge_overlap_count = {stage3Fleet.panel_summary.bridge_overlap_count})
            <SrcKey k="panel_summary" />. PA_2010.txt was excluded after verifying a{" "}
            <span className="font-mono">{results.stage3.schemeBreakLabel}</span> PennDOT ID scheme break (
            {results.stage3.schemeBreakMatched} /{" "}
            {results.stage3.schemeBreakPrevCount.toLocaleString("en-US")} = {results.stage3.schemeBreakMatchPct}%
            match
            <SrcKey k="id_continuity.scheme_breaks[0]" />). 2019–2025 label check matches BRIDGE_CONDITION on{" "}
            <span className="font-mono">
              {(stage3Fleet.label_crosscheck_2019_2025.agreement_rate * 100).toFixed(4)}%
            </span>{" "}
            of rows
            <SrcKey k="label_crosscheck_2019_2025.agreement_rate" />.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">Fleet Condition Models vs Age-Only Baseline</CardTitle>
              <CardDescription className="text-slate-600">
                {design.fleet.trainPct}/{design.fleet.testPct} grouped-by-bridge split (
                {stage3Fleet.panel_summary.train_unique_bridges.toLocaleString("en-US")} train /{" "}
                {stage3Fleet.panel_summary.test_unique_bridges.toLocaleString("en-US")} test bridges)
                <SrcKey k="panel_summary.train_unique_bridges / test_unique_bridges" />
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Stage3FleetBarChart data={stage3ChartData} />
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">Classifier Metrics (REAL_PA_NBI_stage3_fleet.json)</CardTitle>
              <CardDescription className="text-slate-600">
                Strict anti-leakage: rating items (058, 059, 060, 062, BRIDGE_CONDITION, SUFFICIENCY_RATING) excluded
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Model</TableHead>
                    <TableHead className="text-right text-slate-700">Acc</TableHead>
                    <TableHead className="text-right text-slate-700">Macro F1</TableHead>
                    <TableHead className="text-right text-slate-700">Δ F1 vs Age</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage3Rows.map((m) => (
                    <TableRow key={m.model} className="border-slate-200">
                      <TableCell className="py-2 text-sm font-medium text-slate-900">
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
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">
                K-Means Fleet Clustering (k = {results.stage3.kmeansK})
              </CardTitle>
              <CardDescription className="text-slate-600">
                Silhouette ({results.stage3.kmeansSilSampleN.toLocaleString("en-US")} sample):{" "}
                {stage3Fleet.kmeans_clustering.silhouette_score_sampled_10k} | WCSS:{" "}
                {stage3Fleet.kmeans_clustering.cohesion_wcss.toLocaleString("en-US")} | BCSS:{" "}
                {stage3Fleet.kmeans_clustering.separation_bcss.toLocaleString("en-US")}
                <SrcKey k="kmeans_clustering" />
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Cluster</TableHead>
                    <TableHead className="text-right text-slate-700">Bridges</TableHead>
                    <TableHead className="text-right text-slate-700">Mean Age</TableHead>
                    <TableHead className="text-right text-slate-700">Mean Span</TableHead>
                    <TableHead className="text-right text-slate-700">Poor Share</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stage3Fleet.kmeans_clustering.cluster_profiles.map((c) => (
                    <TableRow key={c.cluster_id} className="border-slate-200">
                      <TableCell className="py-2 font-mono text-xs font-semibold text-slate-900">
                        Cluster {c.cluster_id}
                        {c.cluster_id === stage4Capacity.bridge_2025_state_REAL_PA_NBI.assigned_kmeans_cluster_k4
                          ? " (Case Study)"
                          : ""}
                      </TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs tabular-nums">
                        {c.n_bridges.toLocaleString("en-US")}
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

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">Natural Deterioration vs Interventions</CardTitle>
              <CardDescription className="text-slate-600">
                Year-to-year NBI condition transitions (2011–2025)
                <SrcKey k="deterioration_transitions_summary" />
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-slate-200 py-2">
                <span className="text-slate-600">Total Consecutive Transitions</span>
                <span className="font-mono font-semibold text-slate-900">
                  {stage3Fleet.deterioration_transitions_summary.total_consecutive_transitions.toLocaleString("en-US")}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 py-2">
                <span className="text-slate-600">Natural Deterioration Transitions</span>
                <span className="font-mono font-semibold text-slate-900">
                  {stage3Fleet.deterioration_transitions_summary.natural_deterioration_rows.toLocaleString("en-US")}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 py-2">
                <span className="text-slate-600">Flagged Interventions (Excluded from Markov)</span>
                <span className="font-mono font-semibold text-slate-900">
                  {stage3Fleet.deterioration_transitions_summary.intervention_rows_total.toLocaleString("en-US")} (
                  {(stage3Fleet.deterioration_transitions_summary.intervention_fraction * 100).toFixed(2)}%)
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-600">Breakdown of Interventions</span>
                <span className="font-mono text-xs text-slate-900">
                  {stage3Fleet.deterioration_transitions_summary.rating_improved_rows.toLocaleString("en-US")} rating jumps /{" "}
                  {stage3Fleet.deterioration_transitions_summary.reconstructed_changed_rows.toLocaleString("en-US")} rehab changes
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      {/* STAGE 4 */}
      <TabsContent value="stage4" className="space-y-6">
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-amber-950">
            Simplified Single-Span Model &amp; Extrapolation Caveat ({stage4Capacity.bridge_id})
          </p>
          <p className="mt-1 text-slate-700">
            NBI does not report girder depth, spacing, or steel section modulus. Using ASSUMED W36
            section defaults underestimates PennDOT Items 064/066 (RF_inv ={" "}
            {results.stage4.nbiImpliedRfInv.toFixed(3)}, RF_op = {results.stage4.nbiImpliedRfOp.toFixed(3)}
            <SrcKey k="nbi_sanity_check_REAL_PA_NBI" />); therefore both the{" "}
            <strong>{results.stage4.nCombinations}-combination uncalibrated range</strong>
            <SrcKey k="sensitivity_n_combinations" /> and a <strong>CALIBRATED_SECTION_SCENARIO</strong> matching
            Item 066 are reported. Traffic growth scenarios use an ASSUMED multiplier min(
            {design.deterioration.trafficHazardMaxMultiplier.toFixed(1)}, (1+g)^t) rather than ADT regression.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">
                Capacity Rating Sensitivity (Current Fair Factor {results.stage4.uncalFairFactor.toFixed(2)})
              </CardTitle>
              <CardDescription className="text-slate-600">
                {fairCap.sensitivity_n_combinations} combinations vs design vehicle ({results.stage4.designTruckTons} t)
                <SrcKey k="capacity_analysis.current_fair_factor_0p85_ASSUMED" />
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Metric / Scenario</TableHead>
                    <TableHead className="text-right text-slate-700">Min</TableHead>
                    <TableHead className="text-right text-slate-700">Median</TableHead>
                    <TableHead className="text-right text-slate-700">Max</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 text-xs font-medium text-slate-900">
                      Uncalibrated RF_inv (Fair {results.stage4.uncalFairFactor.toFixed(2)})
                    </TableCell>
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
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 text-xs font-medium text-slate-900">
                      Uncalibrated RF_op (Fair {results.stage4.uncalFairFactor.toFixed(2)})
                    </TableCell>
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
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 text-xs font-medium text-slate-900">
                      Uncalibrated RF_inv (Intact {results.stage4.uncalIntactFactor.toFixed(1)})
                    </TableCell>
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
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 text-xs font-medium text-slate-900">
                      CALIBRATED_SECTION (Z_x={fairCap.CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3} m³)
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-slate-400">—</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      RF_inv {fairCap.CALIBRATED_SECTION_SCENARIO.ratings.rf_inventory} / RF_op{" "}
                      {fairCap.CALIBRATED_SECTION_SCENARIO.ratings.rf_operating}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-slate-400">—</TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 text-xs font-medium text-slate-900">
                      PennDOT NBI Items 066 / 064 (REAL)
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-slate-400">—</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs font-semibold">
                      RF_inv {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_inventory_vs_hs20} / RF_op{" "}
                      {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_operating_vs_hs20}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs text-slate-400">—</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-slate-900">
                Cluster {results.stage4.clusterId} Markov Poor-Condition Trajectories
              </CardTitle>
              <CardDescription className="text-slate-600">
                {markov.n_natural_transitions_used.toLocaleString("en-US")} natural transitions (target bridge excluded)
                <SrcKey k="markov_deterioration_REAL_PA_NBI.n_natural_transitions_used" />
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MarkovPoorCurveChart data={markovPlotData} />
              <p className="mt-3 text-xs text-slate-600">
                Held-out LL (3-state vs {results.stage4.markovStates}-state):{" "}
                <span className="font-mono text-slate-900">
                  {markovSel.heldout_1yr_log_likelihood_3state}
                </span>{" "}
                vs{" "}
                <span className="font-mono text-slate-900">
                  {markovSel.heldout_1yr_log_likelihood_4state_collapsed}
                </span>
                . Multi-year backtest ties Naive Persistence (Acc{" "}
                <span className="font-mono text-slate-900">
                  {markovSel.multi_year_heldout_backtest.markov_model.accuracy}
                </span>
                , F1{" "}
                <span className="font-mono text-slate-900">
                  {markovSel.multi_year_heldout_backtest.markov_model.f1_macro}
                </span>
                <SrcKey k="markov_model_selection_and_persistence_backtest" />).
              </p>
            </CardContent>
          </Card>
        </div>

        <Card className="border-slate-200 bg-white">
          <CardHeader>
            <CardTitle className="text-slate-900">
              Traffic Growth Scenarios (ASSUMED Hazard Scaling)
            </CardTitle>
            <CardDescription className="text-slate-600">
              Baseline expected time to Poor: {markov.expected_time_to_poor_condition_display} (
              {results.stage4.markovCiPct}% CI:{" "}
              {markov.bootstrap_expected_time_to_poor_ci90_yr[0]}–{markov.bootstrap_expected_time_to_poor_ci90_yr[1]} yr
              <SrcKey k="markov_deterioration_REAL_PA_NBI" />)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="border-slate-200">
                  <TableHead className="text-slate-700">Growth Rate</TableHead>
                  <TableHead className="text-right text-slate-700">P(Poor) 10yr</TableHead>
                  <TableHead className="text-right text-slate-700">P(Poor) 30yr</TableHead>
                  <TableHead className="text-right text-slate-700">P(Poor) 50yr</TableHead>
                  <TableHead className="text-right text-slate-700">Calibrated Eff RF_inv (Yr 50)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stage4Capacity.traffic_growth_scenarios.map((sc) => (
                  <TableRow key={sc.annual_traffic_growth_pct} className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs font-semibold text-slate-900">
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
            <Card key={fig.id} className="overflow-hidden border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-white p-2">
                <img
                  src={fig.src}
                  alt={fig.title}
                  className="h-auto w-full object-contain"
                  loading="lazy"
                />
              </div>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base text-slate-900">{fig.title}</CardTitle>
                  <span className="shrink-0 font-mono text-xs text-slate-500">
                    [{fig.provenance}]
                  </span>
                </div>
                <CardDescription className="font-mono text-xs text-slate-600">
                  {fig.jsonSource}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-700">{fig.caption}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </TabsContent>
    </Tabs>
  );
}
