"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Sticky pipeline strip that highlights the section in view. */
export function LabNav({ steps }: { steps: { id: string; n: string; t: string; d: string }[] }) {
  const [active, setActive] = useState(steps[0].id);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); }),
      { rootMargin: "-40% 0px -55% 0px" },
    );
    steps.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [steps]);
  return (
    <nav aria-label="Pipeline sections" className="sticky top-16 z-20 -mx-4 overflow-x-auto border-y border-border bg-background/85 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
      <ol className="flex min-w-max gap-1">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1">
            <a href={`#${s.id}`} title={s.d} aria-current={active === s.id ? "step" : undefined}
              className={cn("flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors", active === s.id ? "bg-[#ea580c] text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              <span className="font-mono text-[11px] opacity-80">{s.n}</span>{s.t}
            </a>
            {i < steps.length - 1 && <span aria-hidden className="text-muted-foreground/50">→</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
