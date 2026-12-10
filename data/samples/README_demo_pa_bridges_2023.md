# PA NBI 2023 Demo CSV Files

- **Source file:** `storage/datasets/nbi/PA_2023.txt` (FHWA NBI 2023 Pennsylvania delimited ASCII; `0` bad lines skipped by `on_bad_lines="skip"`)
- **Loader:** `backend/app/fleet/nbi_loader.py` (`load_nbi_panel`, `on_bad_lines="skip"`)
- **Selection seed:** `7` (`pandas.DataFrame.sample(n=30, random_state=7)` after sorting eligible rows by `bridge_id`)
- **Split rule:** Stage 3 `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)` grouped by `bridge_id` on the 2011–2025 PA NBI panel; sampled strictly from `YEAR == 2023` held-out TEST bridges (`0` overlap with training bridges).
- **Exclusion:** Excluded all 50 `bridge_id`s present in `data/samples/sample_pa_bridges.csv` (`0` overlap), and required non-empty values across all 17 raw NBI columns required by `POST /api/predict/bridges`.
- **Selection count:** `30` rows (`3,398` eligible rows found).
- **`demo_pa_bridges_2023.csv`:** 30 rows, 3,846 bytes (3.76 KB) — verbatim `PA_2023.txt` values with rating/label columns (`DECK_COND_058`, `SUPERSTRUCTURE_COND_059`, `SUBSTRUCTURE_COND_060`, `CULVERT_COND_062`, `BRIDGE_CONDITION`).
- **`demo_pa_bridges_2023_no_labels.csv`:** 30 rows, 3,452 bytes (3.37 KB) — identical 30 rows minus rating/label columns.

## Upload Instruction
- Because these rows are a **2023** PA NBI snapshot, upload them with **`reference_year=2023`** (in the `/upload/bridges` UI Reference Year field or `-F "reference_year=2023"` via API).

## Verification Summary
- Intersection with Stage 3 test `bridge_id`s: `30/30`
- Intersection with Stage 3 training `bridge_id`s: `0`
- Intersection with `data/samples/sample_pa_bridges.csv`: `0`
- All `bridge_id`s present in `PA_2023.txt`: `True`

## Selected `bridge_id` List (30 bridges)

1. `42_000000000013538`
2. `42_000000000002435`
3. `42_000000000005452`
4. `42_000000000011329`
5. `42_000000000028699`
6. `42_000000000032438`
7. `42_000000000028613`
8. `42_000000000014719`
9. `42_000000000008744`
10. `42_000000000043016`
11. `42_000000000029236`
12. `42_000000000032679`
13. `42_000000000042148`
14. `42_000000000038713`
15. `42_000000000017938`
16. `42_000000000044499`
17. `42_000000000008710`
18. `42_000000000014275`
19. `42_000000000004831`
20. `42_000000000020943`
21. `42_000000000038029`
22. `42_000000000040554`
23. `42_000000000014693`
24. `42_000000000014585`
25. `42_000000000022583`
26. `42_000000000001277`
27. `42_000000000031637`
28. `42_000000000042111`
29. `42_000000000007648`
30. `42_000000000006495`
