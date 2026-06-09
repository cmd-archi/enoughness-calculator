"""UK National Grid ESO API"""
from __future__ import annotations
from typing import Optional

import requests
from loguru import logger

from .reading import CarbonReading

BASE_URL = "https://api.carbonintensity.org.uk"
TIMEOUT = 10

def get_uk_intensity() -> Optional[CarbonReading]:
    """Live UK national carbon intensity. No API key needed."""
    try:
        resp = requests.get(
            f"{BASE_URL}/intensity", timeout=TIMEOUT,
            headers={"Accept": "application/json"},
        )
        resp.raise_for_status()
        data = resp.json()["data"][0]["intensity"]
        value = data.get("actual") or data.get("forecast")
        if value is None:
            return None
        return CarbonReading(
            intensity_g_per_kwh=float(value),
            source="National Grid ESO",
            zone="GB",
            index=str(data.get("index", "")),
            is_live=True,
        )
    except Exception as exc:
        logger.debug(f"UK National Grid ESO unavailable: {exc}")
        return None

def get_uk_generation_mix() -> Optional[dict[str, float]]:
    """Current UK electricity generation mix by fuel type (% per technology)."""
    try:
        resp = requests.get(
            f"{BASE_URL}/generation", timeout=TIMEOUT,
            headers={"Accept": "application/json"},
        )
        resp.raise_for_status()
        return {item["fuel"]: item["perc"] for item in resp.json()["data"]["generationmix"]}
    except Exception as exc:
        logger.debug(f"UK generation mix unavailable: {exc}")
        return None

def get_uk_regional_intensity(postcode: str) -> Optional[CarbonReading]:
    """
    Carbon intensity for a specific UK region by postcode prefix.

    Example: get_uk_regional_intensity("SW1")  # London south-west
             get_uk_regional_intensity("EH1")  # Edinburgh
    """
    outward = postcode.strip().upper().split()[0]
    try:
        resp = requests.get(
            f"{BASE_URL}/regional/postcode/{outward}", timeout=TIMEOUT,
            headers={"Accept": "application/json"},
        )
        resp.raise_for_status()
        region_data = resp.json()["data"][0]
        intensity = region_data["data"][0]["intensity"]
        value = intensity.get("forecast") or intensity.get("actual")
        if value is None:
            return None
        return CarbonReading(
            intensity_g_per_kwh=float(value),
            source="National Grid ESO (regional)",
            zone=f"GB-{region_data.get('shortname', outward)}",
            index=str(intensity.get("index", "")),
            is_live=True,
        )
    except Exception as exc:
        logger.debug(f"UK regional intensity for '{postcode}' unavailable: {exc}")
        return None
