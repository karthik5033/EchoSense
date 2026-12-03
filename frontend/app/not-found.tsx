import Link from "next/link";
import { ResearchShell } from "@/components/layout/ResearchShell";

export default function NotFound() {
  return (
    <ResearchShell>
      <div className="mx-auto flex max-w-2xl flex-col items-center justify-center px-4 py-24 text-center">
        <h1 className="font-mono text-5xl font-bold text-primary">404</h1>
        <p className="mt-3 text-base text-muted-foreground">
          The requested research page was not found.
        </p>
        <Link
          href="/"
          className="mt-6 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Return to TopoAE Overview
        </Link>
      </div>
    </ResearchShell>
  );
}
