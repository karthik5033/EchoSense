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
  title: "Methodology",
  description:
    "Mathematical formulation and staged pipeline design across Stage 1–4 of the TopoAE bridge health framework.",
};

export default function MethodologyPage() {
  const { stage2Pipeline, stage4Capacity } = loadAllResearchData();
  const bands = stage2Pipeline.takens_parameters.per_band;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;

  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Pipeline Design &amp; Equations
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Staged Research Methodology
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Every algorithmic step, split constraint, baseline model, and structural assumption
            implemented across <span className="font-mono text-foreground">backend/app/</span>.
          </p>
        </div>

        {/* Stage 1 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-foreground">
            Stage 1 — Pluggable Vibration Data Layer (backend/app/data/)
          </h2>
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Z24 Field Benchmark Loader (z24_loader.py)</CardTitle>
                <CardDescription>Real bridge field recordings when supplied locally</CardDescription>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground space-y-2">
                <p>
                  Reads local <span className="font-mono text-foreground">.mat</span>,{" "}
                  <span className="font-mono text-foreground">.csv</span>,{" "}
                  <span className="font-mono text-foreground">.txt</span>,{" "}
                  <span className="font-mono text-foreground">.npy</span>, or{" "}
                  <span className="font-mono text-foreground">.npz</span> files under{" "}
                  <span className="font-mono text-foreground">storage/datasets/z24/</span>.
                </p>
                <p>
                  Never constructs external URLs or fabricates waveforms when Z24 is missing; under{" "}
                  <span className="font-mono text-foreground">--source auto</span> it logs a clear
                  fallback notice and switches to the Euler–Bernoulli simulator.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">SYNTHETIC Euler–Bernoulli Beam (beam_simulator.py)</CardTitle>
                <CardDescription>Orthogonal damage × temperature physical reference girder</CardDescription>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground space-y-2">
                <p>
                  Simulates a 30 m simply-supported concrete girder (0.50 m × 1.40 m, E = 32 GPa,
                  density 2,450 kg/m³, 2% modal damping, 4 modes 2.54–40.66 Hz) sampled at{" "}
                  <strong>200.0 Hz</strong> (Nyquist 100.0 Hz).
                </p>
                <p>
                  Four localized stiffness-reduction stages (0%, 10%, 25%, 45% centered at{" "}
                  <span className="font-mono">0.40L</span>) are crossed orthogonally across{" "}
                  <span className="font-mono">[-5, 35] °C</span> (including sub-freezing stiffening) so
                  Damage–Temperature correlation is <span className="font-mono">r = 0.0</span>.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Stage 2 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-foreground">
            Stage 2 — Preprocessing, Multi-Band Takens + Ripser, Baselines &amp; BOCD (backend/app/ml/)
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Conditioning, Grouped Splits &amp; TDA Vectorization</CardTitle>
                <CardDescription>Zero window leakage across train and test records</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
                <p>
                  Signals undergo linear detrending, zero-phase 4th-order Butterworth filtering (0.5–60 Hz,
                  kept strictly below 0.425 × fs), per-window z-score normalization, and{" "}
                  <span className="font-mono text-foreground">512</span>-sample windowing (step{" "}
                  <span className="font-mono text-foreground">256</span>). Every window retains its
                  originating <span className="font-mono text-foreground">record_id</span> so{" "}
                  <span className="font-mono text-foreground">StratifiedGroupKFold</span> never splits
                  one recording across train and test.
                </p>
                <p>
                  Takens delay <span className="font-mono">τ</span> (first AMI minimum) and embedding
                  dimension <span className="font-mono">d</span> (Kennel FNN) are fit on healthy training
                  windows only. Embedded clouds are normalized by RMS radius, subsampled via Farthest Point
                  Sampling (120 points), passed to ripser (H0, H1), and mapped to 128-dim vectors per
                  band (5-layer landscapes, 20-bin Betti curves, persistence entropy, lifetime moments).
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Selected Takens Parameters (Healthy Train Windows)</CardTitle>
                <CardDescription>Computed automatically per modal frequency band</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Band</TableHead>
                      <TableHead>Range (Hz)</TableHead>
                      <TableHead className="text-right">τ (samples)</TableHead>
                      <TableHead className="text-right">τ (ms)</TableHead>
                      <TableHead className="text-right">d</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(bands).map(([name, info]) => (
                      <TableRow key={name}>
                        <TableCell className="py-2 font-mono text-xs font-medium">{name}</TableCell>
                        <TableCell className="py-2 font-mono text-xs">
                          {info.band_hz[0]}–{info.band_hz[1]}
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-xs">
                          {info.delay_lag_tau}
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-xs">
                          {info.tau_time_ms}
                        </TableCell>
                        <TableCell className="py-2 text-right font-mono text-xs">
                          {info.embedding_dimension}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                BOCD Deviation from Standard Adams &amp; MacKay (2007) (bocd.py)
              </CardTitle>
              <CardDescription>
                Why standard P(r_t = 0 | x_1:t) is constant and how BOCDetector triggers alarms
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground leading-relaxed">
              <p>
                Under a strictly constant changepoint hazard prior{" "}
                <span className="font-mono text-foreground">H = 1 / λ</span>, the normalized posterior at
                run length zero satisfies{" "}
                <span className="font-mono text-foreground">
                  P(r_t = 0 | x_1:t) = H
                </span>{" "}
                identically regardless of incoming observations, because every active run-length
                predictive likelihood is weighted by the same constant <span className="font-mono">H</span>{" "}
                before summing and normalizing.
              </p>
              <p>
                To detect actual distribution shifts in bridge vibration streams,{" "}
                <span className="font-mono text-foreground">BOCDetector</span> evaluates{" "}
                <strong>post-warmup short-run-length collapse mass</strong>:{" "}
                <span className="font-mono text-foreground">
                  P(r_t &lt;= 3 | x_1:t) &gt;= alarm_threshold (0.65)
                </span>{" "}
                for steps <span className="font-mono text-foreground">t &gt;= 5</span>. Even with this
                fix, 30-seed transition evaluation shows high missed-detection rate (83.33%) when modal
                variance overlaps thermal shifts.
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Stage 3 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-foreground">
            Stage 3 — Real PA NBI Harmonization &amp; Anti-Leakage Protocol (backend/app/fleet/)
          </h2>
          <Card>
            <CardContent className="pt-6 space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                Annual FHWA Pennsylvania NBI delimited files (2010–2025) are audited for identifier
                continuity first: PA_2010.txt uses legacy 15-digit PennDOT structure IDs with only{" "}
                <strong>0.3% overlap (64 / 22,362)</strong> against 2011, so the multi-year panel uses
                the 15 consistent consecutive years <strong>2011–2025</strong> (343,511 rows, 26,828
                bridges).
              </p>
              <p>
                Target condition (Good, Fair, Poor) equals <span className="font-mono">min(058, 059, 060)</span>{" "}
                for non-culverts and Item <span className="font-mono">062</span> for culverts. Every rating
                or derived score (058, 059, 060, 062, BRIDGE_CONDITION, LOWEST_RATING,
                SUFFICIENCY_RATING) is strictly excluded from model features, and train/test splits are
                grouped by bridge_id. Consecutive year transitions separate natural deterioration from
                interventions (any upward rating jump or YEAR_RECONSTRUCTED_106 update).
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Stage 4 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-foreground">
            Stage 4 — Single-Span Capacity &amp; Cluster 1 Markov Forecasting (backend/app/capacity/)
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Simplified HS20-44 &amp; FHWA 064/066 Conversion</CardTitle>
                <CardDescription>Case study 42_000000000014901 (26.2 m steel stringer, built 1975)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground leading-relaxed">
                <p>
                  Because NBI omits girder spacing, section modulus <span className="font-mono">Z_x</span>,
                  and yield strength <span className="font-mono">f_y</span>, capacity computes dead load,
                  AASHTO girder distribution factor, and HS20-44 + impact (IM = 0.33 / 0.237) moments
                  across 486 plausible parameter combinations.
                </p>
                <p>
                  In metric NBI files, Items <span className="font-mono">064</span> (96.2 t) and{" "}
                  <span className="font-mono">066</span> (57.2 t) encode MS 18 / HS 20-44 (32.66 t) gross
                  rating tonnage, giving <span className="font-mono">RF = Item_tons / 32.66</span>{" "}
                  (RF_op = 2.945, RF_inv = 1.751). A separate <span className="font-mono">CALIBRATED_SECTION_SCENARIO</span>{" "}
                  solves <span className="font-mono">Z_x = 0.05201 m³</span> (at Fair 0.85) so modeled RF_inv matches Item 066.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Selected 4-State Cluster 1 Transition Matrix</CardTitle>
                <CardDescription>
                  Fitted on {markov.n_natural_transitions_used.toLocaleString()} natural transitions (Poor absorbing)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">From \ To</TableHead>
                      {markov.state_labels.map((lbl) => (
                        <TableHead key={lbl} className="text-right font-mono text-xs">
                          {lbl}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {markov.transition_matrix.map((row, rIdx) => (
                      <TableRow key={markov.state_labels[rIdx]}>
                        <TableCell className="py-2 font-mono text-xs font-medium">
                          {markov.state_labels[rIdx]}
                        </TableCell>
                        {row.map((prob, cIdx) => (
                          <TableCell key={cIdx} className="py-2 text-right font-mono text-xs tabular-nums">
                            {prob.toFixed(5)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="mt-3 text-xs text-muted-foreground">
                  Annual traffic growth (0%, 2%, 5%) scales non-diagonal exit probabilities by an{" "}
                  <strong>ASSUMED</strong> factor min(3.0, (1+g)^t) capped at 0.50.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </ResearchShell>
  );
}
