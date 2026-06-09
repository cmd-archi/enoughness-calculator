"""ExternalityCalculator — the main SDK entry point."""
from __future__ import annotations
from pathlib import Path
from typing import Optional

from loguru import logger

from ..presets import ELECTRICITY_PRESETS, SCC_PRESETS, DEFAULT_CARBON_KEY, DEFAULT_SCC_KEY
from ..carbon import CarbonReading, resolve_carbon_intensity
from ..energy import (
    compute_energy_kwh,
    compute_emissions_kg_co2e,
    compute_electricity_cost_usd,
    compute_social_cost_usd,
    enoughness_score,
    resolve_preset,
)
from ..lineage import LineageTracker
from .job import ComputeJob
from .result import ExternalityResult, ComparisonResult

class ExternalityCalculator:
    """
    Calculates environmental and economic externalities for compute hardware.

    Args:
        region:            Carbon intensity preset — "uk", "us", "france",
                           "germany", "india", "australia", "global", etc.
                           Used as fallback when no live API is available.
        lat, lon:          Data centre coordinates for Electricity Maps geolocation.
                           Requires ELECTRICITY_MAPS_API_KEY in .env.
        zone:              Electricity Maps zone code, e.g. "DE", "US-CAL-CISO".
                           Requires ELECTRICITY_MAPS_API_KEY in .env.
        electricity_price: Electricity rate in USD/kWh. Preset name or float.
                           Presets: "global", "us", "uk", "eu", "india", etc.
        scc:               Social cost of carbon. Preset name or USD/tonne.
                           Presets: "epa_high" ($290), "epa_standard" ($190),
                           "rff" ($185), "conservative" ($51).
        track_lineage:     Log every analysis to .lineage/events.ndjson.
        lineage_dir:       Override the lineage log directory.

    Examples:
        # Simplest — uses UK live carbon intensity
        calc = ExternalityCalculator(region="uk")

        # US data centre with specific electricity price
        calc = ExternalityCalculator(region="us", electricity_price=0.068)

        # Precise location (needs Electricity Maps API key in .env)
        calc = ExternalityCalculator(lat=37.77, lon=-122.41)

        # Specific Electricity Maps zone
        calc = ExternalityCalculator(zone="US-CAL-CISO")
    """

    def __init__(
        self,
        region: str = DEFAULT_CARBON_KEY,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
        zone: Optional[str] = None,
        electricity_price: str | float = "global",
        scc: str | float = DEFAULT_SCC_KEY,
        track_lineage: bool = True,
        lineage_dir: Optional[Path] = None,
    ) -> None:
        self.region = region
        self.lat = lat
        self.lon = lon
        self.zone = zone
        self.electricity_price = electricity_price
        self.scc = scc
        self.electricity_price_usd = resolve_preset(
            electricity_price, ELECTRICITY_PRESETS, "electricity_price"
        )
        self.scc_usd_per_tonne = resolve_preset(scc, SCC_PRESETS, "scc")
        self.lineage_tracker = LineageTracker(outdir=lineage_dir, enabled=track_lineage)
        logger.info(
            f"ExternalityCalculator | region={region} | "
            f"${self.electricity_price_usd:.3f}/kWh | SCC=${self.scc_usd_per_tonne}/tCO2e"
        )

    def get_carbon(self) -> CarbonReading:
        """Get current carbon intensity reading."""
        return resolve_carbon_intensity(
            region=self.region, lat=self.lat, lon=self.lon, zone=self.zone
        )

    def analyse(self, job: ComputeJob) -> ExternalityResult:
        """
        Analyse a single ComputeJob.

        Returns energy consumed, CO₂ emissions, electricity cost, and social cost.

        Example:
            job = ComputeJob(chip_name="H100", tdp_w=700, runtime_hours=24)
            result = calc.analyse(job)
            print(result.summary())
        """
        carbon = self.get_carbon()
        energy = compute_energy_kwh(
            job.tdp_w, job.runtime_hours, job.utilisation, job.data_centre, job.memory_gb
        )
        emissions = compute_emissions_kg_co2e(energy, carbon.intensity_g_per_kwh)
        elec_cost = compute_electricity_cost_usd(energy, self.electricity_price_usd)
        social_cost = compute_social_cost_usd(emissions, self.scc)
        enough = (
            enoughness_score(job.performance_score, job.performance_target, job.tdp_w)
            if job.performance_score is not None and job.performance_target is not None
            else None
        )
        result = ExternalityResult(
            job=job,
            energy_kwh=energy,
            emissions_kg_co2e=emissions,
            electricity_cost_usd=elec_cost,
            social_cost_usd=social_cost,
            total_cost_usd=elec_cost + social_cost,
            carbon_intensity_g_kwh=carbon.intensity_g_per_kwh,
            carbon_source=carbon.source,
            carbon_is_live=carbon.is_live,
            enoughness=enough,
        )
        self.lineage_tracker.record_calculation(job=job, result=result)
        return result

    def compare(self, job_a: ComputeJob, job_b: ComputeJob) -> ComparisonResult:
        """
        Compare two chip choices for the same workload.

        Uses the same carbon reading for both — fair apples-to-apples comparison.
        Both jobs should represent the same workload with different chips.

        Example:
            fast = ComputeJob("H100", tdp_w=700, runtime_hours=8760)
            efficient = ComputeJob("L40S", tdp_w=350, runtime_hours=8760)
            diff = calc.compare(fast, efficient)
            print(diff.summary())
        """
        carbon = self.get_carbon()

        def run_analysis(job: ComputeJob) -> ExternalityResult:
            energy = compute_energy_kwh(
                job.tdp_w, job.runtime_hours, job.utilisation, job.data_centre, job.memory_gb
            )
            emissions = compute_emissions_kg_co2e(energy, carbon.intensity_g_per_kwh)
            elec_cost = compute_electricity_cost_usd(energy, self.electricity_price_usd)
            social_cost = compute_social_cost_usd(emissions, self.scc)
            enough = (
                enoughness_score(job.performance_score, job.performance_target, job.tdp_w)
                if job.performance_score is not None and job.performance_target is not None
                else None
            )
            return ExternalityResult(
                job=job,
                energy_kwh=energy,
                emissions_kg_co2e=emissions,
                electricity_cost_usd=elec_cost,
                social_cost_usd=social_cost,
                total_cost_usd=elec_cost + social_cost,
                carbon_intensity_g_kwh=carbon.intensity_g_per_kwh,
                carbon_source=carbon.source,
                carbon_is_live=carbon.is_live,
                enoughness=enough,
            )

        result_a, result_b = run_analysis(job_a), run_analysis(job_b)
        comparison = ComparisonResult(
            result_a=result_a,
            result_b=result_b,
            avoidable_energy_kwh=result_a.energy_kwh - result_b.energy_kwh,
            avoidable_emissions_kg=result_a.emissions_kg_co2e - result_b.emissions_kg_co2e,
            avoidable_cost_usd=result_a.total_cost_usd - result_b.total_cost_usd,
        )
        self.lineage_tracker.record_comparison(job_a, job_b, comparison.to_dict())
        return comparison

    @property
    def lineage(self) -> LineageTracker:
        """Access the lineage tracker to inspect calculation history."""
        return self.lineage_tracker
