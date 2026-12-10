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
