"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Pause, Play, Truck } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { curvatureDamageIndex, elementStiffnessFactors, f1ForSpan, frequencyLocalisation, N_ELEM, REF_SPAN_M, solveModes, staticDeflection } from "@/lib/labScience";
import { useSelectedBridge } from "@/lib/selectedBridge";
import { cn } from "@/lib/utils";
import { heat, makeLabel, useThreeScene } from "./useThreeScene";

const WIDTH = 9;
const SEG = N_ELEM * 2;
const ACCENT = "#ea580c";
// HS20-44 axles: 35.6 kN, 142.3 kN, 142.3 kN at 4.3 m spacing (fractions of the 320 kN gross)
const AXLES = [{ dx: 0, p: 0.111 }, { dx: 4.3, p: 0.4445 }, { dx: 8.6, p: 0.4445 }];

type View = 0 | 1 | 2 | 3 | "truck";

/** Interpolate a nodal field (N_ELEM+1 values over 0..1) at x in 0..1. */
function sampleField(field: number[], x: number) {
  const u = Math.min(N_ELEM, Math.max(0, x * N_ELEM));
  const i = Math.min(N_ELEM - 1, Math.floor(u));
  return field[i] + (field[i + 1] - field[i]) * (u - i);
}

/** Piecewise-constant element field (N_ELEM values) at x in 0..1. */
function sampleElem(field: number[], x: number) {
  return field[Math.min(N_ELEM - 1, Math.max(0, Math.floor(x * N_ELEM)))];
}

function mac(a: number[], b: number[]) {
  const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0);
  return dot(a, b) ** 2 / (dot(a, a) * dot(b, b));
}

/** Uses the bridge picked in "Your data" when there is one (its NBI span), otherwise the 30 m Stage 2 testbed girder. */
export function BridgeTwin3D() {
  const { bridge } = useSelectedBridge();
  const span = bridge && Number.isFinite(bridge.span) && bridge.span >= 4 ? Math.min(150, bridge.span) : REF_SPAN_M;
  // remount on span change so the WebGL scene is rebuilt at the new length
  return <Twin key={`${bridge?.id ?? "testbed"}-${span}`} span={span} bridge={span === REF_SPAN_M && !bridge ? null : bridge} />;
}

function Twin({ span: SPAN, bridge }: { span: number; bridge: ReturnType<typeof useSelectedBridge>["bridge"] }) {
  const box = useRef<HTMLDivElement>(null);
  const zoom = Math.min(4, Math.max(0.45, SPAN / REF_SPAN_M));
  const { ctx, ready } = useThreeScene(box, { camera: [-24 * zoom, 14 * zoom, 26 * zoom], target: [0, -1, 0] });
  const f1 = f1ForSpan(SPAN);
  const [location, setLocation] = useState(0.62);
  const [severity, setSeverity] = useState(0.4);
  const [temp, setTemp] = useState(20);
  const [view, setView] = useState<View>(0);
  const [amp, setAmp] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [truckX, setTruckX] = useState(0);
  const [noise, setNoise] = useState(0.05);
  const [noiseSeed, setNoiseSeed] = useState(1);

  const factors = useMemo(() => elementStiffnessFactors({ location, severity, width: 0.1 }), [location, severity]);
  const healthy = useMemo(() => solveModes(elementStiffnessFactors(null), temp, 4, f1), [temp, f1]);
  const damaged = useMemo(() => solveModes(factors, temp, 4, f1), [factors, temp, f1]);
  const dIndex = useMemo(() => (severity > 0 ? curvatureDamageIndex(healthy, damaged) : healthy.curvatures[0].map(() => 0)), [healthy, damaged, severity]);
  const located = (dIndex.indexOf(Math.max(...dIndex)) + 0.5) / N_ELEM;

  // inverse problem: "measure" the four damaged frequencies with relative noise, then localise from frequencies only
  const inverse = useMemo(() => {
    let st = noiseSeed * 7919;
    const rnd = () => { st = (st * 16807) % 2147483647; return st / 2147483647; };
    const g = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
    const measured = damaged.freqs.map((f) => f * (1 + (noise / 100) * g()));
    const rows = frequencyLocalisation(healthy, measured);
    const best = rows.reduce((a, b) => (b.cost < a.cost ? b : a));
    return { rows: rows.map((r) => ({ x: +(r.x * SPAN).toFixed(2), fit: +(1 / (1 + 200 * r.cost)).toFixed(4), sev: r.severity })), best };
  }, [healthy, damaged, noise, noiseSeed]);

  // influence line of midspan deflection for the truck crossing (healthy vs damaged)
  const influence = useMemo(() => {
    const hf = elementStiffnessFactors(null);
    const out: { x: number; healthy: number; damaged: number }[] = [];
    for (let front = 0; front <= SPAN + 8.6; front += 1) {
      const loads = AXLES.map((a) => ({ x: (front - a.dx) / SPAN, p: a.p }));
      out.push({ x: front, healthy: staticDeflection(hf, loads)[N_ELEM / 2], damaged: staticDeflection(factors, loads)[N_ELEM / 2] });
    }
    return out;
  }, [factors]);

  // live state for the render loop, kept in a ref so slider moves do not rebuild the scene
  const live = useRef({ damaged, healthy, factors, view, amp, playing, location, severity, truckX: 0, onTruck: setTruckX });
  live.current = { ...live.current, damaged, healthy, factors, view, amp, playing, location, severity };

  useEffect(() => {
    if (!ready || !ctx.current) return;
    const { scene, frame } = ctx.current;
    const root = new THREE.Group();
    scene.add(root);

    // ground, abutments and piers
    const grid = new THREE.GridHelper(80, 40, 0x475569, 0x334155);
    grid.position.y = -7;
    (grid.material as THREE.Material).opacity = 0.35;
    (grid.material as THREE.Material).transparent = true;
    root.add(grid);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(SPAN - 2, 30), new THREE.MeshStandardMaterial({ color: 0x0e7490, transparent: true, opacity: 0.25, roughness: 0.2 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -6.95;
    root.add(water);
    const concrete = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 });
    for (const sx of [-1, 1]) {
      const abut = new THREE.Mesh(new THREE.BoxGeometry(3, 6, WIDTH + 2), concrete);
      abut.position.set(sx * (SPAN / 2 + 1.2), -4, 0);
      root.add(abut);
      const bearing = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, WIDTH, 16), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      bearing.rotation.x = Math.PI / 2;
      bearing.position.set(sx * (SPAN / 2), -1.1, 0);
      root.add(bearing);
    }

    // deformable deck + 4 girders, all segmented along x
    const deckGeo = new THREE.BoxGeometry(SPAN, 0.35, WIDTH, SEG, 1, 4);
    const deckMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    root.add(deck);
    const girderGeos: THREE.BoxGeometry[] = [];
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 });
    for (const z of [-3.3, -1.1, 1.1, 3.3]) {
      const g = new THREE.BoxGeometry(SPAN, 1.3, 0.28, SEG, 1, 1);
      g.translate(0, -0.85, z);
      girderGeos.push(g);
      root.add(new THREE.Mesh(g, steel));
    }
    const geos = [deckGeo, ...girderGeos];
    const base = geos.map((g) => Float32Array.from(g.attributes.position.array as Float32Array));
    geos.forEach((g) => g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)));

    // damage zone marker, accelerometer, truck
    const zone = new THREE.Mesh(new THREE.BoxGeometry(SPAN * 0.1, 2.2, WIDTH + 0.6), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.16, depthWrite: false }));
    root.add(zone);
    const zoneEdges = new THREE.LineSegments(new THREE.EdgesGeometry(zone.geometry), new THREE.LineBasicMaterial({ color: 0xef4444 }));
    zone.add(zoneEdges);
    const zoneLabel = makeLabel("damaged zone", "#fca5a5", 1.1);
    zoneLabel.position.y = 2.2;
    zone.add(zoneLabel);
    const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x166534 }));
    root.add(sensor);
    const sensorLabel = makeLabel("accelerometer (0.37 L)", "#86efac", 0.9);
    root.add(sensorLabel);
    const truck = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 2.4), new THREE.MeshStandardMaterial({ color: 0xea580c }));
    cab.position.set(1.2, 1.3, 0);
    const trailer = new THREE.Mesh(new THREE.BoxGeometry(8.6, 2.6, 2.5), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
    trailer.position.set(-4.3, 1.5, 0);
    truck.add(cab, trailer);
    for (const a of AXLES) for (const z of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 14), new THREE.MeshStandardMaterial({ color: 0x111827 }));
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(-a.dx, 0.5, z * 1.1);
      truck.add(wheel);
    }
    truck.position.z = 1.6;
    root.add(truck);
    const dims = makeLabel(`${SPAN.toFixed(1)} m simply-supported girder`, "#cbd5e1", Math.max(1, zoom));
    dims.position.set(0, -7.6, WIDTH / 2 + 3);
    root.add(dims);

    const col = new THREE.Color();
    let front = -2;
    const tick = (t: number, dt: number) => {
      const s = live.current;
      const isTruck = s.view === "truck";
      let w: number[];
      let colourField: number[];
      let colourAt = sampleField;
      if (isTruck) {
        if (s.playing) front += dt * 6;
        if (front > SPAN + 12) front = -2;
        const loads = AXLES.map((a) => ({ x: (front - a.dx) / SPAN, p: a.p }));
        const defl = staticDeflection(s.factors, loads);
        w = defl.map((v) => -v * 0.9 * s.amp);
        // bending moment ~ EI * curvature: second difference of the deflection times the element stiffness
        colourField = defl.map((_, i) => {
          const a = defl[Math.max(0, i - 1)], b = defl[i], c = defl[Math.min(N_ELEM, i + 1)];
          return Math.abs(a - 2 * b + c) * s.factors[Math.min(N_ELEM - 1, i)];
        });
        truck.visible = true;
        truck.position.x = front - SPAN / 2;
        truck.position.y = sampleField(w, Math.min(1, Math.max(0, (front - 4) / SPAN))) + 0.2;
        if (Math.floor(t * 4) % 2 === 0) s.onTruck(front);
      } else {
        truck.visible = false;
        const m = s.view as number;
        const fRel = s.damaged.freqs[m] / s.damaged.freqs[0];
        const phase = Math.sin(2 * Math.PI * 0.6 * Math.sqrt(fRel) * t); // slow motion, sqrt so higher modes stay visible
        const shape = s.damaged.shapes[m];
        w = shape.map((v) => v * 1.6 * s.amp * (s.playing ? phase : 1));
        colourField = s.damaged.curvatures[m].map((k) => Math.abs(k * (s.playing ? phase : 1)));
        colourAt = sampleElem;
      }
      const cMax = Math.max(...colourField.map(Math.abs)) || 1;
      geos.forEach((g, gi) => {
        const pos = g.attributes.position.array as Float32Array;
        const clr = g.attributes.color.array as Float32Array;
        const b0 = base[gi];
        for (let v = 0; v < pos.length; v += 3) {
          const x = (b0[v] + SPAN / 2) / SPAN;
          pos[v + 1] = b0[v + 1] + sampleField(w, x);
          heat(colourAt(colourField, x) / cMax, col);
          if (gi > 0) col.lerp(new THREE.Color(0x64748b), 0.35);
          clr[v] = col.r; clr[v + 1] = col.g; clr[v + 2] = col.b;
        }
        g.attributes.position.needsUpdate = true;
        g.attributes.color.needsUpdate = true;
        g.computeVertexNormals();
      });
      zone.visible = s.severity > 0;
      zone.position.set(s.location * SPAN - SPAN / 2, sampleField(w, s.location) - 0.5, 0);
      sensor.position.set(0.37 * SPAN - SPAN / 2, sampleField(w, 0.37) - 1.8, WIDTH / 2 - 0.6);
      sensorLabel.position.set(sensor.position.x, sensor.position.y - 1.1, WIDTH / 2 + 0.5);
    };
    frame.add(tick);
    return () => {
      frame.delete(tick);
      scene.remove(root);
    };
  }, [ready, ctx]);

  const freqRows = healthy.freqs.map((f, i) => ({ mode: i + 1, h: f, d: damaged.freqs[i], mac: mac(healthy.shapes[i], damaged.shapes[i]) }));
  const diChart = dIndex.map((v, i) => ({ x: +((i + 0.5) * (SPAN / N_ELEM)).toFixed(2), index: v, shape: damaged.curvatures[0][i] / (Math.max(...damaged.curvatures[0].map(Math.abs)) || 1) }));
  const zoneA = (location - 0.05) * SPAN, zoneB = (location + 0.05) * SPAN;
  const err = Math.abs(located - location) * SPAN;

  return (
    <section id="twin" className="scroll-mt-24 space-y-4">
      <SectionHead step="02" label="Physics · finite-element digital twin" title="3D bridge twin: damage you can see in the mode shapes">
        {bridge ? (
          <>Bridge <b className="font-mono">{bridge.id}</b> from {bridge.dataset} (built {bridge.built}): its {SPAN.toFixed(1)} m NBI span drives this
          model, with an <i>assumed</i> healthy f₁ = {f1.toFixed(2)} Hz from the span trend f₁ ∝ L<sup>−0.9</sup>. Pick another bridge in step 00 to rebuild it.{" "}</>
        ) : null}
        A 30-element Hermite Euler–Bernoulli model of the {SPAN.toFixed(1)} m girder, solved in your browser (generalised eigenproblem
        K φ = ω² M φ). Put a stiffness loss anywhere on the span: the frequencies drop a little, but the <b>curvature mode shapes</b>{" "}
        kink exactly at the damage, which is how the twin localises it.
      </SectionHead>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-b from-slate-900 to-slate-800">
          <div ref={box} className="h-[460px] w-full cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/50 px-2 py-1 font-mono text-[11px] text-slate-200">
            {view === "truck" ? `HS20 truck · front axle at ${truckX.toFixed(1)} m · colour = |bending moment|` : `mode ${(view as number) + 1} · ${damaged.freqs[view as number].toFixed(2)} Hz · colour = |curvature| (strain)`}
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 font-mono text-[10px] text-slate-400">drag to orbit · scroll to zoom · motion slowed and exaggerated</div>
          <div className="absolute bottom-3 right-3 flex items-center gap-2 font-mono text-[10px] text-slate-300">
            low <span className="h-2 w-24 rounded-full" style={{ background: "linear-gradient(90deg,#1f3b8c,#149fa8,#facc2e,#ed452e)" }} /> high
          </div>
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>View</Label>
          <div className="grid grid-cols-5 gap-1">
            {[0, 1, 2, 3].map((m) => (
              <Chip key={m} active={view === m} onClick={() => setView(m as View)}>Mode {m + 1}</Chip>
            ))}
            <Chip active={view === "truck"} onClick={() => setView("truck")}><Truck className="mx-auto h-4 w-4" aria-label="Truck crossing" /></Chip>
          </div>
          <Slider label="Damage location" value={location} min={0.05} max={0.95} step={0.01} fmt={(v) => `${(v * SPAN).toFixed(1)} m`} onChange={setLocation} />
          <Slider label="Stiffness loss in zone (EI)" value={severity} min={0} max={0.8} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={setSeverity} />
          <Slider label="Deck temperature" value={temp} min={-10} max={40} step={1} fmt={(v) => `${v} °C`} onChange={setTemp} />
          <Slider label="Display exaggeration" value={amp} min={0.3} max={3} step={0.1} fmt={(v) => `×${v.toFixed(1)}`} onChange={setAmp} />
          <button type="button" onClick={() => setPlaying((p) => !p)} className="flex w-full items-center justify-center gap-2 rounded-md border border-border py-2 text-sm hover:bg-muted">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} {playing ? "Pause" : "Animate"}
          </button>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Stat label="Twin's damage estimate" value={severity > 0 ? `${(located * SPAN).toFixed(1)} m` : "none"} />
            <Stat label="Localisation error" value={severity > 0 ? `${err.toFixed(1)} m` : "–"} tone={severity > 0 ? (err <= 3 ? "good" : "warn") : undefined} />
          </div>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Modal parameters · healthy vs damaged at {temp} °C</Label>
          <table className="mt-2 w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-1">Mode</th><th>Healthy</th><th>Damaged</th><th>Δf</th><th title="Modal Assurance Criterion">MAC</th></tr>
            </thead>
            <tbody className="font-mono">
              {freqRows.map((r) => (
                <tr key={r.mode} className="border-t border-border">
                  <td className="py-1.5">{r.mode}</td>
                  <td>{r.h.toFixed(2)} Hz</td>
                  <td>{r.d.toFixed(2)} Hz</td>
                  <td className={cn((r.d / r.h - 1) * 100 < -1 ? "text-[#ef4444]" : "text-muted-foreground")}>{((r.d / r.h - 1) * 100).toFixed(1)}%</td>
                  <td>{r.mac.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">
            MAC stays near 1: the shapes barely change globally, and a {Math.round(severity * 100)}% zone loss moves f₁ by only{" "}
            {Math.abs((damaged.freqs[0] / healthy.freqs[0] - 1) * 100).toFixed(1)}%. Going from 20 °C to {temp} °C moves the healthy f₁ by {((healthy.freqs[0] / 2.54 - 1) * 100).toFixed(1)}% (a −5 °C day moves it {((Math.sqrt(1 - 0.0025 * -25 + 0.012 * 5) - 1) * 100).toFixed(1)}%). This is why the detector must be temperature compensated.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Curvature damage index (Pandey 1991), modes 1–4</Label>
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={diChart} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="x" type="number" domain={[0, SPAN]} tick={{ fontSize: 11 }} unit=" m" />
              <YAxis tick={{ fontSize: 11 }} domain={[-1, 1]} />
              <Tooltip formatter={(v: number) => v.toFixed(3)} labelFormatter={(v) => `${v} m`} />
              {severity > 0 && <ReferenceArea x1={zoneA} x2={zoneB} fill="#ef4444" fillOpacity={0.12} />}
              <ReferenceLine x={located * SPAN} stroke={ACCENT} strokeDasharray="4 3" />
              <Line dataKey="index" name="damage index" stroke={ACCENT} dot={false} strokeWidth={2} isAnimationActive={false} />
              <Line dataKey="shape" name="mode-1 curvature" stroke="#3b82f6" dot={false} strokeWidth={1.5} isAnimationActive={false} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Midspan influence line · HS20 crossing</Label>
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={influence} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="x" type="number" domain={[0, SPAN + 8.6]} tick={{ fontSize: 11 }} unit=" m" />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number) => v.toFixed(3)} labelFormatter={(v) => `front axle ${v} m`} />
              {view === "truck" && <ReferenceLine x={truckX} stroke="#22c55e" />}
              <Line dataKey="healthy" stroke="#64748b" dot={false} isAnimationActive={false} />
              <Line dataKey="damaged" stroke={ACCENT} dot={false} strokeWidth={2} isAnimationActive={false} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </LineChart>
          </ResponsiveContainer>
          <p className="text-xs text-muted-foreground">
            Peak deflection rises {(((Math.max(...influence.map((r) => r.damaged)) / Math.max(...influence.map((r) => r.healthy))) - 1) * 100).toFixed(1)}%, normalised to PL³/48EI.
          </p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="rounded-xl border border-border bg-card p-4">
          <Label>Inverse problem · locate the damage from the 4 frequencies only (Cawley–Adams, flexibility form)</Label>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={inverse.rows} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
              <XAxis dataKey="x" type="number" domain={[0, SPAN]} tick={{ fontSize: 11 }} unit=" m" />
              <YAxis tick={{ fontSize: 11 }} domain={[0, 1]} />
              <Tooltip formatter={(v: number, n: string) => (n === "fit" ? v.toFixed(3) : v)} labelFormatter={(v) => `zone centre ${v} m`} />
              {severity > 0 && <ReferenceArea x1={zoneA} x2={zoneB} fill="#ef4444" fillOpacity={0.12} />}
              {severity > 0 && <ReferenceArea x1={SPAN - zoneB} x2={SPAN - zoneA} fill="#64748b" fillOpacity={0.12} />}
              <ReferenceLine x={inverse.best.x * SPAN} stroke={ACCENT} strokeDasharray="4 3" />
              <Line dataKey="fit" name="fit" stroke={ACCENT} dot={false} strokeWidth={2} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          <p className="text-xs text-muted-foreground">
            Fit quality 1/(1 + 200·residual) for a damage zone centred at each position. The red band is the true zone and the grey band is its
            mirror image. A simply-supported beam is symmetric, so frequencies alone cannot tell x from L − x. The curvature index
            above breaks the tie, which is why the project measures mode shapes and not just frequencies.
          </p>
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>Measurement noise on each frequency</Label>
          <Slider label="Relative noise σ" value={noise} min={0} max={0.5} step={0.01} fmt={(v) => `${v.toFixed(2)}%`} onChange={setNoise} />
          <button type="button" onClick={() => setNoiseSeed((v) => v + 1)} className="w-full rounded-md border border-border py-2 text-xs hover:bg-muted">Re-measure (new noise draw)</button>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Best zone centre" value={severity > 0 ? `${(inverse.best.x * SPAN).toFixed(1)} m` : "–"} sub={severity > 0 ? `true ${(location * SPAN).toFixed(1)} m or mirror ${((1 - location) * SPAN).toFixed(1)} m` : undefined} />
            <Stat label="Estimated loss" value={severity > 0 ? `${Math.round(inverse.best.severity * 100)}%` : "–"} sub={severity > 0 ? `true ${Math.round(severity * 100)}%` : undefined}
              tone={severity > 0 ? (Math.abs(inverse.best.severity - severity) < 0.1 ? "good" : "warn") : undefined} />
          </div>
          <p className="text-[11px] text-muted-foreground">Try 0.2% noise, about what a 60 s field record gives: the location blurs quickly. Mild damage is hard to localise from frequencies alone.</p>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- small shared UI bits
export function SectionHead({ step, label, title, children }: { step: string; label: string; title: string; children: React.ReactNode }) {
  return (
    <header className="max-w-4xl space-y-2">
      <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground"><span className="text-[#ea580c]">{step}</span> · {label}</p>
      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
      <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{children}</p>
    </header>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{children}</p>;
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn("rounded-md border px-2 py-1.5 text-xs font-medium transition-colors", active ? "border-[#ea580c] bg-[#ea580c] text-white" : "border-border hover:bg-muted")}>
      {children}
    </button>
  );
}

export function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="block space-y-1">
      <span className="flex justify-between text-xs"><span className="text-muted-foreground">{label}</span><span className="font-mono">{fmt(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="w-full accent-[#ea580c]" />
    </label>
  );
}

export function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: "good" | "warn" | "bad"; sub?: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/40 p-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("font-mono text-lg font-semibold", tone === "good" && "text-[#10b981]", tone === "warn" && "text-[#f59e0b]", tone === "bad" && "text-[#ef4444]")}>{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  );
}
