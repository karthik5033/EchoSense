import type { Metadata } from "next";
import { TopoAEShell } from "@/components/layout/TopoAEShell";
import { ResultsExplorerClient } from "@/components/results/ResultsExplorerClient";
import { loadAllResearchData } from "@/lib/researchData";
import { loadResearchValues } from "@/lib/researchValues";

export const metadata: Metadata = {
  title: "Results & Figures",
  description:
    "Interactive benchmarks across Stage 2 synthetic vibration TDA/BOCD, Stage 3 PA NBI fleet classifiers, Stage 4 capacity/Markov analysis, and 9 publication figures.",
};

export default function ResultsPage() {
  const data = loadAllResearchData();
  const { design, results } = loadResearchValues();

  return (
    <TopoAEShell>
      <div className="mx-auto max-w-6xl space-y-8">
        <div className="space-y-2 border-b border-slate-200 pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-500">
            Experimental Benchmarks &amp; Saved Artifacts
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Results &amp; Publication Figures
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            Every table, metric, and chart below is loaded directly from{" "}
            <span className="font-mono text-slate-900">results/*.json</span>,{" "}
            <span className="font-mono text-slate-900">config/bridge_config.yaml</span>, and{" "}
            <span className="font-mono text-slate-900">results/figures/</span>. Stage 2 results are
            explicitly labeled <span className="font-mono text-slate-900">SYNTHETIC</span>; Stage
            3–4 fleet and bridge records are labeled{" "}
            <span className="font-mono text-slate-900">REAL PA NBI</span> alongside{" "}
            <span className="font-mono text-slate-900">ASSUMED</span> section/traffic scenarios.
          </p>
        </div>

        <ResultsExplorerClient
          stage2Pipeline={data.stage2Pipeline}
          stage2Diagnostic={data.stage2Diagnostic}
          stage3Fleet={data.stage3Fleet}
          stage4Capacity={data.stage4Capacity}
          figures={data.figures}
          design={design}
          results={results}
        />
      </div>
    </TopoAEShell>
  );
}
