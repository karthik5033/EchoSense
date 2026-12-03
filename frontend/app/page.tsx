import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Stage2ModelBarChart, Stage3FleetBarChart } from "@/components/results/ResultsCharts";
import { loadAllResearchData } from "@/lib/researchData";

export default function HomePage() {
  const { stage2Pipeline, stage2Diagnostic, stage3Fleet, stage4Capacity } = loadAllResearchData();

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
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero / Identity */}
        <section className="space-y-6 border-b border-border pb-10">
          <div className="space-y-3">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Staged Structural Health &amp; Deterioration Research Framework
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              TopoAE: Bridge Vibration TDA, NBI Fleet Modeling, and Structural Forecasting
            </h1>
            <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">
              TopoAE evaluates whether Takens phase-space persistent homology captures structural
              bridge damage across thermal variations, alongside an empirical Pennsylvania National
              Bridge Inventory (FHWA NBI, 2011–2025) condition model and a simplified single-span
              capacity and Markov deterioration case study.
            </p>
          </div>

          {/* Transparent Caveat Banner */}
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm leading-relaxed">
            <p className="font-semibold text-foreground">Data Provenance &amp; Key Research Caveats</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong>Stage 2 uses synthetic beam waveforms:</strong> Local Z24 benchmark files
                are not bundled, so vibration benchmarks evaluate the{" "}
                <span className="font-mono text-foreground">
                  {stage2Pipeline.dataset_summary.dataset_name}
                </span>{" "}
                ({stage2Pipeline.dataset_summary.n_records} records). On this linear beam, TopoAE RF
                (Macro F1 <span className="font-mono text-foreground">{topoCv.f1_macro}</span>)
                underperforms spectral/modal RF (<span className="font-mono text-foreground">{convCv.f1_macro}</span>)
                and 1D-CNN (<span className="font-mono text-foreground">{cnnHoldout.f1_macro}</span>).
              </li>
              <li>
                <strong>Stages 3–4 use real Pennsylvania NBI data (2011–2025):</strong> Capacity
                estimates rely on ASSUMED section parameters in{" "}
                <span className="font-mono text-foreground">config/bridge_config.yaml</span> (not a
                structural audit), and multi-decade Markov horizons extrapolate past the 14-year panel.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/results"
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Explore Results &amp; Figures
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/methodology"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Read Methodology
            </Link>
            <Link
              href="/datasets"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Datasets &amp; Limitations
            </Link>
          </div>
        </section>

        {/* Four-Stage Pipeline Overview */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Four-Stage Research Architecture
            </h2>
            <p className="text-sm text-muted-foreground">
              End-to-end deterministic Python CLI pipeline driven by <span className="font-mono">config/bridge_config.yaml</span> (seed 42).
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 1</CardDescription>
                <CardTitle className="text-base">Pluggable Data Layer</CardTitle>
              </CardHeader>
              <CardContent className="text-xs leading-relaxed text-muted-foreground">
                Supports local Z24 field files (`z24_loader.py`) and falls back to an orthogonal
                Euler–Bernoulli beam simulator (`200 Hz`, 4 modes `2.54–40.66 Hz`, Damage–Temp r = 0.0).
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 2</CardDescription>
                <CardTitle className="text-base">Vibration TDA &amp; BOCD</CardTitle>
              </CardHeader>
              <CardContent className="text-xs leading-relaxed text-muted-foreground">
                Multi-band Takens embedding (AMI/FNN), Ripser `H0/H1` vectorization, grouped-by-record
                validation vs CNN/LSTM/PSD baselines, and 30-seed BOCD collapse-mass testing.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 3</CardDescription>
                <CardTitle className="text-base">PA NBI Fleet Model</CardTitle>
              </CardHeader>
              <CardContent className="text-xs leading-relaxed text-muted-foreground">
                Harmonizes {stage3Fleet.panel_summary.total_rows.toLocaleString()} real PA NBI rows
                (`2011–2025`, {stage3Fleet.panel_summary.unique_bridges.toLocaleString()} bridges),
                excludes rating-leakage columns, separates interventions, and clusters into k=4 cohorts.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 4</CardDescription>
                <CardTitle className="text-base">Capacity &amp; Markov</CardTitle>
              </CardHeader>
              <CardContent className="text-xs leading-relaxed text-muted-foreground">
                Case study `{stage4Capacity.bridge_id}`: 486-combo HS20-44 sensitivity range,
                PennDOT Item 064/066 calibrated check, and Cluster 1 4-state Markov forecast.
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Side-by-Side Quantitative Snapshots */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Summary of Reported Results
            </h2>
            <p className="text-sm text-muted-foreground">
              Rendered directly from saved JSON artifacts in <span className="font-mono">results/</span>.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Stage 2: Synthetic Vibration Classification (`SYNTHETIC`)
                </CardTitle>
                <CardDescription>
                  Conventional spectral/modal features &amp; deep sequence models outperform TopoAE RF
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Stage2ModelBarChart data={stage2OverviewChart} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Stage 3: Real PA NBI Condition Classification (`REAL PA NBI`)
                </CardTitle>
                <CardDescription>
                  Grouped-by-bridge evaluation with zero target leakage vs Age-Only baseline
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Stage3FleetBarChart data={stage3OverviewChart} />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 2 BOCD (`SYNTHETIC`)</CardDescription>
                <CardTitle className="font-mono text-2xl">
                  {stage2Diagnostic.bocd_30seed_benchmark.detected_count} /{" "}
                  {stage2Diagnostic.bocd_30seed_benchmark.n_streams} Detected
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                30-seed step-shift transition streams (`83.33%` missed;{" "}
                {stage2Diagnostic.bocd_30seed_benchmark.detection_delay_sec.mean.toFixed(2)} s mean
                delay when detected; 0.0% pre-onset false alarms).
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 4 Case Study Rating (`REAL + ASSUMED`)</CardDescription>
                <CardTitle className="font-mono text-2xl">
                  RF_inv {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.min}–
                  {fairCap.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.max}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Uncalibrated W36 median `0.681` underestimates PennDOT NBI Item 066 (`1.751`);
                CALIBRATED_SECTION_SCENARIO solves `Z_x = {fairCap.CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3} m³`.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="font-mono text-xs">Stage 4 Markov Horizon (`EXTRAPOLATED`)</CardDescription>
                <CardTitle className="font-mono text-2xl">&gt;50 yr (82.6 yr raw)</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Cluster 1 expected time to Poor (`0%` baseline, 90% CI{" "}
                {markov.bootstrap_expected_time_to_poor_ci90_yr[0]}–
                {markov.bootstrap_expected_time_to_poor_ci90_yr[1]} yr). 4-state Markov ties naive
                persistence (`0.8217` acc).
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Limitations & Quick CLI */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Documented Limitations</CardTitle>
              <CardDescription>Preserved boundary conditions on scope and validity</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>1. <strong>Synthetic Stage 2 Data:</strong> Z24 field recordings are not present locally; Stage 2 uses simulated beam vibration.</p>
              <p>2. <strong>US-Only Fleet Scope:</strong> Stage 3–4 models reflect Pennsylvania FHWA NBI (`2011–2025`) only.</p>
              <p>3. <strong>Not a Structural Audit:</strong> Single-span HS20-44 estimates use assumed section properties absent from NBI.</p>
              <p>4. <strong>Extrapolated Horizons:</strong> Markov horizons &gt;14 yr exceed the observed panel span and tie persistence accuracy.</p>
              <p>5. <strong>Assumed Traffic Multiplier:</strong> `min(3.0, (1+g)^t)` is a sensitivity stress test, not fitted from ADT history.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Reproducible CLI Entry Points</CardTitle>
              <CardDescription>Run any stage directly from the repository root</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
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
    </ResearchShell>
  );
}
