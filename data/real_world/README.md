# Real-world bridge datasets

Ten public datasets that the web lab (`/lab`, `/demo`) and `frontend/lib/datasets.ts` analyse. Nothing in the lab is tied to one of them: pick any, or upload your own CSV in the same shape, and every number is recomputed from that file.

Rebuild everything from the original downloads with:

```
python scripts/datasets/build_real_world.py <raw_dir> [--ponneri "<path>/8 am local train.XLSX"]
```

The script writes here and mirrors the files to `frontend/public/datasets/` so the browser can load them. `manifest.json` lists each file with its source and licence.

| File | Kind | What it is | Source / licence |
|---|---|---|---|
| `nbi_pa_2023_2024.csv` | inventory | 1,200 Pennsylvania bridges, 2023 + 2024 records | FHWA NBI, public domain |
| `nbi_ny_2023_2024.csv` | inventory | 1,200 New York bridges | FHWA NBI |
| `nbi_ca_2023_2024.csv` | inventory | 1,200 California bridges | FHWA NBI |
| `nbi_tx_2023_2024.csv` | inventory | 1,200 Texas bridges | FHWA NBI |
| `nbi_oh_2023_2024.csv` | inventory | 1,200 Ohio bridges | FHWA NBI |
| `nbi_fl_2023_2024.csv` | inventory | 1,200 Florida bridges | FHWA NBI |
| `nbi_wa_2023_2024.csv` | inventory | 1,200 Washington bridges | FHWA NBI |
| `nbi_il_2023_2024.csv` | inventory | 1,200 Illinois bridges | FHWA NBI |
| `kw51_railway_bridge_modes_2018_2020.csv` | monitoring | KW51 steel railway bridge (Leuven, Belgium): 14 tracked natural frequencies + temperature, 2-hourly, Oct 2018–Jan 2020, retrofit May–Sep 2019 | [Zenodo 3745914](https://zenodo.org/records/3745914), CC BY-NC-SA 4.0 |
| `flood_shab_cable_stayed_bridge_2026.csv` | monitoring | Cable-stayed bridge over the Saline River across the April 2026 flood: tracked modes, RMS accelerations, temperature, river level | [Zenodo 20443860](https://zenodo.org/records/20443860), CC BY 4.0 |

NBI samples are random (seed 42) on-record bridges present in both years, so the Markov chain is fitted to real year-on-year transitions for each state. They keep the 17 raw columns the Bridge Table Upload API needs, so they also work at `/upload/bridges`.

## Indian dataset (one manual step)

There is no public per-bridge Indian inventory: IBMS data is not released. The open Indian bridge data found is the **Ponneri Bridge, Tamil Nadu** accelerometer recording under a local train (Mendeley Data [hh52mhtndg v2](https://data.mendeley.com/datasets/hh52mhtndg/2), CC BY 4.0, B. Raphael). Mendeley's download page sits behind a browser check, so it could not be fetched automatically. To add it:

1. Open the link above in a browser and download `8 am local train.XLSX`.
2. Run the build script with `--ponneri "<path>/8 am local train.XLSX"`.

Done: it is bundled as the 11th dataset of kind `acceleration` (PSD modes, Takens/H0 topology, BOCD on RMS).

## Bring your own CSV

The kind is detected from the header:

- **inventory**: NBI column names (`STRUCTURE_NUMBER_008`, `YEAR_BUILT_027`, `MAX_SPAN_LEN_MT_048`, `DECK_WIDTH_MT_052`, `ADT_029`, and `LOWEST_RATING` or the `*_COND_05x/06x` ratings). Add `DATA_YEAR` with several years per bridge for a transition-based Markov chain. A single year falls back to fitting the chain to the condition-by-age profile.
- **monitoring**: a `timestamp` column plus one or more `freq_*_Hz` columns; optional `temperature_C` and an `event_window` label. The first label's rows are used as the healthy reference window.
- **acceleration**: a `time_s` column (seconds) plus one numeric column per channel.
