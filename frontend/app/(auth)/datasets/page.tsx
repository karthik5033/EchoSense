import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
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

export const metadata: Metadata = {
  title: "Datasets, Assumptions & Bridge Case Study",
  description:
    "Synthetic Euler–Bernoulli beam vs Z24 specification, Pennsylvania NBI (2011–2025) fleet provenance, and Bridge 42_000000000014901 assumptions.",
};

export default function DatasetsPage() {
  const { stage2Pipeline, stage3Fleet, stage4Capacity } = loadAllResearchData();
  const ds = stage2Pipeline.dataset_summary;
  const panel = stage3Fleet.panel_summary;
  const bridge = stage4Capacity.bridge_2025_state_REAL_PA_NBI;

  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Data Provenance &amp; Explicit Assumptions
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Datasets, Case Study Bridge &amp; Limitations
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Strict separation between observed field records (<span className="font-mono">REAL_PA_NBI_DATA</span>),
            simulated physics (<span className="font-mono">SYNTHETIC_EULER_BERNOULLI_BEAM</span>), and
            engineering assumptions configured in <span className="font-mono">config/bridge_config.yaml</span>.
          </p>
        </div>

        {/* Vibration Datasets */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Stage 1–2 Data: {ds.dataset_name}</CardTitle>
              <CardDescription>
                Fallback used because local Z24 files are absent in storage/datasets/z24/
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>{ds.synthetic_notice}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Damage Class</TableHead>
                    <TableHead className="text-right">Stiffness Loss</TableHead>
                    <TableHead className="text-right">Records</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">SYNTHETIC_HEALTHY</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">0%</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {ds.class_record_counts.SYNTHETIC_HEALTHY}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">SYNTHETIC_MINOR_10PCT</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">10% localized</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {ds.class_record_counts.SYNTHETIC_MINOR_10PCT}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">SYNTHETIC_MODERATE_25PCT</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">25% localized</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {ds.class_record_counts.SYNTHETIC_MODERATE_25PCT}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">SYNTHETIC_SEVERE_45PCT</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">45% localized</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">
                      {ds.class_record_counts.SYNTHETIC_SEVERE_45PCT}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <p className="text-xs">
                Sample rate: <span className="font-mono">{ds.sample_rates_hz[0]} Hz</span> | Total records:{" "}
                <span className="font-mono">{ds.n_records}</span> | Temperature range:{" "}
                <span className="font-mono">
                  [{ds.temperature_range_c[0]}, {ds.temperature_range_c[1]}] °C
                </span>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Real Stage 3–4 Data: FHWA Pennsylvania NBI (2011–2025)</CardTitle>
              <CardDescription>
                Delimited annual files in storage/datasets/nbi/ (PA_2010.txt–PA_2025.txt)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Consistent Panel Years</span>
                <span className="font-mono text-foreground">
                  {panel.years_used[0]}–{panel.years_used[1]} (15 years)
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>ID Scheme Break Detected</span>
                <span className="font-mono text-foreground">2010 → 2011 (0.3% match; 2010 dropped)</span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Bridge-Year Rows / Unique Bridges</span>
                <span className="font-mono text-foreground">
                  {panel.total_rows.toLocaleString()} / {panel.unique_bridges.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Class Share (Good / Fair / Poor)</span>
                <span className="font-mono text-foreground">
                  {panel.class_distribution.Good.toLocaleString()} /{" "}
                  {panel.class_distribution.Fair.toLocaleString()} /{" "}
                  {panel.class_distribution.Poor.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span>2019–2025 FHWA Cross-Check</span>
                <span className="font-mono text-foreground">
                  {(stage3Fleet.label_crosscheck_2019_2025.agreement_rate * 100).toFixed(4)}% (
                  {stage3Fleet.label_crosscheck_2019_2025.compared_rows.toLocaleString()} rows)
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Bridge Case Study + Assumptions */}
        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Case-Study Bridge {stage4Capacity.bridge_id} (REAL_PA_NBI)
              </CardTitle>
              <CardDescription>Observed FHWA NBI 2025 attributes &amp; cluster membership</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Year Built / Age in 2025</span>
                <span className="font-mono text-foreground">
                  {bridge.year_built} ({bridge.age_in_2025} yr)
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>2025 Condition / Lowest Rating</span>
                <span className="font-mono text-foreground">
                  {bridge.condition_state} (Item lowest = {bridge.lowest_rating})
                </span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Assigned Fleet Cluster (k = 4)</span>
                <span className="font-mono text-foreground">Cluster {bridge.assigned_kmeans_cluster_k4}</span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>Max Span / Structure Length / Width</span>
                <span className="font-mono text-foreground">26.2 m / 27.4 m / 32.6 m</span>
              </div>
              <div className="flex justify-between border-b border-border py-1.5">
                <span>NBI Items 064 / 066 (2025)</span>
                <span className="font-mono text-foreground">96.2 t Op / 57.2 t Inv (MS 18 / HS20-44)</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span>2011→2025 Markov Backtest</span>
                <span className="font-mono text-foreground">
                  Predicted {stage4Capacity.markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.predicted_most_likely_state} (93.14%) | Actual{" "}
                  {stage4Capacity.markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.actual_2025_state}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Explicit Config Assumptions (config/bridge_config.yaml)
              </CardTitle>
              <CardDescription>Parameters not recorded in FHWA NBI (ASSUMED)</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Parameter</TableHead>
                    <TableHead className="text-right">Baseline</TableHead>
                    <TableHead className="text-right">Sensitivity Range</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">girder_spacing_m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">2.70 m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">[2.20, 2.70, 3.30]</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">steel_fy_mpa</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">250.0 MPa</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">[250, 290, 345]</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">plastic_section_modulus_z_m3</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">0.022 m³</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">[0.016, 0.022, 0.030]</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">composite_moment_factor</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">1.25</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">[1.10, 1.25, 1.40]</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">slab_thickness_m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">0.22 m</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">[0.20, 0.22, 0.25]</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="py-2 font-mono text-xs">condition_capacity_factors</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">Good 1.00 / Fair 0.85</TableCell>
                    <TableCell className="py-2 text-right font-mono text-xs">Poor 0.65</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </section>

        {/* Five Limitations */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Complete List of Research Limitations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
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
              underestimate PennDOT ratings (064/066); a calibrated section scenario is shown alongside the
              486-combination sensitivity range, and neither substitutes for AASHTOWare BrR / physical girder plans.
            </p>
            <p>
              <strong>4. Extrapolated Deterioration Horizons:</strong> Expected time to Poor (&gt;50 yr, raw 82.6 yr)
              is extrapolated well beyond the 14-year empirical observation span, and 4-state Markov ties naive
              persistence (0.8217) in multi-year backtesting due to slow year-to-year condition changes.
            </p>
            <p>
              <strong>5. Assumed Traffic Growth Multiplier:</strong> The 0% / 2% / 5% scenarios apply an assumed
              hazard scaling min(3.0, (1+g)^t) rather than an empirical regression on historical ADT.
            </p>
          </CardContent>
        </Card>
      </div>
    </ResearchShell>
  );
}
