import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { LabNav } from "@/components/lab/LabNav";
import { PresenterTour } from "@/components/lab/PresenterTour";
import { SelectedBridgeProvider } from "@/lib/selectedBridge";
import { LAB_STEPS } from "./steps";

export const metadata: Metadata = { title: "Live Research Lab | TopoAE" };

// Shared by every /lab/<step> route; the layout persists across steps, so the bridge picked in step 00
// stays selected when you move on to the twin, fleet or life views.
export default function LabLayout({ children }: { children: React.ReactNode }) {
  return (
    <ResearchShell>
      <SelectedBridgeProvider>
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
          <header className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">TopoAE · live research lab · computed in your browser</p>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                From a vibrating girder to a 50-year forecast, <span className="text-[#ea580c]">computed live</span>
              </h1>
            </div>
          </header>
          <LabNav steps={LAB_STEPS} />
          {children}
        </div>
        <PresenterTour />
      </SelectedBridgeProvider>
    </ResearchShell>
  );
}
