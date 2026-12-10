import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { BridgeUploadClient } from "@/components/upload/BridgeUploadClient";

export const metadata: Metadata = {
  title: "Bridge Table Upload",
  description:
    "Upload a Pennsylvania NBI format bridge CSV for in-memory Stage 3 fleet model inference beside the age-only baseline.",
};

export default function BridgeUploadPage() {
  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Stage 3 Fleet Condition Inference Demo
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Bridge Table Upload
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Upload a delimited CSV in FHWA NBI format to inspect schema validation,
            anti-leakage filtering, training-median imputation, and Good / Fair / Poor
            condition probabilities from the saved Pennsylvania NBI boosting model
            alongside the age-only baseline.
          </p>
        </div>

        <BridgeUploadClient />
      </div>
    </ResearchShell>
  );
}
