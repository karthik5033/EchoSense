import fs from "fs";
import path from "path";

export interface CaseStudyData {
  bridgeId: string;
  disclaimerCode: string;
  footerDisclaimer: string;
  bridgeFacts: {
    yearBuilt: number;
    ageIn2025: number;
    material: string;
    mainUnitSpans: number;
    spansLabel: string;
    maxSpanM: number;
    structureLenM: number;
    deckWidthM: number;
    conditionState: string;
    lowestRating: number;
    panelStartYear: number;
    panelEndYear: number;
    adt: number;
    truckPct: number;
    truckAdt: number;
    latDeg: number | null;
    lonDeg: number | null;
    latRawDms: string | null;
    lonRawDms: string | null;
    sourcePaths: string[];
  };
  loadCapacity: {
    conditionFactor: number;
    uncalibratedRfInvMin: number;
    uncalibratedRfInvMedian: number;
    uncalibratedRfInvMax: number;
    uncalibratedConclusion: string;
    calibratedRfInv: number;
    calibratedPlasticZM3: number;
    nbiItem066Tons: number;
    nbiImpliedRfInv: number;
    nbiItemLabel: string;
    designTruckTonsText: string;
    thresholdRf: number;
    thresholdLabel: string;
    scaleTicks: number[];
    sourcePath: string;
  };
  trafficGrowthMargin: {
    rows: Array<{
      growthPct: number;
      yearsUntilMarginReachesOne: string;
      calibratedYearsUntilRfLtOne: string;
      pPoor50Yr: number;
    }>;
    missingMarginKeyNote: string;
    marginColumnLabel: string;
    horizonSuffixLabel: string;
    sourcePath: string;
  };
  timeToPoorCondition: {
    clusterId: number;
    horizonCapYears: number;
    isAboveHorizonCap: boolean;
    headlineText: string;
    displayString: string;
    rawYears: number;
    ci90LowYears: number;
    ci90HighYears: number;
    ciLevelPct: number;
    extrapolationWarning: string;
    sourcePath: string;
  };
  maintenanceCost: {
    message: string;
    sourcePath: string;
  };
  backTest: {
    testBridgeCount: number;
    markovStates: number;
    markovAccuracy: number;
    markovMacroF1: number;
    markovLogLoss: number;
    persistenceAccuracy: number;
    persistenceMacroF1: number;
    summaryVerified: boolean;
    sourcePath: string;
  };
}

type JsonObj = Record<string, unknown>;

function isPlainObject(v: unknown): v is JsonObj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function getByPath(root: unknown, keyPath: string): unknown {
  const parts = keyPath.split(".");
  let cur: unknown = root;
  for (const part of parts) {
    if (!isPlainObject(cur) || !(part in cur)) {
      throw new Error(`Missing required JSON key path: ${keyPath}`);
    }
    cur = cur[part];
  }
  return cur;
}

function requireString(root: unknown, keyPath: string): string {
  const v = getByPath(root, keyPath);
  if (typeof v !== "string" || v.length === 0) {
    throw new Error(`Expected non-empty string at JSON key path: ${keyPath}`);
  }
  return v;
}

function requireNumber(root: unknown, keyPath: string): number {
  const v = getByPath(root, keyPath);
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(`Expected finite number at JSON key path: ${keyPath}`);
  }
  return v;
}

function requireArray(root: unknown, keyPath: string): unknown[] {
  const v = getByPath(root, keyPath);
  if (!Array.isArray(v)) {
    throw new Error(`Expected array at JSON key path: ${keyPath}`);
  }
  return v;
}

function resolveRepoResultsDir(): string {
  const direct = path.resolve(process.cwd(), "results");
  if (fs.existsSync(direct)) return direct;
  return path.resolve(process.cwd(), "..", "results");
}

function resolveNbiPa2025Path(): string | null {
  const candidates = [
    path.resolve(process.cwd(), "storage", "datasets", "nbi", "PA_2025.txt"),
    path.resolve(process.cwd(), "..", "storage", "datasets", "nbi", "PA_2025.txt"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function parseNbiDms(raw: string, isLon: boolean): number | null {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const val = Number(digits);
  if (!Number.isFinite(val) || val <= 0) return null;
  const secHundredths = val % 10000;
  const rem = Math.floor(val / 10000);
  const minutes = rem % 100;
  const degrees = Math.floor(rem / 100);
  const maxDeg = isLon ? 180 : 90;
  if (minutes >= 60 || secHundredths >= 6000 || degrees <= 0 || degrees > maxDeg) {
    return null;
  }
  const dec = degrees + minutes / 60.0 + secHundredths / 100.0 / 3600.0;
  return isLon ? -dec : dec;
}

function lookupBridgeCoordsFromPa2025(
  pa2025Path: string | null,
  bridgeId: string
): { latDeg: number | null; lonDeg: number | null; latRaw: string | null; lonRaw: string | null } {
  if (!pa2025Path) {
    return { latDeg: null, lonDeg: null, latRaw: null, lonRaw: null };
  }
  const [stateTarget, structTarget] = bridgeId.split("_");
  if (!stateTarget || !structTarget) {
    return { latDeg: null, lonDeg: null, latRaw: null, lonRaw: null };
  }
  const text = fs.readFileSync(pa2025Path, "latin1");
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) {
    return { latDeg: null, lonDeg: null, latRaw: null, lonRaw: null };
  }
  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const idxState = headers.indexOf("STATE_CODE_001");
  const idxStruct = headers.indexOf("STRUCTURE_NUMBER_008");
  const idxLat = headers.indexOf("LAT_016");
  const idxLon = headers.indexOf("LONG_017");
  if (idxState < 0 || idxStruct < 0 || idxLat < 0 || idxLon < 0) {
    return { latDeg: null, lonDeg: null, latRaw: null, lonRaw: null };
  }

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.includes(structTarget)) continue;
    const cols = line.split(",");
    const st = (cols[idxState] ?? "").trim().replace(/^"|"$/g, "");
    const sn = (cols[idxStruct] ?? "").trim().replace(/^"|"$/g, "");
    if (st === stateTarget && sn === structTarget) {
      const latRaw = (cols[idxLat] ?? "").trim().replace(/^"|"$/g, "");
      const lonRaw = (cols[idxLon] ?? "").trim().replace(/^"|"$/g, "");
      return {
        latDeg: parseNbiDms(latRaw, false),
        lonDeg: parseNbiDms(lonRaw, true),
        latRaw,
        lonRaw,
      };
    }
  }
  return { latDeg: null, lonDeg: null, latRaw: null, lonRaw: null };
}

export interface CaseStudySourceOverrides {
  stage4Json?: unknown;
  stage3Json?: unknown;
  resultsSummaryMd?: string;
  pa2025Path?: string | null;
}

export function loadCaseStudyData(overrides?: CaseStudySourceOverrides): CaseStudyData {
  const resultsDir = resolveRepoResultsDir();

  const s4: unknown =
    overrides?.stage4Json !== undefined
      ? overrides.stage4Json
      : JSON.parse(
          fs.readFileSync(
            path.join(resultsDir, "REAL_PA_NBI_stage4_capacity_life.json"),
            "utf-8"
          )
        );

  const s3: unknown =
    overrides?.stage3Json !== undefined
      ? overrides.stage3Json
      : JSON.parse(
          fs.readFileSync(
            path.join(resultsDir, "REAL_PA_NBI_stage3_fleet.json"),
            "utf-8"
          )
        );

  const summaryMd: string =
    overrides?.resultsSummaryMd !== undefined
      ? overrides.resultsSummaryMd
      : fs.readFileSync(path.join(resultsDir, "RESULTS_SUMMARY.md"), "utf-8");

  const bridgeId = requireString(s4, "bridge_id");
  const disclaimerCode = requireString(s4, "disclaimer");

  const yearBuilt = requireNumber(s4, "bridge_2025_state_REAL_PA_NBI.year_built");
  const ageIn2025 = requireNumber(s4, "bridge_2025_state_REAL_PA_NBI.age_in_2025");
  const conditionState = requireString(s4, "bridge_2025_state_REAL_PA_NBI.condition_state");
  const lowestRating = requireNumber(s4, "bridge_2025_state_REAL_PA_NBI.lowest_rating");

  const panelStartYear = requireNumber(
    s4,
    "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.start_year"
  );
  const panelEndYear = requireNumber(
    s4,
    "markov_deterioration_REAL_PA_NBI.case_study_backtest_2011_to_2025.end_year"
  );

  const fairBase = "capacity_analysis.current_fair_factor_0p85_ASSUMED";
  const maxSpanM = requireNumber(s4, `${fairBase}.span_m_REAL_PA_NBI`);
  const conditionFactor = requireNumber(s4, `${fairBase}.condition_capacity_factor_ASSUMED`);
  const adt = requireNumber(s4, `${fairBase}.traffic_and_truck_margin.current_adt_REAL_PA_NBI`);
  const truckAdt = requireNumber(
    s4,
    `${fairBase}.traffic_and_truck_margin.current_truck_adt_REAL_PA_NBI`
  );

  // Geometry & material details from Stage 3 top10 bridge inventory
  const top10 = requireArray(s3, "top10_longest_history_pa_bridges");
  const matchedBridge = top10.find(
    (entry) => isPlainObject(entry) && entry.bridge_id === bridgeId
  );
  if (!matchedBridge) {
    throw new Error(
      `Missing bridge_id ${bridgeId} in REAL_PA_NBI_stage3_fleet.json -> top10_longest_history_pa_bridges`
    );
  }
  const material = requireString(matchedBridge, "material");
  const structureLenM = requireNumber(matchedBridge, "structure_len_m");
  const deckWidthM = requireNumber(matchedBridge, "deck_width_m");
  const mainUnitSpans = requireNumber(matchedBridge, "main_unit_spans");
  const truckPct = requireNumber(matchedBridge, "truck_pct");

  const pa2025Path =
    overrides?.pa2025Path !== undefined ? overrides.pa2025Path : resolveNbiPa2025Path();
  const coords = lookupBridgeCoordsFromPa2025(pa2025Path, bridgeId);

  // Block 2: Fair condition (0.85) only — NEVER intact_factor_1p0
  const uncalBase = `${fairBase}.sensitivity_ranges_ASSUMED_uncalibrated.rf_inventory`;
  const uncalibratedRfInvMin = requireNumber(s4, `${uncalBase}.min`);
  const uncalibratedRfInvMedian = requireNumber(s4, `${uncalBase}.median`);
  const uncalibratedRfInvMax = requireNumber(s4, `${uncalBase}.max`);
  const uncalibratedConclusion = requireString(s4, `${fairBase}.uncalibrated_conclusion`);

  const calBase = `${fairBase}.CALIBRATED_SECTION_SCENARIO`;
  const calibratedRfInv = requireNumber(s4, `${calBase}.ratings.rf_inventory`);
  const calibratedPlasticZM3 = requireNumber(s4, `${calBase}.calibrated_plastic_z_m3`);

  const nbiBase = `${fairBase}.nbi_sanity_check_REAL_PA_NBI`;
  const nbiItem066Tons = requireNumber(s4, `${nbiBase}.nbi_item_066_inventory_tons`);
  const nbiImpliedRfInv = requireNumber(s4, `${nbiBase}.nbi_implied_rf_inventory_vs_hs20`);
  const fhwaRule = requireString(s4, `${nbiBase}.fhwa_coding_guide_rule`);
  const designTruckMatch = fhwaRule.match(/HS 20-44 \(([^)]+)\)/);
  const designTruckTonsText = designTruckMatch ? designTruckMatch[1] : fhwaRule;

  // Block 3: Traffic growth scenarios
  const rawScenarios = requireArray(s4, "traffic_growth_scenarios");
  if (rawScenarios.length === 0) {
    throw new Error("Missing entries in JSON key path: traffic_growth_scenarios");
  }
  const hasExplicitMarginYearsKey = rawScenarios.some(
    (item) => isPlainObject(item) && "years_until_traffic_growth_margin_reaches_1" in item
  );
  const trafficRows = rawScenarios.map((item, idx) => {
    const prefix = `traffic_growth_scenarios[${idx}]`;
    const growthPct = requireNumber(item, "annual_traffic_growth_pct");
    const pPoor50Yr = requireNumber(item, "p_poor_50yr");
    const calRaw = getByPath(item, "calibrated_years_until_eff_rf_inv_lt_1");
    const calibratedYearsUntilRfLtOne =
      typeof calRaw === "string" || typeof calRaw === "number"
        ? String(calRaw)
        : (() => {
            throw new Error(`Invalid type at ${prefix}.calibrated_years_until_eff_rf_inv_lt_1`);
          })();
    const marginRaw = isPlainObject(item)
      ? item["years_until_traffic_growth_margin_reaches_1"]
      : undefined;
    const yearsUntilMarginReachesOne =
      typeof marginRaw === "string" || typeof marginRaw === "number"
        ? String(marginRaw)
        : "not computed in results";

    return {
      growthPct,
      yearsUntilMarginReachesOne,
      calibratedYearsUntilRfLtOne,
      pPoor50Yr,
    };
  });

  // Block 4: Time to Poor condition
  const mkBase = "markov_deterioration_REAL_PA_NBI";
  const clusterId = requireNumber(s4, `${mkBase}.cluster_id`);
  const displayString = requireString(s4, `${mkBase}.expected_time_to_poor_condition_display`);
  const rawYears = requireNumber(s4, `${mkBase}.expected_time_to_poor_condition_raw_yr`);
  const ciArr = requireArray(s4, `${mkBase}.bootstrap_expected_time_to_poor_ci90_yr`);
  if (ciArr.length !== 2 || typeof ciArr[0] !== "number" || typeof ciArr[1] !== "number") {
    throw new Error(`Expected 2-number tuple at JSON key path: ${mkBase}.bootstrap_expected_time_to_poor_ci90_yr`);
  }
  const extrapolationWarning = requireString(s4, `${mkBase}.extrapolation_warning`);
  const horizonYearsArr = requireArray(s4, `${mkBase}.poor_probability_curve_0pct_growth.years`);
  const horizonCapYears = Number(horizonYearsArr[horizonYearsArr.length - 1]);
  if (!Number.isFinite(horizonCapYears)) {
    throw new Error(`Invalid horizon years at ${mkBase}.poor_probability_curve_0pct_growth.years`);
  }
  const isAboveHorizonCap = rawYears > horizonCapYears;
  const headlineText = isAboveHorizonCap
    ? `More than ${horizonCapYears} years (extrapolated)`
    : `${rawYears} years`;

  // Block 6: Back-test
  const btBase = "markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest";
  const testBridgeCount = requireNumber(s4, `${btBase}.n_non_rehab_test_bridges`);
  const markovStates = requireNumber(s4, `${btBase}.markov_model.n_states`);
  const markovAccuracy = requireNumber(s4, `${btBase}.markov_model.accuracy`);
  const markovMacroF1 = requireNumber(s4, `${btBase}.markov_model.f1_macro`);
  const markovLogLoss = requireNumber(s4, `${btBase}.markov_model.log_loss`);
  const persistenceAccuracy = requireNumber(s4, `${btBase}.naive_persistence.accuracy`);
  const persistenceMacroF1 = requireNumber(s4, `${btBase}.naive_persistence.f1_macro`);
  const summaryVerified =
    summaryMd.includes(String(markovAccuracy)) && summaryMd.includes(String(markovMacroF1));

  const scaleMax = Math.ceil(Math.max(calibratedRfInv, uncalibratedRfInvMax, 2.5));
  const scaleTicks = Array.from({ length: scaleMax + 1 }, (_, i) => i);

  return {
    bridgeId,
    disclaimerCode,
    footerDisclaimer: `Classifier of current condition trained on Pennsylvania NBI ${panelStartYear}-${panelEndYear}. Not a structural assessment and not a forecast.`,
    bridgeFacts: {
      yearBuilt,
      ageIn2025,
      material,
      mainUnitSpans,
      spansLabel: mainUnitSpans === 1 ? "single span" : `${mainUnitSpans} spans`,
      maxSpanM,
      structureLenM,
      deckWidthM,
      conditionState,
      lowestRating,
      panelStartYear,
      panelEndYear,
      adt,
      truckPct,
      truckAdt,
      latDeg: coords.latDeg,
      lonDeg: coords.lonDeg,
      latRawDms: coords.latRaw,
      lonRawDms: coords.lonRaw,
      sourcePaths: [
        "REAL_PA_NBI_stage4_capacity_life.json -> bridge_2025_state_REAL_PA_NBI, capacity_analysis.current_fair_factor_0p85_ASSUMED",
        "REAL_PA_NBI_stage3_fleet.json -> top10_longest_history_pa_bridges[42_000000000014901]",
        "storage/datasets/nbi/PA_2025.txt -> LAT_016, LONG_017 (not stored in results/*.json)",
      ],
    },
    loadCapacity: {
      conditionFactor,
      uncalibratedRfInvMin,
      uncalibratedRfInvMedian,
      uncalibratedRfInvMax,
      uncalibratedConclusion,
      calibratedRfInv,
      calibratedPlasticZM3,
      nbiItem066Tons,
      nbiImpliedRfInv,
      nbiItemLabel: "PennDOT rating (NBI item 066)",
      designTruckTonsText,
      thresholdRf: 1,
      thresholdLabel: "1.0 = meets design truck",
      scaleTicks,
      sourcePath:
        "REAL_PA_NBI_stage4_capacity_life.json -> capacity_analysis.current_fair_factor_0p85_ASSUMED",
    },
    trafficGrowthMargin: {
      rows: trafficRows,
      missingMarginKeyNote: hasExplicitMarginYearsKey
        ? ""
        : "Key years_until_traffic_growth_margin_reaches_1 is absent in traffic_growth_scenarios (only calibrated_years_until_eff_rf_inv_lt_1 is stored).",
      marginColumnLabel: "Years until traffic-growth margin reaches 1.0",
      horizonSuffixLabel: `P(Poor) @ yr ${horizonCapYears}`,
      sourcePath:
        "REAL_PA_NBI_stage4_capacity_life.json -> traffic_growth_scenarios",
    },
    timeToPoorCondition: {
      clusterId,
      horizonCapYears,
      isAboveHorizonCap,
      headlineText,
      displayString,
      rawYears,
      ci90LowYears: ciArr[0],
      ci90HighYears: ciArr[1],
      ciLevelPct: 90,
      extrapolationWarning,
      sourcePath:
        "REAL_PA_NBI_stage4_capacity_life.json -> markov_deterioration_REAL_PA_NBI",
    },
    maintenanceCost: {
      message: "Not computed. This project has no cost data.",
      sourcePath: "N/A (no cost fields in REAL_PA_NBI_stage4_capacity_life.json)",
    },
    backTest: {
      testBridgeCount,
      markovStates,
      markovAccuracy,
      markovMacroF1,
      markovLogLoss,
      persistenceAccuracy,
      persistenceMacroF1,
      summaryVerified,
      sourcePath:
        "REAL_PA_NBI_stage4_capacity_life.json -> markov_model_selection_and_persistence_backtest.multi_year_heldout_backtest & RESULTS_SUMMARY.md",
    },
  };
}
