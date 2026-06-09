"""
examples/ai_training.py
────────────────────────────────────────────────────────────────────────────
Measure the full carbon and cost footprint of an AI model training run,
and compare grid locations to understand the "geography of waste".

Key insight from the blog:
    The same chip, the same workload, the same "procurement mistake" —
    completely different carbon story depending on where the plug is in the wall.

What this example does:
    1. Models a large language model (LLM) training run on a GPU cluster
    2. Computes emissions and cost for three different grid locations
    3. Shows a 7× spread in avoidable CO2e between France and India
    4. Demonstrates CodeCarbon tracking of the tool's own footprint
    5. Uses pandera schema validation for a user-provided chip table

Run it:
    python examples/ai_training.py
"""

import pandas as pd
from pathlib import Path

from externality_tool import (
    ComputeJob,
    ExternalityCalculator,
    validate_chip_specs,
    CARBON_PRESETS,
)

# A realistic LLM pre-training job:
#   - 8× NVIDIA H100 SXM5 GPUs (8 × 700 W = 5,600 W cluster TDP)
#   - 14 days of continuous training
#   - 90% GPU utilisation (typical for large training runs)
#   - Hyperscale data centre

GPU_COUNT = 8
GPU_TDP_W = 700
CLUSTER_TDP_W = GPU_COUNT * GPU_TDP_W   # 5,600 W
TRAINING_DAYS = 14
RUNTIME_HOURS = TRAINING_DAYS * 24 
GPU_UTILISATION = 0.90
MEMORY_PER_GPU_GB = 80
TOTAL_MEMORY_GB = GPU_COUNT * MEMORY_PER_GPU_GB   # 640 GB HBM3

def make_training_job(label: str) -> ComputeJob:
    """Create a ComputeJob representing the full 8-GPU training cluster."""
    return ComputeJob(
        chip_name=f"8× H100 SXM5 cluster ({label})",
        tdp_w=CLUSTER_TDP_W,
        runtime_hours=RUNTIME_HOURS,
        utilisation=GPU_UTILISATION,
        memory_gb=TOTAL_MEMORY_GB,
        data_centre="hyperscale",
    )

def run_regional_comparison() -> None:
    """Compare the same training run across three grid locations."""
    print("\n=== LLM Training Run: Regional Comparison ===")
    print(f"Cluster: {GPU_COUNT}× H100 SXM5  |  TDP: {CLUSTER_TDP_W} W  |  "
          f"Runtime: {TRAINING_DAYS} days  |  Utilisation: {GPU_UTILISATION*100:.0f}%")
    print()

    # These three regions represent the spread from the blog
    regions = [
        ("france",   "France (nuclear-heavy grid)"),
        ("us",       "US average grid"),
        ("india",    "India (coal-heavy grid)"),
    ]

    results_table = []

    for region_key, region_label in regions:
        calc = ExternalityCalculator(
            region=region_key,
            electricity_price=region_key if region_key in ("us", "france") else "global",
            track_lineage=True,
        )
        job = make_training_job(region_label)
        result = calc.analyse(job)

        results_table.append({
            "region": region_label,
            "carbon_g_kwh": result.carbon_intensity_g_kwh,
            "energy_kwh": result.energy_kwh,
            "emissions_kg": result.emissions_kg_co2e,
            "elec_cost": result.electricity_cost_usd,
            "total_cost": result.total_cost_usd,
            "live": result.carbon_is_live,
        })

        print(f"  {region_label}")
        print(f"    Grid intensity: {result.carbon_intensity_g_kwh:.0f} gCO2e/kWh  "
              f"[{'live' if result.carbon_is_live else 'static'}]")
        print(f"    Energy:         {result.energy_kwh:.1f} kWh")
        print(f"    Emissions:      {result.emissions_kg_co2e:.1f} kg CO2e")
        print(f"    Total cost:     ${result.total_cost_usd:.2f}")
        print()

    # Highlight the spread
    min_em = min(r["emissions_kg"] for r in results_table)
    max_em = max(r["emissions_kg"] for r in results_table)
    if min_em > 0:
        print(f"  Carbon spread:  {max_em / min_em:.1f}× between cleanest and dirtiest grid")
        print(f"  Same chip. Same training run. Same model. {max_em / min_em:.1f}× more CO2e.")


def run_with_schema_validation() -> None:
    """
    Demonstrate pandera schema validation for user-provided chip data.

    Useful if you have a CSV of your fleet's chip specs and want to
    validate it before running batch analysis.
    """
    print("\n=== Schema Validation Demo ===\n")

    # A user-provided chip inventory (e.g. loaded from a CSV)
    chip_data = pd.DataFrame({
        "model":             ["NVIDIA H100 SXM5", "NVIDIA A100 SXM4", "AMD MI300X"],
        "tdp_w":             [700, 400, 750],
        "performance_score": [1200, 800, 1100],
        "core_count":        [None, None, None],   # not always known for GPUs
        "memory_gb":         [80, 80, 192],
    })

    try:
        validated = validate_chip_specs(chip_data)
        print("Chip specs validated successfully:")
        print(validated[["model", "tdp_w", "memory_gb"]].to_string(index=False))
    except Exception as e:
        print(f"Validation failed: {e}")

    # Now run analysis on each validated chip
    print("\nRunning analysis on validated chips...\n")
    calc = ExternalityCalculator(region="uk", track_lineage=False)

    for _, row in validated.iterrows():
        job = ComputeJob(
            chip_name=row["model"],
            tdp_w=row["tdp_w"],
            runtime_hours=336,      # 14 days
            utilisation=0.90,
            memory_gb=row["memory_gb"] if pd.notna(row["memory_gb"]) else 0,
            data_centre="hyperscale",
        )
        result = calc.analyse(job)
        print(
            f"  {row['model']:<25}  "
            f"{result.energy_kwh:>7.1f} kWh  |  "
            f"{result.emissions_kg_co2e:>6.1f} kg CO2e  |  "
            f"${result.total_cost_usd:>6.2f}"
        )


def main():
    run_regional_comparison()
    run_with_schema_validation()

    print("\nDone. Check .lineage/events.ndjson for calculation lineage.")

if __name__ == "__main__":
    main()