# TopoAE: A Topological Machine Learning Framework for Bridge Health Monitoring and Damage Precursor Detection

**TopoAE** (repurposed from the legacy EchoSense smartphone acoustic emission prototype) is a reproducible research framework combining:
1. **Vibration-Based Damage Detection** — Takens delay-coordinate embedding (AMI & FNN), Vietoris-Rips persistent homology (`ripser`: persistence entropy, Betti curves, persistence landscapes), Random Forest, healthy-only 1D-Conv Autoencoder, Bayesian Online Changepoint Detection (BOCD), and bridge baselines (conventional modal/spectral features, 1D-CNN, LSTM).
2. **Fleet-Scale Condition Modeling** — Real US National Bridge Inventory (FHWA NBI, Pennsylvania 2011–2025) ingestion, anti-target-leakage Good/Fair/Poor classification, K-means fleet clustering, and natural-deterioration transition extraction.
3. **Structural Capacity & Deterioration Forecasting** — Simplified single-span AASHTO HS20-44 bending capacity & rating-factor sensitivity analysis, NBI Item 064/066 sanity check + calibrated section scenario, cluster-level Markov chain deterioration (`Good / Fair-high / Fair-low / Poor`), and coupled condition-capacity trajectories.

---

## Environment Setup & Reproducible Quick Start (CLI)

Create a Python 3.12 virtual environment and install [backend/requirements.txt](backend/requirements.txt):

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r backend/requirements.txt
```

All configuration, geometry, material properties, and seeds (`seed: 42`) live in [config/bridge_config.yaml](config/bridge_config.yaml).

```bash
# 1. Inspect Stage 1 data layer (Z24 if supplied in storage/datasets/z24, else SYNTHETIC Euler-Bernoulli beam)
.venv/bin/python backend/app/scripts/inspect_stage1_data.py --source auto

# 2. Run Stage 2 vibration signal pipeline + baselines + temperature OOD robustness
.venv/bin/python backend/app/scripts/run_stage2_pipeline.py --source auto

# 3. Run Stage 2 diagnostic (per-class CMs, TDA ablations, hybrid RF, 30-seed BOCD)
.venv/bin/python backend/app/scripts/run_stage2_diagnostic.py

# 4. Run Stage 3 fleet model on real PA NBI data (2011-2025)
.venv/bin/python backend/app/scripts/run_stage3_fleet.py

# 5. Run Stage 4 capacity sensitivity & Markov expected time to Poor condition (42_000000000014901)
.venv/bin/python backend/app/scripts/run_stage4_capacity_life.py

# 6. Master Stage 5 evaluation: regenerate all JSONs + 300 dpi figures in results/figures/
.venv/bin/python backend/app/scripts/run_full_evaluation.py
```

Run the test suite:
```bash
.venv/bin/pytest backend/tests/test_data_layer.py backend/tests/test_stage2_pipeline.py backend/tests/test_fleet_stage3.py backend/tests/test_capacity_stage4.py -v
```

Build or run the **TopoAE Research Website** (`frontend/`, reading directly from `results/*.json` and `frontend/public/figures/`):
```bash
npm run build:frontend
npm run dev:frontend
```

---

## Key Methodology & Viva Defense Notes

### 1. Stage 1 — Pluggable Data Layer (`backend/app/data/`)
- **Z24 Benchmark (`z24_loader.py`)**: Reads local `.mat`/`.csv`/`.txt`/`.npy`/`.npz` Z24 files when supplied in `storage/datasets/z24/`. Never guesses external URLs.
- **SYNTHETIC Euler-Bernoulli Beam (`beam_simulator.py`)**: Fallback physical beam simulated from `bridge_config.yaml` (`30 m` simply-supported girder, `200 Hz` sampling, Nyquist `100 Hz`, 4 modes `2.54–40.66 Hz`). Every damage stage (`0%`, `10%`, `25%`, `45%` localized stiffness reduction) is crossed orthogonally across the full `[-5, 35] °C` temperature range (`Damage–Temp r = 0.0`) to avoid thermal confounding.

### 2. Stage 2 — Vibration TDA, Baselines & BOCD (`backend/app/ml/`)
- **Preprocessing & Grouped Splits**: Linear detrend, zero-phase 4th-order Butterworth bandpass (`0.5–60 Hz`, bounded below `0.425 × fs`), z-score normalization, and `512`-sample sliding windows tagged with `record_id` for `StratifiedGroupKFold` (zero window leakage).
- **Multi-Band Takens + Ripser**: Selects `(tau, d)` per modal band (`full`, `0.5–8`, `8–28`, `28–60 Hz`) via AMI & FNN on healthy training windows only, applies RMS-radius normalization + FPS, and extracts 128-dim topological descriptors per band (H1 persistence landscapes, H0/H1 Betti curves, persistence entropy, lifetime moments).
- **Bayesian Online Changepoint Detection (`bocd.py`) — Deviation from Standard Adams & MacKay (2007)**:
  Under a strictly constant hazard prior $H = 1/\lambda$, the instantaneous zero-run-length posterior $P(r_t = 0 \mid x_{1:t})$ is algebraically invariant to the data and equals $H$ identically. Therefore, `BOCDetector` triggers alarms using **post-warmup short-run-length collapse mass** $P(r_t \le 3 \mid x_{1:t}) \ge \text{threshold}$ for $t \ge 5$.
- **Honest Stage 2 Finding**: On the linear Gaussian-excited beam, `TopoAE RF` (`Macro F1 = 0.5350`) detects severe damage (`0.7988`) but **does not beat** direct spectral/modal features (`Conventional Bridge RF = 0.9065`), `1D-CNN` (`0.9193`), or `LSTM` (`0.9163`), because linear modal shifts appear directly in Welch PSD peaks while subtle `10%` stiffness shifts overlap thermal variations in time-domain phase-space clouds.

### 3. Stage 3 & 4 — Real PA NBI Fleet & Case Study `42_000000000014901` (`backend/app/fleet/`, `backend/app/capacity/`)
- **NBI Panel (`2011–2025`)**: `PA_2010.txt` used 15-digit PennDOT IDs (`0.3%` overlap with 2011), so the panel uses the 15 consecutive consistent years `2011–2025` (`343,511` rows, `26,828` bridges; `99.9938%` agreement with FHWA `BRIDGE_CONDITION` on `2019–2025`).
- **Anti-Leakage & Interventions**: Rating columns (`058`, `059`, `060`, `062`, `BRIDGE_CONDITION`, `LOWEST_RATING`, `SUFFICIENCY_RATING`) are strictly excluded from features. Year-to-year transitions separate `308,527` natural deteriorations from `8,082` flagged interventions (`2.55%`).
- **FHWA Items 064 / 066 Conversion**: In metric NBI files, Items `064` (Operating) and `066` (Inventory) encode gross vehicle weight in metric tons for the MS 18 / HS 20-44 (`32.66 t`) rating truck (`RF = Item_tons / 32.66`).
- **Traffic Growth Scenarios**: The `0%`, `2%`, and `5%` annual traffic growth scenarios apply an **ASSUMED** hazard multiplier `min(3.0, (1 + g)^t)` (capped at `0.50` exit probability); this is **NOT fitted from historical ADT data**.

---

## Limitations

1. **Synthetic vs Real Vibration Data**: Stage 2 results currently use the **SYNTHETIC** Euler-Bernoulli beam fallback because local Z24 field files were not supplied; results may differ on real nonlinear field structures.
2. **US-Only NBI Scope**: Stage 3–4 deterioration and fleet models are fitted exclusively on **Pennsylvania FHWA NBI (`2011–2025`)** data and reflect US inspection practices and climate.
3. **Simplified Capacity Model (Not a Structural Audit)**: Stage 4 models a simply-supported single-span girder using assumed section properties (`girder_spacing_m`, `Z_x`, `f_y`, `condition_capacity_factors`) not recorded in NBI. Uncalibrated `W36` assumptions underestimate capacity relative to PennDOT NBI ratings (`064`/`066`); a `CALIBRATED_SECTION_SCENARIO` is provided alongside the uncalibrated range.
4. **Extrapolated Deterioration Horizons**: Cluster 1 Markov expected time to Poor (`>50 yr`, raw `82.6 yr`) is extrapolated far beyond the 14-year (`2011–2025`) observed span, and multi-year accuracy ties naive persistence (`0.8217`) due to slow annual rating transitions.
5. **Assumed Traffic Growth Multiplier**: Scenario scaling `(1 + g)^t` is an assumed stress test, not an empirical regression on ADT.

---

## Quarantined / Legacy Code & Superseded Specs (Retained Pending User OK to Delete)
- **Superseded EchoSense dashboard docs**: [PRD.md](PRD.md), [TRD.md](TRD.md), [30-PHASE-PLAN.md](30-PHASE-PLAN.md), and [mobile/README.md](mobile/README.md) describe the older planned smartphone AE web/mobile dashboard and do not reflect the active TopoAE research framework.
- **Quarantined backend/infra/legacy UI code**: `backend/app/main.py`, `backend/app/api/*` (`auth.py`, `deps.py`, `analysis.py`, `signals.py`, `dashboard.py`, `localization.py`, `system.py`, `websocket.py`), `backend/app/core/{config.py,database.py,security.py}`, `backend/app/models/`, `backend/app/schemas/`, `backend/app/services/pdf_report.py`, `backend/app/ml/localization.py`, `backend/app/ml/metadata.py`, `backend/app/ml/eda.py`, `backend/app/ml/baselines/conventional_ae.py`, `backend/app/scripts/{import_benchmarks.py,seed_db.py,train_rtx4060_models.py,validate_e2e_launch.py}`, `backend/tests/{test_pipeline.py,test_api.py,test_live_connectivity.py}`, `docker-compose.yml`, `docker-compose.prod.yml`, `mobile/`, plus unused legacy EchoSense web helpers/components inside `frontend/` (see [frontend/README.md](frontend/README.md)).
- **Workspace `package.json` scripts**: `stage1:inspect`, `stage2:run`, `stage2:diagnostic`, `stage3:fleet`, `stage4:capacity`, `stage5:eval`, and `test:python` invoke the active Python CLI pipeline; `build:frontend` / `dev:frontend` run the reworked TopoAE research website; `dev:backend`, `dev:mobile`, and `seed:backend` remain only for the legacy stack.

See [results/RESULTS_SUMMARY.md](results/RESULTS_SUMMARY.md) for every citable number mapped to its exact JSON file and key path, and `results/figures/` for the 9 generated 300 dpi figures.
