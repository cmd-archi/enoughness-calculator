"""
examples/compare_chips.py
────────────────────────────────────────────────────────────────────────────
Compare two chip choices for the same AI inference workload.

This is the "avoidable externality" calculation from the blog.

The question: if your inference workload only needs a chip that scores X
on a benchmark, and you buy one that scores 2X because it sounds better,
what does that cost you in emissions and dollars?

What this example does:
    1. Defines an AI inference workload (24/7 serving, 1 year)
    2. Compares a "fastest available" chip vs a "minimum sufficient" chip
    3. Computes the avoidable CO2e and cost from over-provisioning
    4. Also demonstrates the enoughness score

Run it:
    python examples/compare_chips.py
"""

from externality_tool import ComputeJob, ExternalityCalculator

def main():
    # -------------------------------------------------------------------
    # The workload: a production LLM inference server, running 24/7.
    # Runtime: one full year (8,760 hours)
    # Utilisation: 60% (inference typically runs below peak load)
    # -------------------------------------------------------------------
    RUNTIME_HOURS = 8_760   # 1 year
    UTILISATION = 0.60

    # -------------------------------------------------------------------
    # Chip A: "The fastest available" — high raw throughput, high power
    # This is the chip the procurement team buys because the benchmark number looks impressive.
    # -------------------------------------------------------------------
    fastest_chip = ComputeJob(
        chip_name="NVIDIA H100 SXM5 (fastest)",
        tdp_w=700,
        runtime_hours=RUNTIME_HOURS,
        utilisation=UTILISATION,
        memory_gb=80,
        data_centre="cloud",
        # Performance data for enoughness analysis
        performance_score=1200,    # a hypothetical benchmark score
        performance_target=600,    # the workload only actually needs 600
    )

    # -------------------------------------------------------------------
    # Chip B: "Minimum sufficient" — meets the workload requirement with
    # less power draw. Same runtime, same utilisation.
    # -------------------------------------------------------------------
    sufficient_chip = ComputeJob(
        chip_name="NVIDIA L40S (sufficient)",
        tdp_w=350,
        runtime_hours=RUNTIME_HOURS,
        utilisation=UTILISATION,
        memory_gb=48,
        data_centre="cloud",
        performance_score=650,   # just above the 600 target
        performance_target=600,
    )

    calc = ExternalityCalculator(
        region="us",
        electricity_price="us",
    )

    comparison = calc.compare(fastest_chip, sufficient_chip)

    print("\n=== Chip Comparison: Avoidable Externality ===\n")
    print(comparison.summary())

    # Annualise the avoidable figures (already annual since runtime = 1 year)
    print(f"\n--- Per-server, per-year ---")
    print(f"Avoidable energy:    {comparison.avoidable_energy_kwh:.1f} kWh")
    print(f"Avoidable emissions: {comparison.avoidable_emissions_kg:.1f} kg CO2e")
    print(f"Avoidable cost:      ${comparison.avoidable_cost_usd:.2f}")

    # Scale to a fleet
    for fleet_size in [10, 100, 1_000]:
        fleet_cost = comparison.avoidable_cost_usd * fleet_size
        fleet_emissions = comparison.avoidable_emissions_kg * fleet_size
        print(
            f"\nFleet of {fleet_size:>5} servers: "
            f"${fleet_cost:>10,.0f}/yr avoidable cost | "
            f"{fleet_emissions:>8,.0f} kg CO2e/yr avoidable"
        )

    # -------------------------------------------------------------------
    # Enoughness scoring to quantify over-provisioning
    # -------------------------------------------------------------------
    print("\n--- Enoughness Scores ---")
    result_a = comparison.result_a
    result_b = comparison.result_b

    if result_a.enoughness is not None:
        print(f"  {fastest_chip.chip_name}: {result_a.enoughness:.4f}")
        print(
            "  (A score well above 1.0 means the chip is over-powered "
            "for this workload)"
        )
    if result_b.enoughness is not None:
        print(f"  {sufficient_chip.chip_name}: {result_b.enoughness:.4f}")

    print(f"\nLineage: {calc.lineage.summary()}")

if __name__ == "__main__":
    main()
