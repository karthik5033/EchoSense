"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RefreshCw } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { chooseTau, naturalFrequencies, persistenceEntropy, simulateAcceleration, standardize, takensEmbed, SAMPLE_RATE } from "@/lib/beamDemo";
import { bandpass, farthestPointSample, ripsPersistence, type PersistencePair } from "@/lib/labScience";
import { cn } from "@/lib/utils";
import { Chip, Label, SectionHead, Slider, Stat } from "./BridgeTwin3D";
import { makeLabel, useThreeScene } from "./useThreeScene";

const LEVELS = [
  { v: 0, label: "Healthy" },
  { v: 0.1, label: "Minor 10%" },
  { v: 0.25, label: "Moderate 25%" },
  { v: 0.45, label: "Severe 45%" },
];
const N_SAMPLE = 64;
const SCALE = 3.2;

interface TopoRun {
  signal: number[];
  tau: number;
  cloud: number[][];
  sample: number[][];
  pairs: PersistencePair[];
  maxR: number;
  features: { h0Entropy: number; h1Entropy: number; h1Total: number; h1Max: number; nH1: number };
}

const BANDS = { modal_low: { label: "Modal low 0.5–6 Hz", lo: 0.5, hi: 6 }, full: { label: "Full band", lo: 0, hi: 0 } } as const;
type Band = keyof typeof BANDS;

function runTopology(damage: number, temp: number, seed: number, band: Band): TopoRun {
  const raw = standardize(simulateAcceleration(damage, temp, 10, seed));
  const b = BANDS[band];
  const signal = band === "full" ? raw : standardize(bandpass(raw, b.lo, b.hi));
  const win = signal.slice(SAMPLE_RATE * 2, SAMPLE_RATE * 6);
  const tau = chooseTau(win);
  const cloud = takensEmbed(win, tau);
  const sample = farthestPointSample(cloud.filter((_, i) => i % 2 === 0), N_SAMPLE);
  // cap the filtration at the 45th percentile of pairwise distances to keep the triangle count small
  const d: number[] = [];
  for (let i = 0; i < sample.length; i++) for (let j = i + 1; j < sample.length; j++) d.push(Math.hypot(...sample[i].map((v, k) => v - sample[j][k])));
  d.sort((a, b) => a - b);
  const maxR = d[Math.floor(d.length * 0.45)];
  const pairs = ripsPersistence(sample, maxR);
  const h0 = pairs.filter((p) => p.dim === 0).map((p) => p.death - p.birth);
  const h1 = pairs.filter((p) => p.dim === 1).map((p) => p.death - p.birth);
  return {
    signal, tau, cloud, sample, pairs, maxR,
    features: {
      h0Entropy: persistenceEntropy(h0),
      h1Entropy: persistenceEntropy(h1),
      h1Total: h1.reduce((s, v) => s + v, 0),
      h1Max: h1.length ? Math.max(...h1) : 0,
      nH1: h1.length,
    },
  };
}

export function TopologyLab3D() {
  const box = useRef<HTMLDivElement>(null);
  const { ctx, ready } = useThreeScene(box, { camera: [9, 7, 11], target: [0, 0, 0], autoRotate: true });
  const [damage, setDamage] = useState(0.25);
  const [temp, setTemp] = useState(20);
  const [seed, setSeed] = useState(7);
  const [eps, setEps] = useState(0.35);
  const [band, setBand] = useState<Band>("modal_low");
  const [showRef, setShowRef] = useState(true);

  const run = useMemo(() => runTopology(damage, temp, seed, band), [damage, temp, seed, band]);
  const ref = useMemo(() => runTopology(0, temp, seed, band), [temp, seed, band]);
  const epsAbs = eps * run.maxR;

  const betti = useMemo(() => {
    const steps = 40;
    return Array.from({ length: steps + 1 }, (_, i) => {
      const r = (run.maxR * i) / steps;
      const b0 = 1 + run.pairs.filter((p) => p.dim === 0 && p.death > r).length;
      const b1 = run.pairs.filter((p) => p.dim === 1 && p.birth <= r && p.death > r).length;
      return { r: +r.toFixed(3), b0, b1 };
    });
  }, [run]);
  const bettiAt = betti[Math.round(eps * 40)];

  const live = useRef({ run, ref, epsAbs, showRef });
  live.current = { run, ref, epsAbs, showRef };

  // static scaffolding: axes and labels
  useEffect(() => {
    if (!ready || !ctx.current) return;
    const { scene } = ctx.current;
    const g = new THREE.Group();
    const axisMat = new THREE.LineBasicMaterial({ color: 0x64748b });
    const L = 5.5;
    const pts = [[-L, 0, 0], [L, 0, 0], [0, -L, 0], [0, L, 0], [0, 0, -L], [0, 0, L]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), axisMat));
    [["x(t)", L, 0, 0], ["x(t+τ)", 0, L, 0], ["x(t+2τ)", 0, 0, L]].forEach(([t, x, y, z]) => {
      const s = makeLabel(t as string, "#cbd5e1", 0.55);
      s.position.set(x as number, (y as number) + 0.3, z as number);
      g.add(s);
    });
    scene.add(g);
    return () => { scene.remove(g); };
  }, [ready, ctx]);

  // data-dependent objects: rebuilt when the run or epsilon changes
  useEffect(() => {
    if (!ready || !ctx.current) return;
    const { scene } = ctx.current;
    const g = new THREE.Group();
    const toV = (p: number[]) => new THREE.Vector3(p[0] * SCALE / 2, p[1] * SCALE / 2, p[2] * SCALE / 2);

    // full trajectory coloured by time
    const traj = run.cloud.filter((_, i) => i % 2 === 0);
    const tg = new THREE.BufferGeometry().setFromPoints(traj.map(toV));
    const tc = new Float32Array(traj.length * 3);
    const c = new THREE.Color();
    traj.forEach((_, i) => { c.setHSL(0.08 + 0.55 * (i / traj.length), 0.85, 0.55); tc.set([c.r, c.g, c.b], i * 3); });
    tg.setAttribute("color", new THREE.BufferAttribute(tc, 3));
    g.add(new THREE.Line(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55 })));

    if (showRef && damage > 0) {
      const rg = new THREE.BufferGeometry().setFromPoints(ref.cloud.filter((_, i) => i % 2 === 0).map(toV));
      g.add(new THREE.Line(rg, new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.18 })));
    }

    // Rips complex on the landmark sample at the current scale
    const sv = run.sample.map(toV);
    const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshStandardMaterial({ color: 0xea580c, transparent: true, opacity: 0.09, depthWrite: false }), sv.length);
    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfb923c, emissive: 0x7c2d12 }), sv.length);
    const m = new THREE.Matrix4();
    const rWorld = (epsAbs / 2) * SCALE / 2;
    sv.forEach((v, i) => {
      balls.setMatrixAt(i, m.makeScale(rWorld, rWorld, rWorld).setPosition(v));
      dots.setMatrixAt(i, m.makeScale(1, 1, 1).setPosition(v));
    });
    g.add(balls, dots);
    const edgePts: THREE.Vector3[] = [];
    const triPts: number[] = [];
    const n = run.sample.length;
    const dist = (i: number, j: number) => Math.hypot(...run.sample[i].map((x, k) => x - run.sample[j][k]));
    const adj = Array.from({ length: n }, () => new Uint8Array(n));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (dist(i, j) <= epsAbs) { edgePts.push(sv[i], sv[j]); adj[i][j] = adj[j][i] = 1; }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (adj[i][j]) for (let k = j + 1; k < n; k++) if (adj[i][k] && adj[j][k]) triPts.push(sv[i].x, sv[i].y, sv[i].z, sv[j].x, sv[j].y, sv[j].z, sv[k].x, sv[k].y, sv[k].z);
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edgePts), new THREE.LineBasicMaterial({ color: 0xfdba74, transparent: true, opacity: 0.7 })));
    if (triPts.length) {
      const triG = new THREE.BufferGeometry();
      triG.setAttribute("position", new THREE.Float32BufferAttribute(triPts, 3));
      g.add(new THREE.Mesh(triG, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })));
    }
    scene.add(g);
    return () => {
      scene.remove(g);
      g.traverse((o) => { const mm = o as THREE.Mesh; mm.geometry?.dispose(); (mm.material as THREE.Material)?.dispose?.(); });
    };
  }, [ready, ctx, run, ref, epsAbs, showRef, damage]);

  const diag = run.pairs.map((p) => ({ birth: +p.birth.toFixed(4), death: +p.death.toFixed(4), dim: p.dim }));
  const freqs = naturalFrequencies(damage, temp);
  const rows: [string, keyof TopoRun["features"], number][] = [
    ["H0 persistence entropy", "h0Entropy", 3],
    ["H1 persistence entropy", "h1Entropy", 3],
    ["H1 total persistence", "h1Total", 3],
    ["Longest H1 bar", "h1Max", 3],
    ["# H1 classes", "nH1", 0],
  ];

  return (
    <section id="topology" className="scroll-mt-24 space-y-4">
      <SectionHead step="03" label="Topology · Takens embedding + Vietoris–Rips persistence" title="Watch the shape of the vibration being measured">
        The accelerometer trace is unfolded into 3D with a Takens delay embedding (τ from the autocorrelation). Grow the Rips
        scale ε and balls around {N_SAMPLE} landmark points merge (H0) and enclose loops (H1). The persistence diagram is computed
        exactly in your browser by boundary-matrix reduction over Z₂, and these are the features TopoAE feeds to its classifier.
      </SectionHead>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-b from-slate-950 to-slate-900">
          <div ref={box} className="h-[440px] w-full cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute left-3 top-3 space-y-1 rounded-md bg-black/50 px-2 py-1 font-mono text-[11px] text-slate-200">
            <div>τ = {run.tau} samples ({(run.tau * 1000 / SAMPLE_RATE).toFixed(0)} ms) · m = 3</div>
            <div>ε = {epsAbs.toFixed(3)} · β₀ = {bettiAt.b0} · β₁ = {bettiAt.b1}</div>
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] text-slate-400">orange: Rips complex · blue: filled triangles · grey: healthy reference</div>
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>Beam state</Label>
          <div className="grid grid-cols-2 gap-1">
            {LEVELS.map((l) => <Chip key={l.v} active={damage === l.v} onClick={() => setDamage(l.v)}>{l.label}</Chip>)}
          </div>
          <Label>Embedding band (as in the backend's per-band Takens)</Label>
          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(BANDS) as Band[]).map((k) => <Chip key={k} active={band === k} onClick={() => setBand(k)}>{BANDS[k].label}</Chip>)}
          </div>
          <Slider label="Temperature" value={temp} min={-5} max={35} step={1} fmt={(v) => `${v} °C · f₁ ${freqs[0].toFixed(2)} Hz`} onChange={setTemp} />
          <Slider label="Rips scale ε (fraction of cap)" value={eps} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={setEps} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setSeed((s) => s + 1)} className="flex flex-1 items-center justify-center gap-2 rounded-md border border-border py-2 text-xs hover:bg-muted">
              <RefreshCw className="h-3.5 w-3.5" /> New traffic sample
            </button>
            <button type="button" onClick={() => setShowRef((v) => !v)} className={cn("flex-1 rounded-md border py-2 text-xs", showRef ? "border-[#ea580c] text-[#ea580c]" : "border-border")}>
              Healthy overlay
            </button>
          </div>
          <table className="w-full text-xs">
            <thead className="text-muted-foreground"><tr><th className="py-1 text-left">Feature</th><th className="text-right">Healthy</th><th className="text-right">Current</th></tr></thead>
            <tbody className="font-mono">
              {rows.map(([name, key, dp]) => (
                <tr key={key} className="border-t border-border"><td className="py-1 font-sans">{name}</td><td className="text-right">{ref.features[key].toFixed(dp)}</td><td className="text-right">{run.features[key].toFixed(dp)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] leading-snug text-muted-foreground">
            Try a new traffic sample a few times: the topological features move as much between healthy samples as between damage states.
            That is the honest finding behind TopoAE&apos;s 0.535 macro F1.
          </p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Persistence diagram (H0 ● · H1 ◆)</Label>
          <ResponsiveContainer width="100%" height={230}>
            <ScatterChart margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="birth" type="number" domain={[0, run.maxR]} tick={{ fontSize: 10 }} tickFormatter={(v) => v.toFixed(2)} name="birth" />
              <YAxis dataKey="death" type="number" domain={[0, run.maxR]} tick={{ fontSize: 10 }} tickFormatter={(v) => v.toFixed(2)} name="death" />
              <ZAxis range={[28, 28]} />
              <Tooltip cursor={{ strokeDasharray: "3 3" }} formatter={(v: number) => v.toFixed(3)} />
              <ReferenceLine segment={[{ x: 0, y: 0 }, { x: run.maxR, y: run.maxR }]} stroke="#64748b" />
              <ReferenceLine y={epsAbs} stroke="#ea580c" strokeDasharray="4 3" />
              <Scatter name="H0" data={diag.filter((p) => p.dim === 0)} fill="#3b82f6" isAnimationActive={false} />
              <Scatter name="H1" data={diag.filter((p) => p.dim === 1)} fill="#ea580c" shape="diamond" isAnimationActive={false} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Betti curves β₀(ε), β₁(ε)</Label>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={betti} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="r" type="number" domain={[0, run.maxR]} tick={{ fontSize: 10 }} tickFormatter={(v) => v.toFixed(2)} />
              <YAxis yAxisId="a" tick={{ fontSize: 10 }} />
              <YAxis yAxisId="b" orientation="right" tick={{ fontSize: 10 }} />
              <Tooltip />
              <ReferenceLine yAxisId="a" x={+epsAbs.toFixed(3)} stroke="#ea580c" strokeDasharray="4 3" />
              <Line yAxisId="a" dataKey="b0" name="β₀" stroke="#3b82f6" dot={false} isAnimationActive={false} />
              <Line yAxisId="b" dataKey="b1" name="β₁" stroke="#ea580c" dot={false} isAnimationActive={false} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Barcode · longest 12 H0 (blue) + 12 H1 (orange)</Label>
          <Barcode pairs={run.pairs} maxR={run.maxR} eps={epsAbs} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Stat label="Landmarks / edges ≤ cap" value={`${run.sample.length}`} sub="farthest-point sampled" />
            <Stat label="H1 classes found" value={`${run.features.nH1}`} sub={`cap ε = ${run.maxR.toFixed(2)}`} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Barcode({ pairs, maxR, eps }: { pairs: PersistencePair[]; maxR: number; eps: number }) {
  const top = (dim: 0 | 1) => pairs.filter((p) => p.dim === dim).sort((a, b) => b.death - b.birth - (a.death - a.birth)).slice(0, 12);
  const bars = [...top(0), ...top(1).sort((a, b) => a.birth - b.birth)];
  const W = 300, rowH = 6.2;
  return (
    <svg viewBox={`0 0 ${W} ${bars.length * rowH + 14}`} className="mt-2 w-full" role="img" aria-label="Persistence barcode">
      {bars.map((p, i) => (
        <rect key={i} x={(p.birth / maxR) * W} y={i * rowH} width={Math.max(1.5, ((p.death - p.birth) / maxR) * W)} height={rowH - 1.6} rx={1.5} fill={p.dim === 0 ? "#3b82f6" : "#ea580c"} opacity={p.death > eps && p.birth <= eps ? 1 : 0.35} />
      ))}
      <line x1={(eps / maxR) * W} x2={(eps / maxR) * W} y1={0} y2={bars.length * rowH} stroke="#ea580c" strokeDasharray="3 2" />
      <text x={0} y={bars.length * rowH + 11} fontSize={9} fill="currentColor" opacity={0.6}>0</text>
      <text x={W} y={bars.length * rowH + 11} fontSize={9} textAnchor="end" fill="currentColor" opacity={0.6}>ε cap {maxR.toFixed(2)}</text>
    </svg>
  );
}
