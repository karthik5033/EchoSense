"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Label, SectionHead, Stat } from "./BridgeTwin3D";
import { makeLabel, useThreeScene } from "./useThreeScene";

export interface FleetCluster {
  id: number;
  n: number;
  age: number;
  span: number;
  width: number;
  adt: number;
  materials: Record<string, number>;
  share: Record<string, number>; // Good/Fair/Poor
}

export interface Fleet3DData {
  clusters: FleetCluster[];
  sweep: { k: number; silhouette: number; ch: number }[];
  silhouette: number;
  bridge: { id: string; age: number; span: number; adt: number; cluster: number };
  panel: { rows: number; bridges: number; years: string };
}

// axis mapping: x = age (0..90 yr), y = log10 max span (0.8..2.0), z = log10 ADT (2..5.6)
const AX = { x: (a: number) => (a / 90) * 16 - 8, y: (s: number) => ((Math.log10(s) - 0.8) / 1.2) * 10, z: (adt: number) => ((Math.log10(adt) - 2) / 3.6) * 16 - 8 };
const poorColor = (p: number) => new THREE.Color().setHSL(0.33 * (1 - Math.min(1, p / 0.35)), 0.8, 0.5);

export function Fleet3D({ data, sectionId = "fleet" }: { data: Fleet3DData; sectionId?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { ctx, ready } = useThreeScene(box, { camera: [18, 14, 20], target: [0, 4, 0] });
  const [sel, setSel] = useState(data.bridge.cluster);
  const selRef = useRef(sel);
  selRef.current = sel;

  useEffect(() => {
    if (!ready || !ctx.current) return;
    const { scene, camera, renderer, frame } = ctx.current;
    const g = new THREE.Group();
    // axes box
    const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(16, 10, 16));
    const frameBox = new THREE.LineSegments(boxGeo, new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.6 }));
    frameBox.position.y = 5;
    g.add(frameBox);
    const grid = new THREE.GridHelper(16, 8, 0x475569, 0x334155);
    g.add(grid);
    const labels: [string, number, number, number][] = [
      ["bridge age (yr) →", 0, -0.8, 9.5], ["max span (log) ↑", -9.8, 10.5, -8], ["traffic ADT (log) →", 9.8, -0.8, 0],
      ["0", -8, -0.5, 8.6], ["45", 0, -0.5, 8.6], ["90", 8, -0.5, 8.6],
      ["6 m", -8.8, AX.y(6), -8], ["30 m", -8.8, AX.y(30), -8], ["100 m", -8.8, AX.y(100), -8],
      ["100", 8.8, -0.5, AX.z(100)], ["10k", 8.8, -0.5, AX.z(1e4)], ["300k", 8.8, -0.5, AX.z(3e5)],
    ];
    labels.forEach(([t, x, y, z]) => { const s = makeLabel(t, "#cbd5e1", t.length > 4 ? 0.6 : 0.45); s.position.set(x, y, z); g.add(s); });

    const spheres: THREE.Mesh[] = [];
    data.clusters.forEach((c) => {
      const r = Math.cbrt(c.n) * 0.12;
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), new THREE.MeshStandardMaterial({ color: poorColor(c.share.Poor ?? 0), transparent: true, opacity: 0.8, roughness: 0.35 }));
      m.position.set(AX.x(c.age), AX.y(c.span), AX.z(c.adt));
      m.userData.id = c.id;
      g.add(m);
      spheres.push(m);
      // drop line to the floor for depth reading
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([m.position.clone(), new THREE.Vector3(m.position.x, 0, m.position.z)]), new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.3, gapSize: 0.2 })).computeLineDistances());
      const l = makeLabel(`cluster ${c.id} · ${c.n.toLocaleString("en-US")} bridges`, "#f8fafc", 0.6);
      l.position.set(m.position.x, m.position.y + r + 0.7, m.position.z);
      g.add(l);
    });
    // case-study bridge
    const b = data.bridge;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshStandardMaterial({ color: 0xea580c, emissive: 0x9a3412 }));
    star.position.set(AX.x(b.age), AX.y(b.span), AX.z(b.adt));
    g.add(star);
    const sl = makeLabel(`case-study bridge ${b.id.slice(-5)}`, "#fdba74", 0.6);
    sl.position.set(star.position.x, star.position.y - 1, star.position.z);
    g.add(sl);
    const link = new THREE.Line(new THREE.BufferGeometry().setFromPoints([star.position, spheres.find((s) => s.userData.id === b.cluster)!.position]), new THREE.LineBasicMaterial({ color: 0xea580c }));
    g.add(link);
    scene.add(g);

    const ray = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return; // a drag, not a click
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      const hit = ray.intersectObjects(spheres)[0];
      if (hit) setSel(hit.object.userData.id);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    const tick = (t: number) => {
      star.rotation.y = t;
      spheres.forEach((s) => {
        const on = s.userData.id === selRef.current;
        const k = on ? 1 + 0.06 * Math.sin(t * 4) : 1;
        s.scale.setScalar(k);
        (s.material as THREE.MeshStandardMaterial).emissive.setHex(on ? 0x444444 : 0x000000);
      });
    };
    frame.add(tick);
    return () => {
      frame.delete(tick);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      scene.remove(g);
    };
  }, [ready, ctx, data]);

  const c = data.clusters.find((x) => x.id === sel)!;
  const share = ["Good", "Fair", "Poor"].map((k) => ({ k, v: +(100 * (c.share[k] ?? 0)).toFixed(1) }));
  const mats = Object.entries(c.materials).map(([k, v]) => ({ k, v }));

  return (
    <section id={sectionId} className="scroll-mt-24 space-y-4">
      <SectionHead step="06" label="Fleet · real Pennsylvania NBI data" title="Where the case-study bridge sits in a 26,828-bridge fleet">
        k-means (k = 4, chosen by a k = 2…8 sweep) on age, span, length, deck width, traffic and structure kind, over{" "}
        {data.panel.rows.toLocaleString("en-US")} bridge-year rows ({data.panel.years}). Sphere size is the number of bridges and colour is the share
        rated Poor. Click a cluster. Its Markov deterioration matrix is the one used for the case-study bridge in the next section.
      </SectionHead>
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="relative overflow-hidden rounded-xl border border-border bg-gradient-to-b from-slate-950 to-slate-900">
          <div ref={box} className="h-[440px] w-full cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-2 font-mono text-[10px] text-slate-300">
            Poor share 0% <span className="h-2 w-20 rounded-full" style={{ background: "linear-gradient(90deg,#22c55e,#eab308,#ef4444)" }} /> 35%+
          </div>
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <Label>Cluster {c.id}{c.id === data.bridge.cluster && " · contains the case-study bridge"}</Label>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Bridges" value={c.n.toLocaleString("en-US")} />
            <Stat label="Mean age" value={`${c.age} yr`} />
            <Stat label="Mean max span" value={`${c.span.toFixed(1)} m`} />
            <Stat label="Median ADT" value={c.adt.toLocaleString("en-US")} />
          </div>
          <ResponsiveContainer width="100%" height={110}>
            <BarChart data={share} layout="vertical" margin={{ left: -10, right: 10 }}>
              <XAxis type="number" domain={[0, 100]} hide />
              <YAxis type="category" dataKey="k" tick={{ fontSize: 11 }} width={44} />
              <Tooltip formatter={(v: number) => `${v}%`} />
              <Bar dataKey="v" isAnimationActive={false} label={{ position: "right", fontSize: 10, formatter: (v: number) => `${v}%` }}>
                {share.map((s) => <Cell key={s.k} fill={s.k === "Good" ? "#10b981" : s.k === "Fair" ? "#f59e0b" : "#ef4444"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="space-y-1 text-xs">
            {mats.map((m) => <div key={m.k} className="flex justify-between"><span className="text-muted-foreground">{m.k}</span><span className="font-mono">{m.v.toLocaleString("en-US")}</span></div>)}
          </div>
        </div>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <Label>Choosing k · silhouette (10k sample) across the sweep · selected k = 4, silhouette {data.silhouette.toFixed(3)}</Label>
        <ResponsiveContainer width="100%" height={180}>
          <LineChart data={data.sweep} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#64748b33" />
            <XAxis dataKey="k" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} domain={["auto", "auto"]} />
            <Tooltip />
            <Line dataKey="silhouette" stroke="#ea580c" strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
