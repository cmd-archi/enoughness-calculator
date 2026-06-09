"""Resolve carbon intensity from the best available source."""
from __future__ import annotations
from typing import Optional

from loguru import logger

from ..presets import CARBON_PRESETS, DEFAULT_CARBON_KEY
from .reading import CarbonReading
from .uk import get_uk_intensity
from .emaps import get_electricity_maps_by_location, get_electricity_maps_intensity

def resolve_carbon_intensity(
    region: str = DEFAULT_CARBON_KEY,
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    zone: Optional[str] = None,
    electricity_maps_api_key: Optional[str] = None,
) -> CarbonReading:
    """
    Get carbon intensity using the best available source.

    Resolution order:
        1. Electricity Maps by lat/lon  — most specific, requires API key
        2. Electricity Maps by zone     — zone code, requires API key
        3. UK National Grid ESO         — UK only, free, no key needed
        4. Static preset                — always works offline

    Args:
        region:   Preset key ("uk", "us", "france", etc.) used as fallback.
        lat, lon: Data centre coordinates for geolocation lookup.
        zone:     Electricity Maps zone code (e.g. "DE", "US-CAL-CISO").
        electricity_maps_api_key: Overrides the ELECTRICITY_MAPS_API_KEY env var.

    Returns:
        CarbonReading — always returns a value (falls back to static preset).
    """
    if lat is not None and lon is not None:
        reading = get_electricity_maps_by_location(lat, lon, electricity_maps_api_key)
        if reading:
            logger.info(f"Carbon: {reading}")
            return reading

    if zone:
        reading = get_electricity_maps_intensity(zone, electricity_maps_api_key)
        if reading:
            logger.info(f"Carbon: {reading}")
            return reading

    if region.lower() in ("uk", "gb", "united_kingdom"):
        reading = get_uk_intensity()
        if reading:
            logger.info(f"Carbon: {reading}")
            return reading

    preset_key = region.lower()
    intensity = CARBON_PRESETS.get(preset_key)
    if intensity is None:
        logger.warning(
            f"Unknown region '{region}', using global average. "
            f"Valid options: {sorted(CARBON_PRESETS.keys())}"
        )
        intensity = CARBON_PRESETS["global"]
        preset_key = "global"

    reading = CarbonReading(
        intensity_g_per_kwh=intensity,
        source=f"Static preset ({preset_key})",
        zone=preset_key,
        is_live=False,
    )
    logger.info(f"Carbon: {reading}")
    return reading
