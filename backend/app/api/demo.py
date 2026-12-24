"""Phase 15 Controlled PS-06 Evaluator Demonstration Mode Router.

STRICT DATA ISOLATION:
- Demo scenarios NEVER write to `vehicle_crossings`, `traffic_density_samples`,
  `phase7_incidents`, `emergency_requests`, `cameras`, or production AI models.
- Every demo session and event stays strictly inside an in-memory DEMO buffer
  marked `isDemo: true`, `classification: "DEMO_SCENARIO"`.
- Zero commands are sent to physical traffic signals or emergency dispatch services.
"""
from __future__ import annotations

import secrets
import threading
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from ..db import database as db
from ..security.auth import get_current_user
from ..twin.sim_engine import compute_optimal_route, _run_deterministic_simulation

demo_router = APIRouter(prefix="/api/demo", tags=["Phase 15 Evaluator Demo Mode"])

DEMO_SCENARIOS: Dict[str, Dict[str, Any]] = {
    "A": {
        "code": "A",
        "name": "Normal Traffic",
        "summary": "Baseline vehicle flow, anonymous tracking IDs, low density across Zone A–D.",
        "expectedDensity": "LOW",
        "simulatedMetrics": {"vehicles": 14, "densityScore": 22.0, "cars": 9, "motorcycles": 3, "buses": 1, "trucks": 1},
        "safetyNote": "Simulated sample only — real cameras remain unchanged.",
    },
    "B": {
        "code": "B",
        "name": "Heavy Traffic",
        "summary": "Elevated evening demand raising Zone A & B density into MEDIUM/HIGH range.",
        "expectedDensity": "HIGH",
        "simulatedMetrics": {"vehicles": 38, "densityScore": 64.0, "cars": 24, "motorcycles": 8, "buses": 3, "trucks": 3},
        "safetyNote": "Simulated sample only — never written to real analytics tables.",
    },
    "C": {
        "code": "C",
        "name": "Traffic Congestion",
        "summary": "Severe buildup on Central Spine Ave triggering advisory green-time recommendation.",
        "expectedDensity": "CRITICAL",
        "simulatedMetrics": {"vehicles": 58, "densityScore": 86.0, "recommendedAction": "Review NS/EW green-time split (advisory only)."},
        "safetyNote": "No physical traffic signals are changed.",
    },
    "D": {
        "code": "D",
        "name": "Possible Accident",
        "summary": "Heuristic stationary-vehicle anomaly requiring authorized operator verification.",
        "expectedDensity": "HIGH",
        "simulatedMetrics": {"status": "PENDING_VERIFICATION", "detectionMethod": "HEURISTIC_MOTION_DEMO", "camera": "DEMO-A01"},
        "safetyNote": "Unverified detection — NEVER automatically dispatches emergency services.",
    },
    "E": {
        "code": "E",
        "name": "Emergency Vehicle & Green Corridor",
        "summary": "Simulated ambulance route calculation from Hospital (HOSP) to Fire Station (FIRE_STN).",
        "expectedDensity": "MODERATE",
        "simulatedMetrics": {"vehicleType": "Ambulance (DEMO)", "verificationRequired": True},
        "safetyNote": "Route & priority computed safely in simulation only.",
    },
    "F": {
        "code": "F",
        "name": "Camera Failure & Recovery",
        "summary": "Simulates DEMO-B02 stream interruption, health warning, and reconnect checklist.",
        "expectedDensity": "UNKNOWN",
        "simulatedMetrics": {"camera": "DEMO-B02", "simulatedStatus": "ERROR", "recoverySteps": ["Check RTSP/USB link", "Inspect credentials", "Run Test Connection"]},
        "safetyNote": "Does not alter real camera DB status.",
    },
    "G": {
        "code": "G",
        "name": "Digital Twin What-If Comparison",
        "summary": "Runs deterministic 2-scenario comparison (Fixed vs Adaptive) on the isolated virtual road graph.",
        "expectedDensity": "MODERATE",
        "simulatedMetrics": {"model": "Discrete-time queue sim (not SUMO calibrated)"},
        "safetyNote": "Results strictly isolated from real operational analytics.",
    },
}


class DemoState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.active: bool = False
        self.current_scenario: str | None = None
        self.history: List[Dict[str, Any]] = []

    def run_scenario(self, code: str, actor: str) -> Dict[str, Any]:
        sc = DEMO_SCENARIOS[code]
        extra: Dict[str, Any] = {}
        if code == "E":
            extra["computedRoute"] = compute_optimal_route("HOSP", "FIRE_STN", mode="emergency")
        elif code == "G":
            extra["whatIfComparison"] = [
                _run_deterministic_simulation({"name": "Fixed 24s (DEMO)", "signalMode": "FIXED", "durationSec": 90, "arrivalRatePerSec": 0.45}, seed=11),
                _run_deterministic_simulation({"name": "Adaptive (DEMO)", "signalMode": "ADAPTIVE", "durationSec": 90, "arrivalRatePerSec": 0.45}, seed=12),
            ]
        entry = {
            "demoRunId": f"DEMO-{secrets.token_hex(3).upper()}",
            "isDemo": True,
            "classification": "DEMO_SCENARIO",
            "scenarioCode": code,
            "scenarioName": sc["name"],
            "summary": sc["summary"],
            "expectedDensity": sc["expectedDensity"],
            "simulatedMetrics": sc["simulatedMetrics"],
            "safetyNote": sc["safetyNote"],
            "details": extra,
            "triggeredBy": actor,
            "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        with self._lock:
            self.active = True
            self.current_scenario = code
            self.history.insert(0, entry)
            self.history = self.history[:30]
        return entry

    def reset(self) -> Dict[str, Any]:
        with self._lock:
            self.active = False
            self.current_scenario = None
            self.history.clear()
        return {"ok": True, "demoMode": False, "historyCount": 0}

    def status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "demoMode": self.active,
                "currentScenario": self.current_scenario,
                "availableScenarios": list(DEMO_SCENARIOS.values()),
                "history": list(self.history),
                "isolationPolicy": "DEMO data stays strictly in memory and never modifies real operational DB tables, cameras, models, or signals.",
            }


demo_state = DemoState()


@demo_router.get("/status")
def get_demo_status(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return demo_state.status()


@demo_router.post("/scenario/{code}")
def run_demo_scenario(
    code: Literal["A", "B", "C", "D", "E", "F", "G"],
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    role = str(user.get("role", "viewer"))
    if role == "viewer":
        raise HTTPException(status_code=403, detail="Viewer role cannot trigger demo scenarios.")
    entry = demo_state.run_scenario(code, str(user.get("sub", "unknown")))
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=role,
        action="demo.scenario.run",
        resource="demo_mode",
        resource_id=entry["demoRunId"],
        result="SUCCESS",
        request_id=getattr(request.state, "request_id", ""),
        source_ip=request.client.host if request.client else "",
        detail=f"Ran isolated DEMO Scenario {code} ({entry['scenarioName']}).",
    )
    return entry


@demo_router.post("/reset")
def reset_demo(request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    res = demo_state.reset()
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=str(user.get("role", "unknown")),
        action="demo.reset",
        resource="demo_mode",
        resource_id="ALL",
        result="SUCCESS",
        request_id=getattr(request.state, "request_id", ""),
        source_ip=request.client.host if request.client else "",
        detail="Cleared in-memory evaluator demo state.",
    )
    return res
