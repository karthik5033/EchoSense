"use client";

import { useEffect, useMemo, useState } from "react";
import { useSelectedBridge } from "@/lib/selectedBridge";
import { AlertCircle, ExternalLink, Loader2, Upload } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyseChannel,
  analyseMode,
  condition3,
  conditionByAge,
  conditionShares,
  defaultTarget,
  detectKind,
  deteriorationData,
  fitMarkov,
  fleetData,
  latest,
  parseCsv,
  rankModes,
  toAcceleration,
  toBridges,
  toMonitoring,
  type DatasetKind,
  type Table,
} from "@/lib/datasets";
import { cn } from "@/lib/utils";
import { Label, SectionHead, Stat } from "@/components/lab/BridgeTwin3D";
import { Fleet3D } from "@/components/lab/Fleet3D";
import { DeteriorationLab } from "@/components/lab/DeteriorationLab";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ACCENT = "#ea580c";

interface ManifestEntry {
  id: string;
  file: string;
  kind: DatasetKind;
  title: string;
  region: string;
  rows: number;
  bridges?: number;
  source: string;
  url: string;
  license: string;
  note: string;
}

interface LoadedSource {
  key: string;
  label: string;
  text: string;
  entry: ManifestEntry | null;
}

const KIND_BADGE: Record<DatasetKind, string> = {
  inventory: "bg-[#10b981]/15 text-[#10b981]",
  monitoring: "bg-[#ea580c]/15 text-[#ea580c]",
  acceleration: "bg-[#3b82f6]/15 text-[#3b82f6]",
  unknown: "bg-[#ef4444]/15 text-[#ef4444]",
};

const TOOLTIP_STYLE = {
  backgroundColor: "var(--card)",
  borderColor: "var(--border)",
  borderRadius: "0.5rem",
  fontSize: "12px",
  color: "var(--foreground)",
};

function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return "n/a";
  return Math.abs(v) >= 0.01 || v === 0 ? v.toFixed(4) : v.toExponential(2);
}

export function DatasetExplorer() {
  const [manifest, setManifest] = useState<ManifestEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [source, setSource] = useState<LoadedSource | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  async function loadBundled(entry: ManifestEntry, signal?: AbortSignal) {
    setSelectedId(entry.id);
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/datasets/${entry.file}`, { signal });
      if (!res.ok) throw new Error(`Failed to fetch ${entry.file} (${res.status})`);
      const text = await res.text();
      if (signal?.aborted) return;
      setSource({ key: entry.id, label: entry.title, text, entry });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError((err as Error).message || "Failed to load dataset.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch("/datasets/manifest.json", { signal: ctrl.signal });
        if (!res.ok) throw new Error(`Failed to load dataset manifest (${res.status})`);
        const list = (await res.json()) as ManifestEntry[];
        if (ctrl.signal.aborted) return;
        setManifest(list);
        if (list.length > 0) {
          await loadBundled(list[0], ctrl.signal);
        } else {
          setLoading(false);
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError((err as Error).message || "Failed to load dataset manifest.");
        setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, []);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(
        `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds the 15 MB limit.`,
      );
      return;
    }
    setError(null);
    setLoading(true);
    setSelectedId("__upload__");
    try {
      const text = await file.text();
      const uploadKey = `upload-${file.name}-${file.lastModified}`;
      setSource({ key: uploadKey, label: file.name, text, entry: null });
    } catch (err) {
      setError((err as Error).message || "Could not read uploaded CSV file.");
    } finally {
      setLoading(false);
    }
  }

  const parsed = useMemo(() => {
    if (!source) return null;
    const table = parseCsv(source.text);
    const kind = detectKind(table);
    return {
      table,
      kind,
      rowCount: table.rows.length,
      key: source.key,
      label: source.label,
      entry: source.entry,
    };
  }, [source]);

  return (
    <section id="dataset" className="scroll-mt-24 space-y-6">
      <SectionHead step="00" label="Your data" title="Run the whole pipeline on any bridge dataset">
        Pick one of the bundled real datasets below or upload your own CSV (up to 15 MB). Every chart, cluster, Markov chain,
        temperature model, and changepoint score is computed directly in your browser from the selected table.
      </SectionHead>

      {/* Dataset picker grid + upload */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Label>Bundled datasets ({manifest.length})</Label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#ea580c] bg-[#ea580c]/10 px-3 py-1.5 text-xs font-medium text-[#ea580c] transition-colors hover:bg-[#ea580c] hover:text-white">
            <Upload className="h-3.5 w-3.5" />
            Upload your own CSV
            <input type="file" accept=".csv" onChange={handleUpload} className="sr-only" />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {manifest.map((entry) => {
            const active = selectedId === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => void loadBundled(entry)}
                aria-pressed={active}
                className={cn(
                  "flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors",
                  active
                    ? "border-[#ea580c] bg-[#ea580c]/5 ring-1 ring-[#ea580c]"
                    : "border-border bg-background/50 hover:bg-muted/50",
                )}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn("rounded px-1.5 py-0.5 font-mono text-[10px] uppercase", KIND_BADGE[entry.kind])}>
                      {entry.kind}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {entry.rows.toLocaleString("en-US")} rows
                    </span>
                  </div>
                  <p className="text-xs font-semibold leading-snug text-foreground">{entry.title}</p>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[10px] text-muted-foreground">
                  <span className="truncate">{entry.region}</span>
                  <span className="shrink-0 font-mono">{entry.license}</span>
                </div>
              </button>
            );
          })}
        </div>

        {loading && (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ea580c]" />
            Computing…
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 text-xs text-[#ef4444]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {parsed && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
            <span className={cn("rounded px-1.5 py-0.5 font-mono text-[10px] uppercase", KIND_BADGE[parsed.kind])}>
              {parsed.kind}
            </span>
            <span className="font-mono font-medium text-foreground">
              {parsed.rowCount.toLocaleString("en-US")} rows
            </span>
            <span className="text-muted-foreground">· {parsed.label}</span>
            {parsed.entry && (
              <>
                <a
                  href={parsed.entry.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#ea580c] underline-offset-2 hover:underline"
                >
                  {parsed.entry.source}
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span className="text-muted-foreground">— {parsed.entry.note}</span>
              </>
            )}
          </div>
        )}

        {parsed && parsed.kind === "unknown" && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#ef4444]/40 bg-[#ef4444]/10 px-3 py-2 text-xs text-[#ef4444]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Unknown CSV kind: expected NBI inventory columns (e.g. STRUCTURE_NUMBER_008 + LOWEST_RATING), tracked modal
              frequencies (e.g. freq_mode_01_Hz), or at least two numeric acceleration channels.
            </span>
          </div>
        )}
      </div>

      {parsed?.kind === "inventory" && <InventoryView key={parsed.key} table={parsed.table} datasetKey={parsed.key} datasetLabel={parsed.label} />}
      {parsed?.kind === "monitoring" && <MonitoringView key={parsed.key} table={parsed.table} datasetKey={parsed.key} />}
      {parsed?.kind === "acceleration" && <AccelerationView key={parsed.key} table={parsed.table} />}
    </section>
  );
}

// ================================================================ 1. INVENTORY
function InventoryView({ table, datasetKey, datasetLabel }: { table: Table; datasetKey: string; datasetLabel: string }) {
  const bridges = useMemo(() => toBridges(table), [table]);
  const latestBridges = useMemo(
    () => latest(bridges).sort((a, b) => a.id.localeCompare(b.id)),
    [bridges],
  );
  const fit = useMemo(() => (bridges.length > 0 ? fitMarkov(bridges) : null), [bridges]);
  const fallbackTarget = useMemo(
    () => (bridges.length > 0 ? defaultTarget(bridges) : undefined),
    [bridges],
  );

  const [selectedBridgeId, setSelectedBridgeId] = useState<string>("");
  const target = useMemo(
    () => latestBridges.find((b) => b.id === selectedBridgeId) ?? fallbackTarget,
    [latestBridges, selectedBridgeId, fallbackTarget],
  );

  const { setBridge } = useSelectedBridge();
  useEffect(() => {
    if (target) setBridge({ id: target.id, span: target.span, built: target.built, dataset: datasetLabel });
  }, [target, datasetLabel, setBridge]);

  const shares = useMemo(() => conditionShares(latestBridges), [latestBridges]);
  const ageCurve = useMemo(() => conditionByAge(latestBridges), [latestBridges]);

  const fleetPoolCount = useMemo(
    () =>
      latestBridges.filter((b) =>
        [b.age, b.span, b.adt, b.width].every((v) => Number.isFinite(v) && v >= 0),
      ).length,
    [latestBridges],
  );

  const fleet = useMemo(() => {
    if (!target || fleetPoolCount < 4) return null;
    return fleetData(bridges, target);
  }, [bridges, target, fleetPoolCount]);

  const deterioration = useMemo(() => {
    if (!target || !fit) return null;
    return deteriorationData(bridges, target, fit);
  }, [bridges, target, fit]);

  if (!fit || !target) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
        No valid bridge records could be parsed from this inventory table.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <Label>Target bridge for fleet &amp; deterioration analysis</Label>
            <select
              aria-label="Target bridge"
              value={target.id}
              onChange={(e) => setSelectedBridgeId(e.target.value)}
              className="w-full max-w-md rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-[#ea580c] focus:outline-none"
            >
              {latestBridges.map((b) => (
                <option key={b.id} value={b.id}>
                  {`${b.id} · built ${b.built} · ${Number.isFinite(b.span) ? `${b.span} m` : "— m"} · ${condition3(b.lowest)}`}
                </option>
              ))}
            </select>
          </div>
          {fit.method === "age-profile" && (
            <p className="max-w-xl rounded-md border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-3 py-2 text-xs text-foreground">
              This table has a single year, so the Markov chain is fitted to the condition-by-age profile instead of real
              year-on-year transitions.
            </p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Bridges (latest)"
            value={latestBridges.length.toLocaleString("en-US")}
            sub={`${bridges.length.toLocaleString("en-US")} bridge-year rows`}
          />
          <Stat
            label="Good / Fair / Poor"
            value={`${(shares.Good * 100).toFixed(1)}% / ${(shares.Fair * 100).toFixed(1)}% / ${(shares.Poor * 100).toFixed(1)}%`}
            tone={shares.Poor > 0.15 ? "warn" : "good"}
            sub="Share of latest inspection ratings"
          />
          <Stat
            label="Markov method"
            value={fit.method}
            sub={`90% CI ${fit.ci90[0]}–${fit.ci90[1]} yr`}
          />
          <Stat
            label="Transitions used"
            value={fit.nTransitions.toLocaleString("en-US")}
            sub={`${fit.interventionsRemoved.toLocaleString("en-US")} interventions removed`}
          />
        </div>

        <div className="space-y-2 pt-2">
          <Label>Condition share by bridge age (10-year bins)</Label>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={ageCurve} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="age" tick={{ fontSize: 11 }} unit=" yr" />
              <YAxis
                domain={[0, 1]}
                tick={{ fontSize: 11 }}
                tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(age) => `Age ${age}–${Number(age) + 9} yr`}
                formatter={(v: number, name: string) => [`${(v * 100).toFixed(1)}%`, name]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="good" stackId="1" name="Good (>=7)" stroke="#10b981" fill="#10b981" fillOpacity={0.8} isAnimationActive={false} />
              <Area type="monotone" dataKey="fairHigh" stackId="1" name="Fair-high (6)" stroke="#eab308" fill="#eab308" fillOpacity={0.8} isAnimationActive={false} />
              <Area type="monotone" dataKey="fairLow" stackId="1" name="Fair-low (5)" stroke="#f97316" fill="#f97316" fillOpacity={0.8} isAnimationActive={false} />
              <Area type="monotone" dataKey="poor" stackId="1" name="Poor (<=4)" stroke="#ef4444" fill="#ef4444" fillOpacity={0.8} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {fleet ? (
        <Fleet3D key={`fleet-${datasetKey}-${target.id}`} data={fleet} sectionId="dataset-fleet" />
      ) : (
        <div className="rounded-xl border border-border bg-card p-5 text-xs text-muted-foreground">
          Fleet 3D clustering requires at least 4 bridges with valid age, span, ADT, and deck width.
        </div>
      )}

      {deterioration && <DeteriorationLab key={`${datasetKey}-${target.id}`} data={deterioration} />}
    </div>
  );
}

// ================================================================ 2. MONITORING
function MonitoringView({ table, datasetKey }: { table: Table; datasetKey: string }) {
  const series = useMemo(() => toMonitoring(table), [table]);
  const modes = useMemo(() => rankModes(series), [series]);
  const [selectedMode, setSelectedMode] = useState<string>("");

  const activeMode = useMemo(
    () => (modes.find((m) => m.name === selectedMode) ?? modes[0])?.name ?? "",
    [modes, selectedMode],
  );

  const analysis = useMemo(() => {
    if (!activeMode || series.modes.length === 0) return null;
    return analyseMode(series, activeMode);
  }, [series, activeMode]);

  const { chartData, eventChanges } = useMemo(() => {
    if (!analysis) return { chartData: [], eventChanges: [] as { i: number; label: string }[] };
    const n = analysis.idx.length;
    const stride = Math.max(1, Math.ceil(n / 1500));
    const rows: { i: number; label: string; f: number; predicted: number; cpScore: number }[] = [];
    for (let i = 0; i < n; i += stride) {
      rows.push({
        i,
        label: series.labels[analysis.idx[i]] ?? String(i),
        f: +analysis.f[i].toFixed(5),
        predicted: +analysis.predicted[i].toFixed(5),
        cpScore: +analysis.cpScore[i].toFixed(4),
      });
    }
    const changes: { i: number; label: string }[] = [];
    if (series.event) {
      let prev = series.event[analysis.idx[0]] ?? "";
      for (let i = 1; i < n; i++) {
        const cur = series.event[analysis.idx[i]] ?? "";
        if (cur && cur !== prev) {
          changes.push({ i, label: cur });
          prev = cur;
        }
      }
    }
    return { chartData: rows, eventChanges: changes.slice(0, 20) };
  }, [analysis, series]);

  if (!analysis) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
        No modal frequency columns with sufficient coverage (&gt;5%) were found in this table.
      </div>
    );
  }

  const firstAlarmLabel =
    analysis.firstAlarm !== null
      ? series.labels[analysis.idx[analysis.firstAlarm]] || `sample ${analysis.firstAlarm}`
      : "none";

  const xTick = (val: number) => {
    const idx = Math.min(analysis.idx.length - 1, Math.max(0, Math.round(val)));
    return (series.labels[analysis.idx[idx]] ?? String(idx)).slice(0, 10);
  };

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Label>Tracked mode ({modes.length} available)</Label>
          <select
            aria-label="Tracked mode"
            value={activeMode}
            onChange={(e) => setSelectedMode(e.target.value)}
            className="w-full max-w-md rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-[#ea580c] focus:outline-none"
          >
            {modes.map((m) => (
              <option key={m.name} value={m.name}>
                {`${m.name} · ${m.meanHz.toFixed(3)} Hz · ${(m.coverage * 100).toFixed(0)}%`}
              </option>
            ))}
          </select>
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          {analysis.idx.length.toLocaleString("en-US")} valid samples · reference window {analysis.nTrain}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat
          label="Mode"
          value={analysis.mode}
          sub={`${(analysis.coverage * 100).toFixed(1)}% coverage`}
        />
        <Stat
          label="Temp sensitivity"
          value={
            analysis.slopePctPerC !== null
              ? `${analysis.slopePctPerC >= 0 ? "+" : ""}${analysis.slopePctPerC.toFixed(4)} %/°C`
              : "no temperature column"
          }
          sub={series.tempName ?? undefined}
        />
        <Stat
          label="Temp model R²"
          value={analysis.r2 !== null ? analysis.r2.toFixed(3) : "n/a"}
          sub={`fitted on first ${analysis.nTrain} samples`}
        />
        <Stat
          label="First alarm time"
          value={firstAlarmLabel}
          tone={analysis.firstAlarm !== null ? "warn" : "good"}
          sub={`${analysis.alarms.length} samples > 0.5`}
        />
        <Stat
          label="Post-alarm shift"
          value={
            analysis.shiftPct !== null
              ? `${analysis.shiftPct >= 0 ? "+" : ""}${analysis.shiftPct.toFixed(2)} %`
              : "n/a"
          }
          sub="median residual shift vs reference"
        />
      </div>

      <div className="space-y-2 pt-2">
        <Label>Measured frequency vs temperature model prediction (Hz)</Label>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={chartData} syncId={`mon-${datasetKey}`} margin={{ top: 16, right: 16, left: -4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
            <XAxis
              dataKey="i"
              type="number"
              domain={[0, Math.max(0, analysis.idx.length - 1)]}
              tick={{ fontSize: 10 }}
              tickFormatter={xTick}
            />
            <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} tickFormatter={(v: number) => v.toFixed(3)} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(val) => {
                const idx = Math.min(analysis.idx.length - 1, Math.max(0, Math.round(Number(val))));
                return series.labels[analysis.idx[idx]] || `sample ${idx}`;
              }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <ReferenceLine x={analysis.nTrain} stroke="#10b981" strokeDasharray="4 3" />
            {eventChanges.map((ev) => (
              <ReferenceLine
                key={`f-ev-${ev.i}`}
                x={ev.i}
                stroke="#8b5cf6"
                strokeDasharray="3 3"
                label={{ value: ev.label, position: "insideTopRight", fontSize: 10, fill: "#8b5cf6" }}
              />
            ))}
            <Line dataKey="f" name="Measured (Hz)" stroke="#3b82f6" dot={false} strokeWidth={1.25} isAnimationActive={false} />
            <Line dataKey="predicted" name="Predicted (Hz)" stroke={ACCENT} dot={false} strokeWidth={1.5} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="space-y-2">
        <Label>BOCD changepoint score on temperature-compensated residual</Label>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={chartData} syncId={`mon-${datasetKey}`} margin={{ top: 16, right: 16, left: -4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
            <XAxis
              dataKey="i"
              type="number"
              domain={[0, Math.max(0, analysis.idx.length - 1)]}
              tick={{ fontSize: 10 }}
              tickFormatter={xTick}
            />
            <YAxis domain={[0, 1]} tick={{ fontSize: 10 }} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(val) => {
                const idx = Math.min(analysis.idx.length - 1, Math.max(0, Math.round(Number(val))));
                return series.labels[analysis.idx[idx]] || `sample ${idx}`;
              }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <ReferenceLine
              y={0.5}
              stroke="#ef4444"
              strokeDasharray="4 3"
              label={{ value: "0.5 threshold", position: "insideBottomRight", fontSize: 10, fill: "#ef4444" }}
            />
            <ReferenceLine
              x={analysis.nTrain}
              stroke="#10b981"
              strokeDasharray="4 3"
              label={{ value: "end of reference window", position: "insideTopLeft", fontSize: 10, fill: "#10b981" }}
            />
            {eventChanges.map((ev) => (
              <ReferenceLine
                key={`cp-ev-${ev.i}`}
                x={ev.i}
                stroke="#8b5cf6"
                strokeDasharray="3 3"
                label={{ value: ev.label, position: "insideTopRight", fontSize: 10, fill: "#8b5cf6" }}
              />
            ))}
            <Line dataKey="cpScore" name="BOCD cpScore" stroke={ACCENT} dot={false} strokeWidth={1.5} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ================================================================ 3. ACCELERATION
function AccelerationView({ table }: { table: Table }) {
  const acc = useMemo(() => toAcceleration(table), [table]);
  const [selectedChannel, setSelectedChannel] = useState<string>("");

  const activeChannel = useMemo(
    () => (acc.channels.find((c) => c.name === selectedChannel) ?? acc.channels[0])?.name ?? "",
    [acc.channels, selectedChannel],
  );

  const ch = useMemo(() => {
    if (!activeChannel || acc.channels.length === 0) return null;
    return analyseChannel(acc, activeChannel);
  }, [acc, activeChannel]);

  const psdData = useMemo(() => (ch ? ch.psd.filter((d) => d.p > 0) : []), [ch]);
  const cloudData = useMemo(
    () => (ch ? ch.cloud.map((p) => ({ x: +p[0].toFixed(4), y: +p[1].toFixed(4) })) : []),
    [ch],
  );
  const bocdData = useMemo(() => {
    if (!ch) return [];
    const n = ch.cpScore.length;
    const stride = Math.max(1, Math.ceil(n / 1500));
    const rows: { sec: number; cpScore: number }[] = [];
    for (let i = 0; i < n; i += stride) {
      rows.push({ sec: i, cpScore: +ch.cpScore[i].toFixed(4) });
    }
    return rows;
  }, [ch]);

  if (!ch) {
    return (
      <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
        No valid numeric acceleration channels were found in this CSV.
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Label>Channel ({acc.channels.length} available)</Label>
          <select
            aria-label="Acceleration channel"
            value={activeChannel}
            onChange={(e) => setSelectedChannel(e.target.value)}
            className="w-full max-w-md rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-[#ea580c] focus:outline-none"
          >
            {acc.channels.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <p className="font-mono text-xs text-muted-foreground">
          {ch.rmsWindows.length} 1-second RMS windows
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Sampling rate" value={`${acc.fs.toFixed(1)} Hz`} />
        <Stat label="RMS" value={fmtNum(ch.rms)} />
        <Stat label="Peak" value={fmtNum(ch.peak)} />
        <Stat label="Crest factor" value={ch.crest.toFixed(2)} />
        <Stat label="Kurtosis" value={ch.kurtosis.toFixed(2)} />
        <Stat
          label="Identified modes"
          value={ch.modesHz.length ? ch.modesHz.map((f) => `${f} Hz`).join(", ") : "none"}
        />
        <Stat label="Takens τ" value={`${ch.tau} samples`} />
        <Stat
          label="H0 persistence entropy"
          value={ch.h0Entropy.toFixed(3)}
          sub={`max life ${ch.h0MaxLife.toFixed(3)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 pt-2">
        <div className="space-y-2 rounded-lg border border-border bg-background/50 p-3">
          <Label>Welch PSD (log scale)</Label>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={psdData} margin={{ top: 10, right: 10, left: -6, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="f" type="number" domain={["auto", "auto"]} tick={{ fontSize: 10 }} unit=" Hz" />
              <YAxis
                scale="log"
                domain={["auto", "auto"]}
                allowDataOverflow
                tick={{ fontSize: 10 }}
                tickFormatter={(v: number) => v.toExponential(0)}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(v: number) => v.toExponential(3)}
                labelFormatter={(f) => `${Number(f).toFixed(2)} Hz`}
              />
              <Line dataKey="p" name="PSD" stroke={ACCENT} dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-background/50 p-3">
          <Label>Takens embedding</Label>
          <ResponsiveContainer width="100%" height={240}>
            <ScatterChart margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis type="number" dataKey="x" name="x(t)" domain={["auto", "auto"]} tick={{ fontSize: 10 }} />
              <YAxis type="number" dataKey="y" name="x(t+τ)" domain={["auto", "auto"]} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Scatter data={cloudData} name="Takens state" fill={ACCENT} fillOpacity={0.6} isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-background/50 p-3">
          <Label>BOCD over 1-second RMS windows</Label>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={bocdData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="sec" type="number" tick={{ fontSize: 10 }} unit=" s" />
              <YAxis domain={[0, 1]} tick={{ fontSize: 10 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(s) => `Window ${s} s`} />
              <ReferenceLine y={0.5} stroke="#ef4444" strokeDasharray="4 3" />
              <Line dataKey="cpScore" name="BOCD cpScore" stroke={ACCENT} dot={false} strokeWidth={1.5} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
