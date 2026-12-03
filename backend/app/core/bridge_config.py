"""
Central Configuration & Reproducibility Utilities for TopoAE Bridge Health Monitoring.

Resolves all paths relative to the repository root (avoiding CWD-dependent path bugs)
and initializes deterministic seeds across Python, NumPy, and PyTorch.
"""

from __future__ import annotations

import os
import random
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np
import yaml


REPO_ROOT: Path = Path(__file__).resolve().parents[3]
DEFAULT_CONFIG_PATH: Path = REPO_ROOT / "config" / "bridge_config.yaml"


def resolve_repo_path(path_like: str | Path) -> Path:
    """Resolve a path relative to the repository root if it is not already absolute."""
    p = Path(path_like)
    return p if p.is_absolute() else (REPO_ROOT / p).resolve()


def load_bridge_config(config_path: Optional[str | Path] = None) -> Dict[str, Any]:
    """Load the central YAML configuration file."""
    path = resolve_repo_path(config_path) if config_path else DEFAULT_CONFIG_PATH
    if not path.exists():
        raise FileNotFoundError(f"Bridge configuration file not found: {path}")
    with open(path, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}
    return cfg


def set_global_seeds(seed: int = 42) -> int:
    """
    Set deterministic seeds for Python random, NumPy, and PyTorch (if installed).
    Returns the integer seed applied.
    """
    seed = int(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)
    random.seed(seed)
    np.random.seed(seed)

    try:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
        if hasattr(torch.backends, "cudnn"):
            torch.backends.cudnn.deterministic = True
            torch.backends.cudnn.benchmark = False
    except ImportError:
        pass

    return seed
