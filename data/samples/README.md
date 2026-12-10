# PA NBI Held-Out Test Sample Files

- **Source file:** `storage/datasets/nbi/PA_2025.txt` (FHWA NBI 2025 Pennsylvania delimited ASCII)
- **Seed:** `42` (`pandas.DataFrame.sample(n=50, random_state=42)` after sorting by `bridge_id`)
- **Split rule:** Stage 3 `StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)` grouped by `bridge_id` on the 2011–2025 PA NBI panel; sampled strictly from `YEAR == 2025` rows of the held-out test fold (`0` overlap with training `bridge_id`s) with valid `STRUCTURE_NUMBER_008` and zero missing required features.
- **`sample_pa_bridges.csv`:** 50 rows, 6,146 bytes (6.00 KB) — includes raw NBI columns + rating/condition columns (`DECK_COND_058`, `SUPERSTRUCTURE_COND_059`, `SUBSTRUCTURE_COND_060`, `CULVERT_COND_062`, `BRIDGE_CONDITION`) for post-prediction validation.
- **`sample_pa_bridges_no_labels.csv`:** 50 rows, 5,552 bytes (5.42 KB) — identical 50 rows without rating/label columns (demonstrates skipped validation).

## Verification Summary
- Sample `bridge_id` intersection with Stage 3 test set: `50/50`
- Sample `bridge_id` intersection with Stage 3 train set: `0`
- All `bridge_id`s present in `PA_2025.txt`: `True`

## Sampled `bridge_id` List (50 bridges)

1. `42_000000000030845`
2. `42_000000000009895`
3. `42_000000000053946`
4. `42_000000000011430`
5. `42_000000000003995`
6. `42_000000000035679`
7. `42_000000000047977`
8. `42_000000000028495`
9. `42_000000000002135`
10. `42_000000000029431`
11. `42_000000000006265`
12. `42_000000000057582`
13. `42_000000000035912`
14. `42_000000000069448`
15. `42_000000000026112`
16. `42_000000000018778`
17. `42_000000000019716`
18. `42_000000000008809`
19. `42_000000000068362`
20. `42_000000000046896`
21. `42_000000000018326`
22. `42_000000000003978`
23. `42_000000000031864`
24. `42_000000000033148`
25. `42_000000000031802`
26. `42_000000000037844`
27. `42_000000000005033`
28. `42_000000000043507`
29. `42_000000000004602`
30. `42_000000000002409`
31. `42_000000000049137`
32. `42_000000000032337`
33. `42_000000000019278`
34. `42_000000000000649`
35. `42_000000000004820`
36. `42_000000000021781`
37. `42_000000000035784`
38. `42_000000000009048`
39. `42_000000000015898`
40. `42_000000000026764`
41. `42_000000000009170`
42. `42_000000000026441`
43. `42_000000000026179`
44. `42_000000000005356`
45. `42_000000000020716`
46. `42_000000000017221`
47. `42_000000000025237`
48. `42_000000000013644`
49. `42_000000000034564`
50. `42_000000000031310`
