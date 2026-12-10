import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { LabNav } from "@/components/lab/LabNav";
import { DEMO_STEPS } from "./steps";

export const metadata: Metadata = { title: "Guided Demo | TopoAE" };

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <header>
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">TopoAE · guided faculty demo · ← → keys move between steps</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Can topology detect bridge damage? <span className="text-[#ea580c]">A guided walkthrough</span>
          </h1>
        </header>
        <LabNav steps={DEMO_STEPS} base="/demo" />
        {children}
      </div>
    </ResearchShell>
  );
}
