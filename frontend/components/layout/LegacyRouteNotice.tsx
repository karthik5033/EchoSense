import Link from "next/link";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function LegacyRouteNotice({ routeName }: { routeName: string }) {
  return (
    <ResearchShell>
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <Card>
          <CardHeader>
            <CardDescription className="font-mono text-xs uppercase">
              Quarantined Legacy Route
            </CardDescription>
            <CardTitle className="text-xl">{routeName}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground leading-relaxed">
            <p>
              This route belonged to the retired EchoSense smartphone acoustic-emission upload and
              live WebSocket console (PRD.md / TRD.md). Live AE upload, sensor streaming, and
              TDoA localization are excluded from the active TopoAE Python CLI research pipeline.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/"
                className="rounded-md bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                Overview
              </Link>
              <Link
                href="/results"
                className="rounded-md border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Results &amp; Figures
              </Link>
              <Link
                href="/methodology"
                className="rounded-md border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Methodology
              </Link>
              <Link
                href="/datasets"
                className="rounded-md border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Datasets &amp; Bridge
              </Link>
              <Link
                href="/docs"
                className="rounded-md border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                Docs &amp; CLI
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </ResearchShell>
  );
}
