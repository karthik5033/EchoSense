import type { Metadata } from "next";
import { TopoAEShell } from "@/components/layout/TopoAEShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { loadAllResearchData } from "@/lib/researchData";
import { loadResearchValues } from "@/lib/researchValues";

export const metadata: Metadata = {
  title: "Datasets, Assumptions & Bridge Case Study",
  description:
    "Synthetic Euler–Bernoulli beam vs Z24 specification, Pennsylvania NBI fleet provenance, and case-study bridge assumptions.",
};

function SrcKey({ k }: { k: string }) {
  return <span className="ml-1.5 font-mono text-[10px] text-slate-500">[{k}]</span>;
}

export default function DatasetsPage() {
  const { stage2Pipeline, stage3Fleet, stage4Capacity } = loadAllResearchData();
  const { design, results } = loadResearchValues();
  const ds = stage2Pipeline.dataset_summary;
  const panel = stage3Fleet.panel_summary;
  const bridge = stage4Capacity.bridge_2025_state_REAL_PA_NBI;

  return (
    <TopoAEShell>
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="space-y-2 border-b border-slate-200 pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-500">
            Data Provenance &amp; Explicit Assumptions
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Datasets, Case Study Bridge &amp; Limitations
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            Strict separation between observed field records (<span className="font-mono">REAL_PA_NBI_DATA</span>),
            simulated physics (<span className="font-mono">SYNTHETIC_EULER_BERNOULLI_BEAM</span>), and
            engineering assumptions configured in <span className="font-mono">config/bridge_config.yaml</span>.
          </p>
        </div>

        {/* Vibration Datasets */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">
                Active Stage 1–2 Data: {ds.dataset_name}
              </CardTitle>
              <CardDescription className="text-slate-600">
                Fallback used because local Z24 files are absent in storage/datasets/z24/
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-slate-700">
              <p>{ds.synthetic_notice}</p>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Damage Class</TableHead>
                    <TableHead className="text-right text-slate-700">Stiffness Loss</TableHead>
                    <TableHead className="text-right text-slate-700">Records</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {design.beam.damageStages.map((stage) => {
                    const countKey =
                      stage.stiffnessLossPct === 0
                        ? "SYNTHETIC_HEALTHY"
                        : `SYNTHETIC_${stage.name.toUpperCase()}_${stage.stiffnessLossPct}PCT`;
                    const recCount = ds.class_record_counts[countKey];
                    return (
                      <TableRow key={stage.name} className="border-slate-200">
                        <TableCell className="py-2 font-mono text-xs text-slate-900">
                          {countKey}
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-xs">
                          {stage.stiffnessLossPct}%{stage.stiffnessLossPct > 0 ? " localized" : ""}
                          <SrcKey k="bridge_config.yaml:damage_stages" />
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-xs">
                          {recCount}
                          <SrcKey k={`dataset_summary.class_record_counts.${countKey}`} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <p className="text-xs text-slate-600">
                Sample rate: <span className="font-mono text-slate-900">{ds.sample_rates_hz[0]} Hz</span>
                <SrcKey k="dataset_summary.sample_rates_hz" /> | Total records:{" "}
                <span className="font-mono text-slate-900">{ds.n_records}</span>
                <SrcKey k="dataset_summary.n_records" /> | Temperature range:{" "}
                <span className="font-mono text-slate-900">
                  [{ds.temperature_range_c[0]}, {ds.temperature_range_c[1]}] °C
                </span>
                <SrcKey k="dataset_summary.temperature_range_c" />
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">
                Real Stage 3–4 Data: FHWA Pennsylvania NBI (2011–2025)
              </CardTitle>
              <CardDescription className="text-slate-600">
                Delimited annual files in storage/datasets/nbi/ (PA_2010.txt–PA_2025.txt)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-slate-700">
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Consistent Panel Years</span>
                <span className="font-mono text-slate-900">
                  {results.stage3.yearsStart}–{results.stage3.yearsEnd} ({results.stage3.nYears} years)
                  <SrcKey k="panel_summary.years_used" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>ID Scheme Break Detected</span>
                <span className="font-mono text-slate-900">
                  {results.stage3.schemeBreakLabel} ({results.stage3.schemeBreakMatchPct}% match; dropped prior)
                  <SrcKey k="id_continuity.scheme_breaks[0]" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Bridge-Year Rows / Unique Bridges</span>
                <span className="font-mono text-slate-900">
                  {panel.total_rows.toLocaleString("en-US")} / {panel.unique_bridges.toLocaleString("en-US")}
                  <SrcKey k="panel_summary.total_rows / unique_bridges" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Class Share (Good / Fair / Poor)</span>
                <span className="font-mono text-slate-900">
                  {panel.class_distribution.Good.toLocaleString("en-US")} /{" "}
                  {panel.class_distribution.Fair.toLocaleString("en-US")} /{" "}
                  {panel.class_distribution.Poor.toLocaleString("en-US")}
                  <SrcKey k="panel_summary.class_distribution" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>FHWA Label Cross-Check</span>
                <span className="font-mono text-slate-900">
                  {results.stage3.crosscheckPct.toFixed(4)}% (
                  {results.stage3.crosscheckRows.toLocaleString("en-US")} rows)
                  <SrcKey k="label_crosscheck_2019_2025" />
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Bridge Case Study + Assumptions */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">
                Case-Study Bridge {results.stage4.bridgeId} (REAL_PA_NBI)
              </CardTitle>
              <CardDescription className="text-slate-600">
                Observed FHWA NBI attributes &amp; cluster membership
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-700">
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Year Built / Age</span>
                <span className="font-mono text-slate-900">
                  {bridge.year_built} ({bridge.age_in_2025} yr)
                  <SrcKey k="bridge_2025_state_REAL_PA_NBI.year_built / age_in_2025" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Condition / Lowest Rating</span>
                <span className="font-mono text-slate-900">
                  {bridge.condition_state} (Item lowest = {bridge.lowest_rating})
                  <SrcKey k="bridge_2025_state_REAL_PA_NBI.condition_state / lowest_rating" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Assigned Fleet Cluster (k = {results.stage3.kmeansK})</span>
                <span className="font-mono text-slate-900">
                  Cluster {bridge.assigned_kmeans_cluster_k4}
                  <SrcKey k="bridge_2025_state_REAL_PA_NBI.assigned_kmeans_cluster_k4" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>Max Span / Structure Length / Width</span>
                <span className="font-mono text-slate-900">
                  {design.targetBridge.spanM} m / {design.targetBridge.structureLenM} m /{" "}
                  {design.targetBridge.deckWidthM} m
                  <SrcKey k="bridge_config.yaml:target_bridge" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-1.5">
                <span>NBI Items 064 / 066</span>
                <span className="font-mono text-slate-900">
                  {results.stage4.nbiItem064Tons} t Op / {results.stage4.nbiItem066Tons} t Inv (Design{" "}
                  {results.stage4.designTruckTons} t)
                  <SrcKey k="nbi_sanity_check_REAL_PA_NBI" />
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {results.stage4.caseStudyBtStartYr}→{results.stage4.caseStudyBtEndYr} Markov Backtest
                </span>
                <span className="font-mono text-slate-900">
                  Predicted {results.stage4.caseStudyBtPredState} (
                  {results.stage4.caseStudyBtPredProbPct}%) | Actual{" "}
                  {results.stage4.caseStudyBtActualState}
                  <SrcKey k="case_study_backtest_2011_to_2025" />
                </span>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">
                Explicit Config Assumptions (config/bridge_config.yaml)
              </CardTitle>
              <CardDescription className="text-slate-600">
                Parameters not recorded in FHWA NBI (ASSUMED)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-200">
                    <TableHead className="text-slate-700">Parameter</TableHead>
                    <TableHead className="text-right text-slate-700">Baseline</TableHead>
                    <TableHead className="text-right text-slate-700">Sensitivity Range</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">girder_spacing_m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {design.targetBridge.girderSpacingM.toFixed(2)} m
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      [{design.targetBridge.girderSpacingRange.map((v) => v.toFixed(2)).join(", ")}]
                    </TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">steel_fy_mpa</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {design.targetBridge.steelFyMpa.toFixed(1)} MPa
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      [{design.targetBridge.steelFyRange.join(", ")}]
                    </TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">plastic_section_modulus_z_m3</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {design.targetBridge.plasticZM3.toFixed(3)} m³
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      [{design.targetBridge.plasticZRange.map((v) => v.toFixed(3)).join(", ")}]
                    </TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">composite_moment_factor</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {design.targetBridge.compositeFactor.toFixed(2)}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      [{design.targetBridge.compositeRange.map((v) => v.toFixed(2)).join(", ")}]
                    </TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">slab_thickness_m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {design.targetBridge.slabThicknessM.toFixed(2)} m
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      [{design.targetBridge.slabRange.map((v) => v.toFixed(2)).join(", ")}]
                    </TableCell>
                  </TableRow>
                  <TableRow className="border-slate-200">
                    <TableCell className="py-2 font-mono text-xs">condition_capacity_factors</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      Good {design.deterioration.conditionFactors.good.toFixed(2)} / Fair{" "}
                      {design.deterioration.conditionFactors.fair.toFixed(2)}
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      Poor {design.deterioration.conditionFactors.poor.toFixed(2)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <p className="mt-2 font-mono text-[10px] text-slate-500">
                Source: config/bridge_config.yaml (target_bridge.*, deterioration.condition_capacity_factors)
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Five Limitations */}
        <Card className="border-slate-200 bg-white">
          <CardHeader>
            <CardTitle className="text-base text-slate-900">Complete List of Research Limitations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm leading-relaxed text-slate-700">
            <p>
              <strong>1. Synthetic vs Real Vibration Data:</strong> Stage 2 runs against the synthetic
              Euler–Bernoulli beam because local Z24 field files are not included; nonlinear joint or
              support behavior in real bridges could alter TDA separability.
            </p>
            <p>
              <strong>2. Pennsylvania-Only NBI Scope:</strong> Stage 3–4 fleet classifiers, K-means clusters,
              and Markov matrices reflect Pennsylvania NBI inspection data (2011–2025) and US climate/rating
              conventions.
            </p>
            <p>
              <strong>3. Simplified Capacity Model (Not a Structural Audit):</strong> Uncalibrated W36 assumptions
              underestimate PennDOT ratings (064/066); a calibrated section scenario (
              <span className="font-mono">{results.stage4.calibratedZM3}</span> m³
              <SrcKey k="CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3" />) is shown alongside the{" "}
              <span className="font-mono">{results.stage4.nCombinations}</span>-combination sensitivity range
              <SrcKey k="sensitivity_n_combinations" />, and neither substitutes for AASHTOWare BrR / physical girder plans.
            </p>
            <p>
              <strong>4. Extrapolated Deterioration Horizons:</strong> Expected time to Poor (
              <span className="font-mono">{results.stage4.markovDisplay}</span>, raw{" "}
              <span className="font-mono">{results.stage4.markovRawYr.toFixed(1)} yr</span>
              <SrcKey k="markov_deterioration_REAL_PA_NBI.expected_time_to_poor_condition_raw_yr" />)
              is extrapolated well beyond the <span className="font-mono">{results.stage4.observedSpanYr}</span>-year
              empirical observation span, and <span className="font-mono">{results.stage4.markovStates}</span>-state
              Markov ties naive persistence (<span className="font-mono">{results.stage4.backtestAcc.toFixed(4)}</span>
              <SrcKey k="multi_year_heldout_backtest.markov_model.accuracy" />) in multi-year backtesting due to slow
              year-to-year condition changes.
            </p>
            <p>
              <strong>5. Assumed Traffic Growth Multiplier:</strong> The{" "}
              <span className="font-mono">
                {design.deterioration.trafficGrowthPcts.map((p) => `${p}%`).join(" / ")}
              </span>
              <SrcKey k="bridge_config.yaml:deterioration.traffic_growth_rates" /> scenarios apply an assumed
              hazard scaling min({design.deterioration.trafficHazardMaxMultiplier.toFixed(1)}, (1+g)^t) rather than an
              empirical regression on historical ADT.
            </p>
          </CardContent>
        </Card>
      </div>
    </TopoAEShell>
  );
}
