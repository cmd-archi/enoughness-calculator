"""CarbonReading — the result of any carbon intensity lookup."""
from __future__ import annotations
from dataclasses import dataclass

@dataclass
class CarbonReading:
    """
    A carbon intensity reading from any source.

    Attributes:
        intensity_g_per_kwh: Grams of CO₂e per kWh.
        source:              Where this came from (e.g. "National Grid ESO").
        zone:                Grid zone code (e.g. "GB", "US-CAL-CISO").
        index:               Qualitative label if available ("low", "high", etc.).
        is_live:             True = live API, False = static preset.
    """
    intensity_g_per_kwh: float
    source: str
    zone: str = "unknown"
    index: str = ""
    is_live: bool = False

    def __str__(self) -> str:
        tag = "live" if self.is_live else "static preset"
        idx = f" ({self.index})" if self.index else ""
        return f"{self.intensity_g_per_kwh:.0f} gCO₂e/kWh{idx} [{self.source}, {tag}]"
