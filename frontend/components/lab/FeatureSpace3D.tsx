"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Loader2, Play } from "lucide-react";
import { chooseTau, persistenceEntropy, simulateAcceleration, standardize, takensEmbed, SAMPLE_RATE } from "@/lib/beamDemo";
import { bandpass, farthestPointSample, peakFrequency, ripsPersistence, welchPSD } from "@/lib/labScience";
import { cn } from "@/lib/utils";
import { Chip, Label, SectionHead, Stat } from "./BridgeTwin3D";
import { makeLabel, useThreeScene } from "./useThreeScene";

const CLASSES = [
  { d: 0, name: "Healthy", color: "#10b981" },
  { d: 0.1, name: "Minor 10%", color: "#3b82f6" },
  { d: 0.25, name: "Moderate 25%", color: "#f59e0b" },
  { d: 0.45, name: "Severe 45%", color: "#ef4444" },
];
const FEATURES = ["f₁", "f₂", "f₃", "H0 entropy", "H1 entropy", "longest H1"] as const;
const SETS = {
  spectral: { label: "Spectral (f₁, f₂, f₃)", idx: [0, 1, 2] },
  topo: { label: "Topological (H0 ent, H1 ent, max H1)", idx: [3, 4, 5] },
  hybrid: { label: "Hybrid (f₁, H0 ent, max H1)", idx: [0, 3, 5] },
} as const;
type SetKey = keyof typeof SETS;

interface Sample { cls: number; temp: number; x: number[] }

function mulberry(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One labelled window: 20 s at a random temperature, spectral peaks + modal-band persistence features. */
function featurise(cls: number, temp: number, seed: number): Sample {
  const sig = simulateAcceleration(CLASSES[cls].d, temp, 20, seed, 20);
  const { df, psd } = welchPSD(sig, 2048);
  const f1 = peakFrequency(psd, df, 1.4, 4.2), f2 = peakFrequency(psd, df, 6, 14), f3 = peakFrequency(psd, df, 14, 30);
  const z = standardize(bandpass(standardize(sig.slice(SAMPLE_RATE * 2, SAMPLE_RATE * 8)), 0.5, 6));
  const cloud = farthestPointSample(takensEmbed(z, chooseTau(z)).filter((_, i) => i % 3 === 0), 44);
  const d: number[] = [];
  for (let i = 0; i < cloud.length; i++) for (let j = i + 1; j < cloud.length; j++) d.push(Math.hypot(...cloud[i].map((v, k) => v - cloud[j][k])));
  d.sort((a, b) => a - b);
  const pairs = ripsPersistence(cloud, d[Math.floor(d.length * 0.45)]);
  const h0 = pairs.filter((p) => p.dim === 0).map((p) => p.death - p.birth);
  const h1 = pairs.filter((p) => p.dim === 1).map((p) => p.death - p.birth);
  return { cls, temp, x: [f1, f2, f3, persistenceEntropy(h0), persistenceEntropy(h1), h1.length ? Math.max(...h1) : 0] };
}

function zscore(samples: Sample[]) {
  const m = FEATURES.map((_, k) => samples.reduce((s, x) => s + x.x[k], 0) / samples.length);
  const sd = FEATURES.map((_, k) => Math.sqrt(samples.reduce((s, x) => s + (x.x[k] - m[k]) ** 2, 0) / samples.length) || 1);
  return samples.map((x) => x.x.map((v, k) => (v - m[k]) / sd[k]));
}

/** Leave-one-out k-NN on the chosen feature columns: confusion matrix and macro F1. */
function looKnn(Z: number[][], y: number[], idx: readonly number[], k = 5) {
  const C = CLASSES.length;
  const cm = Array.from({ length: C }, () => new Array<number>(C).fill(0));
  Z.forEach((zi, i) => {
    const nb = Z.map((zj, j) => ({ j, d: j === i ? Infinity : idx.reduce((s, c) => s + (zi[c] - zj[c]) ** 2, 0) })).sort((a, b) => a.d - b.d).slice(0, k);
    const votes = new Array<number>(C).fill(0);
    nb.forEach((n) => { votes[y[n.j]] += 1 / (1e-9 + Math.sqrt(n.d)); });
    cm[y[i]][votes.indexOf(Math.max(...votes))]++;
  });
  const f1s = cm.map((row, c) => {
    const tp = row[c], fn = row.reduce((s, v) => s + v, 0) - tp, fp = cm.reduce((s, r) => s + r[c], 0) - tp;
    return tp ? (2 * tp) / (2 * tp + fp + fn) : 0;
  });
  return { cm, macroF1: f1s.reduce((s, v) => s + v, 0) / C, acc: cm.reduce((s, r, c) => s + r[c], 0) / Z.length };
}

/** Fisher ratio: between-class variance over mean within-class variance, per feature. */
function fisher(Z: number[][], y: number[]) {
  return FEATURES.map((_, k) => {
    const all = Z.reduce((s, z) => s + z[k], 0) / Z.length;
    let between = 0, within = 0;
    CLASSES.forEach((_, c) => {
      const v = Z.filter((_, i) => y[i] === c).map((z) => z[k]);
      const m = v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
      between += v.length * (m - all) ** 2;
      within += v.reduce((s, x) => s + (x - m) ** 2, 0);
    });
    return between / Math.max(1e-12, within);
  });
}

export function FeatureSpace3D() {
  const box = useRef<HTMLDivElement>(null);
  const { ctx, ready } = useThreeScene(box, { camera: [6.5, 5, 7.5], target: [0, 0, 0], autoRotate: true });
  const [perClass, setPerClass] = useState(30);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [set, setSet] = useState<SetKey>("spectral");
  const [colourBy, setColourBy] = useState<"class" | "temp">("class");
  const cancel = useRef(false);

  const generate = (n = perClass) => {
    cancel.current = false;
    const rand = mulberry(97);
    const jobs = Array.from({ length: n * CLASSES.length }, (_, i) => ({ cls: i % CLASSES.length, temp: -5 + 40 * rand(), seed: 5000 + i }));
    const out: Sample[] = [];
    setSamples([]);
    setProgress(0);
    let i = 0;
    const step = () => {
      if (cancel.current) return;
      const t0 = performance.now();
      while (i < jobs.length && performance.now() - t0 < 40) { const j = jobs[i++]; out.push(featurise(j.cls, j.temp, j.seed)); }
      setProgress(i / jobs.length);
      if (i < jobs.length) window.setTimeout(step, 0);
      else { setSamples([...out]); setProgress(null); }
    };
    window.setTimeout(step, 0);
  };
  useEffect(() => { generate(30); return () => { cancel.current = true; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const Z = useMemo(() => (samples.length ? zscore(samples) : []), [samples]);
  const y = useMemo(() => samples.map((s) => s.cls), [samples]);
  const results = useMemo(() => (Z.length ? (Object.keys(SETS) as SetKey[]).map((k) => ({ k, ...looKnn(Z, y, SETS[k].idx) })) : []), [Z, y]);
  const fr = useMemo(() => (Z.length ? fisher(Z, y) : []), [Z, y]);
  const cur = results.find((r) => r.k === set);

  useEffect(() => {
    if (!ready || !ctx.current || !Z.length) return;
    const { scene } = ctx.current;
    const g = new THREE.Group();
    const S = 1.3;
    const L = 3.6;
    const axes = [[-L, 0, 0], [L, 0, 0], [0, -L, 0], [0, L, 0], [0, 0, -L], [0, 0, L]].map((p) => new THREE.Vector3(...(p as [number, number, number])));
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(axes), new THREE.LineBasicMaterial({ color: 0x64748b })));
    const idx = SETS[set].idx;
    idx.forEach((f, a) => {
      const s = makeLabel(FEATURES[f], "#cbd5e1", 0.42);
      s.position.set(a === 0 ? L + 0.4 : 0, a === 1 ? L + 0.4 : 0, a === 2 ? L + 0.4 : 0);
      g.add(s);
    });
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 12, 10), new THREE.MeshStandardMaterial({ roughness: 0.4 }), Z.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const clamp = (v: number) => Math.max(-2.6, Math.min(2.6, v)) * S;
    Z.forEach((z, i) => {
      m.makeTranslation(clamp(z[idx[0]]), clamp(z[idx[1]]), clamp(z[idx[2]]));
      mesh.setMatrixAt(i, m);
      if (colourBy === "class") c.set(CLASSES[y[i]].color);
      else c.setHSL(0.66 - 0.66 * ((samples[i].temp + 5) / 40), 0.85, 0.55);
      mesh.setColorAt(i, c);
    });
    g.add(mesh);
    // class centroids as rings
    CLASSES.forEach((cl, k) => {
      const pts = Z.filter((_, i) => y[i] === k);
      if (!pts.length) return;
      const cen = idx.map((f) => pts.reduce((s, z) => s + z[f], 0) / pts.length);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 32), new THREE.MeshBasicMaterial({ color: cl.color }));
      ring.position.set(clamp(cen[0]), clamp(cen[1]), clamp(cen[2]));
      g.add(ring);
    });
    scene.add(g);
    return () => {
      scene.remove(g);
      g.traverse((o) => { const mm = o as THREE.Mesh; mm.geometry?.dispose(); (mm.material as THREE.Material)?.dispose?.(); });
    };
  }, [ready, ctx, Z, y, set, colourBy, samples]);

  return (
    <section id="features" className="scroll-mt-24 space-y-4">
      <SectionHead step="04" label="Machine learning · feature space, live" title="Why the classifier struggles: the feature space in 3D">
        Labelled windows (4 damage classes, random temperature from −5 to 35 °C) are simulated and featurised in your browser: three
        identified modal frequencies, and three persistence features of the modal-band Takens cloud. Rotate the cloud, switch the
        feature set, and colour by temperature to see what each classifier is up against. Scores come from leave-one-out 5-NN on
        the z-scored features.
      </SectionHead>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-b from-slate-950 to-slate-900">
          <div ref={box} className="h-[440px] w-full cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2 font-mono text-[11px] text-slate-200">
            {colourBy === "class"
              ? CLASSES.map((c) => <span key={c.name} className="flex items-center gap-1 rounded bg-black/50 px-1.5 py-0.5"><span className="h-2 w-2 rounded-full" style={{ background: c.color }} />{c.name}</span>)
              : <span className="flex items-center gap-2 rounded bg-black/50 px-1.5 py-0.5">−5 °C <span className="h-2 w-20 rounded-full" style={{ background: "linear-gradient(90deg,#3b4cf6,#22d3ee,#a3e635,#f97316,#ef4444)" }} /> 35 °C</span>}
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] text-slate-400">rings = class centroids · axes in z-score units</div>
          {progress !== null && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/70 text-sm text-slate-200">
              <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> simulating + featurising windows… {Math.round(progress * 100)}%</span>
              <div className="h-1.5 w-48 overflow-hidden rounded-full bg-slate-800"><div className="h-full bg-[#ea580c]" style={{ width: `${progress * 100}%` }} /></div>
            </div>
          )}
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>Feature set shown</Label>
          <div className="grid gap-1">
            {(Object.keys(SETS) as SetKey[]).map((k) => <Chip key={k} active={set === k} onClick={() => setSet(k)}>{SETS[k].label}</Chip>)}
          </div>
          <Label>Colour by</Label>
          <div className="grid grid-cols-2 gap-1">
            <Chip active={colourBy === "class"} onClick={() => setColourBy("class")}>Damage class</Chip>
            <Chip active={colourBy === "temp"} onClick={() => setColourBy("temp")}>Temperature</Chip>
          </div>
          <div className="flex items-center gap-2">
            <select value={perClass} onChange={(e) => setPerClass(+e.target.value)} className="flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs" aria-label="Windows per class">
              {[20, 30, 50, 80].map((v) => <option key={v} value={v}>{v} windows / class</option>)}
            </select>
            <button type="button" disabled={progress !== null} onClick={() => generate()} className="flex items-center gap-1 rounded-md bg-[#ea580c] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"><Play className="h-3.5 w-3.5" /> Regenerate</button>
          </div>
          {cur && (
            <div className="grid grid-cols-2 gap-2">
              <Stat label="LOO 5-NN macro F1" value={cur.macroF1.toFixed(3)} tone={cur.macroF1 > 0.8 ? "good" : cur.macroF1 > 0.6 ? "warn" : "bad"} />
              <Stat label="Accuracy" value={`${(cur.acc * 100).toFixed(1)}%`} sub={`${samples.length} windows`} />
            </div>
          )}
        </div>
      </div>
      {results.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <Label>Live benchmark · same windows, three feature sets</Label>
            <div className="mt-3 space-y-2">
              {results.map((r) => (
                <button key={r.k} type="button" onClick={() => setSet(r.k)} className="block w-full text-left">
                  <div className="flex justify-between text-xs"><span className={cn(set === r.k && "font-semibold")}>{SETS[r.k].label}</span><span className="font-mono">{r.macroF1.toFixed(3)}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${r.macroF1 * 100}%`, background: r.k === "topo" ? "#ea580c" : r.k === "spectral" ? "#3b82f6" : "#14b8a6" }} /></div>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Same ordering as the full backend benchmark (spectral 0.907 &gt; hybrid 0.846 &gt; TopoAE 0.535), reproduced here on fresh data with a simpler classifier.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <Label>Fisher discriminant ratio per feature</Label>
            <div className="mt-3 space-y-2">
              {fr.map((v, k) => {
                const mx = Math.max(...fr);
                return (
                  <div key={k}>
                    <div className="flex justify-between text-xs"><span>{FEATURES[k]}</span><span className="font-mono">{v.toFixed(2)}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${(v / mx) * 100}%`, background: k < 3 ? "#3b82f6" : "#ea580c" }} /></div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Between-class over within-class variance. Higher means the feature separates damage states better.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <Label>Confusion matrix · {SETS[set].label}</Label>
            {cur && (
              <div className="mt-3 grid grid-cols-5 gap-1 text-center font-mono text-[11px]">
                <span />
                {CLASSES.map((c) => <span key={c.name} className="truncate text-muted-foreground" title={c.name}>{c.name.split(" ")[0]}</span>)}
                {cur.cm.map((row, i) => [
                  <span key={`l${i}`} className="truncate text-left text-muted-foreground">{CLASSES[i].name.split(" ")[0]}</span>,
                  ...row.map((v, j) => {
                    const share = v / Math.max(1, row.reduce((s, x) => s + x, 0));
                    return <span key={`${i}${j}`} className="rounded py-1.5" style={{ background: `rgba(234,88,12,${(share * 0.75).toFixed(2)})` }}>{v}</span>;
                  }),
                ])}
              </div>
            )}
            <p className="mt-3 text-[11px] text-muted-foreground">Rows are the true class. Switch to &quot;Temperature&quot; colouring to see that cold healthy windows overlap warm damaged ones.</p>
          </div>
        </div>
      )}
    </section>
  );
}
