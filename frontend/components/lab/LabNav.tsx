"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Sticky pipeline strip: one link per /lab/<step> route, current step highlighted and kept in view. */
export function LabNav({ steps, base = "/lab" }: { steps: readonly { id: string; n: string; t: string; d: string }[]; base?: string }) {
  const pathname = usePathname();
  const active = steps.find((s) => pathname === `${base}/${s.id}`)?.id ?? steps[0].id;
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, [active]);
  return (
    <nav aria-label="Steps" className="sticky top-16 z-20 -mx-4 overflow-x-auto border-y border-border bg-background/90 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
      <ol className="flex min-w-max gap-1">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1">
            <Link href={`${base}/${s.id}`} title={s.d} aria-current={active === s.id ? "step" : undefined} ref={active === s.id ? activeRef : undefined}
              className={cn("flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors", active === s.id ? "bg-[#ea580c] text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              <span className="font-mono text-[11px] opacity-80">{s.n}</span>{s.t}
            </Link>
            {i < steps.length - 1 && <span aria-hidden className="text-muted-foreground/50">→</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
