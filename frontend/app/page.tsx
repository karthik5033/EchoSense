import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { TopoAEShell } from "@/components/layout/TopoAEShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Stage2ModelBarChart, Stage3FleetBarChart } from "@/components/results/ResultsCharts";
import { loadAllResearchData } from "@/lib/researchData";
import { loadResearchValues } from "@/lib/researchValues";

export default function HomePage() {
  const { stage2Pipeline, stage2Diagnostic, stage3Fleet, stage4Capacity } = loadAllResearchData();
  const { design, results } = loadResearchValues();

  const topoCv = stage2Diagnostic.per_class_cv_comparison.TopoAE_RandomForest;
  const convCv = stage2Diagnostic.per_class_cv_comparison.Conventional_Bridge_Features_RF;
  const hybridCv = stage2Diagnostic.per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF;
  const cnnHoldout = stage2Pipeline.grouped_holdout_comparison["1D_Residual_CNN"];
  const lstmHoldout = stage2Pipeline.grouped_holdout_comparison["LSTM_Sequence_Baseline"];

  const stage2OverviewChart = [
    { name: "1D CNN", accuracy: cnnHoldout.accuracy ?? 0, f1_macro: cnnHoldout.f1_macro ?? 0 },
    { name: "LSTM", accuracy: lstmHoldout.accuracy ?? 0, f1_macro: lstmHoldout.f1_macro ?? 0 },
    { name: "Conv RF", accuracy: convCv.accuracy, f1_macro: convCv.f1_macro },
    { name: "Hybrid RF", accuracy: hybridCv.accuracy, f1_macro: hybridCv.f1_macro },
    { name: "TopoAE RF", accuracy: topoCv.accuracy, f1_macro: topoCv.f1_macro },
  ];

  const histGb = stage3Fleet.classification_models.Boosting_HistGB;
  const rfFleet = stage3Fleet.classification_models.Random_Forest;
  const lrFleet = stage3Fleet.classification_models.Logistic_Regression;
  const ageOnly = stage3Fleet.classification_models.Age_Only_Baseline;

  const stage3OverviewChart = [
    { name: "HistGB", accuracy: histGb.accuracy, f1_macro: histGb.f1_macro },
    { name: "Random Forest", accuracy: rfFleet.accuracy, f1_macro: rfFleet.f1_macro },
    { name: "Logistic Reg", accuracy: lrFleet.accuracy, f1_macro: lrFleet.f1_macro },
    { name: "Age-Only Baseline", accuracy: ageOnly.accuracy, f1_macro: ageOnly.f1_macro },
  ];

  const fairCap = stage4Capacity.capacity_analysis.current_fair_factor_0p85_ASSUMED;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;

  return (
    <TopoAEShell>
      <div className="mx-auto max-w-5xl space-y-10 py-2">
        {/* Hero / Identity */}
        <section className="space-y-5 border-b border-slate-200 pb-8">
          <div className="space-y-3">
            <p className="font-mono text-xs uppercase tracking-wider text-slate-600">
              Staged Structural Health &amp; Deterioration Research Framework
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              TopoAE: Bridge Vibration TDA, NBI Fleet Modeling, and Condition and Deterioration
              Analysis
            </h1>
            <p className="max-w-3xl text-sm leading-relaxed text-slate-700 sm:text-base">
              TopoAE evaluates whether Takens phase-space persistent homology captures structural
              bridge damage across thermal variations, alongside an empirical Pennsylvania National
              Bridge Inventory (FHWA NBI, {results.stage3.yearsStart}–{results.stage3.yearsEnd})
              condition classifier and a simplified single-span capacity and Markov deterioration
              extrapolation case study.
            </p>
          </div>

          {/* Transparent Caveat Banner */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 print:bg-white">
            <p className="font-semibold text-slate-900">Data Provenance &amp; Key Research Caveats</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-700">
              <li>
                <strong>Stage 2 uses synthetic beam waveforms:</strong> Local Z24 benchmark files
                are not bundled, so vibration benchmarks evaluate the{" "}
                <span className="font-mono text-slate-900">
                  {stage2Pipeline.dataset_summary.dataset_name}
                </span>{" "}
                ({stage2Pipeline.dataset_summary.n_records} records). On this linear beam, TopoAE RF
                (Macro F1 <span className="font-mono text-slate-900">{topoCv.f1_macro.toFixed(4)}</span>)
                underperforms spectral/modal RF (
                <span className="font-mono text-slate-900">{convCv.f1_macro.toFixed(4)}</span>) and
                1D-CNN (
                <span className="font-mono text-slate-900">
                  {(cnnHoldout.f1_macro ?? 0).toFixed(4)}
                </span>
                ).{" "}
                <span className="font-mono text-[11px] text-slate-500">
                  [SYNTHETIC_stage2_signal_pipeline.json, SYNTHETIC_stage2_diagnostic.json]
                </span>
              </li>
              <li>
                <strong>Stages 3–4 use real Pennsylvania NBI data (2011–2025):</strong> Capacity
                estimates rely on ASSUMED section parameters in{" "}
                <span className="font-mono text-slate-900">config/bridge_config.yaml</span> (not a
                structural audit), and multi-decade Markov horizons extrapolate past the{" "}
                {results.stage4.observedSpanYr}-year panel.{" "}
                <span className="font-mono text-[11px] text-slate-500">
                  [REAL_PA_NBI_stage4_capacity_life.json -&gt; markov_deterioration_REAL_PA_NBI]
                </span>
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/upload/bridges"
              className="inline-flex items-center gap-2 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-600"
            >
              Try Bridge Table Upload
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/case-study"
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100"
            >
              View Case-Study Bridge
            </Link>
            <Link
              href="/results"
              className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100"
            >
              Explore Results &amp; Figures
            </Link>
          </div>
        </section>

        {/* Four-Stage Pipeline Overview */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Four-Stage Research Architecture
            </h2>
            <p className="text-sm text-slate-600">
              End-to-end deterministic Python CLI pipeline driven by{" "}
              <span className="font-mono">config/bridge_config.yaml</span> (seed{" "}
              <span className="font-mono">{design.seed}</span>).{" "}
              <span className="font-mono text-[11px] text-slate-500">[config: project.seed]</span>
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">Stage 1</CardDescription>
                <CardTitle className="text-base text-slate-900">Pluggable Data Layer</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs leading-relaxed text-slate-700">
                <p>
                  Supports local Z24 field files (<span className="font-mono">z24_loader.py</span>)
                  and falls back to an orthogonal Euler–Bernoulli beam simulator (
                  <span className="font-mono">{design.beam.sampleRateHz} Hz</span>,{" "}
                  {design.beam.nModes} modes, span{" "}
                  <span className="font-mono">{design.beam.spanM} m</span>).
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: config/bridge_config.yaml -&gt; data.synthetic_beam.beam
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">Stage 2</CardDescription>
                <CardTitle className="text-base text-slate-900">Vibration TDA &amp; BOCD</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs leading-relaxed text-slate-700">
                <p>
                  Multi-band Takens embedding (AMI/FNN), Ripser H0/H1 vectorization (
                  {results.stage2.topoFeatureDim}-dim), grouped-by-record validation vs CNN/LSTM/PSD
                  baselines, and {results.stage2.bocdNStreams}-stream BOCD testing.
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: SYNTHETIC_stage2_diagnostic.json -&gt; bocd_30seed_benchmark
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">Stage 3</CardDescription>
                <CardTitle className="text-base text-slate-900">PA NBI Fleet Model</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs leading-relaxed text-slate-700">
                <p>
                  Harmonizes{" "}
                  <span className="font-mono">
                    {stage3Fleet.panel_summary.total_rows.toLocaleString("en-US")}
                  </span>{" "}
                  real PA NBI rows ({results.stage3.yearsStart}–{results.stage3.yearsEnd},{" "}
                  <span className="font-mono">
                    {stage3Fleet.panel_summary.unique_bridges.toLocaleString("en-US")}
                  </span>{" "}
                  bridges), excludes rating-leakage columns, separates interventions, and clusters
                  into k=<span className="font-mono">{design.fleet.nClusters}</span> cohorts.
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: REAL_PA_NBI_stage3_fleet.json -&gt; panel_summary, kmeans_clustering
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">Stage 4</CardDescription>
                <CardTitle className="text-base text-slate-900">Capacity &amp; Markov</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs leading-relaxed text-slate-700">
                <p>
                  Case study <span className="font-mono">{stage4Capacity.bridge_id}</span>:{" "}
                  {results.stage4.nCombinations}-combo HS20-44 sensitivity range, PennDOT Item
                  064/066 calibrated check, and Cluster {results.stage4.clusterId}{" "}
                  {results.stage4.markovStates}-state Markov extrapolation.
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: REAL_PA_NBI_stage4_capacity_life.json -&gt; capacity_analysis,
                  markov_deterioration_REAL_PA_NBI
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Side-by-Side Quantitative Snapshots */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              Summary of Reported Results
            </h2>
            <p className="text-sm text-slate-600">
              Rendered directly from saved JSON artifacts in <span className="font-mono">results/</span>.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Stage 2: Synthetic Vibration Classification (SYNTHETIC)
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Conventional spectral/modal features &amp; deep sequence models outperform TopoAE RF
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Stage2ModelBarChart data={stage2OverviewChart} />
                <p className="font-mono text-[10px] text-slate-500">
                  Source: SYNTHETIC_stage2_signal_pipeline.json &amp; SYNTHETIC_stage2_diagnostic.json
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Stage 3: Real PA NBI Condition Classification (REAL PA NBI)
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Grouped-by-bridge evaluation with zero target leakage vs Age-Only baseline
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Stage3FleetBarChart data={stage3OverviewChart} />
                <p className="font-mono text-[10px] text-slate-500">
                  Source: REAL_PA_NBI_stage3_fleet.json -&gt; classification_models
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">
                  Stage 2 BOCD (SYNTHETIC)
                </CardDescription>
                <CardTitle className="font-mono text-2xl text-slate-900">
                  {stage2Diagnostic.bocd_30seed_benchmark.detected_count} /{" "}
                  {stage2Diagnostic.bocd_30seed_benchmark.n_streams} Detected
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-slate-700">
                <p>
                  {results.stage2.bocdNStreams}-seed step-shift transition streams (
                  <span className="font-mono">{results.stage2.bocdMissedRatePct}%</span> missed;{" "}
                  <span className="font-mono">
                    {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.mean.toFixed(2)} s
                  </span>{" "}
                  mean delay when detected;{" "}
                  <span className="font-mono">{results.stage2.bocdPreOnsetFaPct}%</span> pre-onset
                  false alarms).
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: SYNTHETIC_stage2_diagnostic.json -&gt; bocd_30seed_benchmark
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">
                  Stage 4 Case Study Rating (REAL + ASSUMED)
                </CardDescription>
                <CardTitle className="font-mono text-2xl text-slate-900">
                  RF_inv {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.min}–
                  {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.max}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-slate-700">
                <p>
                  Uncalibrated W36 median{" "}
                  <span className="font-mono">{results.stage4.uncalFairRfInvMed}</span>{" "}
                  underestimates PennDOT NBI Item 066 (
                  <span className="font-mono">{results.stage4.nbiImpliedRfInv}</span>);
                  CALIBRATED_SECTION_SCENARIO solves{" "}
                  <span className="font-mono">
                    Z_x = {fairCap.CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3} m³
                  </span>
                  .
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: REAL_PA_NBI_stage4_capacity_life.json -&gt;
                  capacity_analysis.current_fair_factor_0p85_ASSUMED
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs text-slate-500">
                  Stage 4 Markov Horizon (EXTRAPOLATED)
                </CardDescription>
                <CardTitle className="font-mono text-2xl text-slate-900">
                  &gt;{results.stage4.horizonCapYr} yr ({results.stage4.markovRawYr} yr raw)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-slate-700">
                <p>
                  Cluster {results.stage4.clusterId} expected time to Poor (
                  {design.deterioration.trafficGrowthPcts[0]}% baseline,{" "}
                  {results.stage4.markovCiPct}% CI {markov.bootstrap_expected_time_to_poor_ci90_yr[0]}–
                  {markov.bootstrap_expected_time_to_poor_ci90_yr[1]} yr).{" "}
                  {results.stage4.markovStates}-state Markov ties naive persistence (
                  <span className="font-mono">{results.stage4.backtestAcc}</span> acc).
                </p>
                <p className="font-mono text-[10px] text-slate-500">
                  Source: REAL_PA_NBI_stage4_capacity_life.json -&gt; markov_deterioration_REAL_PA_NBI
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Limitations & Quick CLI */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">Documented Limitations</CardTitle>
              <CardDescription className="text-slate-600">
                Preserved boundary conditions on scope and validity
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-700">
              <p>
                1. <strong>Synthetic Stage 2 Data:</strong> Z24 field recordings are not present
                locally; Stage 2 uses simulated beam vibration.
              </p>
              <p>
                2. <strong>US-Only Fleet Scope:</strong> Stage 3–4 models reflect Pennsylvania FHWA
                NBI (2011–2025) only.
              </p>
              <p>
                3. <strong>Not a Structural Audit:</strong> Single-span HS20-44 estimates use assumed
                section properties absent from NBI.
              </p>
              <p>
                4. <strong>Extrapolated Horizons:</strong> Markov horizons &gt;
                {results.stage4.observedSpanYr} yr exceed the observed panel span and tie persistence
                accuracy.{" "}
                <span className="font-mono text-[10px] text-slate-500">
                  [extrapolation_warning]
                </span>
              </p>
              <p>
                5. <strong>Assumed Traffic Multiplier:</strong>{" "}
                <span className="font-mono">
                  min({design.deterioration.trafficHazardMaxMultiplier.toFixed(1)}, (1+g)^t)
                </span>{" "}
                is a sensitivity stress test, not fitted from ADT history.{" "}
                <span className="font-mono text-[10px] text-slate-500">
                  [data_provenance.traffic_growth_transition_scaling]
                </span>
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">Reproducible CLI Entry Points</CardTitle>
              <CardDescription className="text-slate-600">
                Run any stage directly from the repository root
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-4 font-mono text-xs leading-relaxed text-slate-900">
                {`uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt

.venv/bin/python backend/app/scripts/inspect_stage1_data.py --source auto
.venv/bin/python backend/app/scripts/run_stage2_pipeline.py --source auto
.venv/bin/python backend/app/scripts/run_stage2_diagnostic.py
.venv/bin/python backend/app/scripts/run_stage3_fleet.py
.venv/bin/python backend/app/scripts/run_stage4_capacity_life.py
.venv/bin/python backend/app/scripts/run_full_evaluation.py`}
              </pre>
            </CardContent>
          </Card>
        </section>
      </div>
    </TopoAEShell>
  );
}
