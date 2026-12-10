import type { Metadata } from "next";
import { TopoAEShell } from "@/components/layout/TopoAEShell";
import { CaseStudyView } from "@/components/case-study/CaseStudyView";
import { loadCaseStudyData } from "@/lib/caseStudy";

export const metadata: Metadata = {
  title: "Case-Study Bridge",
  description:
    "Simplified capacity sensitivity, traffic growth scenarios, Markov time to Poor condition, and back-test for the Pennsylvania NBI case-study bridge.",
};

export default function CaseStudyPage() {
  const data = loadCaseStudyData();
  return (
    <TopoAEShell>
      <CaseStudyView data={data} />
    </TopoAEShell>
  );
}
