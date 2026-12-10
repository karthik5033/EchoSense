"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Loader2, Pause, Play, RotateCcw } from "lucide-react";
import { CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { simulateMonitoring, type MonitorConfig, type MonitorResult } from "@/lib/labScience";
import { cn } from "@/lib/utils";
import { Chip, Label, SectionHead, Slider, Stat } from "./BridgeTwin3D";
import { heat, makeLabel, useThreeScene } from "./useThreeScene";

const DAYS = 365;
const ROW_STEP = 2; // waterfall uses every 2nd day
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STREAMS = [
  { key: "comp", label: "Temperature-compensated f₁", color: "#ea580c" },
  { key: "raw", label: "Raw f₁ (no compensation)", color: "#3b82f6" },
  { key: "topo", label: "Topological entropy", color: "#8b5cf6" },
] as const;
type StreamKey = (typeof STREAMS)[number]["key"];

const monthOf = (d: number) => MONTHS[Math.min(11, Math.floor((d / 365) * 12))];

export function MonitoringLab() {
  const [onset, setOnset] = useState(220);
  const [damaged, setDamaged] = useState(true);
  const [severity, setSeverity] = useState(0.15);
  const [location, setLocation] = useState(0.5);
  const [progressive, setProgressive] = useState(false);
  const [trainDays, setTrainDays] = useState(120);
  const [seed, setSeed] = useState(11);
  const [result, setResult] = useState<MonitorResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [cursor, setCursor] = useState(DAYS - 1);
  const [playing, setPlaying] = useState(false);
  const [stream, setStream] = useState<StreamKey>("comp");
  const [hazard, setHazard] = useState(250);
  const [smooth, setSmooth] = useState(false);

  const cfg: MonitorConfig = useMemo(
    () => ({ days: DAYS, onsetDay: damaged ? onset : null, severity, location, progressive, trainDays, seed, hazard, smooth }),
    [damaged, onset, severity, location, progressive, trainDays, seed, hazard, smooth],
  );

  // the year simulation takes ~1 s, so it runs after a short debounce and off the input event
  useEffect(() => {
    setBusy(true);
    const id = window.setTimeout(() => {
      setResult(simulateMonitoring(cfg));
      setBusy(false);
    }, 120);
    return () => window.clearTimeout(id);
  }, [cfg]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setCursor((c) => {
        if (c >= DAYS - 1) { setPlaying(false); return c; }
        return Math.min(DAYS - 1, c + 3);
      });
    }, 60);
    return () => window.clearInterval(id);
  }, [playing]);

  const replay = () => { setCursor(trainDays); setPlaying(true); };

  return (
    <section id="monitoring" className="scroll-mt-24 space-y-4">
      <SectionHead step="05" label="Detection · one year of monitoring, Bayesian changepoints" title="When did the bridge change? A year of data, analysed live">
        365 daily 60 s records are simulated with a seasonal temperature cycle and a damage event you choose. Each day, f₁ is
        identified by Welch PSD peak picking. A model f₁ = a + bT + c·max(0, −T) is fitted on the training months, and the residual
        stream goes into Bayesian Online Changepoint Detection (Adams &amp; MacKay 2007). The raw and topological streams run beside it
        for comparison.
      </SectionHead>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Waterfall result={result} cursor={cursor} cfg={cfg} />
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>Scenario</Label>
          <div className="grid grid-cols-2 gap-1">
            <Chip active={damaged} onClick={() => setDamaged(true)}>Damage event</Chip>
            <Chip active={!damaged} onClick={() => setDamaged(false)}>Healthy control</Chip>
            <Chip active={!progressive} onClick={() => setProgressive(false)}>Sudden (impact)</Chip>
            <Chip active={progressive} onClick={() => setProgressive(true)}>Progressive (60 d)</Chip>
          </div>
          {progressive && <p className="rounded-md bg-[#f59e0b]/10 px-2 py-1.5 text-[11px] text-[#b45309] dark:text-[#fbbf24]">BOCD is built for abrupt changes. A slow 60-day ramp often slips under it, which is an honest limitation; trend tests such as CUSUM suit drift better.</p>}
          <Slider label="Damage onset" value={onset} min={trainDays + 10} max={340} step={1} fmt={(v) => `day ${v} · ${monthOf(v)}`} onChange={setOnset} />
          <Slider label="Zone stiffness loss" value={severity} min={0.1} max={0.8} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={setSeverity} />
          <Slider label="Zone location" value={location} min={0.1} max={0.9} step={0.05} fmt={(v) => `${(v * 30).toFixed(1)} m`} onChange={setLocation} />
          <Slider label="Training period" value={trainDays} min={45} max={200} step={5} fmt={(v) => `${v} days (to ${monthOf(v)})`} onChange={(v) => { setTrainDays(v); if (onset < v + 10) setOnset(v + 10); }} />
          <Slider label="BOCD hazard 1/λ (expected days between changes)" value={Math.log10(hazard)} min={1.7} max={3.7} step={0.05} fmt={(v) => `λ = ${Math.round(10 ** v)} d`} onChange={(v) => setHazard(Math.round(10 ** v))} />
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} className="accent-[#ea580c]" />
            3-day mean before BOCD (less noise, but breaks the iid assumption)
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            <button type="button" onClick={replay} className="flex items-center justify-center gap-1 rounded-md bg-[#ea580c] py-2 text-xs font-medium text-white hover:bg-[#c2410c]"><Play className="h-3.5 w-3.5" /> Stream</button>
            <button type="button" onClick={() => setPlaying((p) => !p)} className="flex items-center justify-center gap-1 rounded-md border border-border py-2 text-xs hover:bg-muted">{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{playing ? "Pause" : "Resume"}</button>
            <button type="button" onClick={() => setSeed((s) => s + 1)} className="flex items-center justify-center gap-1 rounded-md border border-border py-2 text-xs hover:bg-muted"><RotateCcw className="h-3.5 w-3.5" /> Reseed</button>
          </div>
          <Slider label="Day cursor" value={cursor} min={0} max={DAYS - 1} step={1} fmt={(v) => `day ${v} · ${monthOf(v)}`} onChange={(v) => { setPlaying(false); setCursor(v); }} />
          {result && (
            <div className="grid grid-cols-2 gap-2">
              <Stat label="df₁/dT (fitted)" value={`${(result.tempModel.b * 1000).toFixed(1)} mHz/°C`} sub={`freeze term ${(result.tempModel.c * 1000).toFixed(1)} mHz/°C`} />
              <Stat label="Temperature model R²" value={result.tempModel.r2.toFixed(2)} sub="on training days" />
            </div>
          )}
        </div>
      </div>

      {result && <Detection result={result} cursor={cursor} cfg={cfg} stream={stream} setStream={setStream} busy={busy} />}
      <Benchmark cfg={cfg} />
    </section>
  );
}

function Waterfall({ result, cursor, cfg }: { result: MonitorResult | null; cursor: number; cfg: MonitorConfig }) {
  const box = useRef<HTMLDivElement>(null);
  const { ctx, ready } = useThreeScene(box, { camera: [-15, 13, 17], target: [0, 1, 0] });
  const meshRef = useRef<THREE.Mesh | null>(null);
  const cursorRef = useRef<THREE.Mesh | null>(null);
  const trackRef = useRef<THREE.Line | null>(null);

  useEffect(() => {
    if (!ready || !ctx.current || !result) return;
    const { scene } = ctx.current;
    const g = new THREE.Group();
    const { rows, bins, df } = result.waterfall;
    // average each displayed row over its ROW_STEP days and 3 neighbouring bins: the raw daily log PSD is too spiky to read
    const used = rows.filter((_, i) => i % ROW_STEP === 0).map((_, ri) => {
      const block = rows.slice(ri * ROW_STEP, ri * ROW_STEP + ROW_STEP);
      return Float32Array.from({ length: bins }, (_, k) => {
        let sum = 0, cnt = 0;
        for (const r of block) for (let j = Math.max(0, k - 1); j <= Math.min(bins - 1, k + 1); j++) { sum += r[j]; cnt++; }
        return sum / cnt;
      });
    });
    const W = 20, D = 24, H = 5;
    let lo = Infinity, hi = -Infinity;
    used.forEach((r) => r.forEach((v) => { lo = Math.min(lo, v); hi = Math.max(hi, v); }));
    lo = Math.max(lo, hi - 5); // show 5 decades of dynamic range
    const pos = new Float32Array(used.length * bins * 3);
    const col = new Float32Array(used.length * bins * 3);
    const c = new THREE.Color();
    used.forEach((r, ri) => {
      for (let k = 0; k < bins; k++) {
        const u = Math.max(0, (r[k] - lo) / (hi - lo));
        const o = (ri * bins + k) * 3;
        pos[o] = (k / (bins - 1)) * W - W / 2;
        pos[o + 1] = u * H;
        pos[o + 2] = (ri / (used.length - 1)) * D - D / 2;
        heat(u ** 1.4, c);
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
      }
    });
    const idx: number[] = [];
    for (let ri = 0; ri < used.length - 1; ri++) for (let k = 0; k < bins - 1; k++) {
      const a = ri * bins + k, b = a + 1, d = a + bins, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }));
    g.add(mesh);
    meshRef.current = mesh;

    const fx = (f: number) => (f / (bins * df)) * W - W / 2;
    const dz = (d: number) => (d / (DAYS - 1)) * D - D / 2;
    // identified f1 track
    const track = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(result.days.map((d) => new THREE.Vector3(fx(d.f1), H + 0.15, dz(d.day)))),
      new THREE.LineBasicMaterial({ color: 0xffffff }),
    );
    g.add(track);
    trackRef.current = track;
    // training band and onset plane
    const band = new THREE.Mesh(new THREE.PlaneGeometry(W, (cfg.trainDays / DAYS) * D), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    band.rotation.x = -Math.PI / 2;
    band.position.set(0, -0.02, dz(cfg.trainDays / 2));
    g.add(band);
    const trainLabel = makeLabel("temperature-model training", "#86efac", 0.7);
    trainLabel.position.set(W / 2 + 2.4, 0.3, dz(cfg.trainDays / 2));
    g.add(trainLabel);
    if (cfg.onsetDay !== null) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 1), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
      plane.position.set(0, (H + 1) / 2, dz(cfg.onsetDay));
      g.add(plane);
      const l = makeLabel(`damage onset · day ${cfg.onsetDay}`, "#fca5a5", 0.7);
      l.position.set(W / 2 + 2.2, H + 0.8, dz(cfg.onsetDay));
      g.add(l);
    }
    const cur = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    cur.position.y = (H + 1) / 2;
    g.add(cur);
    cursorRef.current = cur;
    // axes labels
    for (const f of [0, 2.5, 5, 7.5, 10]) {
      const s = makeLabel(`${f} Hz`, "#cbd5e1", 0.55);
      s.position.set(fx(f), -0.4, D / 2 + 0.9);
      g.add(s);
    }
    [0, 3, 6, 9].forEach((m) => {
      const s = makeLabel(MONTHS[m], "#cbd5e1", 0.55);
      s.position.set(-W / 2 - 1.2, -0.3, dz((m / 12) * 365));
      g.add(s);
    });
    const ttl = makeLabel("log PSD · frequency × day", "#e2e8f0", 0.7);
    ttl.position.set(0, H + 2, -D / 2);
    g.add(ttl);
    scene.add(g);
    return () => {
      scene.remove(g);
      g.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material)?.dispose?.(); });
      meshRef.current = null; cursorRef.current = null; trackRef.current = null;
    };
  }, [ready, ctx, result, cfg.onsetDay, cfg.trainDays]);

  // reveal rows up to the cursor without rebuilding geometry
  useEffect(() => {
    if (!result) return;
    const bins = result.waterfall.bins;
    const rowsVisible = Math.max(1, Math.floor(cursor / ROW_STEP));
    meshRef.current?.geometry.setDrawRange(0, rowsVisible * (bins - 1) * 6);
    trackRef.current?.geometry.setDrawRange(0, cursor + 1);
    if (cursorRef.current) cursorRef.current.position.z = (cursor / (DAYS - 1)) * 24 - 12;
  }, [cursor, result]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-b from-slate-950 to-slate-900">
      <div ref={box} className="h-[460px] w-full cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/50 px-2 py-1 font-mono text-[11px] text-slate-200">
        3D spectral waterfall · white line = identified f₁ · modes at ~2.5, 10 Hz
      </div>
      {!result && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-300"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> simulating 365 days…</div>}
    </div>
  );
}

function Detection({ result, cursor, cfg, stream, setStream, busy }: { result: MonitorResult; cursor: number; cfg: MonitorConfig; stream: StreamKey; setStream: (s: StreamKey) => void; busy: boolean }) {
  const view = result.days.slice(0, cursor + 1);
  const bocdOf = { comp: result.bocdComp, raw: result.bocdRaw, topo: result.bocdTopo };
  const chartData = view.map((d) => ({
    day: d.day,
    temp: +d.temp.toFixed(1),
    f1: +d.f1.toFixed(4),
    pred: +d.f1Pred.toFixed(4),
    comp: +d.zComp.toFixed(2),
    raw: +d.zRaw.toFixed(2),
    topo: +d.zTopo.toFixed(2),
    pComp: +result.bocdComp.cpScore[d.day].toFixed(3),
    pRaw: +result.bocdRaw.cpScore[d.day].toFixed(3),
    pTopo: +result.bocdTopo.cpScore[d.day].toFixed(3),
    dmg: +(d.trueDamage * 100).toFixed(1),
  }));
  const shown = (a: number | null) => (a !== null && a <= cursor ? a : null);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {STREAMS.map((s) => {
          const a = result.alarms[s.key];
          const first = shown(a.firstAfterOnset);
          const fa = a.alarmDays.filter((d) => d <= cursor && (cfg.onsetDay === null || d < cfg.onsetDay)).length;
          return (
            <button key={s.key} type="button" onClick={() => setStream(s.key)} aria-pressed={stream === s.key}
              className={cn("rounded-xl border bg-card p-4 text-left transition-colors", stream === s.key ? "border-[#ea580c] ring-1 ring-[#ea580c]" : "border-border hover:bg-muted/50")}>
              <p className="flex items-center gap-2 text-sm font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Stat label="First alarm after onset"
                  value={cfg.onsetDay === null ? "n/a" : first !== null ? `day ${first}` : cursor < (cfg.onsetDay ?? 0) ? "waiting" : "missed"}
                  tone={cfg.onsetDay === null ? undefined : first !== null ? "good" : cursor >= (cfg.onsetDay ?? 0) ? "bad" : undefined}
                  sub={first !== null && a.delay !== null ? `delay ${a.delay} d` : undefined} />
                <Stat label={cfg.onsetDay === null ? "False-alarm days" : "False alarms pre-onset"} value={`${fa}`} tone={fa === 0 ? "good" : "bad"} sub="score > 0.5" />
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Identified f₁ vs temperature model {busy && "· updating…"}</Label>
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={chartData} margin={{ top: 10, right: 6, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="day" type="number" domain={[0, DAYS - 1]} tick={{ fontSize: 10 }} />
              <YAxis yAxisId="f" domain={["auto", "auto"]} tick={{ fontSize: 10 }} tickFormatter={(v) => v.toFixed(2)} />
              <YAxis yAxisId="t" orientation="right" tick={{ fontSize: 10 }} unit="°" />
              <Tooltip />
              <ReferenceArea yAxisId="f" x1={0} x2={cfg.trainDays} fill="#22c55e" fillOpacity={0.08} />
              {cfg.onsetDay !== null && <ReferenceLine yAxisId="f" x={cfg.onsetDay} stroke="#ef4444" strokeDasharray="4 3" label={{ value: "onset", fontSize: 10, fill: "#ef4444" }} />}
              <Line yAxisId="t" dataKey="temp" name="temperature °C" stroke="#94a3b8" dot={false} strokeWidth={1} isAnimationActive={false} />
              <Scatter yAxisId="f" dataKey="f1" name="identified f₁ (Hz)" fill="#3b82f6" isAnimationActive={false} shape={(p: { cx?: number; cy?: number }) => <circle cx={p.cx} cy={p.cy} r={1.8} fill="#3b82f6" />} />
              <Line yAxisId="f" dataKey="pred" name="healthy prediction" stroke="#ea580c" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Standardised monitoring streams (z-scores)</Label>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={chartData} margin={{ top: 10, right: 6, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="day" type="number" domain={[0, DAYS - 1]} tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} domain={[-10, 6]} allowDataOverflow />
              <Tooltip />
              <ReferenceArea x1={0} x2={cfg.trainDays} fill="#22c55e" fillOpacity={0.08} />
              {cfg.onsetDay !== null && <ReferenceLine x={cfg.onsetDay} stroke="#ef4444" strokeDasharray="4 3" />}
              <ReferenceLine y={0} stroke="#64748b" />
              {STREAMS.map((s) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={s.color} dot={false} strokeWidth={stream === s.key ? 2 : 1} strokeOpacity={stream === s.key ? 1 : 0.45} isAnimationActive={false} />)}
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>BOCD run-length posterior P(rₜ | x₁:ₜ) · {STREAMS.find((s) => s.key === stream)!.label}</Label>
          <RunLengthHeatmap posterior={bocdOf[stream].posterior} cursor={cursor} onset={cfg.onsetDay} trainDays={cfg.trainDays} />
          <p className="mt-1 text-[11px] text-muted-foreground">
            Each column is a day; brightness is the posterior probability of the time since the last change. A healthy structure climbs
            the diagonal. A change drops the mass back to r = 0.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Changepoint score P(rₜ ≤ 7 days) and true damage</Label>
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={chartData} margin={{ top: 10, right: 6, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="day" type="number" domain={[0, DAYS - 1]} tick={{ fontSize: 10 }} />
              <YAxis yAxisId="p" domain={[0, 1]} tick={{ fontSize: 10 }} />
              <YAxis yAxisId="d" orientation="right" domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" />
              <Tooltip />
              <ReferenceLine yAxisId="p" y={0.5} stroke="#ef4444" strokeDasharray="4 3" label={{ value: "alarm", fontSize: 10, fill: "#ef4444", position: "insideTopLeft" }} />
              <ReferenceArea yAxisId="p" x1={0} x2={cfg.trainDays} fill="#22c55e" fillOpacity={0.08} />
              <Line yAxisId="d" dataKey="dmg" name="true zone loss %" stroke="#64748b" strokeDasharray="5 3" dot={false} isAnimationActive={false} />
              <Line yAxisId="p" dataKey="pComp" name="compensated" stroke="#ea580c" dot={false} strokeWidth={stream === "comp" ? 2 : 1} isAnimationActive={false} />
              <Line yAxisId="p" dataKey="pRaw" name="raw" stroke="#3b82f6" dot={false} strokeWidth={stream === "raw" ? 2 : 1} isAnimationActive={false} />
              <Line yAxisId="p" dataKey="pTopo" name="topological" stroke="#8b5cf6" dot={false} strokeWidth={stream === "topo" ? 2 : 1} isAnimationActive={false} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function RunLengthHeatmap({ posterior, cursor, onset, trainDays }: { posterior: Float32Array[]; cursor: number; onset: number | null; trainDays: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const W = DAYS, H = 200, maxR = 365;
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d")!;
    const img = g.createImageData(W, H);
    const c = new THREE.Color();
    for (let t = 0; t < W; t++) {
      const col = posterior[t];
      for (let y = 0; y < H; y++) {
        const r0 = Math.floor(((H - 1 - y) / H) * maxR), r1 = Math.floor(((H - y) / H) * maxR);
        let p = 0;
        if (t <= cursor && col) for (let r = r0; r <= r1 && r < col.length; r++) p += col[r];
        const v = p > 0 ? Math.max(0, 1 + Math.log10(p) / 4) : 0; // log scale, 4 decades
        heat(v, c);
        const o = (y * W + t) * 4;
        img.data[o] = t <= cursor ? c.r * 255 * (0.25 + 0.75 * v) : 20;
        img.data[o + 1] = t <= cursor ? c.g * 255 * (0.25 + 0.75 * v) : 22;
        img.data[o + 2] = t <= cursor ? c.b * 255 * (0.25 + 0.75 * v) : 30;
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    g.strokeStyle = "rgba(34,197,94,0.9)";
    g.setLineDash([3, 3]);
    g.beginPath(); g.moveTo(trainDays, 0); g.lineTo(trainDays, H); g.stroke();
    if (onset !== null) { g.strokeStyle = "rgba(239,68,68,0.95)"; g.beginPath(); g.moveTo(onset, 0); g.lineTo(onset, H); g.stroke(); }
  }, [posterior, cursor, onset, trainDays]);
  return (
    <div className="relative mt-2">
      <canvas ref={ref} className="h-[220px] w-full rounded-md [image-rendering:pixelated]" role="img" aria-label="BOCD run-length posterior heatmap" />
      <span className="absolute left-1 top-1 font-mono text-[10px] text-slate-300">r = 365 d</span>
      <span className="absolute bottom-1 left-1 font-mono text-[10px] text-slate-300">r = 0</span>
      <span className="absolute bottom-1 right-1 font-mono text-[10px] text-slate-300">day →</span>
    </div>
  );
}

/** Monte Carlo benchmark: rerun the current scenario over many seeds, chunked so the page stays responsive. */
function Benchmark({ cfg }: { cfg: MonitorConfig }) {
  const [n, setN] = useState(10);
  const [progress, setProgress] = useState<number | null>(null);
  const [rows, setRows] = useState<{ key: StreamKey; det: number; delays: number[]; fa: number; runs: number }[] | null>(null);
  const cancel = useRef(false);
  useEffect(() => { cancel.current = true; setRows(null); setProgress(null); }, [cfg]);

  const run = () => {
    cancel.current = false;
    const acc = STREAMS.map((s) => ({ key: s.key as StreamKey, det: 0, delays: [] as number[], fa: 0, runs: 0 }));
    let i = 0;
    setProgress(0);
    const step = () => {
      if (cancel.current) return;
      const r = simulateMonitoring({ ...cfg, seed: 1000 + i });
      acc.forEach((a) => {
        const al = r.alarms[a.key];
        a.runs++;
        a.fa += al.falseAlarmEpisodes;
        if (al.delay !== null && al.delay <= 60) { a.det++; a.delays.push(al.delay); }
      });
      i++;
      setProgress(i / n);
      setRows(acc.map((a) => ({ ...a, delays: [...a.delays] })));
      if (i < n) window.setTimeout(step, 0);
      else setProgress(null);
    };
    window.setTimeout(step, 0);
  };

  const median = (v: number[]) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Label>Monte Carlo benchmark of this scenario</Label>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Re-simulates the same scenario with {n} independent seeds (new traffic, noise and weather each time). A detection counts if the
            first alarm comes within 60 days of onset. This is the same protocol as the backend&apos;s 30-seed BOCD benchmark.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select value={n} onChange={(e) => setN(+e.target.value)} className="rounded-md border border-border bg-background px-2 py-1.5 text-xs" aria-label="Number of seeds">
            {[5, 10, 20, 30].map((v) => <option key={v} value={v}>{v} seeds</option>)}
          </select>
          <button type="button" onClick={run} disabled={progress !== null} className="flex items-center gap-1 rounded-md bg-[#ea580c] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#c2410c] disabled:opacity-60">
            {progress !== null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} {progress !== null ? `${Math.round(progress * 100)}%` : "Run benchmark"}
          </button>
        </div>
      </div>
      {progress !== null && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-[#ea580c] transition-all" style={{ width: `${progress * 100}%` }} /></div>}
      {rows && (
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Stream</th><th>Runs</th><th>{cfg.onsetDay === null ? "Detections (n/a)" : "Detected ≤ 60 d"}</th><th>Median delay</th><th>False-alarm episodes / run</th></tr></thead>
          <tbody className="font-mono">
            {rows.map((r) => {
              const s = STREAMS.find((x) => x.key === r.key)!;
              const md = median(r.delays);
              return (
                <tr key={r.key} className="border-t border-border">
                  <td className="py-1.5 font-sans"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</td>
                  <td>{r.runs}</td>
                  <td>{cfg.onsetDay === null ? "–" : `${r.det}/${r.runs} (${Math.round((100 * r.det) / Math.max(1, r.runs))}%)`}</td>
                  <td>{md === null ? "–" : `${md} d`}</td>
                  <td>{(r.fa / Math.max(1, r.runs)).toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
