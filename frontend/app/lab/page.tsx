import type { Metadata } from "next";
import Link from "next/link";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { BridgeTwin3D, DeteriorationLab, FeatureSpace3D, Fleet3D, ModelEvidence, MonitoringLab, TopologyLab3D } from "@/components/lab/LabSections";
import type { Fleet3DData } from "@/components/lab/Fleet3D";
import type { DeteriorationLabData } from "@/components/lab/DeteriorationLab";
import type { ModelEvidenceData } from "@/components/lab/ModelEvidence";
import { LabNav } from "@/components/lab/LabNav";
import { PresenterTour } from "@/components/lab/PresenterTour";
import { DatasetExplorer } from "@/components/datasets/DatasetExplorer";
import { loadAllResearchData } from "@/lib/researchData";
import { SelectedBridgeProvider } from "@/lib/selectedBridge";

export const metadata: Metadata = { title: "Live Research Lab | TopoAE" };

// The result JSONs carry more fields than lib/researchData.ts types; read the extra ones loosely here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const STEPS = [
  { id: "dataset", n: "00", t: "Your data", d: "10 real datasets or your own CSV" },
  { id: "data", n: "01", t: "Data", d: "Synthetic beam testbed + 15 years of real PA NBI records" },
  { id: "twin", n: "02", t: "Physics twin", d: "FE girder, modes, curvature damage localisation" },
  { id: "topology", n: "03", t: "Topology", d: "Takens embedding, Rips H0/H1 persistence" },
  { id: "features", n: "04", t: "ML features", d: "3D feature space, live leave-one-out benchmark" },
  { id: "monitoring", n: "05", t: "Detection", d: "Year-long stream, temperature model, BOCD" },
  { id: "fleet", n: "06", t: "Fleet ML", d: "k-means fleet, condition classifiers" },
  { id: "life", n: "07", t: "Life & rating", d: "Absorbing Markov chain, LRFR load rating" },
  { id: "evidence", n: "08", t: "Evidence", d: "Confusion matrices, baselines, honest reading" },
];

export default function LabPage() {
  const all = loadAllResearchData();
  const s2: Json = all.stage2Pipeline;
  const s2d: Json = all.stage2Diagnostic;
  const s3: Json = all.stage3Fleet;
  const s4: Json = all.stage4Capacity;

  const classNames = ["Healthy", "Minor 10%", "Moderate 25%", "Severe 45%"];
  const cv = s2d.per_class_cv_comparison;
  const hold = s2.grouped_holdout_comparison;
  const regimes = s2.temperature_robustness.regimes;
  const topoPerClass: Record<string, number> = {};
  Object.entries(cv.TopoAE_RandomForest.per_class_f1 as Record<string, number>).forEach(([k, v], i) => { topoPerClass[classNames[i] ?? k] = v; });

  const evidence: ModelEvidenceData = {
    classNames,
    confusion: [
      { name: "TopoAE RF (5-fold CV)", matrix: cv.TopoAE_RandomForest.confusion_matrix },
      { name: "Spectral RF (5-fold CV)", matrix: cv.Conventional_Bridge_Features_RF.confusion_matrix },
      { name: "Hybrid RF (5-fold CV)", matrix: cv.Hybrid_TopoAE_Plus_Conv_RF.confusion_matrix },
      { name: "1D CNN (hold-out)", matrix: hold["1D_Residual_CNN"].confusion_matrix },
      { name: "LSTM (hold-out)", matrix: hold.LSTM_Sequence_Baseline.confusion_matrix },
    ],
    vibration: [
      { name: "1D Residual CNN", f1: hold["1D_Residual_CNN"].f1_macro, family: "neural" },
      { name: "LSTM", f1: hold.LSTM_Sequence_Baseline.f1_macro, family: "neural" },
      { name: "Spectral RF", f1: cv.Conventional_Bridge_Features_RF.f1_macro, family: "spectral" },
      { name: "Hybrid TopoAE + spectral", f1: cv.Hybrid_TopoAE_Plus_Conv_RF.f1_macro, family: "hybrid" },
      { name: "TopoAE RF", f1: cv.TopoAE_RandomForest.f1_macro, family: "topology" },
    ],
    temperature: [
      ["Cold < 5 °C", regimes.cold_extremes_lt_5C],
      ["Hot > 25 °C", regimes.hot_extremes_gt_25C],
      ["All extremes", regimes.all_extremes_combined],
    ].map(([regime, r]: Json) => ({ regime, topo: r.TopoAE_RF_f1, spectral: r.Conventional_Bridge_RF_f1, cnn: r.CNN_1D_f1, lstm: r.LSTM_f1 })),
    autoencoder: {
      rocAuc: hold.Conv1D_Autoencoder_HealthyOnly.roc_auc,
      f1: hold.Conv1D_Autoencoder_HealthyOnly.binary_f1,
      precision: hold.Conv1D_Autoencoder_HealthyOnly.binary_precision,
      recall: hold.Conv1D_Autoencoder_HealthyOnly.binary_recall,
    },
    topoPerClass,
    fleet: Object.values(s3.classification_models as Record<string, Json>).map((m) => ({ name: m.model === "Age_Only_Baseline" ? "Age only" : String(m.model).replace(/_/g, " "), f1: m.f1_macro })),
  };

  const km = s3.kmeans_clustering;
  const st = s4.bridge_2025_state_REAL_PA_NBI;
  const fair = s4.capacity_analysis.current_fair_factor_0p85_ASSUMED;
  const intact = s4.capacity_analysis.intact_factor_1p0;
  const fleet: Fleet3DData = {
    clusters: km.cluster_profiles.map((c: Json) => ({ id: c.cluster_id, n: c.n_bridges, age: c.mean_age_yr, span: c.mean_max_span_m, width: c.mean_deck_width_m, adt: c.median_adt, materials: c.top_materials, share: c.condition_share })),
    sweep: s4.kmeans_sweep_k2_to_k8_REAL_PA_NBI.map((k: Json) => ({ k: k.k, silhouette: k.silhouette_10k, ch: k.calinski_harabasz })),
    silhouette: km.silhouette_score_sampled_10k,
    bridge: { id: s4.bridge_id, age: st.age_in_2025, span: fair.span_m_REAL_PA_NBI, adt: fair.traffic_and_truck_margin.current_adt_REAL_PA_NBI, cluster: st.assigned_kmeans_cluster_k4 },
    panel: { rows: s3.panel_summary.total_rows, bridges: s3.panel_summary.unique_bridges, years: "2011–2025" },
  };

  const mk = s4.markov_deterioration_REAL_PA_NBI;
  const labels: string[] = mk.state_labels;
  const lowest: number = st.lowest_rating;
  const deterioration: DeteriorationLabData = {
    bridgeId: s4.bridge_id,
    yearBuilt: st.year_built,
    span: fair.span_m_REAL_PA_NBI,
    stateLabels: labels,
    matrix: mk.transition_matrix,
    startState: lowest >= 7 ? 0 : lowest === 6 ? 1 : lowest === 5 ? 2 : 3,
    nTransitions: mk.n_natural_transitions_used,
    bootstrapCi: mk.bootstrap_expected_time_to_poor_ci90_yr,
    rating: {
      phiMnUncal: intact.baseline_ASSUMED_section.phi_mn_knm,
      phiMnCal: intact.CALIBRATED_SECTION_SCENARIO.ratings.phi_mn_knm,
      mDC: intact.baseline_ASSUMED_section.m_dc_knm,
      mDW: intact.baseline_ASSUMED_section.m_dw_knm,
      mLL: intact.baseline_ASSUMED_section.m_live_ll_im_knm,
      nbiRfInv: intact.nbi_sanity_check_REAL_PA_NBI.nbi_implied_rf_inventory_vs_hs20,
    },
    capacityFactors: s4.coupled_capacity_condition_link_ASSUMED.condition_capacity_factors_ASSUMED,
  };

  const ds = s2.dataset_summary;
  const ps = s3.panel_summary;
  const tr = s3.deterioration_transitions_summary;
  const bocd = s2d.bocd_30seed_benchmark;

  return (
    <ResearchShell>
      <SelectedBridgeProvider>
      <div className="mx-auto max-w-7xl space-y-16 px-4 py-10 sm:px-6">
        {/* hero */}
        <header className="space-y-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">TopoAE · live research lab · everything below computes in your browser</p>
          <h1 className="max-w-5xl text-4xl font-semibold tracking-tight sm:text-5xl">
            From a vibrating girder to a 50-year forecast, <span className="text-[#ea580c]">computed live</span>
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">
            This lab runs the full TopoAE pipeline in your browser on whichever dataset you pick or upload—inventory clustering
            and Markov life modelling, temperature-compensated modal tracking, or raw vibration topology and BOCD—with the
            Pennsylvania study kept below as the reference case. Every chart is computed from the project&apos;s equations or
            read from its result files in <code className="rounded bg-muted px-1 font-mono text-sm">results/</code>.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi v={cv.TopoAE_RandomForest.f1_macro.toFixed(3)} l="TopoAE RF macro F1" s={`vs ${hold["1D_Residual_CNN"].f1_macro.toFixed(3)} for the 1D CNN`} />
            <Kpi v={`${bocd.detected_count}/${bocd.n_streams}`} l="BOCD streams detected" s="30-seed benchmark, honest negative" />
            <Kpi v={s3.classification_models.Boosting_HistGB.f1_macro.toFixed(3)} l="NBI HistGB macro F1" s={`age-only baseline ${s3.classification_models.Age_Only_Baseline.f1_macro.toFixed(3)}`} />
            <Kpi v={mk.expected_time_to_poor_condition_display.split(" (")[0]} l="Expected time to Poor" s={`90% CI ${mk.bootstrap_expected_time_to_poor_ci90_yr[0]}–${mk.bootstrap_expected_time_to_poor_ci90_yr[1]} yr, extrapolated`} />
          </div>
        </header>

        <LabNav steps={STEPS} />

        <DatasetExplorer />

        {/* 01 data */}
        <section id="data" className="scroll-mt-24 space-y-4">
          <header className="max-w-4xl space-y-2">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground"><span className="text-[#ea580c]">01</span> · Data provenance</p>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Two data worlds, kept strictly apart</h2>
            <p className="text-sm text-muted-foreground sm:text-base">
              Vibration models are trained on a labelled synthetic testbed because no labelled field damage data is bundled. Fleet and
              life models use only real NBI inspection records. No synthetic number ever enters the fleet pipeline.
            </p>
          </header>
          <div className="grid gap-4 lg:grid-cols-3">
            <DataCard tag="SYNTHETIC" title="Euler–Bernoulli beam testbed" rows={[
              ["Records", ds.n_records.toLocaleString("en-US")],
              ["Classes", "Healthy · 10% · 25% · 45% EI loss"],
              ["Sampling", `${ds.sample_rates_hz[0]} Hz, 30 m girder, 4 modes`],
              ["Temperature", `${ds.temperature_range_c[0]} to ${ds.temperature_range_c[1]} °C`],
              ["Windows", `${s2.grouped_split_info.total_windows.toLocaleString("en-US")} (grouped by record, 0 leakage)`],
              ["Takens (full band)", `τ = ${s2.takens_parameters.primary_full_band.delay_lag_tau}, m = ${s2.takens_parameters.primary_full_band.embedding_dimension} (AMI + FNN)`],
            ]} />
            <DataCard tag="REAL PA NBI" title="Pennsylvania National Bridge Inventory" rows={[
              ["Bridge-year rows", ps.total_rows.toLocaleString("en-US")],
              ["Unique bridges", ps.unique_bridges.toLocaleString("en-US")],
              ["Years", "2011–2025 (2010 ID-scheme break excluded)"],
              ["Split", `${ps.train_unique_bridges.toLocaleString("en-US")} / ${ps.test_unique_bridges.toLocaleString("en-US")} bridges, overlap ${ps.bridge_overlap_count}`],
              ["Label cross-check", `${(s3.label_crosscheck_2019_2025.agreement_rate * 100).toFixed(3)}% agreement`],
              ["Leakage columns removed", `${ps.excluded_leakage_columns.length}`],
            ]} />
            <DataCard tag="REAL PA NBI" title="Deterioration transitions" rows={[
              ["Consecutive transitions", tr.total_consecutive_transitions.toLocaleString("en-US")],
              ["Natural deterioration", tr.natural_deterioration_rows.toLocaleString("en-US")],
              ["Interventions removed", `${tr.intervention_rows_total.toLocaleString("en-US")} (${(tr.intervention_fraction * 100).toFixed(2)}%)`],
              ["Case-study bridge", `${s4.bridge_id}`],
              ["Built / span", `${st.year_built} · ${fair.span_m_REAL_PA_NBI} m · ${st.condition_state}`],
              ["Cluster transitions used", mk.n_natural_transitions_used.toLocaleString("en-US")],
            ]} />
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">What is new in this work</p>
            <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <li><b>Topology as a damage feature, tested honestly.</b> Multi-band Takens embeddings and H0/H1 persistence are benchmarked against spectral, CNN and LSTM baselines with grouped CV, and the gap is reported, not hidden.</li>
              <li><b>Physics-first temperature handling.</b> The same E(T) law drives the simulator, the twin and the compensation model, so a cold day cannot be mistaken for damage.</li>
              <li><b>Online, label-free change detection.</b> BOCD turns per-window evidence into a run-length posterior, which gives an alarm time rather than a class label.</li>
              <li><b>Vibration to fleet to life in one chain.</b> Real NBI clustering, Markov deterioration and an LRFR rating are linked to a single real bridge, with every assumption labelled.</li>
            </ul>
          </div>
        </section>

        <BridgeTwin3D />
        <TopologyLab3D />
        <FeatureSpace3D />
        <MonitoringLab />
        <Fleet3D data={fleet} />
        <section id="life" className="scroll-mt-24"><DeteriorationLab data={deterioration} /></section>
        <section id="evidence" className="scroll-mt-24"><ModelEvidence data={evidence} /></section>

        <footer className="space-y-3 rounded-xl border border-border bg-muted/30 p-5 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">Limitations, stated plainly</p>
          <p>
            Vibration results are on synthetic data and need field validation (for example Z24). The in-browser topology uses an
            autocorrelation delay and farthest-point landmarks, while the backend uses AMI/FNN and Ripser. The load rating is a simplified
            single-span LRFR check, not a structural audit. Markov horizons beyond 14 years extrapolate past the data. For the reproducible
            numbers see <Link href="/results" className="text-[#ea580c] underline-offset-2 hover:underline">Results &amp; Figures</Link>.
          </p>
        </footer>
      </div>
      <PresenterTour />
      </SelectedBridgeProvider>
    </ResearchShell>
  );
}

function Kpi({ v, l, s }: { v: string; l: string; s: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="font-mono text-2xl font-semibold">{v}</p>
      <p className="text-sm font-medium">{l}</p>
      <p className="text-xs text-muted-foreground">{s}</p>
    </div>
  );
}

function DataCard({ tag, title, rows }: { tag: string; title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${tag.startsWith("SYN") ? "bg-[#8b5cf6]/15 text-[#8b5cf6]" : "bg-[#10b981]/15 text-[#10b981]"}`}>{tag}</span>
      <h3 className="mt-2 font-semibold">{title}</h3>
      <dl className="mt-3 space-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-t border-border pt-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-mono text-xs">{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}
