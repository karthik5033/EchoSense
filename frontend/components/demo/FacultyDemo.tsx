"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { analyseBeam, naturalFrequencies, SAMPLE_RATE } from "@/lib/beamDemo";
import { cn } from "@/lib/utils";

export interface FacultyDemoData {
  vibration: { name: string; f1: number }[];
  topoPerClass: Record<string, number>;
  bocd: { streams: number; detected: number; driftFa: number };
  fleet: { name: string; f1: number }[];
  fleetSize: { rows: number; bridges: number };
  bridge: {
    id: string;
    built: number;
    state: string;
    span: number;
    rfInv: { min: number; median: number; max: number };
    nbiRfInv: number | null;
    calibratedRfInv: number;
    timeToPoor: string;
    curve: { year: number; p: number }[];
    markovAcc: number;
    persistAcc: number;
  };
}

const SLIDES = ["The question", "Live beam lab", "Vibration results", "Fleet model", "Case-study bridge", "Takeaways"];
const DAMAGE_LEVELS = [
  { v: 0, label: "Healthy" },
  { v: 0.1, label: "Minor 10%" },
  { v: 0.25, label: "Moderate 25%" },
  { v: 0.45, label: "Severe 45%" },
];
const ACCENT = "#ea580c";
const MUTED = "#64748b";

export function FacultyDemo({ data }: { data: FacultyDemoData }) {
  const [slide, setSlide] = useState(0);
  const go = (d: number) => setSlide((s) => Math.min(SLIDES.length - 1, Math.max(0, s + d)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
          Faculty demo · {slide + 1}/{SLIDES.length} · use ← → keys
        </p>
        <nav aria-label="Demo slides" className="flex flex-wrap gap-1">
          {SLIDES.map((s, i) => (
            <button
              key={s}
              onClick={() => setSlide(i)}
              aria-current={i === slide ? "step" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs transition-colors",
                i === slide ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {i + 1}. {s}
            </button>
          ))}
        </nav>
      </div>

      <section className="min-h-[560px] rounded-xl border border-border bg-card p-6 sm:p-8" aria-live="polite">
        {slide === 0 && <IntroSlide data={data} />}
        {slide === 1 && <BeamLab />}
        {slide === 2 && <VibrationSlide data={data} />}
        {slide === 3 && <FleetSlide data={data} />}
        {slide === 4 && <BridgeSlide data={data} />}
        {slide === 5 && <TakeawaySlide />}
      </section>

      <div className="flex justify-between">
        <NavButton onClick={() => go(-1)} disabled={slide === 0}>
          <ChevronLeft className="h-4 w-4" /> Previous
        </NavButton>
        <NavButton onClick={() => go(1)} disabled={slide === SLIDES.length - 1}>
          Next <ChevronRight className="h-4 w-4" />
        </NavButton>
      </div>
    </div>
  );
}

function NavButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-40"
    />
  );
}

function Heading({ kicker, title, children }: { kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 space-y-2">
      <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">{kicker}</p>
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      {children && <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">{children}</p>}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function IntroSlide({ data }: { data: FacultyDemoData }) {
  return (
    <div className="flex h-full flex-col justify-center gap-8">
      <Heading kicker="TopoAE · AIML project (IS353IA)" title="Can the shape of a vibration signal warn us that a bridge is getting weaker?">
        We embed bridge vibration in phase space, measure its topology with persistent homology, and test whether those
        features are early damage precursors. We pair this with a fleet condition model and a single-bridge
        capacity and deterioration study.
      </Heading>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="1 · Vibration benchmark" value="4 damage states" note="Simulated Euler-Bernoulli beam, −5 to 35 °C" />
        <Stat label="2 · Fleet condition model" value={data.fleetSize.bridges.toLocaleString()} note="Pennsylvania NBI bridges, 2011–2025" />
        <Stat label="3 · Case-study bridge" value={`${data.bridge.built} · ${data.bridge.span} m`} note="Load rating + Markov deterioration" />
      </div>
      <p className="text-sm text-muted-foreground">Press → to open the live beam lab.</p>
    </div>
  );
}

function BeamLab() {
  const [damage, setDamage] = useState(0);
  const [temp, setTemp] = useState(20);
  const [seed, setSeed] = useState(7);
  const a = useMemo(() => analyseBeam(damage, temp, seed), [damage, temp, seed]);
  const ref = naturalFrequencies(0, 20)[0];
  const shift = ((a.frequencies[0] - ref) / ref) * 100;

  return (
    <div>
      <Heading kicker="Runs live in your browser" title="Live beam lab">
        Change the damage and the air temperature. The 30 m beam is simulated, its acceleration is embedded with
        Takens&apos; method, and the H0 persistence barcode is computed on the spot. Try{" "}
        <strong>Minor 10% at 20 °C</strong> against <strong>Healthy at −5 °C</strong>: the cold day moves the
        frequency as much as the damage does, which is exactly why topology struggled with mild damage.
      </Heading>

      <div className="mb-6 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <fieldset>
          <legend className="mb-2 text-xs font-medium">Damage (stiffness loss)</legend>
          <div className="flex flex-wrap gap-1">
            {DAMAGE_LEVELS.map((d) => (
              <button
                key={d.v}
                onClick={() => setDamage(d.v)}
                aria-pressed={damage === d.v}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-xs",
                  damage === d.v ? "border-transparent bg-primary text-primary-foreground" : "border-border hover:bg-muted",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs font-medium">
          Temperature: <span className="font-mono">{temp} °C</span>
          <input
            type="range"
            min={-5}
            max={35}
            value={temp}
            onChange={(e) => setTemp(Number(e.target.value))}
            className="mt-2 w-full accent-orange-600"
          />
        </label>
        <button
          onClick={() => setSeed((s) => s + 1)}
          className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" /> New traffic sample
        </button>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="1st natural frequency" value={`${a.frequencies[0].toFixed(3)} Hz`} />
        <Stat label="Shift vs healthy at 20 °C" value={`${shift >= 0 ? "+" : ""}${shift.toFixed(1)}%`} />
        <Stat label="Delay τ" value={`${a.tau} samples`} note={`${((a.tau / SAMPLE_RATE) * 1000).toFixed(0)} ms`} />
        <Stat label="H0 persistence entropy" value={a.entropy.toFixed(3)} note={`${a.deaths.length} bars`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Acceleration at the sensor (4 s)">
          <SignalPlot y={a.signal.slice(SAMPLE_RATE * 2, SAMPLE_RATE * 6)} />
        </Panel>
        <Panel title={`Takens phase portrait  x(t) vs x(t+${a.tau})`}>
          <PhasePlot pts={a.cloud} />
        </Panel>
        <Panel title="H0 barcode (longest 30 bars)">
          <Barcode deaths={a.deaths.slice(0, 30)} />
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="rounded-lg border border-border p-3">
      <figcaption className="mb-2 text-xs font-medium text-muted-foreground">{title}</figcaption>
      {children}
    </figure>
  );
}

const W = 300;
const H = 200;

function SignalPlot({ y }: { y: number[] }) {
  const max = Math.max(...y.map(Math.abs)) || 1;
  const d = y.map((v, i) => `${i ? "L" : "M"}${((i / (y.length - 1)) * W).toFixed(1)},${(H / 2 - (v / max) * (H / 2 - 4)).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Acceleration time series">
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--border)" />
      <path d={d} fill="none" stroke={MUTED} strokeWidth={0.8} />
    </svg>
  );
}

function PhasePlot({ pts }: { pts: number[][] }) {
  const max = Math.max(...pts.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])])) || 1;
  const s = (v: number, size: number) => size / 2 + (v / max) * (size / 2 - 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Delay-embedded phase portrait">
      {pts.map((p, i) => (
        <circle key={i} cx={s(p[0], W)} cy={s(-p[1], H)} r={1.6} fill={ACCENT} fillOpacity={0.55} />
      ))}
    </svg>
  );
}

function Barcode({ deaths }: { deaths: number[] }) {
  const max = deaths[0] || 1;
  const row = H / Math.max(deaths.length, 1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="H0 persistence barcode">
      {deaths.map((d, i) => (
        <rect key={i} x={0} y={i * row + 1} width={(d / max) * W} height={Math.max(1, row - 2)} fill={i < 3 ? ACCENT : MUTED} rx={1} />
      ))}
    </svg>
  );
}

function F1Bars({ rows, highlight }: { rows: { name: string; f1: number }[]; highlight: string }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={rows} layout="vertical" margin={{ left: 20, right: 30 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
        <XAxis type="number" domain={[0, 1]} tick={{ fontSize: 11 }} />
        <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 12 }} />
        <Tooltip formatter={(v: number) => v.toFixed(3)} />
        <Bar dataKey="f1" name="Macro F1" radius={[0, 3, 3, 0]} label={{ position: "right", fontSize: 11, formatter: (v: number) => v.toFixed(3) }}>
          {rows.map((r) => (
            <Cell key={r.name} fill={r.name === highlight ? ACCENT : MUTED} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function VibrationSlide({ data }: { data: FacultyDemoData }) {
  const pc = data.topoPerClass;
  return (
    <div>
      <Heading kicker="Simulated beam · record-grouped 5-fold CV" title="Topology alone trails the baselines">
        TopoAE (Takens + persistent homology + Random Forest) reaches a macro F1 of {data.vibration[4].f1.toFixed(3)}.
        Spectral features, a 1D CNN and an LSTM all exceed 0.9; fusing topology with spectral features gives{" "}
        {data.vibration[3].f1.toFixed(3)}.
      </Heading>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <F1Bars rows={data.vibration} highlight="TopoAE RF" />
        <div className="grid content-start gap-3">
          <Stat label="TopoAE F1 · severe 45%" value={(pc.SYNTHETIC_SEVERE_45PCT ?? 0).toFixed(2)} note="Severe damage is isolated reliably" />
          <Stat label="TopoAE F1 · minor 10%" value={(pc.SYNTHETIC_MINOR_10PCT ?? 0).toFixed(2)} note="Confused with healthy thermal variation" />
          <Stat
            label="BOCD on topological features"
            value={`${data.bocd.detected}/${data.bocd.streams} detected`}
            note={`25% stiffness loss; ${Math.round(data.bocd.driftFa * data.bocd.streams)}/${data.bocd.streams} false alarms on healthy temperature sweeps`}
          />
        </div>
      </div>
    </div>
  );
}

function FleetSlide({ data }: { data: FacultyDemoData }) {
  const gb = data.fleet[0].f1;
  const age = data.fleet[data.fleet.length - 1].f1;
  return (
    <div>
      <Heading kicker="Real Pennsylvania NBI · grouped by bridge" title="Gradient boosting beats structure age">
        Condition rating (Good / Fair / Poor) predicted from {data.fleetSize.rows.toLocaleString()} inspection rows on{" "}
        {data.fleetSize.bridges.toLocaleString()} bridges, with every rating column excluded to stop target leakage.
      </Heading>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <F1Bars rows={data.fleet} highlight="HistGB" />
        <div className="grid content-start gap-3">
          <Stat label="HistGradientBoosting macro F1" value={gb.toFixed(3)} />
          <Stat label="Age-only baseline macro F1" value={age.toFixed(3)} />
          <Stat label="Gain over age alone" value={`+${(gb - age).toFixed(3)}`} note="The clearest positive result in the project" />
        </div>
      </div>
    </div>
  );
}

function BridgeSlide({ data }: { data: FacultyDemoData }) {
  const b = data.bridge;
  return (
    <div>
      <Heading kicker={`PA NBI bridge ${b.id}`} title={`One ${b.built} bridge, ${b.span} m span`}>
        A simplified capacity model with assumed section properties gives a rating-factor interval that sits below the
        official PennDOT rating. A Markov chain fitted on similar bridges projects decades to Poor condition, but that
        horizon is extrapolated and it only ties a &quot;nothing changes&quot; baseline.
      </Heading>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <Panel title="P(Poor condition) over time, 0% traffic growth">
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={b.curve} margin={{ right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="year" tick={{ fontSize: 11 }} label={{ value: "years from 2025", position: "insideBottom", offset: -2, fontSize: 11 }} />
              <YAxis domain={[0, 1]} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number) => v.toFixed(3)} />
              <Line type="monotone" dataKey="p" name="P(Poor)" stroke={ACCENT} strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </Panel>
        <div className="grid content-start gap-3">
          <Stat label="Model RF inventory (assumed section)" value={`${b.rfInv.min.toFixed(2)} – ${b.rfInv.max.toFixed(2)}`} note={`median ${b.rfInv.median.toFixed(2)}`} />
          {b.nbiRfInv !== null && <Stat label="Official PennDOT (NBI) RF inventory" value={b.nbiRfInv.toFixed(2)} note={`A separately labelled calibrated section reproduces ${b.calibratedRfInv.toFixed(2)}`} />}
          <Stat label="Expected time to Poor" value={b.timeToPoor.split(" (")[0]} note={b.timeToPoor.includes(" (") ? b.timeToPoor.slice(b.timeToPoor.indexOf(" (") + 2, -1).toLowerCase() : "Extrapolated, high uncertainty"} />
          <Stat label="Backtest accuracy: Markov vs persistence" value={`${b.markovAcc.toFixed(3)} vs ${b.persistAcc.toFixed(3)}`} />
        </div>
      </div>
    </div>
  );
}

function TakeawaySlide() {
  const items = [
    ["Topology is not a better damage detector here", "On the simulated beam it trails spectral, CNN and LSTM baselines; it only flags severe damage reliably."],
    ["Temperature is the real confounder", "A 10% stiffness loss and a freezing day move the frequencies by similar amounts, as the live lab shows."],
    ["Fleet data helps", "Gradient boosting on NBI records clearly beats structure age alone for condition rating."],
    ["Research software, not an inspection tool", "No Z24 or field validation yet; real sensors and formal engineering inspection are required."],
  ];
  return (
    <div>
      <Heading kicker="What we learned" title="Takeaways" />
      <ol className="grid gap-4 sm:grid-cols-2">
        {items.map(([t, d], i) => (
          <li key={t} className="rounded-lg border border-border p-5">
            <p className="font-mono text-xs text-muted-foreground">0{i + 1}</p>
            <p className="mt-1 font-semibold">{t}</p>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
