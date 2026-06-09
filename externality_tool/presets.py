"""
externality_tool/presets.py

All reference constants in one place.

These are static fallback values used when live API data is unavailable.
Every value has a clear source so you can cite it or update it as data changes.

Sources:
    IEA World Energy Outlook 2023
    US EPA eGRID 2023
    UK National Grid ESO / BEIS 2024
    IRENA Renewable Power Generation Costs 2023
    Uptime Institute Global Data Centre Survey 2023
    US EPA Social Cost of Carbon 2023
    Green Algorithms paper (Lannelongue et al. 2021, Adv. Sci. 2100707)
"""

# Carbon intensity (gCO₂e/kWh)
# How many grams of CO₂-equivalent are emitted per kWh of electricity consumed.
CARBON_PRESETS: dict[str, float] = {
    "global":    445,   # IEA world average (2024)
    "us":        360,   # US average (EPA eGRID 2023)
    "us_best":   150,   # Pacific Northwest (hydro-heavy)
    "us_worst":  650,   # Midwest coal states
    "eu":        174,   # EU average (IEA 2024)
    "uk":        238,   # UK National Grid ESO 2024 average
    "france":     80,   # Nuclear-dominated grid
    "germany":   430,   # High coal/gas mix
    "china":     563,   # IEA 2024
    "india":     729,   # IEA 2024
    "oecd":      360,   # OECD average
}

# Electricity price (USD/kWh, industrial/commercial rates)
# The rate that data centres and commercial operators typically pay.
# Retail (consumer) rates are 2–3× higher. This is a conservative figure.
ELECTRICITY_PRESETS: dict[str, float] = {
    "global":        0.073,   # World Bank / IRENA global average
    "us":            0.068,   # EIA industrial rate 2024
    "us_retail":     0.165,   # EIA retail rate 2024
    "eu":            0.150,   # Eurostat industrial 2024
    "uk":            0.120,   # OFGEM business rate 2024
    "france":        0.080,   # EDF industrial rate
    "germany":       0.180,   # Bundesnetzagentur industrial
    "china":         0.065,   # NDRC average
    "india":         0.055,   # CEA average
}

# Power Usage Effectiveness (PUE)
# PUE = total facility power / IT equipment power.
# PUE of 1.0 is perfect (all power goes to compute, none wasted on cooling).
# Most data centres are 1.2–1.8. Laptops are 1.0 (no separate cooling overhead).

PUE_PRESETS: dict[str, float] = {
    "laptop":        1.00,   # No overhead — direct compute
    "hyperscale":    1.10,   # Google/Microsoft flagship DCs (Huawei Article)
    "cloud":         1.30,   # Typical AWS/Azure/GCP facility
    "colocation":    1.40,   # Commercial colo average
    "global_avg":    1.54,   # Uptime Institute global average 2025
    "enterprise":    1.80,   # On-premise enterprise server room
    "unknown":       1.67,   # Green Algorithms conservative default
}

# Social Cost of Carbon (USD per tonne CO₂e)
# The economic cost imposed on society by emitting one tonne of CO₂-equivalent.
# The US EPA revised this sharply upward in 2023.

SCC_PRESETS: dict[str, float] = {
    "epa_conservative":  51,    # US EPA pre-2023 (Biden administration)
    "epa_standard":     190,    # US EPA 2023 (Biden/IWG central estimate)
    "epa_high":         290,    # US EPA 2023 high-end estimate
    "uk_hmtreasury":    248,    # HM Treasury Green Book 2023
    "eu":               147,    # EU ETS carbon price average 2024
}

# Memory power density (W per GB)
# Used in the Green Algorithms energy model when memory is specified.
# Only matters if you supply memory_gb in your ComputeJob.

MEMORY_POWER_W_PER_GB: dict[str, float] = {
    "ddr4":   0.3875,   # Green Algorithms paper default
    "ddr5":   0.30,     # ~23% more efficient than DDR4
    "hbm2":   0.60,     # GPU high-bandwidth memory
    "hbm3":   0.50,     # Latest generation HBM
    "lpddr5": 0.20,     # Mobile/edge devices
}

# Default choices (used when nothing is specified)
DEFAULT_MEMORY_TYPE = "ddr4"
DEFAULT_SCC_KEY = "epa_high"    # Conservative: price the carbon properly
DEFAULT_PUE_KEY = "cloud"
DEFAULT_CARBON_KEY = "uk"       # UK fallback before live API call


# Real-world chip specifications database
# Based on manufacturer spec sheets and TechPowerUp GPU Database
CHIP_DATABASE: dict[str, dict[str, float]] = {
    # NVIDIA GPUs - Data Center
    "H100 SXM5": {"tdp_w": 700, "memory_gb": 80, "memory_type": "hbm3"},
    "H100 PCIe": {"tdp_w": 350, "memory_gb": 80, "memory_type": "hbm3"},
    "A100 SXM4": {"tdp_w": 400, "memory_gb": 80, "memory_type": "hbm2"},
    "A100 PCIe": {"tdp_w": 250, "memory_gb": 80, "memory_type": "hbm2"},
    "L40S": {"tdp_w": 350, "memory_gb": 48, "memory_type": "gddr6"},
    "L40": {"tdp_w": 300, "memory_gb": 48, "memory_type": "gddr6"},
    "L4": {"tdp_w": 72, "memory_gb": 24, "memory_type": "gddr6"},
    
    # NVIDIA GPUs - Consumer/Workstation
    "RTX 4090": {"tdp_w": 450, "memory_gb": 24, "memory_type": "gddr6x"},
    "RTX 4080": {"tdp_w": 320, "memory_gb": 16, "memory_type": "gddr6x"},
    "RTX 4070 Ti": {"tdp_w": 285, "memory_gb": 12, "memory_type": "gddr6x"},
    "RTX 3090": {"tdp_w": 350, "memory_gb": 24, "memory_type": "gddr6x"},
    "RTX 3080": {"tdp_w": 320, "memory_gb": 10, "memory_type": "gddr6x"},
    
    # AMD GPUs
    "MI300X": {"tdp_w": 750, "memory_gb": 192, "memory_type": "hbm3"},
    "MI250X": {"tdp_w": 560, "memory_gb": 128, "memory_type": "hbm2"},
    "MI210": {"tdp_w": 300, "memory_gb": 64, "memory_type": "hbm2"},
    
    # Intel GPUs
    "Gaudi 2": {"tdp_w": 600, "memory_gb": 96, "memory_type": "hbm2"},
    "Gaudi 3": {"tdp_w": 900, "memory_gb": 128, "memory_type": "hbm2"},
    
    # Google TPUs (approximate)
    "TPU v4": {"tdp_w": 170, "memory_gb": 32, "memory_type": "hbm2"},
    "TPU v5e": {"tdp_w": 200, "memory_gb": 16, "memory_type": "hbm2"},
    
    # CPUs - Intel
    "Xeon Platinum 8480+": {"tdp_w": 350, "memory_gb": 0, "memory_type": "ddr5"},
    "Xeon Platinum 8380": {"tdp_w": 270, "memory_gb": 0, "memory_type": "ddr4"},
    "Xeon W9-3595X": {"tdp_w": 350, "memory_gb": 0, "memory_type": "ddr5"},
    
    # CPUs - AMD
    "EPYC 9754": {"tdp_w": 360, "memory_gb": 0, "memory_type": "ddr5"},
    "EPYC 9654": {"tdp_w": 360, "memory_gb": 0, "memory_type": "ddr5"},
    "EPYC 9354P": {"tdp_w": 280, "memory_gb": 0, "memory_type": "ddr5"},
}


def get_chip_spec(chip_name: str) -> dict[str, float] | None:
    """
    Look up chip specifications from the built-in database.
    
    Args:
        chip_name: Chip model name (case-insensitive, partial match supported)
    
    Returns:
        Dict with tdp_w and memory_gb (ready for ComputeJob), or None if not found
    
    Example:
        spec = get_chip_spec("H100")
        if spec:
            job = ComputeJob(chip_name="H100", runtime_hours=24, **spec)
    """
    name_lower = chip_name.lower().strip()
    
    # Exact match first
    for key, spec in CHIP_DATABASE.items():
        if key.lower() == name_lower:
            return {"tdp_w": spec["tdp_w"], "memory_gb": spec["memory_gb"]}
    
    # Partial match
    for key, spec in CHIP_DATABASE.items():
        if name_lower in key.lower() or key.lower() in name_lower:
            return {"tdp_w": spec["tdp_w"], "memory_gb": spec["memory_gb"]}
    
    return None


def list_available_chips() -> list[str]:
    """Return a sorted list of all chips in the database."""
    return sorted(CHIP_DATABASE.keys())
