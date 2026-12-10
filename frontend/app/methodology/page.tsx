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
  title: "Methodology",
  description:
    "Mathematical formulation and staged pipeline design across Stage 1–4 of the TopoAE bridge health framework.",
};

function SrcKey({ k }: { k: string }) {
  return <span className="ml-1 font-mono text-[10px] text-slate-500">[{k}]</span>;
}

export default function MethodologyPage() {
  const { stage2Pipeline, stage2Diagnostic, stage4Capacity } = loadAllResearchData();
  const { design, results } = loadResearchValues();
  const bands = stage2Pipeline.takens_parameters.per_band;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;
  const bandFeatureDim = stage2Diagnostic.topoae_ablations_cv.Band_1_mode1?.n_features ?? 128;

  return (
    <TopoAEShell>
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="space-y-2 border-b border-slate-200 pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-500">
            Pipeline Design &amp; Equations
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Staged Research Methodology
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            Every algorithmic step, split constraint, baseline model, and structural assumption
            implemented across <span className="font-mono text-slate-900">backend/app/</span>.
          </p>
        </div>

        {/* Stage 1 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">
            Stage 1 — Pluggable Vibration Data Layer (backend/app/data/)
          </h2>
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Z24 Field Benchmark Loader (z24_loader.py)
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Real bridge field recordings when supplied locally
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
                <p>
                  Reads local <span className="font-mono text-slate-900">.mat</span>,{" "}
                  <span className="font-mono text-slate-900">.csv</span>,{" "}
                  <span className="font-mono text-slate-900">.txt</span>,{" "}
                  <span className="font-mono text-slate-900">.npy</span>, or{" "}
                  <span className="font-mono text-slate-900">.npz</span> files under{" "}
                  <span className="font-mono text-slate-900">storage/datasets/z24/</span>.
                </p>
                <p>
                  Never constructs external URLs or fabricates waveforms when Z24 is missing; under{" "}
                  <span className="font-mono text-slate-900">--source auto</span> it logs a clear
                  fallback notice and switches to the Euler–Bernoulli simulator.
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  SYNTHETIC Euler–Bernoulli Beam (beam_simulator.py)
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Orthogonal damage × temperature physical reference girder
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
                <p>
                  Simulates a <span className="font-mono text-slate-900">{design.beam.spanM} m</span>{" "}
                  simply-supported concrete girder (
                  <span className="font-mono text-slate-900">
                    {design.beam.widthM.toFixed(2)} m × {design.beam.depthM.toFixed(2)} m
                  </span>
                  , E = <span className="font-mono text-slate-900">{design.beam.youngsModulusGpa} GPa</span>,
                  density{" "}
                  <span className="font-mono text-slate-900">
                    {design.beam.densityKgM3.toLocaleString("en-US")} kg/m³
                  </span>
                  , <span className="font-mono text-slate-900">{design.beam.dampingPct}%</span> modal damping,{" "}
                  <span className="font-mono text-slate-900">{design.beam.nModes}</span> modes) sampled at{" "}
                  <strong>{design.beam.sampleRateHz.toFixed(1)} Hz</strong> (Nyquist{" "}
                  {design.beam.nyquistHz.toFixed(1)} Hz)
                  <SrcKey k="bridge_config.yaml:data.synthetic_beam.beam" />.
                </p>
                <p>
                  Localized stiffness-reduction stages (
                  <span className="font-mono text-slate-900">
                    {design.beam.damageStages.map((s) => `${s.stiffnessLossPct}%`).join(", ")}
                  </span>{" "}
                  centered at{" "}
                  <span className="font-mono text-slate-900">
                    {design.beam.damageCenterRatio.toFixed(2)}L
                  </span>
                  ) are crossed orthogonally across{" "}
                  <span className="font-mono text-slate-900">
                    [{design.beam.tempMinC}, {design.beam.tempMaxC}] °C
                  </span>{" "}
                  (including sub-freezing stiffening)
                  <SrcKey k="bridge_config.yaml:damage_stages / temperature_variation" />.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* Stage 2 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">
            Stage 2 — Preprocessing, Multi-Band Takens + Ripser, Baselines &amp; BOCD (backend/app/ml/)
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Conditioning, Grouped Splits &amp; TDA Vectorization
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Zero window leakage across train and test records
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed text-slate-700">
                <p>
                  Signals undergo linear detrending, zero-phase Butterworth filtering (order{" "}
                  <span className="font-mono text-slate-900">{design.signalPipeline.filterOrder}</span>,{" "}
                  <span className="font-mono text-slate-900">
                    {design.signalPipeline.bandpassLowHz}–{design.signalPipeline.bandpassHighHz} Hz
                  </span>
                  , kept below{" "}
                  <span className="font-mono text-slate-900">
                    {design.signalPipeline.maxValidFilterRatio} × fs
                  </span>
                  ), per-window z-score normalization, and{" "}
                  <span className="font-mono text-slate-900">
                    {design.signalPipeline.windowSizeSamples}
                  </span>
                  -sample windowing (step{" "}
                  <span className="font-mono text-slate-900">
                    {design.signalPipeline.windowStepSamples}
                  </span>
                  )
                  <SrcKey k="bridge_config.yaml:signal_pipeline" />. Every window retains its
                  originating <span className="font-mono text-slate-900">record_id</span> so{" "}
                  <span className="font-mono text-slate-900">StratifiedGroupKFold</span> never splits
                  one recording across train and test.
                </p>
                <p>
                  Takens delay <span className="font-mono">τ</span> (first AMI minimum) and embedding
                  dimension <span className="font-mono">d</span> (Kennel FNN) are fit on healthy training
                  windows only. Embedded clouds are normalized by RMS radius, subsampled via Farthest Point
                  Sampling (
                  <span className="font-mono text-slate-900">{design.signalPipeline.maxCloudPoints}</span>{" "}
                  points
                  <SrcKey k="signal_pipeline.takens.max_cloud_points" />
                  ), passed to ripser (H0, H1), and mapped to{" "}
                  <span className="font-mono text-slate-900">{bandFeatureDim}</span>-dim vectors per band (
                  <span className="font-mono text-slate-900">{results.stage2.topoFeatureDim}</span> total
                  <SrcKey k="topoae_ablations_cv.Band_1_mode1.n_features" />
                  ).
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Selected Takens Parameters (Healthy Train Windows)
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Computed automatically per modal frequency band (SYNTHETIC_stage2_signal_pipeline.json)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-200">
                      <TableHead className="text-slate-700">Band</TableHead>
                      <TableHead className="text-slate-700">Range (Hz)</TableHead>
                      <TableHead className="text-right text-slate-700">τ (samples)</TableHead>
                      <TableHead className="text-right text-slate-700">τ (ms)</TableHead>
                      <TableHead className="text-right text-slate-700">d</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(bands).map(([name, info]) => (
                      <TableRow key={name} className="border-slate-200">
                        <TableCell className="py-2 font-mono text-xs font-medium text-slate-900">
                          {name}
                        </TableCell>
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

          <Card className="border-slate-200 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-slate-900">
                BOCD Deviation from Standard Adams &amp; MacKay (2007) (bocd.py)
              </CardTitle>
              <CardDescription className="text-slate-600">
                Why standard P(r_t = 0 | x_1:t) is constant and how BOCDetector triggers alarms
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
              <p>
                Under a strictly constant changepoint hazard prior{" "}
                <span className="font-mono text-slate-900">H = 1 / λ</span>, the normalized posterior at
                run length zero satisfies{" "}
                <span className="font-mono text-slate-900">
                  P(r_t = 0 | x_1:t) = H
                </span>{" "}
                identically regardless of incoming observations, because every active run-length
                predictive likelihood is weighted by the same constant <span className="font-mono">H</span>{" "}
                before summing and normalizing.
              </p>
              <p>
                To detect actual distribution shifts in bridge vibration streams,{" "}
                <span className="font-mono text-slate-900">BOCDetector</span> evaluates{" "}
                <strong>post-warmup short-run-length collapse mass</strong> against{" "}
                <span className="font-mono text-slate-900">
                  alarm_threshold ({design.signalPipeline.bocdAlarmThreshold})
                </span>
                <SrcKey k="bridge_config.yaml:signal_pipeline.bocd.alarm_threshold" />. Even with this fix,
                30-seed transition evaluation shows high missed-detection rate (
                <span className="font-mono text-slate-900">{results.stage2.bocdMissedRatePct}%</span>
                <SrcKey k="bocd_30seed_benchmark.missed_detection_rate" />
                ) when modal variance overlaps thermal shifts.
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Stage 3 */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">
            Stage 3 — Real PA NBI Harmonization &amp; Anti-Leakage Protocol (backend/app/fleet/)
          </h2>
          <Card className="border-slate-200 bg-white">
            <CardContent className="space-y-3 pt-6 text-sm leading-relaxed text-slate-700">
              <p>
                Annual FHWA Pennsylvania NBI delimited files are audited for identifier continuity first:{" "}
                <span className="font-mono text-slate-900">{results.stage3.schemeBreakLabel}</span> has only{" "}
                <strong>
                  {results.stage3.schemeBreakMatchPct}% overlap (
                  {results.stage3.schemeBreakMatched} /{" "}
                  {results.stage3.schemeBreakPrevCount.toLocaleString("en-US")})
                </strong>
                <SrcKey k="id_continuity.scheme_breaks[0]" />, so the multi-year panel uses the{" "}
                <span className="font-mono text-slate-900">{results.stage3.nYears}</span> consistent
                consecutive years{" "}
                <strong>
                  {results.stage3.yearsStart}–{results.stage3.yearsEnd}
                </strong>{" "}
                ({results.stage3.totalRows.toLocaleString("en-US")} rows,{" "}
                {results.stage3.uniqueBridges.toLocaleString("en-US")} bridges)
                <SrcKey k="panel_summary" />.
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
          <h2 className="text-xl font-semibold text-slate-900">
            Stage 4 — Single-Span Capacity &amp; Cluster {results.stage4.clusterId} Markov Extrapolation (backend/app/capacity/)
          </h2>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Simplified HS20-44 &amp; FHWA 064/066 Conversion
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Case study {results.stage4.bridgeId} ({design.targetBridge.spanM} m steel stringer, built{" "}
                  {design.targetBridge.yearBuilt})
                  <SrcKey k="bridge_config.yaml:target_bridge" />
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm leading-relaxed text-slate-700">
                <p>
                  Because NBI omits girder spacing, section modulus <span className="font-mono">Z_x</span>,
                  and yield strength <span className="font-mono">f_y</span>, capacity computes dead load,
                  AASHTO girder distribution factor, and design truck + impact (
                  <span className="font-mono text-slate-900">
                    IM = {design.targetBridge.dynamicAllowanceRange.join(" / ")}
                  </span>
                  <SrcKey k="target_bridge.sensitivity_ranges.dynamic_load_allowance" />
                  ) moments across{" "}
                  <span className="font-mono text-slate-900">{results.stage4.nCombinations}</span>{" "}
                  plausible parameter combinations
                  <SrcKey k="sensitivity_n_combinations" />.
                </p>
                <p>
                  In metric NBI files, Items <span className="font-mono">064</span> (
                  {results.stage4.nbiItem064Tons} t) and <span className="font-mono">066</span> (
                  {results.stage4.nbiItem066Tons} t) encode design-vehicle ({results.stage4.designTruckTons} t)
                  gross rating tonnage, giving{" "}
                  <span className="font-mono">
                    RF_op = {results.stage4.nbiImpliedRfOp.toFixed(3)}, RF_inv ={" "}
                    {results.stage4.nbiImpliedRfInv.toFixed(3)}
                  </span>
                  <SrcKey k="nbi_sanity_check_REAL_PA_NBI" />. A separate{" "}
                  <span className="font-mono">CALIBRATED_SECTION_SCENARIO</span> solves{" "}
                  <span className="font-mono text-slate-900">
                    Z_x = {results.stage4.calibratedZM3} m³
                  </span>{" "}
                  (at Fair factor {results.stage4.uncalFairFactor.toFixed(2)})
                  <SrcKey k="CALIBRATED_SECTION_SCENARIO" /> so modeled RF_inv matches Item 066.
                </p>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-base text-slate-900">
                  Selected {results.stage4.markovStates}-State Cluster {results.stage4.clusterId} Transition Matrix
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Fitted on {markov.n_natural_transitions_used.toLocaleString("en-US")} natural transitions
                  (Poor absorbing)
                  <SrcKey k="markov_deterioration_REAL_PA_NBI.transition_matrix" />
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-200">
                      <TableHead className="text-xs text-slate-700">From \ To</TableHead>
                      {markov.state_labels.map((lbl) => (
                        <TableHead key={lbl} className="text-right font-mono text-xs text-slate-700">
                          {lbl}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {markov.transition_matrix.map((row, rIdx) => (
                      <TableRow key={markov.state_labels[rIdx]} className="border-slate-200">
                        <TableCell className="py-2 font-mono text-xs font-medium text-slate-900">
                          {markov.state_labels[rIdx]}
                        </TableCell>
                        {row.map((prob, cIdx) => (
                          <TableCell
                            key={markov.state_labels[cIdx]}
                            className="py-2 text-right font-mono text-xs tabular-nums"
                          >
                            {prob.toFixed(5)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="mt-3 text-xs text-slate-600">
                  Annual traffic growth (
                  {design.deterioration.trafficGrowthPcts.map((p) => `${p}%`).join(", ")}
                  <SrcKey k="bridge_config.yaml:deterioration.traffic_growth_rates" />
                  ) scales non-diagonal exit probabilities by an <strong>ASSUMED</strong> factor min(
                  {design.deterioration.trafficHazardMaxMultiplier.toFixed(1)}, (1+g)^t) capped at{" "}
                  {design.deterioration.trafficExitCap.toFixed(2)}.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </TopoAEShell>
  );
}
