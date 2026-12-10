"""Step 2: Verify PA 2010-2025 NBI files, compute SHA256SUMS.txt, and check SOURCE.md."""

from __future__ import annotations

import hashlib
from pathlib import Path
import pandas as pd

NBI_DIR = Path(r"c:\Users\gagandeep\Projects\AIML\EchoSense\storage\datasets\nbi")

EXPECTED_ROWS = {
    2010: 22362, 2011: 22320, 2012: 22669, 2013: 22660,
    2014: 22691, 2015: 22783, 2016: 22791, 2017: 22779,
    2018: 22737, 2019: 22911, 2020: 22965, 2021: 23166,
    2022: 23202, 2023: 23257, 2024: 23298, 2025: 23314,
}
EXPECTED_COLS = {
    **{y: 134 for y in range(2010, 2016)},
    2016: 135,
    2017: 137,
    2018: 137,
    **{y: 123 for y in range(2019, 2026)},
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    sums_lines = []
    mismatches = []

    for yr in range(2010, 2026):
        f = NBI_DIR / f"PA_{yr}.txt"
        if not f.exists():
            print(f"MISSING: {f}")
            mismatches.append((yr, "MISSING"))
            continue

        size = f.stat().st_size
        with open(f, "r", encoding="latin-1") as fh:
            raw_lines = sum(1 for _ in fh) - 1

        df = pd.read_csv(f, dtype=str, encoding="latin-1", low_memory=False, on_bad_lines="skip")
        pd_rows = len(df)
        cols = len(df.columns)
        malformed = raw_lines - pd_rows

        digest = sha256_file(f)
        sums_lines.append(f"{digest}  {f.name}")

        exp_r = EXPECTED_ROWS[yr]
        exp_c = EXPECTED_COLS[yr]
        row_ok = pd_rows == exp_r
        col_ok = cols == exp_c
        if not (row_ok and col_ok):
            mismatches.append((yr, f"pd_rows={pd_rows} vs {exp_r}, cols={cols} vs {exp_c}"))

        print(
            f"PA_{yr}.txt | size={size:,} | raw_lines={raw_lines:,} | pd_rows={pd_rows:,} "
            f"(exp {exp_r:,}, ok={row_ok}) | cols={cols} (exp {exp_c}, ok={col_ok}) | "
            f"malformed={malformed} | sha256={digest[:16]}..."
        )

    sums_path = NBI_DIR / "SHA256SUMS.txt"
    sums_path.write_text("\n".join(sums_lines) + "\n", encoding="utf-8")
    print(f"\nWrote {len(sums_lines)} checksums to {sums_path}")

    source_md = NBI_DIR / "SOURCE.md"
    print(f"SOURCE.md exists in storage/datasets/nbi/: {source_md.exists()}")
    if source_md.exists():
        print(source_md.read_text(encoding="utf-8"))

    if mismatches:
        print(f"MISMATCHES: {mismatches}")
        return 1
    print("All row counts and column counts match expected values.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
