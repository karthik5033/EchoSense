"use client";

// The lab sections run heavy numerics (FE eigensolver, Rips reduction, a year of BOCD) and WebGL,
// so they render on the client only: no SSR cost and no server/browser floating-point hydration mismatch.
import dynamic from "next/dynamic";

const Loading = ({ h = 520 }: { h?: number }) => (
  <div className="flex animate-pulse items-center justify-center rounded-xl border border-border bg-muted/30 text-sm text-muted-foreground" style={{ height: h }}>
    Loading interactive section…
  </div>
);

export const BridgeTwin3D = dynamic(() => import("./BridgeTwin3D").then((m) => m.BridgeTwin3D), { ssr: false, loading: () => <Loading /> });
export const TopologyLab3D = dynamic(() => import("./TopologyLab3D").then((m) => m.TopologyLab3D), { ssr: false, loading: () => <Loading /> });
export const MonitoringLab = dynamic(() => import("./MonitoringLab").then((m) => m.MonitoringLab), { ssr: false, loading: () => <Loading h={700} /> });
export const Fleet3D = dynamic(() => import("./Fleet3D").then((m) => m.Fleet3D), { ssr: false, loading: () => <Loading /> });
export const DeteriorationLab = dynamic(() => import("./DeteriorationLab").then((m) => m.DeteriorationLab), { ssr: false, loading: () => <Loading /> });
export const ModelEvidence = dynamic(() => import("./ModelEvidence").then((m) => m.ModelEvidence), { ssr: false, loading: () => <Loading /> });
export const FeatureSpace3D = dynamic(() => import("./FeatureSpace3D").then((m) => m.FeatureSpace3D), { ssr: false, loading: () => <Loading /> });
