# TopoAE Project Walkthrough & Demo Guide

## What this project does

TopoAE is a reproducible bridge-health research framework, not a live bridge-monitoring product. It investigates three related questions:

1. Can vibration analysis and topological data analysis (TDA) distinguish simulated bridge damage states?
2. What can historical Pennsylvania bridge-inspection data tell us about bridge condition, fleet groups, and deterioration?
3. How do assumed structural properties affect a simplified bridge-capacity estimate and long-term condition forecast?

The Python CLI runs the research stages. The website presents the saved results, methods, data provenance, and figures. It reads artifacts from `results/`; it does not record microphone data, run a live analysis, or stream bridge telemetry.

## How the research pipeline works

### Stage 1 — Choose and inspect vibration data

The data layer uses local Z24 benchmark files if they are available in `storage/datasets/z24/`. Otherwise, `--source auto` falls back to a deterministic, simulated Euler–Bernoulli beam. The current checked-in Stage 2 results use that synthetic fallback: 640 records across four damage states and temperatures from -5 °C to 35 °C.

### Stage 2 — Analyze vibration and compare detection methods

Signals are filtered and divided into windows. Takens delay embedding parameters are selected using average mutual information (AMI) and false nearest neighbors (FNN); Ripser then computes persistent-homology features. Random Forest, a healthy-only autoencoder, BOCD, and conventional spectral/modal and deep-learning baselines are evaluated using grouped splits to avoid putting windows from the same recording in both train and test sets.

The reported result is not that TDA wins: on the synthetic linear beam, TopoAE Random Forest has Macro F1 **0.5350** in grouped five-fold CV, while the conventional feature Random Forest has **0.9065** in grouped five-fold CV. The 1D CNN score (**0.9193**) is from a grouped holdout, so make clear that its evaluation protocol differs. BOCD detected **5 of 30** tested transition streams, so it also has substantial missed detections.

### Stage 3 — Model the bridge fleet

The fleet pipeline harmonizes Pennsylvania FHWA National Bridge Inventory records for 2011–2025. It excludes rating-derived columns from model features to reduce target leakage, evaluates condition classification, clusters bridges, and distinguishes natural deterioration transitions from flagged interventions.

### Stage 4 — Explore one bridge's capacity and deterioration

The case study uses bridge `42_000000000014901`. Its NBI ratings are real observations, but the simplified capacity calculation depends on assumed section properties that NBI does not provide. The Markov forecast is fitted to the fleet's condition transitions and extrapolates beyond the 14-year observed panel. Treat these as sensitivity and research results—not a structural audit or a certified safety assessment.

### Stage 5 — Save comparison artifacts and figures

The master evaluation script can regenerate the Stage 2–4 JSON results, a comparison table, and publication figures in `results/figures/`. The website reads saved JSONs and figures; it does not run this expensive evaluation when a visitor opens a page.

## Website walkthrough

Start at the repository root:

```bash
npm run dev:frontend
```

Open `http://localhost:3000`. If frontend packages are not installed yet, run `npm install --prefix frontend` first.

Suggested page order for a presentation:

1. **Overview** (`/`) — Introduce the research questions and four stages. Point out the data caveat and the headline model comparisons.
2. **Datasets & Bridge** (`/datasets`) — Explain which data is simulated, which is real PA NBI data, and which capacity inputs are assumptions. Use this page to establish scope before discussing scores.
3. **Methodology** (`/methodology`) — Walk through signal preprocessing, Takens/Ripser features, grouped evaluation, fleet modeling, and the Markov/capacity approach. Keep the BOCD derivation for a technical audience.
4. **Results & Figures** (`/results`) — Open the Stage 2 comparison first and explain the negative TDA result. Then show fleet model results and the Stage 4 capacity/forecast results, identifying each as observed, modeled, assumed, or extrapolated.
5. **Docs & CLI** (`/docs`) — Show how the stages can be reproduced and point out which older EchoSense components are quarantined.

The site uses existing artifacts, so no backend server or live signal source is needed for this walkthrough. Avoid describing it as real-time monitoring or implying that its capacity outputs can assess an actual bridge's safety.

## Optional CLI demonstration

Use the virtual environment and dependencies described in `README.md`. These commands run from the repository root:

```bash
# Inspect which data source is selected
npm run stage1:inspect

# Run individual analyses if you want to show the research pipeline
npm run stage2:run
npm run stage2:diagnostic
npm run stage3:fleet
npm run stage4:capacity

# Regenerate the full evaluation and figures
npm run stage5:eval
```

For a short presentation, prefer the website's precomputed results; run the full evaluation beforehand if fresh outputs are required. The pipeline can take considerably longer than browsing the site. Stage 2 will use synthetic data unless local Z24 files are provided.

## Suggested 5-minute explanation

> “TopoAE tests whether persistent-homology features add value for bridge vibration damage detection, then separately studies real Pennsylvania bridge-condition records and a simplified capacity/deterioration case study. The vibration benchmark currently uses simulated data, while the fleet model uses real NBI records. On the synthetic beam, topological features do not outperform conventional vibration features. We present that as a research finding, alongside the data and modeling limitations, rather than claiming a deployable monitoring system.”

Then show the Overview, establish provenance on Datasets & Bridge, and use Results & Figures to support the finding. Close by distinguishing the observed NBI history from assumed capacity inputs and extrapolated forecasts.

## Reproducibility and source of reported values

- Central configuration and seed: `config/bridge_config.yaml`
- Stage scripts: `backend/app/scripts/`
- Saved result JSONs and publication figures: `results/`
- Metric-to-artifact references: `results/RESULTS_SUMMARY.md`
- Website data loading: `frontend/lib/researchData.ts`

When presenting a number, use the result page's model/evaluation labels and consult `results/RESULTS_SUMMARY.md` for its source. In particular, do not compare scores from different split protocols as if they were measured on the same test set.
