# TopoAE Research Project Website (`frontend/`)

Next.js 15 research site presenting the **TopoAE** staged bridge structural health monitoring and deterioration framework (`Overview`, `Methodology`, `Results & Figures`, `Datasets & Bridge`, and `Docs & CLI`).

## Data Provenance & Build Behavior
- Metrics, confusion matrices, ablations, fleet scores, and Markov trajectories are read directly at server/build time from `../results/*.json` via [`lib/researchData.ts`](lib/researchData.ts).
- Publication plots (`300 dpi`) are served from [`public/figures/`](public/figures/) (copied from `../results/figures/`).
- No live WebSocket streaming, microphone upload, or synthetic-blob telemetry is simulated.

## Run Locally
```bash
npm run dev
# or from repo root:
npm run build:frontend
```

## Retained Legacy EchoSense Files (Quarantined Pending Removal Approval)
Older EchoSense AE helper modules and routes (`lib/echosenseData.ts`, `lib/mockData.ts`, `lib/api.ts`, `hooks/useWebSocketMonitoring.ts`, `app/api/dashboard/route.ts`, `components/architecture/*`, `components/tda/*`, `components/layout/{AppSidebar,TopHeader,CommandPalette,NotificationCenter}.tsx`, `public/videos/`) remain on disk unused by the active research pages. Retired `(auth)` routes render `LegacyRouteNotice` or redirect to active research pages.
