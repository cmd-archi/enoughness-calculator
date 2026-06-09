"""
chip-externality-tool

An open-source SDK for measuring the environmental and economic externalities
of compute hardware choices, with AI sustainability as the central theme.

The core idea:
    Every procurement decision makes a bet. The bet is that the fastest chip
    is also the right chip. This SDK is a tool for measuring how wrong that
    bet is — in kWh, kg CO2e, and USD.

Public API:
    from externality_tool import ComputeJob, ExternalityCalculator

    job = ComputeJob(
        chip_name="NVIDIA H100 SXM5",
        tdp_w=700,
        runtime_hours=8,
        utilisation=0.85,
        memory_gb=80,
        data_centre="hyperscale",
    )

    calc = ExternalityCalculator(region="uk")
    result = calc.analyse(job)
    print(result.summary())

Live carbon intensity APIs (optional):
    National Grid ESO  — UK live carbon intensity, free, no key needed
    Electricity Maps   — Global live carbon intensity (ELECTRICITY_MAPS_API_KEY)
"""

__version__ = "2.2.0"
__author__ = "Asad Khan"
__license__ = "Apache-2.0"

# Core SDK
from .externalities import (
    ComputeJob,
    ExternalityCalculator,
    ExternalityResult,
    ComparisonResult,
)

# Energy model
from .energy import (
    compute_energy_kwh,
    compute_emissions_kg_co2e,
    compute_electricity_cost_usd,
    compute_social_cost_usd,
    enoughness_score,
)

# Carbon intensity
from .carbon import (
    CarbonReading,
    resolve_carbon_intensity,
    get_uk_intensity,
    get_uk_generation_mix,
    get_uk_regional_intensity,
    get_electricity_maps_intensity,
    get_electricity_maps_by_location,
)

# Presets and database
from .presets import (
    CARBON_PRESETS,
    ELECTRICITY_PRESETS,
    PUE_PRESETS,
    SCC_PRESETS,
    MEMORY_POWER_W_PER_GB,
    CHIP_DATABASE,
    get_chip_spec,
    list_available_chips,
)

# Schema validation
from .schemas import validate_chip_specs, CHIP_SPEC_SCHEMA

# Lineage tracking
from .lineage import LineageTracker

__all__ = [
    # Core SDK
    "ComputeJob",
    "ExternalityCalculator",
    "ExternalityResult",
    "ComparisonResult",
    # Energy functions
    "compute_energy_kwh",
    "compute_emissions_kg_co2e",
    "compute_electricity_cost_usd",
    "compute_social_cost_usd",
    "enoughness_score",
    # Carbon intensity
    "CarbonReading",
    "resolve_carbon_intensity",
    "get_uk_intensity",
    "get_uk_generation_mix",
    "get_uk_regional_intensity",
    "get_electricity_maps_intensity",
    "get_electricity_maps_by_location",
    # Presets and database
    "CARBON_PRESETS",
    "ELECTRICITY_PRESETS",
    "PUE_PRESETS",
    "SCC_PRESETS",
    "MEMORY_POWER_W_PER_GB",
    "CHIP_DATABASE",
    "get_chip_spec",
    "list_available_chips",
    # Schema validation
    "validate_chip_specs",
    "CHIP_SPEC_SCHEMA",
    # Lineage tracking
    "LineageTracker",
]
