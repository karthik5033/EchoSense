import type { Metadata } from "next";
import { ResearchShell } from "@/components/layout/ResearchShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Docs & CLI",
  description:
    "Environment setup, Stage 1–5 CLI workflows, pytest verification commands, JSON artifacts, and quarantined legacy code index.",
};

export default function DocsPage() {
  return (
    <ResearchShell>
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        <div className="space-y-2 border-b border-border pb-6">
          <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Reproducibility &amp; Repository Guide
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Documentation &amp; CLI Workflows
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            All active workflows execute through deterministic Python CLI scripts configured via{" "}
            <span className="font-mono text-foreground">config/bridge_config.yaml</span>.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Environment Setup (`uv` + Python 3.12)</CardTitle>
              <CardDescription>Creates `.venv/` and installs `backend/requirements.txt`</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
                {`uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt`}
              </pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Verification Test Suite (`pytest`)</CardTitle>
              <CardDescription>Covers Stage 1 data, Stage 2 TDA/BOCD, Stage 3 NBI, and Stage 4 Markov/Capacity</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
                {`.venv/bin/pytest \\
  backend/tests/test_data_layer.py \\
  backend/tests/test_stage2_pipeline.py \\
  backend/tests/test_fleet_stage3.py \\
  backend/tests/test_capacity_stage4.py -v`}
              </pre>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">3. Stage 1–5 CLI Commands &amp; Output Artifacts</CardTitle>
            <CardDescription>Run from the repository root (`EchoSense/`)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
              {`# Stage 1: Inspect Z24 or fall back to SYNTHETIC Euler-Bernoulli beam
.venv/bin/python backend/app/scripts/inspect_stage1_data.py --source auto

# Stage 2: Vibration TDA, baselines, Conv1D AE, and temperature OOD robustness
# -> writes results/SYNTHETIC_stage2_signal_pipeline.json
.venv/bin/python backend/app/scripts/run_stage2_pipeline.py --source auto

# Stage 2 Diagnostic: Per-class confusion matrices, 13 TDA ablations, hybrid RF, 30-seed BOCD
# -> writes results/SYNTHETIC_stage2_diagnostic.json
.venv/bin/python backend/app/scripts/run_stage2_diagnostic.py

# Stage 3: Pennsylvania NBI fleet harmonization, classification, K-means, and transitions
# -> writes results/REAL_PA_NBI_stage3_fleet.json
.venv/bin/python backend/app/scripts/run_stage3_fleet.py

# Stage 4: Bridge 42_000000000014901 HS20-44 sensitivity + Cluster 1 Markov forecasts
# -> writes results/REAL_PA_NBI_stage4_capacity_life.json
.venv/bin/python backend/app/scripts/run_stage4_capacity_life.py

# Stage 5 Master Evaluation: Regenerate all JSONs + 9 300-dpi PNG figures in results/figures/
.venv/bin/python backend/app/scripts/run_full_evaluation.py`}
            </pre>
            <p className="text-xs text-muted-foreground">
              Equivalent convenience scripts are defined in root <span className="font-mono">package.json</span>:{" "}
              <span className="font-mono text-foreground">npm run stage1:inspect</span>,{" "}
              <span className="font-mono text-foreground">stage2:run</span>,{" "}
              <span className="font-mono text-foreground">stage2:diagnostic</span>,{" "}
              <span className="font-mono text-foreground">stage3:fleet</span>,{" "}
              <span className="font-mono text-foreground">stage4:capacity</span>,{" "}
              <span className="font-mono text-foreground">stage5:eval</span>, and{" "}
              <span className="font-mono text-foreground">test:python</span>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">4. Quarantined Legacy EchoSense Components</CardTitle>
            <CardDescription>
              Retained in the repository pending explicit approval to remove; not part of the active CLI pipeline
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              <strong>Superseded Dashboard Specs:</strong>{" "}
              <span className="font-mono text-foreground">PRD.md</span>,{" "}
              <span className="font-mono text-foreground">TRD.md</span>,{" "}
              <span className="font-mono text-foreground">30-PHASE-PLAN.md</span>, and{" "}
              <span className="font-mono text-foreground">mobile/README.md</span> describe the retired
              smartphone acoustic-emission SaaS application.
            </p>
            <p>
              <strong>Legacy API / DB / Mobile Modules:</strong>{" "}
              <span className="font-mono text-foreground">backend/app/main.py</span>,{" "}
              <span className="font-mono text-foreground">backend/app/api/*</span>,{" "}
              <span className="font-mono text-foreground">backend/app/services/pdf_report.py</span>,{" "}
              <span className="font-mono text-foreground">docker-compose*.yml</span>,{" "}
              <span className="font-mono text-foreground">mobile/</span>, and quarantined acoustic scripts
              (<span className="font-mono text-foreground">seed_db.py</span>,{" "}
              <span className="font-mono text-foreground">import_benchmarks.py</span>,{" "}
              <span className="font-mono text-foreground">train_rtx4060_models.py</span>,{" "}
              <span className="font-mono text-foreground">validate_e2e_launch.py</span>) are labeled{" "}
              <span className="font-mono">[LEGACY]</span> and are not wired to Stages 1–5.
            </p>
          </CardContent>
        </Card>
      </div>
    </ResearchShell>
  );
}
