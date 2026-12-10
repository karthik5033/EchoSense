import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FacultyDemo, type FacultyDemoData } from "@/components/demo/FacultyDemo";
import { loadAllResearchData } from "@/lib/researchData";
import { DEMO_STEPS } from "../steps";

export function generateStaticParams() {
  return DEMO_STEPS.map((s) => ({ step: s.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ step: string }> }): Promise<Metadata> {
  const { step } = await params;
  const s = DEMO_STEPS.find((x) => x.id === step);
  return { title: s ? `${s.n} ${s.t} · Guided Demo` : "Guided Demo" };
}

export default async function DemoStepPage({ params }: { params: Promise<{ step: string }> }) {
  const { step } = await params;
  const idx = DEMO_STEPS.findIndex((s) => s.id === step);
  if (idx < 0) notFound();

  const { stage2Pipeline, stage2Diagnostic, stage3Fleet, stage4Capacity } = loadAllResearchData();
  const cv = stage2Diagnostic.per_class_cv_comparison;
  const hold = stage2Pipeline.grouped_holdout_comparison;
  const models = stage3Fleet.classification_models;
  const fair = stage4Capacity.capacity_analysis.current_fair_factor_0p85_ASSUMED;
  const markov = stage4Capacity.markov_deterioration_REAL_PA_NBI;
  const bocd = stage2Diagnostic.bocd_30seed_benchmark;

  // Only plain numbers cross to the client component.
  const data: FacultyDemoData = {
    vibration: [
      { name: "1D CNN", f1: hold["1D_Residual_CNN"].f1_macro ?? 0 },
      { name: "LSTM", f1: hold["LSTM_Sequence_Baseline"].f1_macro ?? 0 },
      { name: "Spectral RF", f1: cv.Conventional_Bridge_Features_RF.f1_macro },
      { name: "Hybrid RF", f1: cv.Hybrid_TopoAE_Plus_Conv_RF.f1_macro },
      { name: "TopoAE RF", f1: cv.TopoAE_RandomForest.f1_macro },
    ],
    topoPerClass: cv.TopoAE_RandomForest.per_class_f1,
    bocd: { streams: bocd.n_streams, detected: bocd.detected_count, driftFa: bocd.healthy_temp_drift_false_alarm_stream_rate },
    fleet: [
      { name: "HistGB", f1: models.Boosting_HistGB.f1_macro },
      { name: "Random Forest", f1: models.Random_Forest.f1_macro },
      { name: "Logistic Reg.", f1: models.Logistic_Regression.f1_macro },
      { name: "Age only", f1: models.Age_Only_Baseline.f1_macro },
    ],
    fleetSize: { rows: stage3Fleet.panel_summary.total_rows, bridges: stage3Fleet.panel_summary.unique_bridges },
    bridge: {
      id: stage4Capacity.bridge_id,
      built: stage4Capacity.bridge_2025_state_REAL_PA_NBI.year_built,
      state: stage4Capacity.bridge_2025_state_REAL_PA_NBI.condition_state,
      span: fair.span_m_REAL_PA_NBI,
      rfInv: fair.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory,
      nbiRfInv: fair.nbi_sanity_check_REAL_PA_NBI?.nbi_implied_rf_inventory_vs_hs20 ?? null,
      calibratedRfInv: fair.CALIBRATED_SECTION_SCENARIO.ratings.rf_inventory,
      timeToPoor: markov.expected_time_to_poor_condition_display,
      curve: markov.poor_probability_curve_0pct_growth.years.map((y, i) => ({
        year: y,
        p: markov.poor_probability_curve_0pct_growth.p_poor_point[i],
      })),
      markovAcc: stage4Capacity.markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest.markov_model.accuracy,
      persistAcc: stage4Capacity.markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest.naive_persistence.accuracy,
    },
  };

  return <FacultyDemo data={data} step={idx} />;
}
