"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Presentation, X } from "lucide-react";

const STOPS = [
  { id: "dataset", title: "0 · Your data", points: ["Pick any of the 11 real datasets (8 US state inventories, KW51, the flood bridge, the Ponneri bridge in India) or upload a CSV.", "Pick a bridge: the twin, fleet and life steps all switch to it."] },
  { id: "data", title: "1 · The data", points: ["Two worlds: a labelled synthetic beam testbed for vibration, and 343k real NBI rows for the fleet.", "They never mix. Every number on the page says which world it comes from."] },
  { id: "twin", title: "2 · Physics twin", points: ["Drag the damage location, then switch between modes 1–4: the curvature kinks exactly at the damage.", "Click the truck: an HS20 crossing, with the influence line updating live.", "In the inverse-problem card, frequencies alone give two mirror answers. Mode shapes are needed."] },
  { id: "topology", title: "3 · Topology", points: ["The vibration becomes a 3D loop through Takens embedding.", "Slide ε: balls merge (H0) and enclose loops (H1). That is persistent homology, computed live.", "Press 'New traffic sample' a few times: the features move between healthy samples too, which is why TopoAE scores 0.535."] },
  { id: "features", title: "4 · ML feature space", points: ["Each dot is one labelled window. Spectral features form clean class clusters; topological ones overlap.", "Colour by temperature: a cold healthy bridge looks like a warm damaged one.", "The leave-one-out benchmark shows the same ordering as the backend: spectral > hybrid > topology."] },
  { id: "monitoring", title: "5 · When did it change?", points: ["A full year, simulated live. The 3D waterfall shows f₁ drifting with the seasons and stepping down at the damage.", "Press Stream: the BOCD run-length posterior collapses to r = 0 at the change.", "Run the Monte Carlo benchmark: temperature compensation is what makes detection reliable."] },
  { id: "fleet", title: "6 · The real fleet", points: ["26,828 Pennsylvania bridges in 4 clusters. Sphere size is the bridge count; colour is the share rated Poor.", "The orange diamond is our case-study bridge, built in 1975, in cluster 1."] },
  { id: "life", title: "7 · Life and load rating", points: ["The absorbing Markov chain is fitted on 17,777 real transitions. Expected time to Poor is 82.6 years, extrapolated.", "LRFR: the uncalibrated section gives RF 0.68; calibrated to NBI Item 066 it gives 1.75. The assumptions dominate."] },
  { id: "evidence", title: "8 · Honest evidence", points: ["Confusion matrices for every model; TopoAE is strongest on severe damage (F1 0.80).", "Conclusion: topology alone is not enough, but the physics + fleet + life pipeline is the contribution."] },
];

export function PresenterTour() {
  const router = useRouter();
  const pathname = usePathname();
  const [i, setI] = useState<number | null>(null);
  // each stop is its own /lab/<step> route; start the tour from the step being viewed
  const go = useCallback((n: number) => {
    const k = Math.max(0, Math.min(STOPS.length - 1, n));
    setI(k);
    router.push(`/lab/${STOPS[k].id}`);
  }, [router]);
  const current = Math.max(0, STOPS.findIndex((s) => pathname === `/lab/${s.id}`));

  useEffect(() => {
    if (i === null) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(i + 1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(i - 1); }
      if (e.key === "Escape") setI(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, go]);

  if (i === null) {
    return (
      <button type="button" onClick={() => go(current)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-[#ea580c] px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-black/30 transition-transform hover:scale-105 hover:bg-[#c2410c]">
        <Presentation className="h-4 w-4" /> Present
      </button>
    );
  }
  const s = STOPS[i];
  return (
    <aside role="dialog" aria-label="Presenter tour" className="fixed bottom-5 right-5 z-40 w-[min(380px,calc(100vw-2.5rem))] rounded-xl border border-border bg-card/95 p-4 shadow-2xl shadow-black/40 backdrop-blur">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Presenter · {i + 1}/{STOPS.length} · ← → keys</p>
          <h3 className="mt-0.5 font-semibold">{s.title}</h3>
        </div>
        <button type="button" onClick={() => setI(null)} aria-label="Close tour" className="rounded p-1 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
        {s.points.map((p) => <li key={p} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ea580c]" />{p}</li>)}
      </ul>
      <div className="mt-3 flex items-center justify-between">
        <div className="flex gap-1">{STOPS.map((_, k) => <button key={k} type="button" aria-label={`Go to stop ${k + 1}`} onClick={() => go(k)} className={`h-1.5 w-5 rounded-full ${k === i ? "bg-[#ea580c]" : "bg-muted"}`} />)}</div>
        <div className="flex gap-1">
          <button type="button" onClick={() => go(i - 1)} disabled={i === 0} aria-label="Previous" className="rounded-md border border-border p-1.5 hover:bg-muted disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={() => go(i + 1)} disabled={i === STOPS.length - 1} aria-label="Next" className="rounded-md border border-border p-1.5 hover:bg-muted disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </aside>
  );
}
