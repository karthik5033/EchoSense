"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

export interface ModelEvidenceData {
  classNames: string[]; // e.g. ["Healthy","Minor 10%","Moderate 25%","Severe 45%"]
  confusion: { name: string; matrix: number[][] }[]; // several models, rows = true, cols = predicted
  vibration: {
    name: string;
    f1: number;
    family: "topology" | "spectral" | "neural" | "hybrid";
  }[];
  temperature: {
    regime: string;
    topo: number;
    spectral: number;
    cnn: number;
    lstm: number;
  }[]; // macro F1 per regime
  autoencoder: { rocAuc: number; f1: number; precision: number; recall: number };
  topoPerClass: Record<string, number>; // TopoAE per-class F1, keys are class names
  fleet: { name: string; f1: number }[]; // NBI condition classifiers incl. "Age only"
}

const ACCENT = "#ea580c";
const MUTED = "#64748b";
const GOOD = "#10b981";
const FAMILY_COLORS: Record<
  ModelEvidenceData["vibration"][number]["family"],
  string
> = {
  topology: "#ea580c",
  spectral: "#3b82f6",
  neural: "#8b5cf6",
  hybrid: "#14b8a6",
};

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

export function ModelEvidence({ data }: { data: ModelEvidenceData }) {
  const [selectedConfusionIdx, setSelectedConfusionIdx] = useState<number>(0);

  const activeConfusion =
    data.confusion[selectedConfusionIdx] ?? data.confusion[0] ?? null;

  const confusionStats = useMemo(() => {
    if (!activeConfusion) return { rowSums: [], recalls: [] };
    const rowSums = activeConfusion.matrix.map((row) =>
      row.reduce((sum, val) => sum + val, 0),
    );
    const recalls = activeConfusion.matrix.map((row, idx) => {
      const total = rowSums[idx] ?? 0;
      const diag = row[idx] ?? 0;
      return {
        name: data.classNames[idx] ?? `Class ${idx}`,
        correct: diag,
        total,
        recall: total > 0 ? diag / total : 0,
      };
    });
    return { rowSums, recalls };
  }, [activeConfusion, data.classNames]);

  const sortedVibration = useMemo(
    () => [...data.vibration].sort((a, b) => b.f1 - a.f1),
    [data.vibration],
  );

  const topoClassEntries = useMemo(() => {
    const entries = Object.entries(data.topoPerClass).map(([name, f1]) => ({
      name,
      f1,
    }));
    const bestF1 = entries.reduce((mx, e) => (e.f1 > mx ? e.f1 : mx), -Infinity);
    return entries.map((e) => ({
      ...e,
      isStrongest: e.f1 === bestF1 && entries.length > 0,
    }));
  }, [data.topoPerClass]);

  const fleetSummary = useMemo(() => {
    const best = data.fleet.reduce<{ name: string; f1: number } | null>(
      (acc, cur) => (!acc || cur.f1 > acc.f1 ? cur : acc),
      null,
    );
    const ageOnly =
      data.fleet.find((f) => f.name.toLowerCase().includes("age")) ?? null;
    return { best, ageOnly };
  }, [data.fleet]);

  const honestBullets = useMemo(() => {
    const bestVib = sortedVibration[0] ?? null;
    const topoVib =
      data.vibration.find((v) => v.family === "topology") ??
      data.vibration.find((v) => v.name.toLowerCase().includes("topo")) ??
      null;

    const severeEntry =
      topoClassEntries.find((e) => e.name.toLowerCase().includes("severe")) ??
      topoClassEntries.find((e) => e.isStrongest) ??
      null;

    const strongestEntry =
      topoClassEntries.find((e) => e.isStrongest) ?? severeEntry;

    const vibLine =
      topoVib && bestVib
        ? `${topoVib.name} achieves ${topoVib.f1.toFixed(3)} macro F1 vs ${bestVib.name} at ${bestVib.f1.toFixed(3)} (a ${(bestVib.f1 - topoVib.f1).toFixed(3)} F1 gap).`
        : "Vibration benchmark models show the gap between topology-only and baseline features.";

    const severeLine = severeEntry
      ? `TopoAE per-class F1 reaches ${severeEntry.f1.toFixed(3)} on ${severeEntry.name}${strongestEntry && strongestEntry.name === severeEntry.name ? " (its strongest damage class)" : ""}.`
      : "TopoAE per-class performance is strongest on the severe damage class.";

    const fleetLine =
      fleetSummary.best && fleetSummary.ageOnly
        ? `${fleetSummary.best.name} reaches ${fleetSummary.best.f1.toFixed(3)} macro F1 vs ${fleetSummary.ageOnly.name} at ${fleetSummary.ageOnly.f1.toFixed(3)} (+${(fleetSummary.best.f1 - fleetSummary.ageOnly.f1).toFixed(3)} gain).`
        : "Fleet classifiers outperform age-only baselines on real NBI condition records.";

    return [vibLine, severeLine, fleetLine];
  }, [sortedVibration, data.vibration, topoClassEntries, fleetSummary]);

  const colCount = Math.max(
    data.classNames.length,
    activeConfusion?.matrix[0]?.length ?? 0,
  );

  return (
    <section className="space-y-5">
      <header className="space-y-1.5">
        <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          Stage 2 &amp; 3 · evaluation evidence
        </p>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">
          What the models actually achieve
        </h2>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* (a) Confusion matrix explorer */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Class-level error structure
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                Confusion matrix explorer
              </h3>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {data.confusion.map((item, idx) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => setSelectedConfusionIdx(idx)}
                  aria-pressed={selectedConfusionIdx === idx}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    selectedConfusionIdx === idx
                      ? "border-transparent bg-[#ea580c] text-white"
                      : "border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>

          {activeConfusion && colCount > 0 && (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <div className="inline-flex min-w-full items-stretch gap-2">
                  <div className="flex items-center justify-center px-1">
                    <span className="-rotate-90 whitespace-nowrap font-mono text-xs uppercase tracking-wider text-muted-foreground">
                      true
                    </span>
                  </div>

                  <div className="flex-1 space-y-1.5">
                    <p className="text-center font-mono text-xs uppercase tracking-wider text-muted-foreground">
                      predicted
                    </p>
                    <div
                      className="grid gap-1.5"
                      style={{
                        gridTemplateColumns: `minmax(96px, auto) repeat(${colCount}, minmax(84px, 1fr))`,
                      }}
                    >
                      <div />
                      {data.classNames.map((colLbl) => (
                        <div
                          key={colLbl}
                          className="truncate px-2 py-1 text-center font-mono text-xs font-medium text-muted-foreground"
                        >
                          {colLbl}
                        </div>
                      ))}

                      {activeConfusion.matrix.map((row, rIdx) => {
                        const rowSum = confusionStats.rowSums[rIdx] ?? 0;
                        return (
                          <div key={data.classNames[rIdx] ?? rIdx} className="contents">
                            <div className="flex items-center justify-end pr-2 font-mono text-xs font-medium text-muted-foreground">
                              {data.classNames[rIdx] ?? `Class ${rIdx}`}
                            </div>
                            {row.map((count, cIdx) => {
                              const share = rowSum > 0 ? count / rowSum : 0;
                              const opacity = Math.min(0.55, share * 0.55);
                              return (
                                <div
                                  key={`${rIdx}-${cIdx}`}
                                  className="flex flex-col items-center justify-center rounded-md border border-border/70 px-2 py-2.5 text-center"
                                  style={{
                                    backgroundColor: `rgba(234, 88, 12, ${opacity.toFixed(3)})`,
                                  }}
                                >
                                  <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                                    {count}
                                  </span>
                                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                    {(share * 100).toFixed(1)}%
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
                  Per-class recall ({activeConfusion.name})
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4">
                  {confusionStats.recalls.map((item) => (
                    <div
                      key={item.name}
                      className="rounded-lg border border-border bg-muted/30 p-3"
                    >
                      <p className="truncate text-xs text-muted-foreground">{item.name}</p>
                      <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                        {(item.recall * 100).toFixed(1)}%
                      </p>
                      <p className="text-xs font-mono text-muted-foreground">
                        {item.correct} / {item.total}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </article>

        {/* (b) Vibration macro F1 */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Stage 2 · vibration benchmark
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                Macro F1 across model families
              </h3>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
              {(Object.entries(FAMILY_COLORS) as [keyof typeof FAMILY_COLORS, string][]).map(
                ([family, color]) => (
                  <span key={family} className="inline-flex items-center gap-1 capitalize">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: color }}
                    />
                    {family}
                  </span>
                ),
              )}
            </div>
          </div>

          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={sortedVibration}
              layout="vertical"
              margin={{ top: 4, right: 44, left: 10, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
              <XAxis
                type="number"
                domain={[0, 1]}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={120}
                tick={{ fontSize: 11, fill: "var(--foreground)" }}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(v) => [formatNum(v, 3), "Macro F1"]}
              />
              <Bar
                dataKey="f1"
                name="Macro F1"
                radius={[0, 3, 3, 0]}
                label={{
                  position: "right",
                  fontSize: 11,
                  fill: "var(--muted-foreground)",
                  formatter: (v: unknown) => formatNum(v, 3),
                }}
              >
                {sortedVibration.map((row) => (
                  <Cell key={row.name} fill={FAMILY_COLORS[row.family] ?? MUTED} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </article>

        {/* (c) Temperature OOD F1 */}
        <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Out-of-distribution generalisation
            </p>
            <h3 className="text-lg font-semibold text-foreground">
              Macro F1 by temperature regime
            </h3>
          </div>

          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={data.temperature}
              margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="regime"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
              <YAxis
                domain={[0, 1]}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(v) => formatNum(v, 3)}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Bar dataKey="topo" name="Topo" fill={ACCENT} radius={[3, 3, 0, 0]} />
              <Bar dataKey="spectral" name="Spectral" fill="#3b82f6" radius={[3, 3, 0, 0]} />
              <Bar dataKey="cnn" name="CNN" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
              <Bar dataKey="lstm" name="LSTM" fill={GOOD} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </article>

        <div className="flex flex-col gap-5">
          {/* (d) Healthy-only Conv1D autoencoder */}
          <article className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Unsupervised baseline
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                Healthy-only Conv1D autoencoder
              </h3>
              <p className="text-xs text-muted-foreground">
                Trained on healthy windows only: an anomaly detector that needs no damage labels.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">ROC-AUC</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                  {data.autoencoder.rocAuc.toFixed(3)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">F1</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                  {data.autoencoder.f1.toFixed(3)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Precision</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                  {data.autoencoder.precision.toFixed(3)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Recall</p>
                <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                  {data.autoencoder.recall.toFixed(3)}
                </p>
              </div>
            </div>
          </article>

          {/* (e) TopoAE per-class F1 */}
          <article className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5">
            <div className="space-y-1">
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Topological sensitivity
              </p>
              <h3 className="text-lg font-semibold text-foreground">
                TopoAE per-class F1
              </h3>
              <p className="text-xs text-muted-foreground">
                Severe damage is the strongest class while milder damage overlaps with healthy thermal
                drift.
              </p>
            </div>

            <ul className="space-y-2.5">
              {topoClassEntries.map((item) => {
                const pct = Math.max(0, Math.min(100, item.f1 * 100));
                return (
                  <li key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={cn(
                          "font-medium",
                          item.isStrongest ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-foreground">
                        {item.f1.toFixed(3)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: item.isStrongest ? ACCENT : MUTED,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </article>
        </div>

        {/* (f) Fleet classifiers */}
        <article className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5">
          <div className="space-y-1">
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Stage 3 · real Pennsylvania NBI fleet
            </p>
            <h3 className="text-lg font-semibold text-foreground">
              Fleet condition classifiers (macro F1)
            </h3>
          </div>

          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={data.fleet}
              margin={{ top: 14, right: 16, left: -12, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
              <YAxis
                domain={[0, 1]}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(v) => [formatNum(v, 3), "Macro F1"]}
              />
              <Bar
                dataKey="f1"
                name="Macro F1"
                radius={[3, 3, 0, 0]}
                label={{
                  position: "top",
                  fontSize: 11,
                  fill: "var(--muted-foreground)",
                  formatter: (v: unknown) => formatNum(v, 3),
                }}
              >
                {data.fleet.map((entry) => {
                  const isAge = entry.name.toLowerCase().includes("age");
                  const isBest = fleetSummary.best?.name === entry.name;
                  return (
                    <Cell
                      key={entry.name}
                      fill={isAge ? MUTED : isBest ? ACCENT : "#94a3b8"}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </article>

        {/* (g) Honest reading callout */}
        <aside className="rounded-xl border border-border border-l-4 border-l-[#ea580c] bg-card p-5 lg:col-span-2">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Synthesis
          </p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">Honest reading</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            {honestBullets.map((bullet, idx) => (
              <li key={idx} className="leading-relaxed text-foreground/90">
                {bullet}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}
