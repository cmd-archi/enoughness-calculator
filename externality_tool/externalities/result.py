"""ExternalityResult and ComparisonResult — the outputs of an analysis."""
from __future__ import annotations
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from loguru import logger

from .job import ComputeJob

@dataclass
class ExternalityResult:
    """
    The output of analysing a single ComputeJob.

    All monetary values are USD. All emissions are kg CO₂e.

    Access results via:
        result.summary()               → formatted string
        result.to_dict()               → flat dict (for DataFrames, APIs)
        result.save("output.json")     → write to file
    """
    job: ComputeJob
    energy_kwh: float
    emissions_kg_co2e: float
    electricity_cost_usd: float
    social_cost_usd: float
    total_cost_usd: float
    carbon_intensity_g_kwh: float
    carbon_source: str
    carbon_is_live: bool
    enoughness: Optional[float] = None

    def summary(self) -> str:
        lines = [
            f"-- {self.job.chip_name}",
            f"   Runtime:    {self.job.runtime_hours:.1f} h  |  "
            f"Utilisation: {self.job.utilisation * 100:.0f}%  |  TDP: {self.job.tdp_w:.0f} W",
            f"   Energy:     {self.energy_kwh:.3f} kWh",
            f"   Emissions:  {self.emissions_kg_co2e * 1000:.1f} gCO2e  ({self.emissions_kg_co2e:.4f} kg)",
            f"   Grid:       {self.carbon_intensity_g_kwh:.0f} gCO2e/kWh  "
            f"[{self.carbon_source}{'  (live)' if self.carbon_is_live else ''}]",
            f"   Elec. cost: ${self.electricity_cost_usd:.4f}",
            f"   Social cost:${self.social_cost_usd:.4f}",
            f"   Total cost: ${self.total_cost_usd:.4f}",
        ]
        if self.enoughness is not None:
            lines.append(f"   Enoughness: {self.enoughness:.4f}")
        return "\n".join(lines)

    def to_dict(self) -> dict:
        return {
            "chip_name": self.job.chip_name,
            "tdp_w": self.job.tdp_w,
            "runtime_hours": self.job.runtime_hours,
            "utilisation": self.job.utilisation,
            "memory_gb": self.job.memory_gb,
            "data_centre": self.job.data_centre,
            "energy_kwh": self.energy_kwh,
            "emissions_kg_co2e": self.emissions_kg_co2e,
            "emissions_g_co2e": self.emissions_kg_co2e * 1000,
            "electricity_cost_usd": self.electricity_cost_usd,
            "social_cost_usd": self.social_cost_usd,
            "total_cost_usd": self.total_cost_usd,
            "carbon_intensity_g_kwh": self.carbon_intensity_g_kwh,
            "carbon_source": self.carbon_source,
            "carbon_is_live": self.carbon_is_live,
            "enoughness": self.enoughness,
        }

    def save(self, path: str | Path) -> None:
        Path(path).write_text(json.dumps(self.to_dict(), indent=2))
        logger.info(f"Result saved: {path}")

@dataclass
class ComparisonResult:
    """
    The output of comparing two chip choices for the same workload.

    Quantifies "avoidable externality": emissions and cost that could be
    avoided by choosing the sufficient chip over the most powerful one.

    Positive avoidable_* values mean chip A is worse than chip B.
    """
    result_a: ExternalityResult
    result_b: ExternalityResult
    avoidable_energy_kwh: float
    avoidable_emissions_kg: float
    avoidable_cost_usd: float

    @property
    def higher_emissions_chip(self) -> str:
        if self.result_a.emissions_kg_co2e >= self.result_b.emissions_kg_co2e:
            return self.result_a.job.chip_name
        return self.result_b.job.chip_name

    @property
    def recommended_chip(self) -> str:
        if self.result_a.emissions_kg_co2e <= self.result_b.emissions_kg_co2e:
            return self.result_a.job.chip_name
        return self.result_b.job.chip_name

    def summary(self) -> str:
        a, b = self.result_a, self.result_b
        sign = "+" if self.avoidable_emissions_kg >= 0 else ""
        return "\n".join([
            f"Comparison: {a.job.chip_name}  vs  {b.job.chip_name}",
            "",
            f"  {a.job.chip_name:<40} {a.emissions_kg_co2e * 1000:.1f} gCO2e  /  ${a.total_cost_usd:.4f}",
            f"  {b.job.chip_name:<40} {b.emissions_kg_co2e * 1000:.1f} gCO2e  /  ${b.total_cost_usd:.4f}",
            "",
            f"  Avoidable emissions: {sign}{self.avoidable_emissions_kg * 1000:.1f} gCO2e",
            f"  Avoidable cost:      {sign}${self.avoidable_cost_usd:.4f}",
            f"  Recommended:         {self.recommended_chip}",
        ])

    def to_dict(self) -> dict:
        return {
            "chip_a": self.result_a.job.chip_name,
            "chip_b": self.result_b.job.chip_name,
            "avoidable_energy_kwh": self.avoidable_energy_kwh,
            "avoidable_emissions_kg_co2e": self.avoidable_emissions_kg,
            "avoidable_cost_usd": self.avoidable_cost_usd,
            "higher_emissions_chip": self.higher_emissions_chip,
            "recommended_chip": self.recommended_chip,
        }
