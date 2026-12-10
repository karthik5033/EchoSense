import type { Metadata } from "next";
import { TopoAEShell } from "@/components/layout/TopoAEShell";
import { BridgeUploadClient } from "@/components/upload/BridgeUploadClient";
import { loadResearchValues } from "@/lib/researchValues";

export const metadata: Metadata = {
  title: "Bridge Table Upload",
  description:
    "Upload a Pennsylvania NBI format bridge CSV for in-memory Stage 3 fleet model inference beside the age-only baseline.",
};

export default function BridgeUploadPage() {
  const { results } = loadResearchValues();

  return (
    <TopoAEShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="space-y-2 border-b border-slate-200 pb-5">
          <p className="font-mono text-xs uppercase tracking-wider text-slate-600">
            Stage 3 Fleet Condition Inference Demo
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Bridge Table Upload
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
            Upload a delimited CSV in FHWA NBI format to inspect schema validation, anti-leakage
            filtering, training-median imputation, and Good / Fair / Poor condition probabilities
            from the saved Pennsylvania NBI boosting model alongside the age-only baseline.
          </p>
        </div>

        <BridgeUploadClient
          minYear={results.stage3.yearsStart}
          maxYear={results.stage3.yearsEnd}
        />
      </div>
    </TopoAEShell>
  );
}
