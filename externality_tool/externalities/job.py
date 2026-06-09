"""ComputeJob — describe your chip and workload."""
from __future__ import annotations
from dataclasses import dataclass
from typing import Optional

from ..presets import DEFAULT_PUE_KEY

@dataclass
class ComputeJob:
    """
    A compute job: the chip you are using and the workload details.

    You provide the chip specs; the tool calculates the environmental cost.

    Required:
        chip_name:     A label for the chip, e.g. "NVIDIA H100 SXM5".
                       Look it up: https://www.techpowerup.com/gpu-specs/
        tdp_w:         Thermal Design Power in watts. From the spec sheet.
                       H100 = 700 W, A100 = 400 W, RTX 4090 = 450 W.
        runtime_hours: How long the job runs (or will run) in hours.
                       1 day = 24 h, 1 week = 168 h, 1 year = 8760 h.

    Optional:
        utilisation:        Fraction of full TDP load (0–1). Default 1.0.
                            AI training ≈ 0.85–1.0. Inference ≈ 0.3–0.6.
        memory_gb:          Attached DRAM in GB. From the spec sheet.
        data_centre:        PUE preset name or float.
                            "laptop" (1.0) | "hyperscale" (1.12) |
                            "cloud" (1.30) | "colocation" (1.50) |
                            "enterprise" (1.80)
        performance_score:  Benchmark result for enoughness analysis.
        performance_target: Minimum score needed for enoughness analysis.
    """
    chip_name: str
    tdp_w: float
    runtime_hours: float
    utilisation: float = 1.0
    memory_gb: float = 0.0
    data_centre: str | float = DEFAULT_PUE_KEY
    performance_score: Optional[float] = None
    performance_target: Optional[float] = None

    def __post_init__(self) -> None:
        if not self.chip_name.strip():
            raise ValueError("chip_name must not be empty")
        if self.tdp_w <= 0:
            raise ValueError(f"tdp_w must be positive, got {self.tdp_w}")
        if self.runtime_hours < 0:
            raise ValueError(f"runtime_hours must be >= 0, got {self.runtime_hours}")
        if not 0.0 < self.utilisation <= 1.0:
            raise ValueError(f"utilisation must be in (0, 1], got {self.utilisation}")
        if self.memory_gb < 0:
            raise ValueError(f"memory_gb must be >= 0, got {self.memory_gb}")
        if self.performance_score is not None and self.performance_score <= 0:
            raise ValueError("performance_score must be positive")
        if self.performance_target is not None and self.performance_target <= 0:
            raise ValueError("performance_target must be positive")
