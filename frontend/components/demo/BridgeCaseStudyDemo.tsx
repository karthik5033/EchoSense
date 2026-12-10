"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  MarkovPoorCurveChart,
  Stage2ModelBarChart,
  Stage3FleetBarChart,
  type MarkovCurvePoint,
  type ModelMetricBarPoint,
} from "@/components/results/ResultsCharts";
import type {
  Stage2DiagnosticData,
  Stage2PipelineData,
  Stage3FleetData,
  Stage4CapacityData,
} from "@/lib/researchData";

interface BridgeCaseStudyDemoProps {
  stage2Pipeline: Stage2PipelineData;
  stage2Diagnostic: Stage2DiagnosticData;
  stage3Fleet: Stage3FleetData;
  stage4Capacity: Stage4CapacityData;
  stage2OverviewChart: ModelMetricBarPoint[];
  stage3OverviewChart: ModelMetricBarPoint[];
  markovPlotData: MarkovCurvePoint[];
}

type DemoStep = "problem" | "analysis" | "findings";

const DAMAGE_STATES = [
  {
    key: "SYNTHETIC_HEALTHY",
    label: "Healthy (0%)",
    stiffnessLoss: "0%",
    note: "Baseline intact 30 m girder across -5 °C to +35 °C thermal sweep.",
  },
  {
    key: "SYNTHETIC_MINOR_10PCT",
    label: "Minor (10%)",
    stiffnessLoss: "10%",
    note: "Subtle localized stiffness drop; overlaps thermal frequency drift in phase space.",
  },
  {
    key: "SYNTHETIC_MODERATE_25PCT",
    label: "Moderate (25%)",
    stiffnessLoss: "25%",
    note: "Clearer modal shift; spectral/CNN models separate cleanly, TDA partially overlaps.",
  },
  {
    key: "SYNTHETIC_SEVERE_45PCT",
    label: "Severe (45%)",
    stiffnessLoss: "45%",
    note: "Strong geometric & modal distortion; TopoAE RF reaches 0.7988 per-class F1.",
  },
] as const;

export function BridgeCaseStudyDemo({
  stage2Pipeline,
  stage2Diagnostic,
  stage3Fleet,
  stage4Capacity,
  stage2OverviewChart,
  stage3OverviewChart,
  markovPlotData,
}: BridgeCaseStudyDemoProps) {
  const [step, setStep] = useState<DemoStep>("problem");
  const [selectedDamageKey, setSelectedDamageKey] = useState<string>("SYNTHETIC_MINOR_10PCT");
  const [analysisLens, setAnalysisLens] = useState<string>("vibration");
  const [analysisRun, setAnalysisRun] = useState<boolean>(false);
  const [growthPct, setGrowthPct] = useState<number>(0);

  const bridge2025 = stage4Capacity.bridge_2025_state_REAL_PA_NBI;
  const fairCap = stage4Capacity.capacity_analysis.current_fair_factor_0p85_ASSUMED;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;
  const takensFull = stage2Pipeline.takens_parameters.primary_full_band;

  const topoCv = stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest;
  const convCv = stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF;
  const hybridCv = stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF;
  const cnnHoldout = stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"];
  const lstmHoldout = stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"];
  const bocd = stage2Diagnostic.bocd_30seed_benchmark;

  const histGb = stage3Fleet.classification_models.Boosting_HistGB;
  const ageOnly = stage3Fleet.classification_models.Age_Only_Baseline;
  const cluster1 = stage3Fleet.kmeans_clustering.cluster_profiles.find(
    (c) => c.cluster_id === bridge2025.assigned_kmeans_cluster_k4
  );

  const activeDamage =
    DAMAGE_STATES.find((d) => d.key === selectedDamageKey) ?? DAMAGE_STATES[1];
  const activeDamageCount =
    stage2Pipeline.dataset_summary.class_record_counts[activeDamage.key] ?? 160;

  const activeScenario =
    stage4Capacity.traffic_growth_scenarios.find(
      (s) => s.annual_traffic_growth_pct === growthPct
    ) ?? stage4Capacity.traffic_growth_scenarios[0];

  const handleRunAnalysis = () => {
    setAnalysisRun(true);
    setStep("analysis");
  };

  return (
    <section id="case-study-demo" className="space-y-6">
      {/* Guided Stepper Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Interactive Case Study Walkthrough
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Bridge {stage4Capacity.bridge_id} &amp; 30 m Vibration Testbed
          </h2>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Case study walkthrough steps">
          <Button
            type="button"
            variant={step === "problem" ? "default" : "outline"}
            size="sm"
            onClick={() => setStep("problem")}
          >
            1. Problem &amp; Data
          </Button>
          <Button
            type="button"
            variant={step === "analysis" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setAnalysisRun(true);
              setStep("analysis");
            }}
          >
            2. Run Analysis
          </Button>
          <Button
            type="button"
            variant={step === "findings" ? "default" : "outline"}
            size="sm"
            onClick={() => setStep("findings")}
          >
            3. Key Findings
          </Button>
        </div>
      </div>

      {/* STEP 1: PROBLEM & DATA */}
      {step === "problem" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardDescription className="font-mono text-xs">
                  REAL PA NBI RECORD (2011–2025)
                </CardDescription>
                <CardTitle className="text-base">
                  Target Bridge: {stage4Capacity.bridge_id}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  An aging Pennsylvania steel-girder span currently rated{" "}
                  <strong className="text-foreground">{bridge2025.condition_state}</strong> (NBI
                  rating {bridge2025.lowest_rating}). The goal is to assess its current load
                  capacity, cohort deterioration rate, and whether topological vibration features can
                  detect early stiffness loss.
                </p>

                <Table>
                  <TableBody>
                    <TableRow>
                      <TableCell className="py-2 text-xs text-muted-foreground">Year Built / Age (2025)</TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-medium">
                        {bridge2025.year_built} ({bridge2025.age_in_2025} yr)
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="py-2 text-xs text-muted-foreground">Max Span (REAL PA NBI)</TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-medium">
                        {fairCap.span_m_REAL_PA_NBI} m
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="py-2 text-xs text-muted-foreground">Fleet Cohort (k=4 K-Means)</TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-medium">
                        Cluster {bridge2025.assigned_kmeans_cluster_k4} (
                        {cluster1 ? `${cluster1.n_bridges.toLocaleString("en-US")} bridges` : "PA NBI"})
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="py-2 text-xs text-muted-foreground">PennDOT NBI Items 066 / 064</TableCell>
                      <TableCell className="py-2 text-right font-mono text-xs font-medium">
                        RF_inv {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_inventory_vs_hs20 ?? "1.751"} / RF_op{" "}
                        {fairCap.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_operating_vs_hs20 ?? "2.945"}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardDescription className="font-mono text-xs">
                  SYNTHETIC EULER–BERNOULLI TESTBED (STAGE 2)
                </CardDescription>
                <CardTitle className="text-base">
                  Inspect Vibration Damage States
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Because local Z24 field files are not bundled, Stage 2 evaluates a 30 m
                  simply-supported girder ({stage2Pipeline.dataset_summary.n_records} records at{" "}
                  {stage2Pipeline.dataset_summary.sample_rates_hz[0]} Hz) across{" "}
                  {stage2Pipeline.dataset_summary.temperature_range_c[0]} °C to{" "}
                  {stage2Pipeline.dataset_summary.temperature_range_c[1]} °C. Select a damage state
                  to inspect its setup:
                </p>

                <div className="flex flex-wrap gap-2">
                  {DAMAGE_STATES.map((state) => (
                    <Button
                      key={state.key}
                      type="button"
                      size="sm"
                      variant={selectedDamageKey === state.key ? "default" : "outline"}
                      onClick={() => setSelectedDamageKey(state.key)}
                    >
                      {state.label}
                    </Button>
                  ))}
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-foreground">{activeDamage.label}</span>
                    <span className="text-muted-foreground">
                      {activeDamageCount} records · Stiffness loss {activeDamage.stiffnessLoss}
                    </span>
                  </div>
                  <p className="text-muted-foreground leading-relaxed">{activeDamage.note}</p>
                  <p className="font-mono text-muted-foreground pt-1">
                    Takens Full-Band: tau={takensFull.delay_lag_tau} ({takensFull.tau_time_ms} ms),
                    d={takensFull.embedding_dimension}, AMI={takensFull.ami_at_tau.toFixed(3)}, FNN=
                    {takensFull.fnn_at_dim.toFixed(3)}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center justify-end gap-3">
            <Button type="button" onClick={handleRunAnalysis} className="gap-2">
              <Play className="h-4 w-4" />
              Run Pipeline Analysis on Bridge {stage4Capacity.bridge_id}
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: RUN THE ANALYSIS */}
      {step === "analysis" && (
        <div className="space-y-6">
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>
                {analysisRun
                  ? `Evaluated saved pipeline artifacts for Bridge ${stage4Capacity.bridge_id} and ${stage2Pipeline.dataset_summary.n_records} vibration records (seed ${stage2Pipeline.seed}).`
                  : "Showing saved pipeline outputs."}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep("problem")}
                className="gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Data
              </Button>
              <Button type="button" size="sm" onClick={() => setStep("findings")} className="gap-1.5">
                See Key Findings
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <Tabs defaultValue="vibration" value={analysisLens} onValueChange={setAnalysisLens} className="space-y-4">
            <TabsList className="flex flex-wrap h-auto gap-1 p-1">
              <TabsTrigger value="vibration">A. Vibration TDA vs. Baselines</TabsTrigger>
              <TabsTrigger value="fleet">B. PA NBI Fleet Cohort</TabsTrigger>
              <TabsTrigger value="markov">C. Capacity &amp; Markov Forecast</TabsTrigger>
            </TabsList>

            {/* Lens A: Vibration TDA */}
            <TabsContent value="vibration" className="space-y-4">
              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Model Comparison (`SYNTHETIC` 5-Fold Grouped CV / Holdout)
                    </CardTitle>
                    <CardDescription>
                      TopoAE RF ({topoCv.f1_macro.toFixed(4)} F1) vs. spectral &amp; neural baselines
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Stage2ModelBarChart data={stage2OverviewChart} />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Per-Class F1 Breakdown &amp; BOCD</CardTitle>
                    <CardDescription>
                      Where TopoAE struggles (Minor 10%) vs. where it responds (Severe 45%)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">Model</TableHead>
                          <TableHead className="text-right text-xs">Healthy</TableHead>
                          <TableHead className="text-right text-xs">Minor 10%</TableHead>
                          <TableHead className="text-right text-xs">Mod 25%</TableHead>
                          <TableHead className="text-right text-xs">Severe 45%</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[topoCv, convCv, hybridCv].map((m) => (
                          <TableRow key={m.model}>
                            <TableCell className="py-2 text-xs font-medium">{m.model}</TableCell>
                            <TableCell className="py-2 text-right font-mono text-xs">
                              {(m.per_class_f1.SYNTHETIC_HEALTHY ?? 0).toFixed(3)}
                            </TableCell>
                            <TableCell className="py-2 text-right font-mono text-xs">
                              {(m.per_class_f1.SYNTHETIC_MINOR_10PCT ?? 0).toFixed(3)}
                            </TableCell>
                            <TableCell className="py-2 text-right font-mono text-xs">
                              {(m.per_class_f1.SYNTHETIC_MODERATE_25PCT ?? 0).toFixed(3)}
                            </TableCell>
                            <TableCell className="py-2 text-right font-mono text-xs">
                              {(m.per_class_f1.SYNTHETIC_SEVERE_45PCT ?? 0).toFixed(3)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>

                    <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                      <strong className="text-foreground">BOCD Online Detection (30 seeds):</strong>{" "}
                      {bocd.detected_count}/{bocd.n_streams} step-shift streams detected (
                      {(bocd.missed_detection_rate * 100).toFixed(1)}% missed;{" "}
                      {bocd.detection_delay_sec.mean.toFixed(2)} s mean delay; 0.0% pre-onset false
                      alarms).
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Lens B: PA NBI Fleet */}
            <TabsContent value="fleet" className="space-y-4">
              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      PA NBI Condition Classification (`REAL PA NBI`)
                    </CardTitle>
                    <CardDescription>
                      {stage3Fleet.panel_summary.total_rows.toLocaleString("en-US")} rows across{" "}
                      {stage3Fleet.panel_summary.unique_bridges.toLocaleString("en-US")} bridges (zero
                      rating-leakage)
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Stage3FleetBarChart data={stage3OverviewChart} />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Cluster {bridge2025.assigned_kmeans_cluster_k4} Cohort Profile
                    </CardTitle>
                    <CardDescription>
                      Peer group used to fit the Markov deterioration chain (excluding target bridge)
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm text-muted-foreground">
                    <Table>
                      <TableBody>
                        <TableRow>
                          <TableCell className="py-2 text-xs">Cluster Bridges</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium text-foreground">
                            {cluster1?.n_bridges.toLocaleString("en-US") ?? "—"}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs">Mean / Median Age</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium text-foreground">
                            {cluster1 ? `${cluster1.mean_age_yr.toFixed(1)} / ${cluster1.median_age_yr.toFixed(1)} yr` : "—"}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs">Mean Max Span</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium text-foreground">
                            {cluster1 ? `${cluster1.mean_max_span_m.toFixed(1)} m` : "—"}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs">HistGB vs. Age-Only Macro F1</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium text-foreground">
                            {histGb.f1_macro.toFixed(4)} vs. {ageOnly.f1_macro.toFixed(4)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Lens C: Capacity & Markov Forecast */}
            <TabsContent value="markov" className="space-y-4">
              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      50-Year Poor-Condition Probability (`EXTRAPOLATED`)
                    </CardTitle>
                    <CardDescription>
                      0% empirical baseline vs. 2% and 5% ASSUMED traffic-growth stress tests
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <MarkovPoorCurveChart data={markovPlotData} />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Interactive Traffic Growth Stress Test
                    </CardTitle>
                    <CardDescription>
                      Select annual traffic growth scenario for Bridge {stage4Capacity.bridge_id}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {[0, 2, 5].map((pct) => (
                        <Button
                          key={pct}
                          type="button"
                          size="sm"
                          variant={growthPct === pct ? "default" : "outline"}
                          onClick={() => setGrowthPct(pct)}
                        >
                          {pct === 0 ? "0% (Empirical)" : `${pct}% Growth (ASSUMED)`}
                        </Button>
                      ))}
                    </div>

                    <Table>
                      <TableBody>
                        <TableRow>
                          <TableCell className="py-2 text-xs text-muted-foreground">P(Poor) at 10 yr / 20 yr</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium">
                            {activeScenario.p_poor_10yr.toFixed(4)} / {activeScenario.p_poor_20yr.toFixed(4)}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs text-muted-foreground">P(Poor) at 50 yr</TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium">
                            {activeScenario.p_poor_50yr.toFixed(4)}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs text-muted-foreground">
                            Calibrated RF_inv (Yr 0 → Yr 50)
                          </TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium">
                            {activeScenario.calibrated_eff_rf_inv_yr0.toFixed(3)} →{" "}
                            {activeScenario.calibrated_eff_rf_inv_yr50.toFixed(3)}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell className="py-2 text-xs text-muted-foreground">
                            2011 → 2025 Backtest
                          </TableCell>
                          <TableCell className="py-2 text-right font-mono text-xs font-medium">
                            Predicted {markov.case_study_backtest_2011_to_2025.predicted_most_likely_state} (
                            {(
                              (markov.case_study_backtest_2011_to_2025.predicted_2025_probs_Good_Fair_Poor[1] ??
                                0) * 100
                            ).toFixed(1)}
                            %) · Actual {markov.case_study_backtest_2011_to_2025.actual_2025_state}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      )}

      {/* STEP 3: KEY FINDINGS */}
      {step === "findings" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-amber-500/40 bg-amber-500/5">
              <CardHeader>
                <CardDescription className="font-mono text-xs">
                  PRIMARY FINDING — VIBRATION TDA VS. BASELINES (`SYNTHETIC`)
                </CardDescription>
                <CardTitle className="text-lg">
                  TopoAE Currently Trails Spectral &amp; Neural Baselines
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  On the 30 m linear Euler–Bernoulli beam,{" "}
                  <strong className="text-foreground">
                    TopoAE RF (Macro F1 {topoCv.f1_macro.toFixed(4)})
                  </strong>{" "}
                  trails{" "}
                  <strong className="text-foreground">
                    Conventional Bridge RF ({convCv.f1_macro.toFixed(4)})
                  </strong>
                  ,{" "}
                  <strong className="text-foreground">
                    1D-CNN ({(cnnHoldout.f1_macro ?? 0).toFixed(4)})
                  </strong>
                  , and{" "}
                  <strong className="text-foreground">
                    LSTM ({(lstmHoldout.f1_macro ?? 0).toFixed(4)})
                  </strong>
                  .
                </p>
                <p>
                  <strong className="text-foreground">Why:</strong> Linear stiffness reductions shift
                  modal frequencies directly in Welch PSD peaks, while subtle 10% damage overlaps
                  thermal variations in time-domain Takens point clouds. Combining TDA with spectral
                  features in{" "}
                  <strong className="text-foreground">
                    Hybrid RF ({hybridCv.f1_macro.toFixed(4)} F1)
                  </strong>{" "}
                  recovers most of the gap.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardDescription className="font-mono text-xs">
                  BRIDGE {stage4Capacity.bridge_id} OUTLOOK (`REAL PA NBI + ASSUMED`)
                </CardDescription>
                <CardTitle className="text-lg">
                  Fair Condition Confirmed; Long-Horizon Risk Scales With Traffic
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  The Cluster {bridge2025.assigned_kmeans_cluster_k4} 4-state Markov model backtests{" "}
                  <strong className="text-foreground">
                    {markov.case_study_backtest_2011_to_2025.predicted_most_likely_state}
                  </strong>{" "}
                  in 2025 (matching actual{" "}
                  <strong className="text-foreground">
                    {markov.case_study_backtest_2011_to_2025.actual_2025_state}
                  </strong>
                  ), with expected time to Poor{" "}
                  <strong className="text-foreground">
                    {markov.expected_time_to_poor_condition_display}
                  </strong>{" "}
                  under 0% growth.
                </p>
                <p>
                  Under an assumed 5% annual traffic-growth stress test, 50-year{" "}
                  <span className="font-mono text-foreground">P(Poor)</span> rises from{" "}
                  <strong className="text-foreground">0.3761</strong> to{" "}
                  <strong className="text-foreground">0.8045</strong> (extrapolated beyond the
                  14-year observed panel).
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStep("problem")}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart Walkthrough
            </Button>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/results"
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                Open Full Metrics &amp; 9 Figures
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/methodology"
                className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Open Methodology
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
