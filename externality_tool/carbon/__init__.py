"""Carbon intensity resolution — UK ESO, Electricity Maps, and static presets."""
from .reading import CarbonReading
from .uk import get_uk_intensity, get_uk_generation_mix, get_uk_regional_intensity
from .emaps import get_electricity_maps_intensity, get_electricity_maps_by_location
from .resolver import resolve_carbon_intensity

__all__ = [
    "CarbonReading",
    "get_uk_intensity",
    "get_uk_generation_mix",
    "get_uk_regional_intensity",
    "get_electricity_maps_intensity",
    "get_electricity_maps_by_location",
    "resolve_carbon_intensity",
]
