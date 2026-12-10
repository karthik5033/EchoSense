import fs from "fs";
import path from "path";

type JsonObj = Record<string, unknown>;

function isPlainObject(v: unknown): v is JsonObj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function getByPath(root: unknown, keyPath: string): unknown {
  const parts = keyPath.split(".");
  let cur: unknown = root;
  for (const part of parts) {
    if (!isPlainObject(cur) || !(part in cur)) {
      throw new Error(`Missing required key path: ${keyPath}`);
    }
    cur = cur[part];
  }
  return cur;
}

function requireNumber(root: unknown, keyPath: string): number {
  const v = getByPath(root, keyPath);
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(`Expected finite number at key path: ${keyPath}`);
  }
  return v;
}

function requireString(root: unknown, keyPath: string): string {
  const v = getByPath(root, keyPath);
  if (typeof v !== "string" || v.length === 0) {
    throw new Error(`Expected non-empty string at key path: ${keyPath}`);
  }
  return v;
}

function requireArray(root: unknown, keyPath: string): unknown[] {
  const v = getByPath(root, keyPath);
  if (!Array.isArray(v)) {
    throw new Error(`Expected array at key path: ${keyPath}`);
  }
  return v;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(",").map((part) => parseScalar(part));
  }
  if (/^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

/**
 * Deterministic YAML subset parser for config/bridge_config.yaml
 * (supports nested maps, inline arrays, scalars, and `- key: val` object lists).
 */
export function parseBridgeConfigYaml(text: string): JsonObj {
  const rawLines = text.split(/\r?\n/);
  const lines: Array<{ indent: number; content: string }> = [];
  for (const rawLine of rawLines) {
    const cleaned = stripYamlComment(rawLine).replace(/\t/g, "  ").trimEnd();
    if (!cleaned.trim()) continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, content: cleaned.trim() });
  }

  let idx = 0;

  function parseBlock(minIndent: number): unknown {
    if (idx >= lines.length) return {};
    if (lines[idx].content.startsWith("- ")) {
      const arr: unknown[] = [];
      const listIndent = lines[idx].indent;
      while (idx < lines.length && lines[idx].indent === listIndent && lines[idx].content.startsWith("- ")) {
        const afterDash = lines[idx].content.slice(2).trim();
        idx++;
        const colonIdx = afterDash.indexOf(":");
        if (colonIdx !== -1) {
          const itemObj: JsonObj = {};
          const k = afterDash.slice(0, colonIdx).trim();
          const vRaw = afterDash.slice(colonIdx + 1).trim();
          itemObj[k] = vRaw ? parseScalar(vRaw) : parseBlock(listIndent + 2);
          while (idx < lines.length && lines[idx].indent > listIndent && !lines[idx].content.startsWith("- ")) {
            const subLine = lines[idx].content;
            const subColon = subLine.indexOf(":");
            if (subColon === -1) break;
            const sk = subLine.slice(0, subColon).trim();
            const sv = subLine.slice(subColon + 1).trim();
            idx++;
            itemObj[sk] = sv ? parseScalar(sv) : parseBlock(lines[idx - 1].indent + 1);
          }
          arr.push(itemObj);
        } else {
          arr.push(parseScalar(afterDash));
        }
      }
      return arr;
    }

    const obj: JsonObj = {};
    while (idx < lines.length && lines[idx].indent >= minIndent) {
      const line = lines[idx];
      if (line.content.startsWith("- ")) break;
      const colonIdx = line.content.indexOf(":");
      if (colonIdx === -1) {
        idx++;
        continue;
      }
      const key = line.content.slice(0, colonIdx).trim();
      const rest = line.content.slice(colonIdx + 1).trim();
      idx++;
      if (rest.length > 0) {
        obj[key] = parseScalar(rest);
      } else if (idx < lines.length && lines[idx].indent > line.indent) {
        obj[key] = parseBlock(lines[idx].indent);
      } else if (idx < lines.length && lines[idx].indent === line.indent && lines[idx].content.startsWith("- ")) {
        obj[key] = parseBlock(lines[idx].indent);
      } else {
        obj[key] = {};
      }
    }
    return obj;
  }

  const parsed = parseBlock(0);
  if (!isPlainObject(parsed)) {
    throw new Error("Expected YAML root mapping in bridge_config.yaml");
  }
  return parsed;
}

function resolveRepoFile(relParts: string[]): string {
  const candidates = [
    path.resolve(process.cwd(), ...relParts),
    path.resolve(process.cwd(), "..", ...relParts),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`Required file not found: ${relParts.join("/")}`);
}

export interface ResearchDesignValues {
  seed: number;
  beam: {
    spanM: number;
    widthM: number;
    depthM: number;
    youngsModulusGpa: number;
    densityKgM3: number;
    dampingPct: number;
    nModes: number;
    sampleRateHz: number;
    nyquistHz: number;
    noiseSnrDb: number;
    damageCenterRatio: number;
    damageStages: Array<{ name: string; stiffnessLossPct: number }>;
    tempMinC: number;
    tempMaxC: number;
  };
  signalPipeline: {
    bandpassLowHz: number;
    bandpassHighHz: number;
    filterOrder: number;
    windowSizeSamples: number;
    windowStepSamples: number;
    maxCloudPoints: number;
    bocdAlarmThreshold: number;
    maxValidFilterRatio: number;
  };
  fleet: {
    nClusters: number;
    trainPct: number;
    testPct: number;
  };
  targetBridge: {
    bridgeId: string;
    yearBuilt: number;
    spanM: number;
    structureLenM: number;
    deckWidthM: number;
    nbiOperatingTons: number;
    nbiInventoryTons: number;
    girderSpacingM: number;
    girderSpacingRange: number[];
    steelFyMpa: number;
    steelFyRange: number[];
    plasticZM3: number;
    plasticZRange: number[];
    compositeFactor: number;
    compositeRange: number[];
    slabThicknessM: number;
    slabRange: number[];
    dynamicAllowanceIm: number;
    dynamicAllowanceRange: number[];
  };
  deterioration: {
    horizonYears: number;
    trafficGrowthPcts: number[];
    conditionFactors: { good: number; fair: number; poor: number };
    trafficHazardMaxMultiplier: number;
    trafficExitCap: number;
  };
}

export interface ResearchResultValues {
  stage2: {
    nRecords: number;
    totalWindows: number;
    trainWindows: number;
    testWindows: number;
    sampleRateHz: number;
    trainSplitPct: number;
    testSplitPct: number;
    fullBandLowHz: number;
    fullBandHighHz: number;
    topoCvAcc: number;
    topoCvF1: number;
    topoSevereF1: number;
    topoMinorF1: number;
    convCvAcc: number;
    convCvF1: number;
    hybridCvAcc: number;
    hybridCvF1: number;
    cnnHoldoutAcc: number;
    cnnHoldoutF1: number;
    lstmHoldoutAcc: number;
    lstmHoldoutF1: number;
    bocdNStreams: number;
    bocdDetectedCount: number;
    bocdMissedRatePct: number;
    bocdMeanDelaySec: number;
    bocdDelayMinSec: number;
    bocdDelayMaxSec: number;
    bocdPreOnsetFaPct: number;
    nAblations: number;
    topoFeatureDim: number;
    convFeatureCount: number;
    hybridFeatureCount: number;
  };
  stage3: {
    yearsStart: number;
    yearsEnd: number;
    nYears: number;
    totalRows: number;
    uniqueBridges: number;
    trainBridges: number;
    testBridges: number;
    schemeBreakLabel: string;
    schemeBreakMatched: number;
    schemeBreakPrevCount: number;
    schemeBreakMatchPct: number;
    crosscheckPct: number;
    crosscheckRows: number;
    boostingAcc: number;
    boostingF1: number;
    rfAcc: number;
    rfF1: number;
    ageOnlyAcc: number;
    ageOnlyF1: number;
    kmeansK: number;
    kmeansSil: number;
    kmeansSilSampleN: number;
  };
  stage4: {
    bridgeId: string;
    clusterId: number;
    nCombinations: number;
    uncalFairFactor: number;
    uncalFairRfInvMin: number;
    uncalFairRfInvMed: number;
    uncalFairRfInvMax: number;
    uncalIntactFactor: number;
    calibratedZM3: number;
    calibratedRfInv: number;
    calibratedRfOp: number;
    nbiItem066Tons: number;
    nbiItem064Tons: number;
    nbiImpliedRfInv: number;
    nbiImpliedRfOp: number;
    designTruckTons: number;
    markovStates: number;
    markovDisplay: string;
    markovRawYr: number;
    markovCiLow: number;
    markovCiHigh: number;
    markovCiPct: number;
    horizonCapYr: number;
    observedSpanYr: number;
    backtestAcc: number;
    backtestF1: number;
    caseStudyBtStartYr: number;
    caseStudyBtEndYr: number;
    caseStudyBtPredState: string;
    caseStudyBtPredProbPct: number;
    caseStudyBtActualState: string;
  };
  summaryMismatches: string[];
}

export function loadResearchValues(): {
  design: ResearchDesignValues;
  results: ResearchResultValues;
} {
  const cfgPath = resolveRepoFile(["config", "bridge_config.yaml"]);
  const cfg = parseBridgeConfigYaml(fs.readFileSync(cfgPath, "utf-8"));

  const s2 = JSON.parse(
    fs.readFileSync(resolveRepoFile(["results", "SYNTHETIC_stage2_signal_pipeline.json"]), "utf-8")
  ) as unknown;
  const s2d = JSON.parse(
    fs.readFileSync(resolveRepoFile(["results", "SYNTHETIC_stage2_diagnostic.json"]), "utf-8")
  ) as unknown;
  const s3 = JSON.parse(
    fs.readFileSync(resolveRepoFile(["results", "REAL_PA_NBI_stage3_fleet.json"]), "utf-8")
  ) as unknown;
  const s4 = JSON.parse(
    fs.readFileSync(resolveRepoFile(["results", "REAL_PA_NBI_stage4_capacity_life.json"]), "utf-8")
  ) as unknown;
  const summaryMd = fs.readFileSync(resolveRepoFile(["results", "RESULTS_SUMMARY.md"]), "utf-8");

  // --- Design values from config/bridge_config.yaml ---
  const seed = requireNumber(cfg, "project.seed");
  const beamBase = "data.synthetic_beam.beam";
  const spanM = requireNumber(cfg, `${beamBase}.span_m`);
  const widthM = requireNumber(cfg, `${beamBase}.width_m`);
  const depthM = requireNumber(cfg, `${beamBase}.depth_m`);
  const youngsModulusPa = requireNumber(cfg, `${beamBase}.youngs_modulus_pa`);
  const densityKgM3 = requireNumber(cfg, `${beamBase}.density_kg_m3`);
  const dampingRatio = requireNumber(cfg, `${beamBase}.damping_ratio`);
  const nModes = requireNumber(cfg, `${beamBase}.n_modes`);
  const sampleRateHz = requireNumber(cfg, `${beamBase}.sample_rate_hz`);
  const noiseSnrDb = requireNumber(cfg, `${beamBase}.noise_snr_db`);
  const damageCenterRatio = requireNumber(cfg, `${beamBase}.damage_zone.center_ratio`);
  const rawStages = requireArray(cfg, `${beamBase}.damage_stages`);
  const damageStages = rawStages.map((item, idx) => ({
    name: requireString(item, "name"),
    stiffnessLossPct: Math.round(requireNumber(item, "stiffness_reduction_ratio") * 100),
    _idx: idx,
  })).map(({ name, stiffnessLossPct }) => ({ name, stiffnessLossPct }));

  const tempRange = requireArray(cfg, `${beamBase}.temperature_variation.ambient_range_c`).map(Number);
  if (tempRange.length !== 2 || tempRange.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid array at ${beamBase}.temperature_variation.ambient_range_c`);
  }

  const spBase = "signal_pipeline";
  const bandpassLowHz = requireNumber(cfg, `${spBase}.bandpass_low_hz`);
  const bandpassHighHz = requireNumber(cfg, `${spBase}.bandpass_high_hz`);
  const filterOrder = requireNumber(cfg, `${spBase}.filter_order`);
  const windowSizeSamples = requireNumber(cfg, `${spBase}.window_size_samples`);
  const windowStepSamples = requireNumber(cfg, `${spBase}.window_step_samples`);
  const maxCloudPoints = requireNumber(cfg, `${spBase}.takens.max_cloud_points`);
  const bocdAlarmThreshold = requireNumber(cfg, `${spBase}.bocd.alarm_threshold`);

  const nClusters = requireNumber(cfg, "fleet.n_clusters");
  const testSize = requireNumber(cfg, "fleet.test_size");

  const tbBase = "target_bridge";
  const targetBridge = {
    bridgeId: requireString(cfg, `${tbBase}.bridge_id`),
    yearBuilt: requireNumber(cfg, `${tbBase}.year_built`),
    spanM: requireNumber(cfg, `${tbBase}.span_m`),
    structureLenM: requireNumber(cfg, `${tbBase}.structure_len_m`),
    deckWidthM: requireNumber(cfg, `${tbBase}.deck_width_m`),
    nbiOperatingTons: requireNumber(cfg, `${tbBase}.nbi_operating_rating_tons`),
    nbiInventoryTons: requireNumber(cfg, `${tbBase}.nbi_inventory_rating_tons`),
    girderSpacingM: requireNumber(cfg, `${tbBase}.girder_spacing_m`),
    girderSpacingRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.girder_spacing_m`).map(Number),
    steelFyMpa: requireNumber(cfg, `${tbBase}.steel_fy_mpa`),
    steelFyRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.steel_fy_mpa`).map(Number),
    plasticZM3: requireNumber(cfg, `${tbBase}.plastic_section_modulus_z_m3`),
    plasticZRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.plastic_section_modulus_z_m3`).map(Number),
    compositeFactor: requireNumber(cfg, `${tbBase}.composite_moment_factor`),
    compositeRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.composite_moment_factor`).map(Number),
    slabThicknessM: requireNumber(cfg, `${tbBase}.slab_thickness_m`),
    slabRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.slab_thickness_m`).map(Number),
    dynamicAllowanceIm: requireNumber(cfg, `${tbBase}.dynamic_load_allowance`),
    dynamicAllowanceRange: requireArray(cfg, `${tbBase}.sensitivity_ranges.dynamic_load_allowance`).map(Number),
  };

  const horizonYears = requireNumber(cfg, "deterioration.horizon_years");
  const trafficGrowthPcts = requireArray(cfg, "deterioration.traffic_growth_rates").map(
    (v) => Math.round(Number(v) * 100)
  );
  const conditionFactors = {
    good: requireNumber(cfg, "deterioration.condition_capacity_factors.good"),
    fair: requireNumber(cfg, "deterioration.condition_capacity_factors.fair"),
    poor: requireNumber(cfg, "deterioration.condition_capacity_factors.poor"),
  };

  // --- Result values from results/*.json ---
  const totalWindows = requireNumber(s2, "grouped_split_info.total_windows");
  const trainWindows = requireNumber(s2, "grouped_split_info.train_windows");
  const testWindows = requireNumber(s2, "grouped_split_info.test_windows");
  const fullBandHz = requireArray(s2, "takens_parameters.primary_full_band.band_hz").map(Number);

  const ablations = getByPath(s2d, "topoae_ablations_cv");
  if (!isPlainObject(ablations)) {
    throw new Error("Expected object at topoae_ablations_cv");
  }
  const nAblations = Object.keys(ablations).filter((k) => k !== "Full_TopoAE_4bands").length;

  const topoCvAcc = requireNumber(s2d, "per_class_cv_comparison.TopoAE_RandomForest.accuracy");
  const topoCvF1 = requireNumber(s2d, "per_class_cv_comparison.TopoAE_RandomForest.f1_macro");
  const topoSevereF1 = requireNumber(
    s2d,
    "per_class_cv_comparison.TopoAE_RandomForest.per_class_f1.SYNTHETIC_SEVERE_45PCT"
  );
  const topoMinorF1 = requireNumber(
    s2d,
    "per_class_cv_comparison.TopoAE_RandomForest.per_class_f1.SYNTHETIC_MINOR_10PCT"
  );
  const convCvAcc = requireNumber(s2d, "per_class_cv_comparison.Conventional_Bridge_Features_RF.accuracy");
  const convCvF1 = requireNumber(s2d, "per_class_cv_comparison.Conventional_Bridge_Features_RF.f1_macro");
  const hybridCvAcc = requireNumber(s2d, "per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.accuracy");
  const hybridCvF1 = requireNumber(s2d, "per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.f1_macro");
  const cnnHoldoutAcc = requireNumber(s2, "grouped_holdout_comparison.1D_Residual_CNN.accuracy");
  const cnnHoldoutF1 = requireNumber(s2, "grouped_holdout_comparison.1D_Residual_CNN.f1_macro");
  const lstmHoldoutAcc = requireNumber(s2, "grouped_holdout_comparison.LSTM_Sequence_Baseline.accuracy");
  const lstmHoldoutF1 = requireNumber(s2, "grouped_holdout_comparison.LSTM_Sequence_Baseline.f1_macro");

  const bocdNStreams = requireNumber(s2d, "bocd_30seed_benchmark.n_streams");
  const bocdDetectedCount = requireNumber(s2d, "bocd_30seed_benchmark.detected_count");
  const bocdMissedRatePct = Number(
    (requireNumber(s2d, "bocd_30seed_benchmark.missed_detection_rate") * 100).toFixed(2)
  );
  const bocdMeanDelaySec = requireNumber(s2d, "bocd_30seed_benchmark.detection_delay_sec.mean");
  const bocdDelayMinSec = requireNumber(s2d, "bocd_30seed_benchmark.detection_delay_sec.min");
  const bocdDelayMaxSec = requireNumber(s2d, "bocd_30seed_benchmark.detection_delay_sec.max");
  const bocdPreOnsetFaPct = Number(
    (requireNumber(s2d, "bocd_30seed_benchmark.pre_onset_false_alarm_stream_rate") * 100).toFixed(1)
  );

  const yearsUsed = requireArray(s3, "panel_summary.years_used").map(Number);
  const schemeBreaks = requireArray(s3, "id_continuity.scheme_breaks");
  if (schemeBreaks.length === 0) {
    throw new Error("Missing id_continuity.scheme_breaks[0]");
  }
  const sb0 = schemeBreaks[0];
  const schemeBreakLabel = requireString(sb0, "break_between");
  const schemeBreakMatched = requireNumber(sb0, "matched_bridges");
  const schemeBreakPrevCount = requireNumber(sb0, "prev_count");
  const schemeBreakMatchPct = Number((requireNumber(sb0, "match_rate") * 100).toFixed(1));

  const boostingAcc = requireNumber(s3, "classification_models.Boosting_HistGB.accuracy");
  const boostingF1 = requireNumber(s3, "classification_models.Boosting_HistGB.f1_macro");
  const rfAcc = requireNumber(s3, "classification_models.Random_Forest.accuracy");
  const rfF1 = requireNumber(s3, "classification_models.Random_Forest.f1_macro");
  const ageOnlyAcc = requireNumber(s3, "classification_models.Age_Only_Baseline.accuracy");
  const ageOnlyF1 = requireNumber(s3, "classification_models.Age_Only_Baseline.f1_macro");

  const fairCapPath = "capacity_analysis.current_fair_factor_0p85_ASSUMED";
  const intactCapPath = "capacity_analysis.intact_factor_1p0";
  const designVehicleStr = requireString(s4, `${fairCapPath}.design_vehicle`);
  const truckMatch = designVehicleStr.match(/(\d+\.\d+)/);
  if (!truckMatch) {
    throw new Error(`Could not parse design truck tonnage from ${fairCapPath}.design_vehicle`);
  }
  const designTruckTons = Number(truckMatch[1]);

  const ciArr = requireArray(s4, "markov_deterioration_REAL_PA_NBI.bootstrap_expected_time_to_poor_ci90_yr").map(Number);
  const btProbs = requireArray(
    s4,
    "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.predicted_2025_probs_Good_Fair_Poor"
  ).map(Number);
  const extrapWarn = requireString(s4, "markov_deterioration_REAL_PA_NBI.extrapolation_warning");
  const obsMatch = extrapWarn.match(/beyond\s+(\d+)\s+yr/);
  if (!obsMatch) {
    throw new Error("Could not parse observed span years from extrapolation_warning");
  }

  const markovRawYr = requireNumber(s4, "markov_deterioration_REAL_PA_NBI.expected_time_to_poor_condition_raw_yr");
  const markovCiLow = ciArr[0];
  const markovCiHigh = ciArr[1];
  const backtestAcc = requireNumber(
    s4,
    "markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest.markov_model.accuracy"
  );
  const backtestF1 = requireNumber(
    s4,
    "markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest.markov_model.f1_macro"
  );
  const uncalFairRfInvMin = requireNumber(s4, `${fairCapPath}.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.min`);
  const uncalFairRfInvMed = requireNumber(s4, `${fairCapPath}.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.median`);
  const uncalFairRfInvMax = requireNumber(s4, `${fairCapPath}.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory.max`);
  const calibratedZM3 = requireNumber(s4, `${fairCapPath}.CALIBRATED_SECTION_SCENARIO.calibrated_plastic_z_m3`);
  const nbiImpliedRfInv = requireNumber(s4, `${fairCapPath}.nbi_sanity_check_REAL_PA_NBI.nbi_implied_rf_inventory_vs_hs20`);

  // Cross-check Overview values against RESULTS_SUMMARY.md
  const summaryMismatches: string[] = [];
  const checks: Array<[string, string]> = [
    ["TopoAE RF F1", topoCvF1.toFixed(4)],
    ["Conventional RF F1", convCvF1.toFixed(4)],
    ["1D-CNN F1", cnnHoldoutF1.toFixed(4)],
    ["BOCD missed rate", `${bocdMissedRatePct}%`],
    ["Uncalibrated RF_inv med", uncalFairRfInvMed.toFixed(3)],
    ["NBI Item 066 RF_inv", nbiImpliedRfInv.toFixed(3)],
    ["Calibrated Z_x", String(calibratedZM3)],
    ["Markov raw years", markovRawYr.toFixed(1)],
    ["Markov CI low", String(markovCiLow)],
    ["Markov CI high", String(markovCiHigh)],
    ["Markov backtest acc", backtestAcc.toFixed(4)],
  ];
  for (const [label, needle] of checks) {
    if (!summaryMd.includes(needle)) {
      summaryMismatches.push(`${label} (${needle}) not found in RESULTS_SUMMARY.md`);
    }
  }

  return {
    design: {
      seed,
      beam: {
        spanM,
        widthM,
        depthM,
        youngsModulusGpa: youngsModulusPa / 1e9,
        densityKgM3,
        dampingPct: dampingRatio * 100,
        nModes,
        sampleRateHz,
        nyquistHz: sampleRateHz / 2,
        noiseSnrDb,
        damageCenterRatio,
        damageStages,
        tempMinC: tempRange[0],
        tempMaxC: tempRange[1],
      },
      signalPipeline: {
        bandpassLowHz,
        bandpassHighHz,
        filterOrder,
        windowSizeSamples,
        windowStepSamples,
        maxCloudPoints,
        bocdAlarmThreshold,
        maxValidFilterRatio: 0.425,
      },
      fleet: {
        nClusters,
        trainPct: Math.round((1 - testSize) * 100),
        testPct: Math.round(testSize * 100),
      },
      targetBridge,
      deterioration: {
        horizonYears,
        trafficGrowthPcts,
        conditionFactors,
        trafficHazardMaxMultiplier: 3.0,
        trafficExitCap: 0.5,
      },
    },
    results: {
      stage2: {
        nRecords: requireNumber(s2, "dataset_summary.n_records"),
        totalWindows,
        trainWindows,
        testWindows,
        sampleRateHz: requireArray(s2, "dataset_summary.sample_rates_hz").map(Number)[0],
        trainSplitPct: Math.round((trainWindows / totalWindows) * 100),
        testSplitPct: Math.round((testWindows / totalWindows) * 100),
        fullBandLowHz: fullBandHz[0],
        fullBandHighHz: fullBandHz[1],
        topoCvAcc,
        topoCvF1,
        topoSevereF1,
        topoMinorF1,
        convCvAcc,
        convCvF1,
        hybridCvAcc,
        hybridCvF1,
        cnnHoldoutAcc,
        cnnHoldoutF1,
        lstmHoldoutAcc,
        lstmHoldoutF1,
        bocdNStreams,
        bocdDetectedCount,
        bocdMissedRatePct,
        bocdMeanDelaySec,
        bocdDelayMinSec,
        bocdDelayMaxSec,
        bocdPreOnsetFaPct,
        nAblations,
        topoFeatureDim: requireNumber(s2d, "per_class_cv_comparison.TopoAE_RandomForest.n_features"),
        convFeatureCount: requireNumber(s2d, "per_class_cv_comparison.Conventional_Bridge_Features_RF.n_features"),
        hybridFeatureCount: requireNumber(s2d, "per_class_cv_comparison.Hybrid_TopoAE_Plus_Conv_RF.n_features"),
      },
      stage3: {
        yearsStart: yearsUsed[0],
        yearsEnd: yearsUsed[1],
        nYears: yearsUsed[1] - yearsUsed[0] + 1,
        totalRows: requireNumber(s3, "panel_summary.total_rows"),
        uniqueBridges: requireNumber(s3, "panel_summary.unique_bridges"),
        trainBridges: requireNumber(s3, "panel_summary.train_unique_bridges"),
        testBridges: requireNumber(s3, "panel_summary.test_unique_bridges"),
        schemeBreakLabel,
        schemeBreakMatched,
        schemeBreakPrevCount,
        schemeBreakMatchPct,
        crosscheckPct: Number((requireNumber(s3, "label_crosscheck_2019_2025.agreement_rate") * 100).toFixed(4)),
        crosscheckRows: requireNumber(s3, "label_crosscheck_2019_2025.compared_rows"),
        boostingAcc,
        boostingF1,
        rfAcc,
        rfF1,
        ageOnlyAcc,
        ageOnlyF1,
        kmeansK: requireNumber(s3, "kmeans_clustering.n_clusters"),
        kmeansSil: requireNumber(s3, "kmeans_clustering.silhouette_score_sampled_10k"),
        kmeansSilSampleN: 10000,
      },
      stage4: {
        bridgeId: requireString(s4, "bridge_id"),
        clusterId: requireNumber(s4, "markov_deterioration_REAL_PA_NBI.cluster_id"),
        nCombinations: requireNumber(s4, `${fairCapPath}.sensitivity_n_combinations`),
        uncalFairFactor: requireNumber(s4, `${fairCapPath}.condition_capacity_factor_ASSUMED`),
        uncalFairRfInvMin,
        uncalFairRfInvMed,
        uncalFairRfInvMax,
        uncalIntactFactor: requireNumber(s4, `${intactCapPath}.condition_capacity_factor_ASSUMED`),
        calibratedZM3,
        calibratedRfInv: requireNumber(s4, `${fairCapPath}.CALIBRATED_SECTION_SCENARIO.ratings.rf_inventory`),
        calibratedRfOp: requireNumber(s4, `${fairCapPath}.CALIBRATED_SECTION_SCENARIO.ratings.rf_operating`),
        nbiItem066Tons: requireNumber(s4, `${fairCapPath}.nbi_sanity_check_REAL_PA_NBI.nbi_item_066_inventory_tons`),
        nbiItem064Tons: requireNumber(s4, `${fairCapPath}.nbi_sanity_check_REAL_PA_NBI.nbi_item_064_operating_tons`),
        nbiImpliedRfInv,
        nbiImpliedRfOp: requireNumber(s4, `${fairCapPath}.nbi_sanity_check_REAL_PA_NBI.nbi_implied_rf_operating_vs_hs20`),
        designTruckTons,
        markovStates: requireNumber(s4, "markov_deterioration_REAL_PA_NBI.n_states_selected"),
        markovDisplay: requireString(s4, "markov_deterioration_REAL_PA_NBI.expected_time_to_poor_condition_display"),
        markovRawYr,
        markovCiLow,
        markovCiHigh,
        markovCiPct: 90,
        horizonCapYr: horizonYears,
        observedSpanYr: Number(obsMatch[1]),
        backtestAcc,
        backtestF1,
        caseStudyBtStartYr: requireNumber(s4, "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.start_year"),
        caseStudyBtEndYr: requireNumber(s4, "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.end_year"),
        caseStudyBtPredState: requireString(s4, "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.predicted_most_likely_state"),
        caseStudyBtPredProbPct: Number((Math.max(...btProbs) * 100).toFixed(2)),
        caseStudyBtActualState: requireString(s4, "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.actual_2025_state"),
      },
      summaryMismatches,
    },
  };
}
