"""
Green Algorithms energy model — pure functions, no I/O, no global state.

Core equation (Lannelongue et al., 2021):
    E = (TDP × u × PUE + mem_GB × P_mem × PUE) × t / 1000  [kWh]

Reference: https://doi.org/10.1002/advs.202100707
"""
from __future__ import annotations
from .presets import (
    MEMORY_POWER_W_PER_GB,
    PUE_PRESETS,
    SCC_PRESETS,
    DEFAULT_MEMORY_TYPE,
    DEFAULT_PUE_KEY,
    DEFAULT_SCC_KEY,
)

def resolve_preset(value: str | float, table: dict[str, float], label: str) -> float:
    """Return table[value] if value is a string, else float(value)."""
    if isinstance(value, str):
        key = value.strip().lower()
        if key in table:
            return table[key]
        raise ValueError(
            f"Unknown preset '{value}' for {label}. "
            f"Valid options: {sorted(table.keys())}"
        )
    return float(value)

def compute_energy_kwh(
    tdp_w: float,
    runtime_hours: float,
    utilisation: float = 1.0,
    pue: str | float = DEFAULT_PUE_KEY,
    memory_gb: float = 0.0,
    memory_type: str = DEFAULT_MEMORY_TYPE,
) -> float:
    """
    Compute energy consumed (kWh).

    Args:
        tdp_w:          Chip Thermal Design Power in watts.
        runtime_hours:  Job duration in hours.
        utilisation:    Fraction of full load (0-1). Training ~0.85, inference ~0.4.
        pue:            Data centre PUE preset or float.
                        Presets: "laptop"(1.0) "hyperscale"(1.12) "cloud"(1.30)
                        "colocation"(1.50) "enterprise"(1.80)
        memory_gb:      Attached DRAM in GB (0 = skip memory term).
        memory_type:    "ddr4", "ddr5", "hbm2", "hbm3", "lpddr5".
    """
    if tdp_w <= 0:
        raise ValueError(f"tdp_w must be positive, got {tdp_w}")
    if runtime_hours < 0:
        raise ValueError(f"runtime_hours must be >= 0, got {runtime_hours}")
    if not 0.0 <= utilisation <= 1.0:
        raise ValueError(f"utilisation must be 0-1, got {utilisation}")

    pue_val = resolve_preset(pue, PUE_PRESETS, "pue")
    mem_w_per_gb = MEMORY_POWER_W_PER_GB.get(
        memory_type.lower(), MEMORY_POWER_W_PER_GB[DEFAULT_MEMORY_TYPE]
    )
    chip_w = tdp_w * utilisation * pue_val          # TDP × u × PUE
    mem_w  = memory_gb * mem_w_per_gb * pue_val       # mem_GB × P_mem × PUE
    return max(0.0, (chip_w + mem_w) * runtime_hours / 1000.0)  # (chip_w + mem_w) × t / 1000

def compute_emissions_kg_co2e(
    energy_kwh: float,
    carbon_intensity_g_per_kwh: float,
) -> float:
    """
    Convert energy (kWh) to CO2e emissions (kg).

    carbon_intensity_g_per_kwh: UK ~238, France ~80, India ~580, Global ~435.
    """
    if carbon_intensity_g_per_kwh < 0:
        raise ValueError("Carbon intensity cannot be negative")
    return energy_kwh * carbon_intensity_g_per_kwh / 1000.0  # E × CI_g/kWh → kg CO2e

def compute_electricity_cost_usd(energy_kwh: float, price_usd_per_kwh: float) -> float:
    """Compute electricity cost in USD."""
    return energy_kwh * price_usd_per_kwh  # E × price

def compute_social_cost_usd(
    emissions_kg_co2e: float,
    scc: str | float = DEFAULT_SCC_KEY,
) -> float:
    """
    Apply the social cost of carbon.

    scc presets: "epa_high"($290) "epa_standard"($190) "rff"($185) "conservative"($51)
    Or pass a float directly in USD/tonne CO2e.
    """
    scc_per_tonne = resolve_preset(scc, SCC_PRESETS, "social cost of carbon")
    return emissions_kg_co2e * scc_per_tonne / 1000.0  # kg CO2e → tonnes × SCC

def enoughness_score(
    actual_score: float,
    target_score: float,
    tdp_w: float,
    overshoot_penalty: float = 1.0,
) -> float:
    """
    Score a chip on how appropriate it is for a workload.

    Formula: E = min(s/t, 1) / [(w/s) * (1 + L * max((s-t)/t, 0))]
        s = actual_score, t = target_score, w = tdp_w, L = overshoot_penalty

    Higher = more appropriate (barely meets target at low power).
    Lower  = over-provisioned (massively exceeds target at high power).

    Requires performance_score and performance_target on the ComputeJob.
    """
    if target_score <= 0:
        raise ValueError("target_score must be positive")
    if tdp_w <= 0:
        raise ValueError("tdp_w must be positive")
    if actual_score <= 0:
        raise ValueError("actual_score must be positive")

    s, t, w, lam = float(actual_score), float(target_score), float(tdp_w), float(overshoot_penalty)
    service_level = min(s / t, 1.0)  # min(s/t, 1)
    energy_intensity = w / s  # w/s
    overshoot = max((s - t) / t, 0.0) # max((s-t)/t, 0)
    denominator = energy_intensity * (1.0 + lam * overshoot)  # (w/s) × (1 + L × overshoot)
    return service_level / denominator if denominator > 0 else 0.0  # E = service_level / denominator
