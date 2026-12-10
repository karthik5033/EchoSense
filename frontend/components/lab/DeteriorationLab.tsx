"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  expectedTimeToAbsorb,
  propagate,
  ratingFactor,
  scaledMatrix,
  simulateFirstPassage,
} from "@/lib/labScience";
import { cn } from "@/lib/utils";

export interface DeteriorationLabData {
  bridgeId: string;
  yearBuilt: number;
  span: number;
  stateLabels: string[]; // 4 labels, last is absorbing Poor
  matrix: number[][]; // 4x4 real NBI transition matrix (annual)
  startState: number; // index of the case-study bridge's current state
  nTransitions: number; // number of real transitions used to fit the matrix
  bootstrapCi: [number, number]; // backend 90% bootstrap CI of expected time to Poor, years
  rating: {
    phiMnUncal: number;
    phiMnCal: number;
    mDC: number;
    mDW: number;
    mLL: number;
    nbiRfInv: number;
  };
  capacityFactors: { good: number; fair: number; poor: number }; // ASSUMED condition->capacity factors
}

const ACCENT = "#ea580c";
const MUTED = "#64748b";
const GOOD = "#10b981";
const FAIR_HIGH = "#84cc16";
const WARN = "#f59e0b";
const BAD = "#ef4444";

const STATE_COLORS = [GOOD, FAIR_HIGH, WARN, BAD];
const GROWTH_OPTIONS = [
  { label: "0% / yr (stationary)", value: 0 },
  { label: "2% / yr", value: 0.02 },
  { label: "5% / yr", value: 0.05 },
];

const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  borderColor: "var(--border)",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "var(--foreground)",
};

function formatNum(v: unknown, digits = 3): string {
  return typeof v === "number" ? v.toFixed(digits) : String(v);
}

function MatrixHeatmap({
  title,
  labels,
  matrix,
}: {
  title: string;
  labels: string[];
  matrix: number[][];
}) {
  return (
    <div className="space-y-2">
      <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
        {title}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="p-1.5 text-left font-mono font-normal text-muted-foreground">
                from \ to
              </th>
              {labels.map((lbl) => (
                <th
                  key={lbl}
                  className="p-1.5 text-right font-mono font-medium text-muted-foreground"
                >
                  {lbl}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, i) => (
              <tr key={labels[i] ?? i} className="border-t border-border/60">
                <th className="p-1.5 text-left font-mono font-medium text-muted-foreground">
                  {labels[i] ?? `S${i}`}
                </th>
                {row.map((p, j) => (
                  <td
                    key={j}
                    className="p-1.5 text-right font-mono tabular-nums text-foreground"
                    style={{
                      backgroundColor: `rgba(234, 88, 12, ${(Math.min(1, Math.max(0, p)) * 0.45).toFixed(3)})`,
                    }}
                  >
                    {p.toFixed(3)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  note,
  valueClassName,
}: {
  label: string;
  value: string;
  note?: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 font-mono text-lg font-semibold tabular-nums", valueClassName)}>
        {value}
      </p>
      {note && <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export function DeteriorationLab({ data }: { data: DeteriorationLabData }) {
  const maxTransient = Math.max(0, data.stateLabels.length - 2);
  const initialStart = Math.min(Math.max(0, data.startState), maxTransient);

  const [startState, setStartState] = useState<number>(initialStart);
  const [growth, setGrowth] = useState<number>(0);
  const [horizon, setHorizon] = useState<number>(50);

  const [calibrated, setCalibrated] = useState<boolean>(false);
  const [sectionLossPct, setSectionLossPct] = useState<number>(0);
  const [truckWeightPct, setTruckWeightPct] = useState<number>(100);

  const transientLabels = data.stateLabels.slice(0, -1);
  const lastIdx = data.stateLabels.length - 1;

  const dist = useMemo(
    () => propagate(data.matrix, startState, horizon, growth),
    [data.matrix, startState, horizon, growth],
  );

  const expectedTimes = useMemo(
    () => expectedTimeToAbsorb(data.matrix),
    [data.matrix],
  );

  const scaledHorizonMatrix = useMemo(
    () => (growth > 0 ? scaledMatrix(data.matrix, growth, horizon) : null),
    [data.matrix, growth, horizon],
  );

  const firstPassage = useMemo(
    () => simulateFirstPassage(data.matrix, startState, 400, horizon, growth, 7),
    [data.matrix, startState, horizon, growth],
  );

  const mcStats = useMemo(() => {
    const sorted = [...firstPassage].sort((a, b) => a - b);
    const n = sorted.length;
    const mid = n > 0 ? (n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)]) : 0;
    const reached = firstPassage.filter((t) => t <= horizon).length;
    const share = n > 0 ? reached / n : 0;

    const binCount = Math.ceil(horizon / 5);
    const bins = Array.from({ length: binCount }, (_, k) => {
      const lo = k * 5 + 1;
      const hi = Math.min(horizon, (k + 1) * 5);
      return {
        label: lo === hi ? `${lo}` : `${lo}–${hi}`,
        count: 0,
        isNever: false,
      };
    });
    let neverCount = 0;
    for (const t of firstPassage) {
      if (t <= horizon && t >= 1) {
        const idx = Math.min(binCount - 1, Math.floor((t - 1) / 5));
        bins[idx].count += 1;
      } else {
        neverCount += 1;
      }
    }
    bins.push({
      label: "Never within horizon",
      count: neverCount,
      isNever: true,
    });

    return {
      median: mid,
      medianLabel: mid > horizon ? `> ${horizon} yr` : `${mid.toFixed(1)} yr`,
      reached,
      share,
      bins,
    };
  }, [firstPassage, horizon]);

  const areaData = useMemo(
    () =>
      dist.map((row, t) => {
        const entry: Record<string, number> = { year: t };
        data.stateLabels.forEach((lbl, idx) => {
          entry[lbl] = row[idx] ?? 0;
        });
        return entry;
      }),
    [dist, data.stateLabels],
  );

  const pPoorHorizon = dist[horizon]?.[lastIdx] ?? 0;
  const analyticExpected = expectedTimes[startState] ?? 0;

  const activePhiMn = calibrated ? data.rating.phiMnCal : data.rating.phiMnUncal;
  const capacityFactor = 1 - sectionLossPct / 100;
  const liveScale = truckWeightPct / 100;

  const currentRf = useMemo(
    () =>
      ratingFactor(
        {
          phiMn: activePhiMn,
          mDC: data.rating.mDC,
          mDW: data.rating.mDW,
          mLL: data.rating.mLL,
        },
        capacityFactor,
        liveScale,
      ),
    [activePhiMn, data.rating, capacityFactor, liveScale],
  );

  const rfSeries = useMemo(
    () =>
      dist.map((row, t) => {
        const pGood = row[0] ?? 0;
        const pFair = (row[1] ?? 0) + (row[2] ?? 0);
        const pPoor = row[3] ?? 0;
        const cExpected =
          pGood * data.capacityFactors.good +
          pFair * data.capacityFactors.fair +
          pPoor * data.capacityFactors.poor;
        const rf = ratingFactor(
          {
            phiMn: activePhiMn,
            mDC: data.rating.mDC,
            mDW: data.rating.mDW,
            mLL: data.rating.mLL,
          },
          cExpected,
          liveScale,
        );
        return {
          year: t,
          inventoryRf: Number(rf.inventory.toFixed(3)),
          expectedC: Number(cExpected.toFixed(3)),
        };
      }),
    [dist, data.capacityFactors, activePhiMn, data.rating, liveScale],
  );

  return (
    <section className="space-y-5">
      <header className="space-y-1.5">
        <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          Stage 4 · real PA NBI deterioration + capacity
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">
          Deterioration &amp; load-rating lab
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Case-study bridge {data.bridgeId} (built {data.yearBuilt}, {data.span} m span) pairs a
          4-state absorbing Markov chain fitted on {data.nTransitions.toLocaleString("en-US")} real
          Pennsylvania NBI transitions with a simplified AASHTO LRFR capacity check.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* (a) Absorbing Markov chain */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Transition model
            </p>
            <h3 className="text-lg font-semibold text-foreground">Absorbing Markov chain</h3>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <span className="block font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Start state
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {transientLabels.map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setStartState(idx)}
                    aria-pressed={startState === idx}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                      startState === idx
                        ? "border-transparent bg-[#ea580c] text-white"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs">
              <span className="block font-mono uppercase tracking-wider text-muted-foreground">
                ASSUMED scenario multiplier min(3,(1+g)^t)
              </span>
              <select
                value={growth}
                onChange={(e) => setGrowth(Number(e.target.value))}
                className="mt-1.5 w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground"
              >
                {GROWTH_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="flex items-center justify-between font-mono uppercase tracking-wider text-muted-foreground">
                <span>Horizon</span>
                <span className="text-foreground">{horizon} yr</span>
              </span>
              <input
                type="range"
                min={10}
                max={80}
                step={1}
                value={horizon}
                onChange={(e) => setHorizon(Number(e.target.value))}
                className="mt-2.5 w-full accent-[#ea580c]"
              />
            </label>
          </div>

          <MatrixHeatmap
            title={`Annual NBI matrix (${data.nTransitions.toLocaleString("en-US")} transitions)`}
            labels={data.stateLabels}
            matrix={data.matrix}
          />

          {scaledHorizonMatrix && (
            <MatrixHeatmap
              title={`Scaled matrix at year ${horizon} (×${Math.min(3, (1 + growth) ** horizon).toFixed(2)})`}
              labels={data.stateLabels}
              matrix={scaledHorizonMatrix}
            />
          )}

          <div>
            <p className="mb-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
              State distribution over {horizon} years
            </p>
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={areaData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <YAxis
                  domain={[0, 1]}
                  allowDataOverflow
                  ticks={[0, 0.25, 0.5, 0.75, 1]}
                  tickFormatter={(v: number) => v.toFixed(2)}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v) => formatNum(v, 3)}
                  labelFormatter={(yr) => `Year ${yr}`}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {data.stateLabels.map((lbl, idx) => (
                  <Area
                    key={lbl}
                    type="monotone"
                    dataKey={lbl}
                    stackId="1"
                    stroke={STATE_COLORS[idx] ?? MUTED}
                    fill={STATE_COLORS[idx] ?? MUTED}
                    fillOpacity={0.78}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile
              label="Expected time to Poor"
              value={growth === 0 ? `${analyticExpected.toFixed(1)} yr` : "n/a (non-stationary)"}
              note={
                growth === 0
                  ? `From ${data.stateLabels[startState]}`
                  : `Monte Carlo median: ${mcStats.medianLabel}`
              }
            />
            <StatTile
              label={`P(Poor) at year ${horizon}`}
              value={`${(pPoorHorizon * 100).toFixed(1)}%`}
              note={pPoorHorizon.toFixed(3)}
            />
            <StatTile
              label="Backend bootstrap 90% CI"
              value={`${data.bootstrapCi[0].toFixed(1)} – ${data.bootstrapCi[1].toFixed(1)} yr`}
              note="Stationary expected time to Poor"
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Fundamental matrix N=(I−Q)^−1, t = N·1. Values beyond 14 years extrapolate past the
            2011–2025 data span.
          </p>
        </article>

        {/* (b) Monte Carlo fleet of 400 bridges */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              First-passage simulation (seed 7)
            </p>
            <h3 className="text-lg font-semibold text-foreground">
              Monte Carlo fleet of 400 bridges
            </h3>
            <p className="text-xs text-muted-foreground">
              400 simulated trajectories starting in {data.stateLabels[startState]} over {horizon}{" "}
              years at {(growth * 100).toFixed(0)}% annual traffic growth.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <StatTile
              label="Median first-passage time"
              value={mcStats.medianLabel}
              note="Across 400 simulated bridges"
            />
            <StatTile
              label={`Reach Poor within ${horizon} yr`}
              value={`${(mcStats.share * 100).toFixed(1)}%`}
              note={`${mcStats.reached} of ${firstPassage.length} bridges`}
            />
          </div>

          <div className="flex-1">
            <p className="mb-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
              First-passage year distribution (5-year bins)
            </p>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={mcStats.bins}
                margin={{ top: 8, right: 12, left: -12, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                  interval="preserveEnd"
                  angle={-25}
                  textAnchor="end"
                  height={50}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v) => [`${v} bridges`, "Count"]}
                />
                <Bar dataKey="count" name="Bridges" radius={[3, 3, 0, 0]}>
                  {mcStats.bins.map((bin) => (
                    <Cell
                      key={bin.label}
                      fill={bin.isNever ? MUTED : ACCENT}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        {/* (c) AASHTO LRFR load rating */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Capacity sensitivity
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                AASHTO LRFR load rating (simplified, NOT a structural audit)
              </h3>
            </div>
            <p className="rounded-md border border-border bg-muted/40 px-3 py-1.5 font-mono text-xs text-foreground">
              RF = (φMn·c − 1.25·M_DC − 1.50·M_DW) / (γ_LL·M_LL+IM) &nbsp;·&nbsp; γ_LL = 1.75 inv,
              1.35 op
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <span className="block font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Section assumption
              </span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCalibrated(false)}
                  aria-pressed={!calibrated}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    !calibrated
                      ? "border-transparent bg-[#ea580c] text-white"
                      : "border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  Uncalibrated W36 assumption
                </button>
                <button
                  type="button"
                  onClick={() => setCalibrated(true)}
                  aria-pressed={calibrated}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    calibrated
                      ? "border-transparent bg-[#ea580c] text-white"
                      : "border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  Calibrated to NBI Item 066
                </button>
              </div>
            </div>

            <label className="block text-xs">
              <span className="flex items-center justify-between font-mono uppercase tracking-wider text-muted-foreground">
                <span>Section loss (c = {capacityFactor.toFixed(2)})</span>
                <span className="text-foreground">{sectionLossPct}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={40}
                step={1}
                value={sectionLossPct}
                onChange={(e) => setSectionLossPct(Number(e.target.value))}
                className="mt-2.5 w-full accent-[#ea580c]"
              />
            </label>

            <label className="block text-xs">
              <span className="flex items-center justify-between font-mono uppercase tracking-wider text-muted-foreground">
                <span>Truck weight (% of HS20)</span>
                <span className="text-foreground">{truckWeightPct}%</span>
              </span>
              <input
                type="range"
                min={50}
                max={200}
                step={5}
                value={truckWeightPct}
                onChange={(e) => setTruckWeightPct(Number(e.target.value))}
                className="mt-2.5 w-full accent-[#ea580c]"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <p className="text-xs text-muted-foreground">Inventory RF (γ_LL = 1.75)</p>
              <p
                className="mt-1 font-mono text-3xl font-bold tabular-nums"
                style={{ color: currentRf.inventory >= 1 ? GOOD : BAD }}
              >
                {currentRf.inventory.toFixed(2)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {currentRf.inventory >= 1 ? "≥ 1.00 (meets inventory level)" : "< 1.00 (below inventory threshold)"}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <p className="text-xs text-muted-foreground">Operating RF (γ_LL = 1.35)</p>
              <p
                className="mt-1 font-mono text-3xl font-bold tabular-nums"
                style={{ color: currentRf.operating >= 1 ? GOOD : BAD }}
              >
                {currentRf.operating.toFixed(2)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {currentRf.operating >= 1 ? "≥ 1.00 (meets operating level)" : "< 1.00 (below operating threshold)"}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <p className="text-xs text-muted-foreground">NBI-implied inventory RF (Item 066)</p>
              <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-foreground">
                {data.rating.nbiRfInv.toFixed(2)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Recorded PennDOT reference for comparison
              </p>
            </div>
          </div>

          <div>
            <p className="mb-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Expected inventory RF over {horizon} years under Markov capacity factor c(t)
            </p>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={rfSeries} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <YAxis
                  domain={[0, (max: number) => Math.max(1.2, Math.ceil(max * 5) / 5)]}
                  tickFormatter={(v: number) => v.toFixed(2)}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(v) => [formatNum(v, 3), "Expected inventory RF"]}
                  labelFormatter={(yr) => `Year ${yr}`}
                />
                <ReferenceLine
                  y={1}
                  stroke={BAD}
                  strokeDasharray="4 4"
                  label={{
                    value: "RF = 1.0",
                    position: "insideTopRight",
                    fill: BAD,
                    fontSize: 11,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="inventoryRf"
                  name="Expected inventory RF"
                  stroke={ACCENT}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>
    </section>
  );
}
