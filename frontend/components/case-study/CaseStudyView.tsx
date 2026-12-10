"use client";

import React from "react";
import type { CaseStudyData } from "@/lib/caseStudy";

const PA_BOUNDS = {
  minLon: -80.52,
  maxLon: -74.69,
  minLat: 39.72,
  maxLat: 42.27,
};

// Pennsylvania border as [lon, lat], clockwise from the SW corner. Simplified (~0.05°):
// Ohio line, Erie shoreline, NY line, Delaware River, Delaware arc, Mason-Dixon line.
const PA_OUTLINE: Array<[number, number]> = [
  [-80.52, 39.72], [-80.52, 41.98], [-79.76, 42.27], [-79.76, 42.0], [-75.36, 42.0],
  [-75.28, 41.95], [-75.06, 41.77], [-75.06, 41.61], [-74.91, 41.48], [-74.69, 41.36],
  [-74.8, 41.32], [-74.86, 41.22], [-75.0, 41.09], [-75.14, 40.97], [-75.21, 40.69],
  [-75.19, 40.59], [-75.06, 40.53], [-74.95, 40.36], [-74.79, 40.22], [-74.85, 40.1],
  [-75.14, 39.95], [-75.36, 39.85], [-75.42, 39.8], [-75.49, 39.83], [-75.57, 39.84],
  [-75.66, 39.82], [-75.74, 39.77], [-75.79, 39.72],
];

// Equirectangular projection scaled by cos(41°) so the state keeps its true shape.
const PA_X_STRETCH = Math.cos((41 * Math.PI) / 180);
const PA_SCALE = 150 / (PA_BOUNDS.maxLat - PA_BOUNDS.minLat); // 150 px tall
const PA_OFFSET_X = (320 - (PA_BOUNDS.maxLon - PA_BOUNDS.minLon) * PA_X_STRETCH * PA_SCALE) / 2;

function projectPaCoord(latDeg: number, lonDeg: number): { x: number; y: number } {
  const lon = Math.max(PA_BOUNDS.minLon, Math.min(PA_BOUNDS.maxLon, lonDeg));
  const lat = Math.max(PA_BOUNDS.minLat, Math.min(PA_BOUNDS.maxLat, latDeg));
  return {
    x: PA_OFFSET_X + (lon - PA_BOUNDS.minLon) * PA_X_STRETCH * PA_SCALE,
    y: 22 + (PA_BOUNDS.maxLat - lat) * PA_SCALE,
  };
}

const PA_OUTLINE_POINTS = PA_OUTLINE.map(([lon, lat]) => {
  const { x, y } = projectPaCoord(lat, lon);
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}).join(" ");

function toScaleX(val: number, maxTick: number): number {
  const clamped = Math.max(0, Math.min(maxTick, val));
  return 22 + (clamped / maxTick) * 256;
}

export function CaseStudyView({ data }: { data: CaseStudyData }) {
  const {
    bridgeFacts,
    loadCapacity,
    trafficGrowthMargin,
    timeToPoorCondition,
    maintenanceCost,
    backTest,
  } = data;

  const maxTick = loadCapacity.scaleTicks[loadCapacity.scaleTicks.length - 1] ?? 1;
  const xThreshold = toScaleX(loadCapacity.thresholdRf, maxTick);
  const xUncalMin = toScaleX(loadCapacity.uncalibratedRfInvMin, maxTick);
  const xUncalMed = toScaleX(loadCapacity.uncalibratedRfInvMedian, maxTick);
  const xUncalMax = toScaleX(loadCapacity.uncalibratedRfInvMax, maxTick);
  const xCal = toScaleX(loadCapacity.calibratedRfInv, maxTick);

  const pin =
    bridgeFacts.latDeg !== null && bridgeFacts.lonDeg !== null
      ? projectPaCoord(bridgeFacts.latDeg, bridgeFacts.lonDeg)
      : null;

  const ciAxisMin = Math.min(timeToPoorCondition.horizonCapYears, timeToPoorCondition.ci90LowYears);
  const ciAxisMax = Math.max(timeToPoorCondition.ci90HighYears, timeToPoorCondition.rawYears);
  const ciSpan = Math.max(1, ciAxisMax - ciAxisMin);
  const ciLeftPct = ((timeToPoorCondition.ci90LowYears - ciAxisMin) / ciSpan) * 100;
  const ciWidthPct =
    ((timeToPoorCondition.ci90HighYears - timeToPoorCondition.ci90LowYears) / ciSpan) * 100;
  const rawLeftPct = ((timeToPoorCondition.rawYears - ciAxisMin) / ciSpan) * 100;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="space-y-1">
        <h1 className="break-all text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Case-Study Bridge: PA structure {data.bridgeId}
        </h1>
        <p className="text-sm text-slate-600">
          Simplified capacity and deterioration estimate. Not a structural assessment.
        </p>
      </header>

      {/* Block 1: Bridge facts */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                REAL_PA_NBI
              </span>
              <h2 className="text-base font-bold text-slate-900">Bridge facts</h2>
            </div>

            <p className="text-sm leading-relaxed text-slate-800">
              Built <strong className="font-semibold">{bridgeFacts.yearBuilt}</strong> |{" "}
              <strong className="font-semibold">{bridgeFacts.material}</strong>,{" "}
              {bridgeFacts.spansLabel} | Span{" "}
              <strong className="font-semibold">{bridgeFacts.maxSpanM} m</strong> | Length{" "}
              <strong className="font-semibold">{bridgeFacts.structureLenM} m</strong> | Deck width{" "}
              <strong className="font-semibold">{bridgeFacts.deckWidthM} m</strong> | Current
              condition: <strong className="font-semibold">{bridgeFacts.conditionState}</strong>{" "}
              (rating {bridgeFacts.lowestRating}, {bridgeFacts.panelStartYear}–
              {bridgeFacts.panelEndYear}) | Traffic{" "}
              <strong className="font-semibold">
                {bridgeFacts.adt.toLocaleString("en-US")} vehicles/day
              </strong>
              , {bridgeFacts.truckPct.toFixed(1)}% trucks (
              {bridgeFacts.truckAdt.toLocaleString("en-US")} trucks/day).
            </p>

            <div className="space-y-0.5 text-[11px] text-slate-500">
              {bridgeFacts.sourcePaths.map((src) => (
                <p key={src} className="break-all font-mono">
                  Source: {src}
                </p>
              ))}
            </div>
          </div>

          {/* Schematic PA Outline + Pin */}
          <div className="flex w-full shrink-0 flex-col items-center rounded-md border border-slate-200 bg-slate-50 p-3 md:w-56">
            <svg
              viewBox="0 0 320 185"
              className="h-28 w-full max-w-[220px]"
              role="img"
              aria-label="Pennsylvania outline showing NBI bridge coordinates"
            >
              <polygon
                points={PA_OUTLINE_POINTS}
                fill="#e2e8f0"
                stroke="#64748b"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              {pin && (
                <g transform={`translate(${pin.x}, ${pin.y})`}>
                  <circle cx="0" cy="-10" r="8" fill="#ea580c" />
                  <path d="M -6,-5 L 0,4 L 6,-5 Z" fill="#ea580c" />
                  <circle cx="0" cy="-10" r="3" fill="#ffffff" />
                </g>
              )}
            </svg>
            <p className="mt-1 text-center text-[11px] font-medium text-slate-700">
              location from NBI coordinates
            </p>
            {bridgeFacts.latDeg !== null && bridgeFacts.lonDeg !== null ? (
              <p className="text-center font-mono text-[10px] text-slate-500">
                {bridgeFacts.latDeg.toFixed(4)}° N, {Math.abs(bridgeFacts.lonDeg).toFixed(4)}° W
              </p>
            ) : (
              <p className="text-center font-mono text-[10px] text-slate-500">
                Coordinates unavailable without local NBI file
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Block 2: Load capacity (Fair 0.85 only) */}
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-slate-900">How much load can it carry?</h2>
          <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
            ASSUMED
          </span>
          <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
            CALIBRATED
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-md border border-orange-200 bg-orange-50/50 p-4 print:bg-white">
            <h3 className="text-sm font-semibold text-slate-900">
              Uncalibrated range, Fair condition (factor {loadCapacity.conditionFactor}, assumed
              section)
            </h3>

            <svg
              viewBox="0 0 300 96"
              className="mt-3 h-24 w-full"
              role="img"
              aria-label="Uncalibrated inventory rating factor sensitivity bar"
            >
              <line x1="22" y1="54" x2="278" y2="54" stroke="#64748b" strokeWidth="1.5" />
              <line
                x1={xThreshold}
                y1="14"
                x2={xThreshold}
                y2="64"
                stroke="#334155"
                strokeDasharray="3 3"
                strokeWidth="1.2"
              />
              <text
                x={xThreshold}
                y="11"
                textAnchor="middle"
                className="fill-slate-700 text-[9px] font-medium"
              >
                {loadCapacity.thresholdLabel}
              </text>

              <rect
                x={xUncalMin}
                y="38"
                width={Math.max(4, xUncalMax - xUncalMin)}
                height="12"
                rx="2"
                fill="#fdba74"
                stroke="#ea580c"
                strokeWidth="1"
              />
              <rect x={xUncalMed - 3} y="35" width="6" height="18" rx="1" fill="#9a3412" />

              <text
                x={xUncalMin}
                y="33"
                textAnchor="middle"
                className="fill-slate-800 text-[9px] font-semibold"
              >
                {loadCapacity.uncalibratedRfInvMin.toFixed(2)}
              </text>
              <text
                x={xUncalMed}
                y="27"
                textAnchor="middle"
                className="fill-slate-800 text-[10px] font-bold"
              >
                {loadCapacity.uncalibratedRfInvMedian.toFixed(2)}
              </text>
              <text
                x={xUncalMax}
                y="33"
                textAnchor="middle"
                className="fill-slate-800 text-[9px] font-semibold"
              >
                {loadCapacity.uncalibratedRfInvMax.toFixed(2)}
              </text>

              {loadCapacity.scaleTicks.map((tick) => {
                const tx = toScaleX(tick, maxTick);
                return (
                  <g key={tick}>
                    <line x1={tx} y1="54" x2={tx} y2="59" stroke="#64748b" strokeWidth="1.2" />
                    <text
                      x={tx}
                      y="72"
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-medium"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}
              <text x="150" y="89" textAnchor="middle" className="fill-slate-600 text-[9px]">
                Rating-factor scale
              </text>
            </svg>

            <p className="mt-1 text-center text-xs font-semibold text-slate-900">
              Inconclusive: underestimates PennDOT ratings
            </p>
          </div>

          <div className="rounded-md border border-slate-200 bg-slate-50/40 p-4 print:bg-white">
            <h3 className="text-sm font-semibold text-slate-900">
              Calibrated scenario (fitted to PennDOT rating)
            </h3>

            <svg
              viewBox="0 0 300 96"
              className="mt-3 h-24 w-full"
              role="img"
              aria-label="Calibrated inventory rating factor marker"
            >
              <line x1="22" y1="54" x2="278" y2="54" stroke="#64748b" strokeWidth="1.5" />
              <line
                x1={xThreshold}
                y1="14"
                x2={xThreshold}
                y2="64"
                stroke="#334155"
                strokeDasharray="3 3"
                strokeWidth="1.2"
              />
              <circle cx={xCal} cy="44" r="5" fill="#ea580c" />
              <text
                x={xCal}
                y="30"
                textAnchor="middle"
                className="fill-slate-800 text-[10px] font-bold"
              >
                {loadCapacity.calibratedRfInv.toFixed(2)}
              </text>

              {loadCapacity.scaleTicks.map((tick) => {
                const tx = toScaleX(tick, maxTick);
                return (
                  <g key={tick}>
                    <line x1={tx} y1="54" x2={tx} y2="59" stroke="#64748b" strokeWidth="1.2" />
                    <text
                      x={tx}
                      y="72"
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-medium"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}
              <text x="150" y="89" textAnchor="middle" className="fill-slate-600 text-[9px]">
                Rating-factor scale
              </text>
            </svg>

            <p className="mt-1 text-center text-xs font-semibold text-orange-700">
              Calibrated, not validated
            </p>
          </div>
        </div>

        <div className="rounded-md border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm text-slate-800">
          <span className="font-medium">{loadCapacity.nbiItemLabel}:</span>{" "}
          <strong className="font-semibold">
            {loadCapacity.nbiItem066Tons} t = {loadCapacity.nbiImpliedRfInv.toFixed(2)} x design
            truck
          </strong>{" "}
          <span className="text-xs text-slate-600">({loadCapacity.designTruckTonsText})</span>
        </div>

        <p className="break-all font-mono text-[11px] text-slate-500">
          Source: {loadCapacity.sourcePath}
        </p>
      </section>

      {/* Row 3: Traffic growth margin & Time to Poor condition */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex flex-col justify-between space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                How much more traffic can it take?
              </h2>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                ASSUMED
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                    <th className="px-3 py-2 font-semibold">Annual traffic growth</th>
                    <th className="px-3 py-2 font-semibold">
                      {trafficGrowthMargin.marginColumnLabel}
                    </th>
                    <th className="px-3 py-2 text-right font-semibold">
                      {trafficGrowthMargin.horizonSuffixLabel}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {trafficGrowthMargin.rows.map((row) => (
                    <tr key={row.growthPct}>
                      <td className="px-3 py-2 font-mono font-medium text-slate-900">
                        {row.growthPct}%
                      </td>
                      <td className="px-3 py-2 text-slate-700">{row.yearsUntilMarginReachesOne}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-700">
                        {row.pPoor50Yr.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {trafficGrowthMargin.missingMarginKeyNote && (
              <p className="text-xs text-slate-600">{trafficGrowthMargin.missingMarginKeyNote}</p>
            )}
          </div>

          <p className="break-all font-mono text-[11px] text-slate-500">
            Source: {trafficGrowthMargin.sourcePath}
          </p>
        </section>

        <section className="flex flex-col justify-between space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                When will it reach Poor condition?
              </h2>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                REAL_PA_NBI
              </span>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                EXTRAPOLATED
              </span>
            </div>

            <p className="text-lg font-bold text-slate-900">{timeToPoorCondition.headlineText}</p>
            <p className="text-xs leading-relaxed text-slate-600">
              {timeToPoorCondition.extrapolationWarning}
            </p>

            <div className="space-y-1.5 pt-1">
              <div className="relative h-3 w-full rounded bg-slate-200">
                <div
                  className="absolute top-0 h-3 rounded bg-orange-300"
                  style={{
                    left: `${Math.max(0, Math.min(100, ciLeftPct))}%`,
                    width: `${Math.max(4, Math.min(100 - ciLeftPct, ciWidthPct))}%`,
                  }}
                />
                <div
                  className="absolute -top-0.5 h-4 w-1 rounded bg-orange-600"
                  style={{
                    left: `${Math.max(0, Math.min(99, rawLeftPct))}%`,
                  }}
                />
              </div>
              <p className="text-center text-xs text-slate-600">
                {timeToPoorCondition.ciLevelPct}% interval:{" "}
                <span className="font-mono font-semibold text-slate-800">
                  {timeToPoorCondition.ci90LowYears} – {timeToPoorCondition.ci90HighYears} yr
                </span>
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
                    <th className="px-2.5 py-1.5 font-semibold">Metric</th>
                    <th className="px-2.5 py-1.5 text-right font-semibold">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-700">Raw Markov expectation</td>
                    <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-slate-900">
                      {timeToPoorCondition.rawYears} yr
                    </td>
                  </tr>
                  <tr>
                    <td className="px-2.5 py-1.5 text-slate-700">
                      {timeToPoorCondition.ciLevelPct}% bootstrap interval
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-slate-800">
                      [{timeToPoorCondition.ci90LowYears}, {timeToPoorCondition.ci90HighYears}] yr
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <p className="break-all font-mono text-[11px] text-slate-500">
            Source: {timeToPoorCondition.sourcePath}
          </p>
        </section>
      </div>

      {/* Row 4: Maintenance cost & Back-test */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="flex flex-col justify-between space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">Maintenance cost</h2>
            <div className="rounded-md border border-slate-200 bg-slate-100 px-3.5 py-3 text-sm text-slate-700">
              {maintenanceCost.message}
            </div>
          </div>

          <p className="break-all font-mono text-[11px] text-slate-500">
            Source: {maintenanceCost.sourcePath}
          </p>
        </section>

        <section className="flex flex-col justify-between space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">Back-test</h2>
              <span className="font-mono text-xs text-slate-600">
                Test bridges: {backTest.testBridgeCount}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  Markov model ({backTest.markovStates}-state)
                </p>
                <p className="mt-1 font-mono text-xs text-slate-700">
                  Accuracy: {backTest.markovAccuracy}
                </p>
                <p className="font-mono text-xs text-slate-700">
                  Macro F1: {backTest.markovMacroF1}
                </p>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-center">
                <p className="text-sm font-semibold text-slate-900">No-change baseline</p>
                <p className="mt-1 font-mono text-xs text-slate-700">
                  Accuracy: {backTest.persistenceAccuracy}
                </p>
                <p className="font-mono text-xs text-slate-700">
                  Macro F1: {backTest.persistenceMacroF1}
                </p>
              </div>
            </div>

            <p className="text-center text-xs text-slate-600">
              Markov adds calibrated probabilities (log-loss {backTest.markovLogLoss}).
            </p>
          </div>

          <p className="break-all font-mono text-[11px] text-slate-500">
            Source: {backTest.sourcePath}
          </p>
        </section>
      </div>

      {/* Block 7: Footer disclaimer */}
      <footer className="border-t border-slate-200 pt-4 text-xs text-slate-600">
        <p>{data.footerDisclaimer}</p>
      </footer>
    </div>
  );
}
