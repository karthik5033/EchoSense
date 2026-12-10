"""Step 3 & Step 5: Run run_full_evaluation.py in isolation (preserving committed results/),
compare all JSON keys (tol=1e-6), verify split bridge_id counts, and compare figure hashes/pixels.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, List, Tuple

import numpy as np
from PIL import Image

REPO_ROOT = Path(r"c:\Users\gagandeep\Projects\AIML\EchoSense")
RESULTS_DIR = REPO_ROOT / "results"
SCRATCH_DIR = Path(r"C:\Users\gagandeep\.gemini\antigravity\brain\82cd036f-3b59-43cf-a1e3-57b98162ec3d\scratch")
COMMITTED_COPY = SCRATCH_DIR / "results_committed"
RERUN_COPY = SCRATCH_DIR / "results_rerun"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def diff_json(a: Any, b: Any, path: str = "", tol: float = 1e-6) -> List[Tuple[str, Any, Any]]:
    diffs: List[Tuple[str, Any, Any]] = []
    if type(a) != type(b):
        # Allow int vs float comparison
        if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
            if abs(float(a) - float(b)) > tol:
                diffs.append((path, a, b))
        else:
            diffs.append((path, a, b))
        return diffs

    if isinstance(a, dict):
        keys = sorted(set(a.keys()) | set(b.keys()))
        for k in keys:
            sub = f"{path}.{k}" if path else str(k)
            if k not in a:
                diffs.append((sub, "<MISSING>", b[k]))
            elif k not in b:
                diffs.append((sub, a[k], "<MISSING>"))
            else:
                diffs.extend(diff_json(a[k], b[k], sub, tol=tol))
    elif isinstance(a, list):
        if len(a) != len(b):
            diffs.append((f"{path}[len]", len(a), len(b)))
        else:
            for i, (va, vb) in enumerate(zip(a, b)):
                diffs.extend(diff_json(va, vb, f"{path}[{i}]", tol=tol))
    elif isinstance(a, float):
        if abs(a - b) > tol:
            diffs.append((path, a, b))
    else:
        if a != b:
            diffs.append((path, a, b))
    return diffs


def main() -> int:
    if COMMITTED_COPY.exists():
        shutil.rmtree(COMMITTED_COPY)
    if RERUN_COPY.exists():
        shutil.rmtree(RERUN_COPY)

    shutil.copytree(RESULTS_DIR, COMMITTED_COPY)
    python_exe = str(REPO_ROOT / ".venv" / "Scripts" / "python.exe")

    try:
        proc = subprocess.run(
            [python_exe, "-m", "app.scripts.run_full_evaluation"],
            cwd=str(REPO_ROOT / "backend"),
            capture_output=True,
            text=True,
        )
        print("=== run_full_evaluation.py exit code:", proc.returncode)
        if proc.stdout:
            print(proc.stdout[-3000:])
        if proc.stderr:
            print("STDERR:", proc.stderr[-2000:])
        shutil.copytree(RESULTS_DIR, RERUN_COPY)
    finally:
        # Always restore committed results/ untouched
        shutil.rmtree(RESULTS_DIR)
        shutil.copytree(COMMITTED_COPY, RESULTS_DIR)

    print("\n=== JSON COMPARISON (tol=1e-6) ===")
    json_files = sorted({p.name for p in COMMITTED_COPY.glob("*.json")} | {p.name for p in RERUN_COPY.glob("*.json")})
    for jf in json_files:
        p_old = COMMITTED_COPY / jf
        p_new = RERUN_COPY / jf
        if not p_old.exists() or not p_new.exists():
            print(f"{jf}: existence mismatch old={p_old.exists()} new={p_new.exists()}")
            continue
        with open(p_old, "r", encoding="utf-8") as f:
            old_d = json.load(f)
        with open(p_new, "r", encoding="utf-8") as f:
            new_d = json.load(f)
        diffs = diff_json(old_d, new_d, tol=1e-6)
        print(f"\n[{jf}] total diffs={len(diffs)}")
        for k, ov, nv in diffs[:60]:
            print(f"  {k}: committed={ov!r} | rerun={nv!r}")
        if len(diffs) > 60:
            print(f"  ... ({len(diffs) - 60} more diffs)")

    print("\n=== FIGURE COMPARISON ===")
    fig_old_dir = COMMITTED_COPY / "figures"
    fig_new_dir = RERUN_COPY / "figures"
    figs = sorted({p.name for p in fig_old_dir.glob("*.png")} | {p.name for p in fig_new_dir.glob("*.png")})
    for fg in figs:
        po = fig_old_dir / fg
        pn = fig_new_dir / fg
        if not po.exists() or not pn.exists():
            print(f"  {fg}: missing old={po.exists()} new={pn.exists()}")
            continue
        ho = sha256_file(po)
        hn = sha256_file(pn)
        hash_eq = ho == hn
        px_diff = "N/A"
        try:
            ao = np.asarray(Image.open(po).convert("RGBA"), dtype=np.int16)
            an = np.asarray(Image.open(pn).convert("RGBA"), dtype=np.int16)
            if ao.shape != an.shape:
                px_diff = f"shape {ao.shape} vs {an.shape}"
            else:
                changed_px = int(np.any(ao != an, axis=-1).sum())
                total_px = ao.shape[0] * ao.shape[1]
                px_diff = f"{changed_px}/{total_px} pixels differ ({changed_px/total_px*100:.2f}%)"
        except Exception as e:
            px_diff = f"error: {e}"
        print(f"  {fg}: hash_match={hash_eq} | old={ho[:12]} new={hn[:12]} | {px_diff}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
