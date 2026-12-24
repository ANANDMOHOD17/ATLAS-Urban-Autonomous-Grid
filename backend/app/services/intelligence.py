from __future__ import annotations

import math
import os
import time
from collections import deque
from datetime import datetime, timezone
from typing import Deque, Dict, List, Optional, Tuple

from ..schemas import IncidentRecord, SimulationSnapshot


def _iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _linear_forecast(values: List[float], steps: int = 6) -> Tuple[Optional[List[float]], Optional[float], str]:
    """
    Transparent ordinary-least-squares linear trend forecast.
    Returns (None, None, 'insufficient_data') when fewer than 6 real observations exist.
    Never fabricates model accuracy or confidence numbers.
    """
    n = len(values)
    if n < 6:
        return None, None, "insufficient_data"

    xs = list(range(n))
    mean_x = sum(xs) / n
    mean_y = sum(values) / n
    denom = sum((x - mean_x) ** 2 for x in xs)
    slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, values)) / denom if denom > 0 else 0.0
    intercept = mean_y - slope * mean_x

    # Simple residual std dev as transparent uncertainty band (NOT fake accuracy)
    residuals = [y - (intercept + slope * x) for x, y in zip(xs, values)]
    rmse = math.sqrt(sum(r * r for r in residuals) / n)

    preds = [round(max(0.0, intercept + slope * (n + i)), 2) for i in range(steps)]
    return preds, round(rmse, 2), "linear_regression_ols"


class AtlasIntelligenceEngine:
    """
    Centralized Modular Analytics & Intelligence Service.
    Consumes real Step 3 simulation snapshots and computes:
    - Traffic analytics & forecasts (linear OLS on actual observed history)
    - Energy model estimates (clearly labeled SIMULATION MODEL)
    - Environmental model estimates (clearly labeled SIMULATED DATA)
    - Rule-based infrastructure monitoring & incident lifecycle
    - Grounded rule-based ATLAS Intelligence Assistant
    """

    def __init__(self) -> None:
        self.latest: Optional[SimulationSnapshot] = None
        self.last_update_ts: Optional[str] = None
        self.traffic_history: Deque[Dict] = deque(maxlen=90)
        self.energy_history: Deque[Dict] = deque(maxlen=90)
        self.env_history: Deque[Dict] = deque(maxlen=90)
        self.incidents: List[IncidentRecord] = []
        self._incident_counter = 100
        self._last_rule_check: Dict[str, float] = {}

    def ingest_snapshot(self, snap: SimulationSnapshot) -> None:
        self.latest = snap
        self.last_update_ts = _iso_now()
        t_label = datetime.now().strftime("%H:%M:%S")

        # 1. Observed Live Simulation Traffic Record
        total_q = sum(j.queueNS + j.queueEW for j in snap.junctions.values())
        density_pct = min(100.0, round((snap.totalActiveVehicles / 56.0) * 100.0, 1)) if snap.totalActiveVehicles else 0.0
        self.traffic_history.append({
            "time": t_label,
            "vehicles": snap.totalActiveVehicles,
            "avgSpeedKmh": round(snap.averageSpeedKmh, 1),
            "queued": total_q,
            "densityPct": density_pct,
            "dataType": "LIVE SIMULATION",
        })

        # 2. Defined Energy Simulation Model (explicitly labeled SIMULATION MODEL)
        hour_factor = 0.72 + 0.35 * math.exp(-((snap.cityTimeHours - 19.0) / 4.2) ** 2)
        cong_draw = total_q * 0.42
        grid_mw = round(108.0 * hour_factor + cong_draw + (12.0 if snap.weatherMode in ("rain", "thunderstorm") else 0.0), 1)
        adaptive_saved_pct = 8.4 if snap.signalMode == "adaptive" else 0.0
        energy_saved_mw = round((total_q * 0.14 + 3.2) * (1.0 if snap.signalMode == "adaptive" else 0.0), 2)
        self.energy_history.append({
            "time": t_label,
            "demandMw": grid_mw,
            "savedMw": energy_saved_mw,
            "adaptiveSavedPct": adaptive_saved_pct,
            "dataType": "SIMULATION MODEL",
        })

        # 3. Defined Environmental Model (explicitly labeled SIMULATED DATA)
        weather_aqi_adj = -9 if snap.weatherMode == "rain" else -12 if snap.weatherMode == "thunderstorm" else 8 if snap.weatherMode == "fog" else 0
        aqi = max(14, min(145, round(24 + total_q * 1.9 + snap.totalActiveVehicles * 0.25 + weather_aqi_adj)))
        pm25 = round(aqi * 0.34, 1)
        pm10 = round(aqi * 0.62, 1)
        temp_c = round(23.5 + 4.5 * math.sin((snap.cityTimeHours - 9.0) / 24.0 * 2 * math.pi) - (3.2 if snap.weatherMode in ("rain", "thunderstorm") else 0.0), 1)
        humidity = 84 if snap.weatherMode in ("rain", "thunderstorm") else 76 if snap.weatherMode == "fog" else 52
        self.env_history.append({
            "time": t_label,
            "aqi": aqi,
            "pm25": pm25,
            "pm10": pm10,
            "tempC": temp_c,
            "humidityPct": humidity,
            "dataType": "SIMULATED DATA",
        })

        # 4. Transparent Rule-Based Incident Detection (never random!)
        self._evaluate_rules(snap, total_q, aqi, grid_mw)

    def _can_emit(self, rule_key: str, cooldown_sec: float = 45.0) -> bool:
        now = time.monotonic()
        prev = self._last_rule_check.get(rule_key, 0.0)
        if now - prev < cooldown_sec:
            return False
        self._last_rule_check[rule_key] = now
        return True

    def _add_incident(
        self,
        category: str,
        severity: str,
        zone: str,
        location: str,
        description: str,
        data_source: str,
        recommended: str,
    ) -> None:
        self._incident_counter += 1
        rec = IncidentRecord(
            id=f"INC-{self._incident_counter}",
            category=category,
            severity=severity,  # type: ignore[arg-type]
            zone=zone,
            location=location,
            timestamp=_iso_now(),
            description=description,
            dataSource=data_source,
            recommendedResponse=recommended,
            status="active",
        )
        self.incidents.insert(0, rec)
        if len(self.incidents) > 40:
            self.incidents = self.incidents[:40]

    def _evaluate_rules(self, snap: SimulationSnapshot, total_q: int, aqi: int, grid_mw: float) -> None:
        # Rule 1: Heavy junction queue detected in live Step 3 simulation
        for j_id, j in snap.junctions.items():
            jq = j.queueNS + j.queueEW
            if jq >= 6 and self._can_emit(f"queue_{j_id}", 60.0):
                self._add_incident(
                    category="Traffic Congestion",
                    severity="high" if jq >= 9 else "medium",
                    zone=j.label,
                    location=j_id,
                    description=f"Observed queue reached {jq} vehicles (NS:{j.queueNS}, EW:{j.queueEW}).",
                    data_source="LIVE SIMULATION",
                    recommended=f"Verify Adaptive Timing on {j_id} or evaluate safe Force Green clearance.",
                )

        # Rule 2: Active emergency vehicle notice
        if snap.emergencyActiveCount > 0 and self._can_emit("emerg_active", 90.0):
            self._add_incident(
                category="Emergency Activity",
                severity="medium",
                zone="Citywide",
                location="Signal Network",
                description=f"{snap.emergencyActiveCount} simulated emergency unit(s) active with safe signal priority.",
                data_source="LIVE SIMULATION",
                recommended="Maintain clear arterial lanes and allow yellow/all-red clearance transitions.",
            )

        # Rule 3: Environmental threshold (simulated model)
        if aqi >= 60 and self._can_emit("env_aqi", 75.0):
            self._add_incident(
                category="Environmental Warning",
                severity="high" if aqi >= 85 else "medium",
                zone="Zone C · Tech & Logistics",
                location="Industrial Corridor",
                description=f"Simulated AQI reached {aqi} based on congestion emissions & weather model.",
                data_source="SIMULATED DATA",
                recommended="Monitor ventilation load and reduce idling at J3 approaches.",
            )

        # Rule 4: Energy load threshold (simulation model)
        if grid_mw >= 145.0 and self._can_emit("energy_peak", 75.0):
            self._add_incident(
                category="Energy Load Advisory",
                severity="medium",
                zone="Zone A · Downtown Hub",
                location="Grid Substation",
                description=f"Simulated grid demand estimated at {grid_mw} MW (peak threshold: 145 MW).",
                data_source="SIMULATION MODEL",
                recommended="Keep Adaptive Signal Timing active to lower stop-and-go urban load.",
            )

    def get_traffic_current(self) -> Dict:
        if not self.latest or not self.traffic_history:
            return {"status": "waiting_for_simulation", "dataType": "LIVE SIMULATION", "data": None}
        return {"status": "ok", "dataType": "LIVE SIMULATION", "data": self.traffic_history[-1], "junctions": self.latest.junctions}

    def get_traffic_forecast(self) -> Dict:
        vals = [r["queued"] for r in self.traffic_history]
        preds, rmse, method = _linear_forecast(vals, steps=6)
        return {
            "dataType": "AI PREDICTION",
            "method": method,
            "observations": len(vals),
            "horizonSteps": 6,
            "uncertaintyRmse": rmse,
            "forecastValues": preds,
            "note": "Insufficient historical records (<6) — keep simulation running." if preds is None else "Linear OLS trend over observed live simulation queue lengths. Predictions are estimates, not confirmed events.",
        }

    def get_energy_current(self) -> Dict:
        if not self.energy_history:
            return {"status": "waiting_for_simulation", "dataType": "SIMULATION MODEL", "data": None}
        return {"status": "ok", "dataType": "SIMULATION MODEL", "data": self.energy_history[-1]}

    def get_energy_forecast(self) -> Dict:
        vals = [r["demandMw"] for r in self.energy_history]
        preds, rmse, method = _linear_forecast(vals, steps=6)
        return {
            "dataType": "AI PREDICTION",
            "method": method,
            "observations": len(vals),
            "horizonSteps": 6,
            "uncertaintyRmse": rmse,
            "forecastValues": preds,
            "note": "Insufficient historical records (<6)." if preds is None else "Linear OLS trend over simulated energy demand model (MW).",
        }

    def get_env_current(self) -> Dict:
        if not self.env_history:
            return {"status": "waiting_for_simulation", "dataType": "SIMULATED DATA", "data": None}
        return {"status": "ok", "dataType": "SIMULATED DATA", "data": self.env_history[-1]}

    def get_env_forecast(self) -> Dict:
        vals = [r["aqi"] for r in self.env_history]
        preds, rmse, method = _linear_forecast(vals, steps=6)
        return {
            "dataType": "AI PREDICTION",
            "method": method,
            "observations": len(vals),
            "horizonSteps": 6,
            "uncertaintyRmse": rmse,
            "forecastValues": preds,
            "note": "Insufficient historical records (<6)." if preds is None else "Linear OLS trend over simulated AQI readings.",
        }

    def get_infrastructure_status(self) -> Dict:
        snap = self.latest
        total_q = sum(j.queueNS + j.queueEW for j in snap.junctions.values()) if snap else 0
        road_score = max(72, min(98, 96 - int(total_q * 0.9)))
        return {
            "dataType": "SIMULATED DATA",
            "note": "Simulated rule-based infrastructure health — no external physical sensors attached.",
            "subsystems": [
                {"name": "Signal Network (J1–J4)", "status": "Operational", "health": 98},
                {"name": "Elevated Flyover Skyway", "status": "Operational", "health": 96},
                {"name": "Central Railway Corridor", "status": snap.trainStatus if snap else "Standby", "health": 97},
                {"name": "Road Surface Condition", "status": "Wet" if snap and snap.weatherMode in ("rain", "thunderstorm") else "Dry", "health": road_score},
                {"name": "Medical & Emergency Loop", "status": "Operational", "health": 99},
                {"name": "Zone C Utility Substation", "status": "Nominal", "health": 94},
            ],
            "alerts": [i.model_dump() for i in self.incidents if i.status == "active" and i.category in ("Energy Load Advisory", "Environmental Warning")],
        }

    def get_overview(self) -> Dict:
        return {
            "status": "online",
            "lastUpdate": self.last_update_ts,
            "assistantMode": "llm" if os.getenv("OPENAI_API_KEY") else "rule-based",
            "observationsCollected": len(self.traffic_history),
            "activeIncidents": sum(1 for i in self.incidents if i.status == "active"),
            "traffic": self.get_traffic_current(),
            "environment": self.get_env_current(),
            "energy": self.get_energy_current(),
            "infrastructure": self.get_infrastructure_status(),
            "forecasts": {
                "traffic": self.get_traffic_forecast(),
                "energy": self.get_energy_forecast(),
                "environment": self.get_env_forecast(),
            },
        }

    def acknowledge_incident(self, incident_id: str) -> Optional[IncidentRecord]:
        for inc in self.incidents:
            if inc.id == incident_id:
                inc.status = "acknowledged"
                return inc
        return None

    def resolve_incident(self, incident_id: str) -> Optional[IncidentRecord]:
        for inc in self.incidents:
            if inc.id == incident_id:
                inc.status = "resolved"
                return inc
        return None

    def answer_question(self, question: str) -> Dict:
        """
        Transparent grounded rule-based assistant.
        Answers strictly from actual stored simulation/model state and never invents readings.
        """
        q = question.lower().strip()
        snap = self.latest
        sources: List[str] = []

        if not snap:
            return {
                "answer": "No live simulation snapshot has been received yet. Keep the ATLAS frontend running so telemetry can sync.",
                "mode": "rule-based",
                "groundedSources": ["backend_state"],
                "timestamp": _iso_now(),
            }

        worst_j = None
        if snap.junctions:
            worst_j = max(snap.junctions.values(), key=lambda j: j.queueNS + j.queueEW)

        if any(k in q for k in ("queue", "intersection", "junction", "longest")):
            sources.append("LIVE SIMULATION (J1–J4 queues)")
            if worst_j:
                total = worst_j.queueNS + worst_j.queueEW
                ans = f"{worst_j.id} ({worst_j.label}) currently has the longest observed queue with {total} stopped/slow vehicles (NS: {worst_j.queueNS}, EW: {worst_j.queueEW}, phase: {worst_j.phase}, countdown: {worst_j.countdown}s)."
            else:
                ans = "Junction queue data is currently unavailable."
        elif any(k in q for k in ("traffic", "density", "speed", "congestion")):
            sources.append("LIVE SIMULATION (TrafficManager)")
            ans = (
                f"Live simulation shows {snap.totalActiveVehicles} active vehicles averaging {snap.averageSpeedKmh:.1f} km/h "
                f"with {snap.totalQueuedVehicles} queued. Overall congestion is {snap.overallCongestion.upper()} "
                f"(density mode: {snap.densityLevel}, signal mode: {snap.signalMode})."
            )
        elif any(k in q for k in ("emergency", "ambulance", "police", "fire")):
            sources.append("LIVE SIMULATION (Emergency Units)")
            ans = f"There are currently {snap.emergencyActiveCount} active simulated emergency vehicle(s). All emergency priority requests follow yellow + all-red clearance rules."
        elif any(k in q for k in ("aqi", "air", "environment", "pollution", "weather", "temp")):
            sources.append("SIMULATED DATA (Environmental Model)")
            env = self.env_history[-1] if self.env_history else None
            if env:
                ans = (
                    f"Simulated environmental readings under {snap.weatherMode.upper()} weather: AQI {env['aqi']}, "
                    f"PM2.5 {env['pm25']} µg/m³, PM10 {env['pm10']} µg/m³, Temp {env['tempC']}°C, Humidity {env['humidityPct']}%. "
                    "Note: these values come from the internal simulation model, not physical sensors."
                )
            else:
                ans = "Environmental simulation data is not available yet."
        elif any(k in q for k in ("energy", "grid", "power", "electric")):
            sources.append("SIMULATION MODEL (Energy)")
            en = self.energy_history[-1] if self.energy_history else None
            if en:
                ans = (
                    f"Simulated grid demand is {en['demandMw']} MW with an estimated {en['savedMw']} MW saved "
                    f"while signal mode is {snap.signalMode.upper()}. (Calculated from the internal simulation model.)"
                )
            else:
                ans = "Energy model data is not available yet."
        elif any(k in q for k in ("forecast", "predict", "next")):
            sources.append("AI PREDICTION (Linear OLS)")
            fc = self.get_traffic_forecast()
            if fc["forecastValues"] is None:
                ans = f"Insufficient historical observations ({fc['observations']}/6 required) to generate a traffic forecast yet."
            else:
                ans = f"Linear OLS forecast for queued vehicles (next 6 ticks): {fc['forecastValues']} (residual RMSE: {fc['uncertaintyRmse']}). Estimates only — not confirmed events."
        elif any(k in q for k in ("incident", "alert", "warning")):
            sources.append("Rule-Based Incident Center")
            active = [i for i in self.incidents if i.status == "active"]
            if not active:
                ans = "There are currently 0 active incidents logged by rule-based monitoring."
            else:
                top = active[0]
                ans = f"There are {len(active)} active incident(s). Latest: [{top.id}] {top.severity.upper()} {top.category} at {top.location} — {top.description}"
        else:
            sources.append("LIVE SIMULATION")
            ans = (
                f"I am running in transparent rule-based mode (no LLM API key configured). "
                f"Currently tracking {snap.totalActiveVehicles} vehicles ({snap.overallCongestion} congestion), "
                f"{snap.pedestrianCount} pedestrians, train status '{snap.trainStatus}', and {sum(1 for i in self.incidents if i.status == 'active')} active incident(s). "
                "Try asking about traffic density, longest queue, AQI/weather, energy trend, forecasts, emergency units, or incidents."
            )

        return {
            "answer": ans,
            "mode": "rule-based",
            "groundedSources": sources,
            "timestamp": _iso_now(),
        }
