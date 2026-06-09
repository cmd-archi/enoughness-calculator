"""
examples/basic_usage.py
────────────────────────────────────────────────────────────────────────────
The simplest possible usage of the chip-externality-tool SDK.

What this example does:
    1. Creates a ComputeJob for a single GPU (an NVIDIA H100)
    2. Creates an ExternalityCalculator for a UK data centre
    3. Computes the energy, emissions, and cost of an 8-hour training run
    4. Prints the result

Run it:
    python examples/basic_usage.py
"""

from externality_tool import ComputeJob, ExternalityCalculator


def main():
    # -------------------------------------------------------------------
    # Step 1: Describe the chip and the workload
    #
    # chip_name     — just a label, for your own reference
    # tdp_w         — Thermal Design Power from the spec sheet (watts)
    # runtime_hours — how long the job runs
    # utilisation   — fraction of full load (AI training ≈ 0.85–1.0)
    # memory_gb     — GPU HBM capacity (adds to energy via memory term)
    # data_centre   — describes the facility overhead (PUE)
    # -------------------------------------------------------------------
    job = ComputeJob(
        chip_name="NVIDIA H100 SXM5",
        tdp_w=700,              # Spec sheet: 700 W TDP
        runtime_hours=8,        # An 8-hour training run
        utilisation=0.85,       # 85% of peak GPU utilisation
        memory_gb=80,           # HBM3 memory (H100 SXM5 has 80 GB)
        data_centre="hyperscale",  # Google/Microsoft/Meta class data centre
    )

    # -------------------------------------------------------------------
    # Step 2: Create a calculator for your grid location
    #
    # region="uk" means the tool will try the National Grid ESO live API
    # first (free, no key needed). If that fails, it falls back to the
    # static UK preset (238 gCO2e/kWh).
    #
    # electricity_price="uk" uses the UK commercial rate (~$0.12/kWh).
    # -------------------------------------------------------------------
    calc = ExternalityCalculator(
        region="uk",
        electricity_price="uk",
    )

    # -------------------------------------------------------------------
    # Step 3: Run the analysis
    # -------------------------------------------------------------------
    result = calc.analyse(job)

    # -------------------------------------------------------------------
    # Step 4: Print the result
    # -------------------------------------------------------------------
    print("\n=== Externality Analysis ===\n")
    print(result.summary())

    # You can also access individual values programmatically:
    print(f"\nEnergy consumed:  {result.energy_kwh:.3f} kWh")
    print(f"CO2 emissions:    {result.emissions_kg_co2e * 1000:.1f} gCO2e")
    print(f"Electricity cost: ${result.electricity_cost_usd:.4f}")
    print(f"Social cost:      ${result.social_cost_usd:.4f}  (EPA high SCC)")
    print(f"Total cost:       ${result.total_cost_usd:.4f}")

    # Or save to JSON for later:
    result.save("h100_training_result.json")
    print("\nResult saved to h100_training_result.json")

    # -------------------------------------------------------------------
    # Lineage: every calculation is automatically logged
    # -------------------------------------------------------------------
    print(f"\nLineage: {calc.lineage_tracker.summary()}")


if __name__ == "__main__":
    main()
