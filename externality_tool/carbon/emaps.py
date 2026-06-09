"""Electricity Maps API — global coverage, requires ELECTRICITY_MAPS_API_KEY."""
from __future__ import annotations
import os
from typing import Optional

import requests
from loguru import logger

from .reading import CarbonReading

BASE_URL = "https://api.electricitymap.org/v3"
TIMEOUT = 10

def get_electricity_maps_intensity(
    zone: str,
    api_key: Optional[str] = None,
) -> Optional[CarbonReading]:
    """
    Live carbon intensity for a specific grid zone.

    Zone codes: "GB", "DE", "FR", "US-CAL-CISO", "IN-WE", etc.
    Full zone list: https://app.electricitymaps.com
    Get an API key: https://app.electricitymaps.com/developer-hub/api/getting-started
    """
    key = api_key or os.environ.get("ELECTRICITY_MAPS_API_KEY")
    if not key:
        logger.debug("ELECTRICITY_MAPS_API_KEY not set — skipping Electricity Maps.")
        return None
    try:
        resp = requests.get(
            f"{BASE_URL}/carbon-intensity/latest",
            params={"zone": zone},
            headers={"auth-token": key},
            timeout=TIMEOUT,
        )
        resp.raise_for_status()
        data = resp.json()
        return CarbonReading(
            intensity_g_per_kwh=float(data["carbonIntensity"]),
            source="Electricity Maps",
            zone=zone,
            is_live=True,
        )
    except Exception as exc:
        logger.debug(f"Electricity Maps zone '{zone}': {exc}")
        return None

def get_electricity_maps_by_location(
    lat: float,
    lon: float,
    api_key: Optional[str] = None,
) -> Optional[CarbonReading]:
    """
    Live carbon intensity by geographic coordinates.

    Electricity Maps auto-detects the grid zone from lat/lon.
    Useful when you know your data centre location but not the zone code.

    Example:
        reading = get_electricity_maps_by_location(51.5074, -0.1278)  # London
        reading = get_electricity_maps_by_location(37.3382, -121.8863)  # San Jose
    """
    key = api_key or os.environ.get("ELECTRICITY_MAPS_API_KEY")
    if not key:
        logger.debug("ELECTRICITY_MAPS_API_KEY not set — skipping geolocation lookup.")
        return None
    try:
        resp = requests.get(
            f"{BASE_URL}/carbon-intensity/latest",
            params={"lat": lat, "lon": lon},
            headers={"auth-token": key},
            timeout=TIMEOUT,
        )
        resp.raise_for_status()
        data = resp.json()
        return CarbonReading(
            intensity_g_per_kwh=float(data["carbonIntensity"]),
            source="Electricity Maps (geolocation)",
            zone=data.get("zone", f"{lat:.2f},{lon:.2f}"),
            is_live=True,
        )
    except Exception as exc:
        logger.debug(f"Electricity Maps geolocation ({lat}, {lon}): {exc}")
        return None
