from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class ExternalDataService:
    """
    Centralized External Data Integration Service (Step 7).
    - Weather: Open-Meteo free API (no key required)
    - Air Quality: Open-Meteo Air Quality API (modeled estimates, clearly labeled!)
    - Traffic: Ready for TomTom/HERE via env vars; honestly reports UNAVAILABLE if unconfigured.
    Implements TTL caching, safe timeouts, and graceful failure without crashing ATLAS.
    """

    CACHE_TTL_SEC = 180.0
    TIMEOUT_SEC = 7.0

    def __init__(self) -> None:
        self._cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self.default_city = os.getenv("ATLAS_MAP_CITY", "Bengaluru (Configurable Reference)")
        self.default_lat = float(os.getenv("ATLAS_MAP_LAT", "12.9716"))
        self.default_lon = float(os.getenv("ATLAS_MAP_LON", "77.5946"))

    def _fetch_json(self, url: str) -> Dict[str, Any]:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "ATLAS-Urban-Autonomous-Grid/7.0"},
        )
        with urllib.request.urlopen(req, timeout=self.TIMEOUT_SEC) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def _validate_coords(self, lat: float, lon: float) -> Tuple[float, float]:
        if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
            raise ValueError("Coordinates out of range: lat in [-90,90], lon in [-180,180]")
        return round(lat, 4), round(lon, 4)

    def get_weather(self, lat: Optional[float] = None, lon: Optional[float] = None, force: bool = False) -> Dict[str, Any]:
        la, lo = self._validate_coords(lat if lat is not None else self.default_lat, lon if lon is not None else self.default_lon)
        key = f"weather:{la}:{lo}"
        cached = self._cache.get(key)
        if cached and not force and (time.monotonic() - cached[0]) < self.CACHE_TTL_SEC:
            return {**cached[1], "cached": True}

        url = (
            f"https://api.open-meteo.com/v1/forecast?latitude={la}&longitude={lo}"
            "&current=temperature_2m,relative_humidity_2m,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m,weather_code"
            "&hourly=temperature_2m,precipitation_probability&forecast_hours=12"
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=5"
            "&timezone=auto"
        )
        try:
            raw = self._fetch_json(url)
            cur = raw.get("current", {})
            payload = {
                "classification": "LIVE EXTERNAL DATA",
                "provider": "Open-Meteo",
                "status": "connected",
                "location": {"lat": la, "lon": lo, "timezone": raw.get("timezone", "auto")},
                "lastUpdated": _now_iso(),
                "current": {
                    "temperatureC": cur.get("temperature_2m"),
                    "humidityPct": cur.get("relative_humidity_2m"),
                    "precipitationMm": cur.get("precipitation"),
                    "cloudCoverPct": cur.get("cloud_cover"),
                    "windSpeedKmh": cur.get("wind_speed_10m"),
                    "windDirectionDeg": cur.get("wind_direction_10m"),
                    "weatherCode": cur.get("weather_code"),
                },
                "hourly": raw.get("hourly", {}),
                "daily": raw.get("daily", {}),
                "cached": False,
                "note": "External observations/forecasts kept separate from ATLAS 3D simulated weather.",
            }
            self._cache[key] = (time.monotonic(), payload)
            return payload
        except Exception as exc:
            if cached:
                return {**cached[1], "cached": True, "stale": True, "error": str(exc)}
            return {
                "classification": "UNAVAILABLE",
                "provider": "Open-Meteo",
                "status": "unavailable",
                "location": {"lat": la, "lon": lo},
                "lastUpdated": _now_iso(),
                "error": str(exc),
                "note": "Unable to reach Open-Meteo API right now; ATLAS 3D simulated weather continues normally.",
            }

    def get_air_quality(self, lat: Optional[float] = None, lon: Optional[float] = None, force: bool = False) -> Dict[str, Any]:
        la, lo = self._validate_coords(lat if lat is not None else self.default_lat, lon if lon is not None else self.default_lon)
        key = f"aqi:{la}:{lo}"
        cached = self._cache.get(key)
        if cached and not force and (time.monotonic() - cached[0]) < self.CACHE_TTL_SEC:
            return {**cached[1], "cached": True}

        url = (
            f"https://air-quality-api.open-meteo.com/v1/air-quality?latitude={la}&longitude={lo}"
            "&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide"
            "&timezone=auto"
        )
        try:
            raw = self._fetch_json(url)
            cur = raw.get("current", {})
            payload = {
                "classification": "LIVE EXTERNAL DATA",
                "measurementType": "MODELED ESTIMATE",
                "provider": "Open-Meteo Air Quality API",
                "status": "connected",
                "location": {"lat": la, "lon": lo},
                "lastUpdated": _now_iso(),
                "current": {
                    "usAqi": cur.get("us_aqi"),
                    "pm2_5": cur.get("pm2_5"),
                    "pm10": cur.get("pm10"),
                    "no2": cur.get("nitrogen_dioxide"),
                    "ozone": cur.get("ozone"),
                    "co": cur.get("carbon_monoxide"),
                },
                "units": {"pm2_5": "µg/m³", "pm10": "µg/m³", "no2": "µg/m³", "ozone": "µg/m³", "co": "µg/m³"},
                "cached": False,
                "note": "Modeled atmospheric estimates (not ground-level physical sensors).",
            }
            self._cache[key] = (time.monotonic(), payload)
            return payload
        except Exception as exc:
            if cached:
                return {**cached[1], "cached": True, "stale": True, "error": str(exc)}
            return {
                "classification": "UNAVAILABLE",
                "measurementType": "UNAVAILABLE",
                "provider": "Open-Meteo Air Quality API",
                "status": "unavailable",
                "location": {"lat": la, "lon": lo},
                "lastUpdated": _now_iso(),
                "error": str(exc),
                "note": "External AQI API unreachable; simulated environmental data remains separate.",
            }

    def get_traffic_status(self) -> Dict[str, Any]:
        tomtom_key = os.getenv("TOMTOM_API_KEY", "").strip()
        here_key = os.getenv("HERE_API_KEY", "").strip()
        if not tomtom_key and not here_key:
            return {
                "classification": "UNAVAILABLE",
                "provider": "TomTom / HERE (Unconfigured)",
                "status": "unconfigured",
                "lastUpdated": _now_iso(),
                "note": "No external traffic API key configured (TOMTOM_API_KEY / HERE_API_KEY). Displaying ATLAS simulated traffic separately.",
            }
        return {
            "classification": "UNAVAILABLE",
            "provider": "TomTom" if tomtom_key else "HERE",
            "status": "key_present_pending_endpoint",
            "lastUpdated": _now_iso(),
            "note": "External key detected; enable live flow query endpoint for your target region.",
        }

    def get_providers_status(self) -> Dict[str, Any]:
        return {
            "defaultLocation": {"city": self.default_city, "lat": self.default_lat, "lon": self.default_lon},
            "providers": [
                {"name": "Open-Meteo Weather", "type": "Weather", "auth": "None (Free)", "status": "configured"},
                {"name": "Open-Meteo Air Quality", "type": "Air Quality (Modeled)", "auth": "None (Free)", "status": "configured"},
                {"name": "OpenStreetMap / Leaflet", "type": "Geographic Map", "auth": "None (Free)", "status": "configured"},
                {
                    "name": "External Traffic (TomTom/HERE)",
                    "type": "Traffic",
                    "auth": "API Key Required",
                    "status": "configured" if (os.getenv("TOMTOM_API_KEY") or os.getenv("HERE_API_KEY")) else "unconfigured",
                },
                {"name": "External Energy/Water Sensors", "type": "Infrastructure", "auth": "Future Interface", "status": "unconfigured"},
            ],
        }
