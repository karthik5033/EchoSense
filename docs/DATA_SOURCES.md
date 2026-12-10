# Data Sources

## Source
- Index page: https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm
- Provider: US Federal Highway Administration (FHWA), National Bridge Inventory
- State: Pennsylvania (state code 42)
- Years: 2010 to 2025, delimited ASCII files

## File URLs
- Confirmed example: https://www.fhwa.dot.gov/bridge/nbi/2012/PA12.txt
- Other years: not individually verified. Do not assume a URL pattern.

## Download date
- Not recorded.

## Local files
- Stored in storage/datasets/nbi/ as PA_<YEAR>.txt. This folder is gitignored; the data is not in the repository.
- Row and column counts per year are in storage/datasets/nbi/SHA256SUMS.txt and the audit output in scripts/audit/.

## Integrity
- SHA256 checksums were computed after re-download (storage/datasets/nbi/SHA256SUMS.txt).
- These were NOT compared with the original files used for the committed results, because those originals are no longer available. Reproducibility was checked by row/column counts and by re-running the pipeline: deterministic results (scikit-learn models, Stage 3 fleet metrics, Stage 4 capacity and Markov outputs) matched exactly; neural-network results varied slightly on CPU.

## Known limitations
- Download date and per-year URLs (other than 2012) are not recorded.
- 1 malformed line in PA_2024.txt is skipped.

## Real-world datasets for the web lab (`data/real_world/`)

Ten public datasets, rebuilt by `scripts/datasets/build_real_world.py`: eight FHWA NBI state samples (PA, NY, CA, TX, OH, FL, WA, IL; 1,200 bridges each, 2023 and 2024 records), the KW51 railway bridge tracked modes (Zenodo 3745914, CC BY-NC-SA 4.0), and the FLOOD-SHAB cable-stayed bridge flood record (Zenodo 20443860, CC BY 4.0). The Indian Ponneri Bridge accelerometer data (Mendeley hh52mhtndg, CC BY 4.0) needs a manual download first; see `data/real_world/README.md`. `frontend/lib/datasets.ts` computes every lab result from whichever of these files, or an uploaded CSV, is selected.
