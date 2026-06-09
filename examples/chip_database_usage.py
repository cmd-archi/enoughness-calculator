"""
examples/chip_database_usage.py

Demonstrates the new built-in chip database feature.
Quickly look up specs for common chips without manual specification.
"""

from externality_tool import (
    ComputeJob,
    ExternalityCalculator,
    get_chip_spec,
    list_available_chips,
)

def main():
    print("\n=== Chip Database Demo ===\n")

    # List all available chips in the database
    print(f"Available chips in database: {len(list_available_chips())}")
    print("\nSample chips:")
    for chip in list_available_chips()[:10]:
        print(f"  • {chip}")
    print("  ... and more\n")

    # Look up a specific chip
    h100_spec = get_chip_spec("H100")
    if h100_spec:
        print(f"  Found H100 specs:")
        print(f"  TDP: {h100_spec['tdp_w']} W")
        print(f"  Memory: {h100_spec['memory_gb']} GB")
        print()

        # Create a job using the spec
        job = ComputeJob(
            chip_name="NVIDIA H100 SXM5",
            runtime_hours=24,  # 1 day training run
            utilisation=0.87,  # typical training load
            **h100_spec,  # Unpack the spec dict (tdp_w, memory_gb)
        )

        # Calculate externalities
        calc = ExternalityCalculator(region="us", electricity_price="us")
        result = calc.analyse(job)

        print("=== Analysis Results ===\n")
        print(result.summary())
        print()

    # Compare two chips from the database
    print("\n=== Chip Comparison ===\n")

    # High-end vs efficient GPU
    h100_spec = get_chip_spec("H100 SXM5")
    l40s_spec = get_chip_spec("L40S")

    # Create jobs for a year-long inference workload
    h100_job = ComputeJob(
        chip_name="NVIDIA H100 SXM5",
        runtime_hours=8760,  # 1 year
        utilisation=0.45,  # inference workload
        data_centre="cloud",
        **h100_spec,
    )

    l40s_job = ComputeJob(
        chip_name="NVIDIA L40S",
        runtime_hours=8760,
        utilisation=0.55,  # slightly higher util on efficient chip
        data_centre="cloud",
        **l40s_spec,
    )

    calc = ExternalityCalculator(region="us")
    comparison = calc.compare(h100_job, l40s_job)

    print(comparison.summary())
    print()

    # Calculate annual avoidable cost for a 100-GPU fleet
    fleet_size = 100
    annual_savings = abs(comparison.avoidable_cost_usd) * fleet_size
    annual_emissions_avoided = abs(comparison.avoidable_emissions_kg) * fleet_size

    print(f"\nFleet Economics (100 GPUs, 1 year):")
    print(f"   Annual savings: ${annual_savings:,.2f}")
    print(f"   Emissions avoided: {annual_emissions_avoided:,.1f} kg CO2e")
    print(f"   ({annual_emissions_avoided / 1000:.2f} tonnes CO2e)")

    # AMD comparison
    print("\n\n=== AMD vs NVIDIA ===\n")
    mi300x_spec = get_chip_spec("MI300X")
    if mi300x_spec:
        mi300x_job = ComputeJob(
            chip_name="AMD MI300X",
            runtime_hours=168,  # 1 week training
            utilisation=0.9,
            data_centre="hyperscale",
            **mi300x_spec,
        )

        h100_week = ComputeJob(
            chip_name="NVIDIA H100 SXM5",
            runtime_hours=168,
            utilisation=0.9,
            data_centre="hyperscale",
            **get_chip_spec("H100"),
        )

        amd_vs_nvidia = calc.compare(mi300x_job, h100_week)
        print(amd_vs_nvidia.summary())

if __name__ == "__main__":
    main()