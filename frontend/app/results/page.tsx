import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { ResultsExplorerClient } from "@/components/results/ResultsExplorerClient";
import { loadAllResearchData } from "@/lib/researchData";

export const metadata: Metadata = {
  title: "Results & Figures",
  description:
    "Verified quantitative benchmarks, ablations, confusion matrices, PA NBI fleet models, Markov curves, and 300 dpi figures loaded from results/.",
};

export default function ResultsPage() {
  const data = loadAllResearchData();

  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Experimental Benchmarks &amp; Saved Artifacts
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Results &amp; Publication Figures
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Every table, metric, and chart below is loaded directly from{" "}
            <span className="font-mono text-foreground">results/*.json</span> and{" "}
            <span className="font-mono text-foreground">results/figures/</span>. Stage 2 results are
            explicitly labeled <span className="font-mono text-foreground">SYNTHETIC</span>; Stage
            3–4 fleet and bridge records are labeled{" "}
            <span className="font-mono text-foreground">REAL PA NBI</span> alongside{" "}
            <span className="font-mono text-foreground">ASSUMED</span> section/traffic scenarios.
          </p>
        </div>

        <ResultsExplorerClient
          stage2Pipeline={data.stage2Pipeline}
          stage2Diagnostic={data.stage2Diagnostic}
          stage3Fleet={data.stage3Fleet}
          stage4Capacity={data.stage4Capacity}
          figures={data.figures}
        />
      </div>
    </ResearchShell>
  );
}
