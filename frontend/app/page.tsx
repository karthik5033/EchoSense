import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { BridgeCaseStudyDemo } from "@/components/demo/BridgeCaseStudyDemo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
        {/* Focused Hero */}
        <section className="space-y-5 border-b border-border pb-8">
          <div className="space-y-3">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Bridge Structural Health &amp; Deterioration Case Study
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              TopoAE: Can Topological Features Detect Bridge Damage?
            </h1>
            <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">
              Walk through one bridge case study (Pennsylvania NBI{" "}
              <span className="font-mono text-foreground">{stage4Capacity.bridge_id}</span> plus a
              30 m girder vibration testbed) from raw problem data, through TDA and baseline
              analysis, to the honest headline finding: TopoAE currently trails spectral and neural
              baselines.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <a
              href="#case-study-demo"
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Walk Through Case Study
              <ArrowRight className="h-4 w-4" />
            </a>
            <Link
              href="/results"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Full Metrics &amp; Figures
            </Link>
            <Link
              href="/methodology"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
            >
              Methodology
            </Link>
          </div>
        </section>

        {/* Centerpiece Guided Case Study */}
        <BridgeCaseStudyDemo
          stage2Pipeline={stage2Pipeline}
          stage2Diagnostic={stage2Diagnostic}
          stage3Fleet={stage3Fleet}
          stage4Capacity={stage4Capacity}
          stage2OverviewChart={stage2OverviewChart}
          stage3OverviewChart={stage3OverviewChart}
          markovPlotData={markovPlotData}
        />

        {/* On-Demand Reference Details (Collapsed by Default) */}
        <section className="space-y-4 border-t border-border pt-8">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Technical Reference &amp; Caveats
            </h2>
            <p className="text-sm text-muted-foreground">
              Expand any section below when you want the underlying methodology, scope limits, or
              CLI commands.
            </p>
          </div>

          <div className="space-y-3">
            <details className="rounded-lg border border-border bg-card p-4">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">
                Pipeline Architecture (Stages 1–4)
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription className="font-mono text-xs">Stage 1</CardDescription>
                    <CardTitle className="text-sm">Pluggable Data Layer</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-muted-foreground">
                    Supports local Z24 field files (`z24_loader.py`) and falls back to an orthogonal
                    Euler–Bernoulli beam simulator (`200 Hz`, 4 modes `2.54–40.66 Hz`, Damage–Temp r = 0.0).
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription className="font-mono text-xs">Stage 2</CardDescription>
                    <CardTitle className="text-sm">Vibration TDA &amp; BOCD</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-muted-foreground">
                    Multi-band Takens embedding (AMI/FNN), Ripser `H0/H1` vectorization, grouped-by-record
                    validation vs CNN/LSTM/PSD baselines, and 30-seed BOCD collapse-mass testing.
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription className="font-mono text-xs">Stage 3</CardDescription>
                    <CardTitle className="text-sm">PA NBI Fleet Model</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-muted-foreground">
                    Harmonizes {stage3Fleet.panel_summary.total_rows.toLocaleString()} real PA NBI rows
                    (`2011–2025`, {stage3Fleet.panel_summary.unique_bridges.toLocaleString()} bridges),
                    excludes rating-leakage columns, and clusters into k=4 cohorts.
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription className="font-mono text-xs">Stage 4</CardDescription>
                    <CardTitle className="text-sm">Capacity &amp; Markov</CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs leading-relaxed text-muted-foreground">
                    Case study `{stage4Capacity.bridge_id}`: 486-combo HS20-44 sensitivity range,
                    PennDOT Item 064/066 calibrated check, and Cluster 1 4-state Markov forecast.
                  </CardContent>
                </Card>
              </div>
            </details>

            <details className="rounded-lg border border-border bg-card p-4">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">
                Data Provenance &amp; Documented Limitations (5 Boundary Conditions)
              </summary>
              <div className="mt-3 space-y-2 text-sm text-muted-foreground">
                <p>1. <strong>Synthetic Stage 2 Data:</strong> Z24 field recordings are not present locally; Stage 2 uses simulated beam vibration.</p>
                <p>2. <strong>US-Only Fleet Scope:</strong> Stage 3–4 models reflect Pennsylvania FHWA NBI (`2011–2025`) only.</p>
                <p>3. <strong>Not a Structural Audit:</strong> Single-span HS20-44 estimates use assumed section properties absent from NBI.</p>
                <p>4. <strong>Extrapolated Horizons:</strong> Markov horizons &gt;14 yr exceed the observed panel span and tie persistence accuracy (`0.8217`).</p>
                <p>5. <strong>Assumed Traffic Multiplier:</strong> `min(3.0, (1+g)^t)` is a sensitivity stress test, not fitted from ADT history.</p>
              </div>
            </details>

            <details className="rounded-lg border border-border bg-card p-4">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">
                Reproducible CLI Entry Points
              </summary>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
                {`uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt

.venv/bin/python backend/app/scripts/inspect_stage1_data.py --source auto
.venv/bin/python backend/app/scripts/run_stage2_pipeline.py --source auto
.venv/bin/python backend/app/scripts/run_stage2_diagnostic.py
.venv/bin/python backend/app/scripts/run_stage3_fleet.py
.venv/bin/python backend/app/scripts/run_stage4_capacity_life.py
.venv/bin/python backend/app/scripts/run_full_evaluation.py`}
              </pre>
            </details>
          </div>
        </section>
      </div>
    </ResearchShell>
  );
}
