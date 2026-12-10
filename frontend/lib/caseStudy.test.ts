import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { loadCaseStudyData } from "./caseStudy.ts";

function cloneJson<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

test("loadCaseStudyData loads all required fields from repo JSONs", () => {
  const data = loadCaseStudyData();
  assert.equal(data.bridgeId, "42_000000000014901");
  assert.equal(data.bridgeFacts.yearBuilt, 1975);
  assert.equal(data.bridgeFacts.material, "Steel");
  assert.equal(data.loadCapacity.conditionFactor, 0.85);
  assert.equal(data.loadCapacity.uncalibratedRfInvMin, 0.064);
  assert.equal(data.loadCapacity.uncalibratedRfInvMedian, 0.681);
  assert.equal(data.loadCapacity.uncalibratedRfInvMax, 2.109);
  assert.equal(data.loadCapacity.calibratedRfInv, 1.751);
  assert.equal(data.trafficGrowthMargin.rows.length, 3);
  assert.equal(data.timeToPoorCondition.rawYears, 82.62);
  assert.equal(data.backTest.testBridgeCount, 258);
  assert.equal(data.backTest.markovAccuracy, 0.8217);
  assert.equal(data.backTest.persistenceAccuracy, 0.8217);
  assert.equal(data.backTest.summaryVerified, true);
});

test("loadCaseStudyData throws if any required JSON key path is missing", () => {
  const resultsDir = path.resolve(process.cwd(), "results");
  const baseResults = fs.existsSync(resultsDir)
    ? resultsDir
    : path.resolve(process.cwd(), "..", "results");

  const s4 = JSON.parse(
    fs.readFileSync(path.join(baseResults, "REAL_PA_NBI_stage4_capacity_life.json"), "utf-8")
  ) as Record<string, unknown>;
  const s3 = JSON.parse(
    fs.readFileSync(path.join(baseResults, "REAL_PA_NBI_stage3_fleet.json"), "utf-8")
  ) as Record<string, unknown>;
  const md = fs.readFileSync(path.join(baseResults, "RESULTS_SUMMARY.md"), "utf-8");

  const s4MissingYearBuilt = cloneJson(s4);
  delete (s4MissingYearBuilt.bridge_2025_state_REAL_PA_NBI as Record<string, unknown>).year_built;
  assert.throws(
    () => loadCaseStudyData({ stage4Json: s4MissingYearBuilt, stage3Json: s3, resultsSummaryMd: md }),
    /bridge_2025_state_REAL_PA_NBI\.year_built/
  );

  const s4MissingFairCap = cloneJson(s4);
  delete (s4MissingFairCap.capacity_analysis as Record<string, unknown>).current_fair_factor_0p85_ASSUMED;
  assert.throws(
    () => loadCaseStudyData({ stage4Json: s4MissingFairCap, stage3Json: s3, resultsSummaryMd: md }),
    /capacity_analysis\.current_fair_factor_0p85_ASSUMED/
  );

  const s4MissingCi = cloneJson(s4);
  delete (s4MissingCi.markov_deterioration_REAL_PA_NBI as Record<string, unknown>)
    .bootstrap_expected_time_to_poor_ci90_yr;
  assert.throws(
    () => loadCaseStudyData({ stage4Json: s4MissingCi, stage3Json: s3, resultsSummaryMd: md }),
    /bootstrap_expected_time_to_poor_ci90_yr/
  );

  const s4MissingBacktest = cloneJson(s4);
  delete (
    s4MissingBacktest.markov_model_selection_and_persistence_backtest as Record<string, unknown>
  ).multi_year_heldout_backtest;
  assert.throws(
    () => loadCaseStudyData({ stage4Json: s4MissingBacktest, stage3Json: s3, resultsSummaryMd: md }),
    /multi_year_heldout_backtest/
  );
});
