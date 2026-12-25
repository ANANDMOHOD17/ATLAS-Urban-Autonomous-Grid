from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Set

from fastapi import FastAPI, Header, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

logging.basicConfig(
    level=os.getenv("ATLAS_LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("atlas.backend")

from .api.ai import ai_router
from .api.analytics import analytics_router
from .api.cameras import auth_router, cameras_router
from .api.command import command_router
from .api.demo import demo_router
from .api.emergency import emergency_router
from .api.federated import fl_router
from .api.incidents import anomaly_router
from .api.maintenance import maintenance_router
from .api.ops import ops_router
from .api.privacy import privacy_router
from .api.security import security_router
from .api.traffic import traffic_mgmt_router
from .api.twin import twin_router
from .security.middleware import SecurityHardeningMiddleware
from .ai.edge_pipeline import edge_pipeline
from .emergency.corridor import corridor_manager
from .federated.coordinator import fl_coordinator
from .maintenance.monitor import maintenance_monitor
from .privacy.shield import privacy_shield
from .traffic.controller import signal_manager
from .command.event_engine import command_engine
from .db import analytics_db as adb
from .db import command_db as cdb
from .db import database as db
from .db import twin_db as tdb
from .schemas import AssistantQuery, AssistantResponse, SimulationSnapshot
from .services.camera_health import health_monitor
from .services.intelligence import AtlasIntelligenceEngine
from .services.step6 import (
    FederatedLearningService,
    PrivacyAuditService,
    RecommendationService,
    SmartGridService,
    normalize_role,
    parse_safe_command,
    ZONE_MAP,
)
from .services.external import ExternalDataService
from .services.video_capture import capture_manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    cdb.init_command_db()
    adb.init_analytics_db()
    tdb.init_twin_db()
    privacy_shield.load_models()
    fl_coordinator.bootstrap()
    health_monitor.start()
    signal_manager.start()
    corridor_manager.start()
    maintenance_monitor.start()
    command_engine.set_event_loop(asyncio.get_running_loop())
    command_engine.start()
    yield
    command_engine.stop()
    maintenance_monitor.stop()
    corridor_manager.stop()
    signal_manager.stop()
    edge_pipeline.stop_all()
    health_monitor.stop()
    capture_manager.stop_all()


app = FastAPI(
    title="ATLAS – Urban Autonomous Grid Intelligence API",
    version="5.6.0",
    description="Complete Phases 1–16 Privacy-Preserving Edge AI for Industrial & Civic Automation (Optimized & Handover Build).",
    lifespan=lifespan,
)

# Attach middleware instance on app.state so /api/ops/telemetry can read real latency stats
class _TelemetryHookMiddleware(SecurityHardeningMiddleware):
    def __init__(self, app_ref, **kwargs):
        super().__init__(app_ref, **kwargs)
        app.state.security_middleware = self

app.add_middleware(_TelemetryHookMiddleware, rate_limit_per_min=240, login_limit_per_min=20)

cors_origins = [
    o.strip()
    for o in os.getenv(
        "ATLAS_CORS_ORIGINS",
        "https://anandmohod17.github.io,http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if o.strip()
]

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Atlas-Role", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)

app.include_router(auth_router)
app.include_router(cameras_router)
app.include_router(ai_router)
app.include_router(privacy_router)
app.include_router(traffic_mgmt_router)
app.include_router(emergency_router)
app.include_router(anomaly_router)
app.include_router(fl_router)
app.include_router(maintenance_router)
app.include_router(security_router)
app.include_router(command_router)
app.include_router(analytics_router)
app.include_router(twin_router)
app.include_router(ops_router)
app.include_router(demo_router)

engine = AtlasIntelligenceEngine()
audit_service = PrivacyAuditService()
smart_grid = SmartGridService()
federated = FederatedLearningService()
rec_service = RecommendationService()
external_data = ExternalDataService()
active_surges: dict = {"A": False, "B": False, "C": False, "D": False}
intelligence_clients: Set[WebSocket] = set()


async def broadcast_overview() -> None:
    if not intelligence_clients:
        return
    payload = engine.get_overview()
    dead: Set[WebSocket] = set()
    for ws in intelligence_clients:
        try:
            await ws.send_json(payload)
        except Exception:
            dead.add(ws)
    for ws in dead:
        intelligence_clients.discard(ws)


@app.get("/health")
def health_root() -> dict:
    return health()


@app.get("/api/health")
def health() -> dict:
    ps = privacy_shield.get_overall_status()
    return {
        "status": "ok",
        "service": "atlas-intelligence-backend",
        "version": "5.6.0",
        "cameraModule": "phase2-enabled",
        "edgeAiModule": "phase3-enabled",
        "privacyShieldModule": "phase4-enabled",
        "trafficMgmtModule": "phase5-enabled",
        "emergencyModule": "phase6-enabled",
        "anomalyModule": "phase7-enabled",
        "flModule": "phase8-enabled",
        "maintenanceModule": "phase9-enabled",
        "securityModule": "phase10-enabled",
        "commandCenterModule": "phase11-enabled",
        "analyticsModule": "phase12-enabled",
        "digitalTwinModule": "phase13-enabled",
        "opsModule": "phase14-enabled",
        "demoModule": "phase15-enabled",
        "privacyShieldActive": ps["privacyShieldActive"],
        "assistantMode": "llm" if os.getenv("OPENAI_API_KEY") else "rule-based",
        "hasSimulationData": engine.latest is not None,
    }


@app.post("/api/simulation/state")
async def ingest_simulation_state(snapshot: SimulationSnapshot) -> dict:
    engine.ingest_snapshot(snapshot)
    await broadcast_overview()
    return {"accepted": True, "observations": len(engine.traffic_history)}


@app.get("/api/traffic/current")
def traffic_current() -> dict:
    return engine.get_traffic_current()


@app.get("/api/traffic/history")
def traffic_history() -> dict:
    return {"dataType": "LIVE SIMULATION", "history": list(engine.traffic_history)}


@app.get("/api/traffic/forecast")
def traffic_forecast() -> dict:
    return engine.get_traffic_forecast()


@app.get("/api/environment/current")
def env_current() -> dict:
    return engine.get_env_current()


@app.get("/api/environment/history")
def env_history() -> dict:
    return {"dataType": "SIMULATED DATA", "history": list(engine.env_history)}


@app.get("/api/environment/forecast")
def env_forecast() -> dict:
    return engine.get_env_forecast()


@app.get("/api/energy/current")
def energy_current() -> dict:
    return engine.get_energy_current()


@app.get("/api/energy/history")
def energy_history() -> dict:
    return {"dataType": "SIMULATION MODEL", "history": list(engine.energy_history)}


@app.get("/api/energy/forecast")
def energy_forecast() -> dict:
    return engine.get_energy_forecast()


@app.get("/api/infrastructure/status")
def infra_status() -> dict:
    return engine.get_infrastructure_status()


@app.get("/api/infrastructure/alerts")
def infra_alerts() -> dict:
    return {"dataType": "SIMULATED DATA", "alerts": engine.get_infrastructure_status()["alerts"]}


@app.get("/api/incidents")
def list_incidents() -> dict:
    return {"dataType": "SIMULATED / RULE-BASED", "incidents": [i.model_dump() for i in engine.incidents]}


@app.post("/api/incidents/{incident_id}/acknowledge")
def acknowledge_incident(incident_id: str) -> dict:
    inc = engine.acknowledge_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")
    return {"incident": inc.model_dump()}


@app.post("/api/incidents/{incident_id}/resolve")
def resolve_incident(incident_id: str) -> dict:
    inc = engine.resolve_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")
    return {"incident": inc.model_dump()}


@app.get("/api/intelligence/overview")
def intelligence_overview() -> dict:
    return engine.get_overview()


@app.post("/api/assistant/query", response_model=AssistantResponse)
def assistant_query(body: AssistantQuery, x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    ql = body.question.lower()
    # Step 6 role-aware smart grid / federated / privacy answers
    if "federated" in ql or "round" in ql or "privacy budget" in ql:
        st = federated.get_status()
        return {
            "answer": f"Federated AI is at Round {st['roundNumber']} (model {st['modelVersion']}), evaluated global accuracy {st['globalAccuracy']}% across {st['evalSamples']} samples. Simulated privacy budget spent: {st['epsilonSpent']}/{st['epsilonBudget']} ε.",
            "mode": "rule-based",
            "groundedSources": ["FederatedLearningService (Demo)"],
            "timestamp": st["lastSync"] or "baseline",
        }
    if "transformer" in ql or "smart grid" in ql or "meter" in ql:
        sg = smart_grid.get_summary(active_surges, engine.latest.cityTimeHours if engine.latest else 21.5)
        return {
            "answer": f"Smart Grid (simulated) load is {sg['totalLoadKw']} kW / {sg['totalCapacityKw']} kW ({sg['loadPct']}%). Transformers: {sg['warningCount']} WARNING, {sg['faultCount']} FAULT. Role '{role}' access strictly enforced.",
            "mode": "rule-based",
            "groundedSources": ["SmartGridService (Simulated)"],
            "timestamp": "live",
        }
    return engine.answer_question(body.question)


# ============================================================================
# STEP 6 ENDPOINTS: COMMANDS, RECOMMENDATIONS, SMART GRID, FED AI, PRIVACY
# ============================================================================
@app.post("/api/assistant/command")
def assistant_command(body: AssistantQuery, x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    parsed = parse_safe_command(body.question)
    audit_service.record(role, f"command:{parsed['action']}", "SYSTEM", "ALLOWED" if parsed["supported"] else "BLOCKED", parsed["message"])
    return {"role": role, **parsed}


@app.get("/api/recommendations")
def get_recommendations() -> dict:
    total_q = sum(j.queueNS + j.queueEW for j in engine.latest.junctions.values()) if engine.latest else 0
    hour = engine.latest.cityTimeHours if engine.latest else 21.5
    sg = smart_grid.get_summary(active_surges, hour)
    mode = engine.latest.signalMode if engine.latest else "adaptive"
    return {
        "dataType": "RULE-BASED / SIMULATED",
        "recommendations": rec_service.generate(total_q, active_surges, sg["warningCount"] + sg["faultCount"], mode),
    }


@app.post("/api/recommendations/{rec_id}/approve")
def approve_rec(rec_id: str) -> dict:
    return rec_service.decide(rec_id, "approved")


@app.post("/api/recommendations/{rec_id}/reject")
def reject_rec(rec_id: str) -> dict:
    return rec_service.decide(rec_id, "rejected")


@app.post("/api/smart-grid/surges")
def sync_surges(payload: dict) -> dict:
    for z in ("A", "B", "C", "D"):
        if z in payload:
            active_surges[z] = bool(payload[z])
    return {"activeSurges": active_surges}


@app.get("/api/smart-grid/summary")
def sg_summary() -> dict:
    hour = engine.latest.cityTimeHours if engine.latest else 21.5
    return smart_grid.get_summary(active_surges, hour)


@app.get("/api/smart-grid/transformers")
def sg_transformers() -> dict:
    hour = engine.latest.cityTimeHours if engine.latest else 21.5
    return {"dataType": "SIMULATION MODEL", "transformers": smart_grid.get_transformers(active_surges, hour)}


@app.get("/api/smart-grid/meters")
def sg_meters(x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    return smart_grid.get_meters_for_role(role, active_surges, audit_service)


@app.get("/api/smart-grid/load-history")
def sg_history() -> dict:
    return {"dataType": "SIMULATION MODEL", "history": list(smart_grid.load_history)}


@app.get("/api/federated/status")
def fed_status() -> dict:
    return federated.get_status()


@app.get("/api/federated/rounds")
def fed_rounds() -> dict:
    return {"rounds": federated.rounds_history}


@app.post("/api/federated/run-round")
def fed_run_round(x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    res = federated.run_round()
    audit_service.record(
        role,
        "federated.run_round",
        "ALL",
        "ALLOWED" if res.get("ok") else "BLOCKED",
        f"Round {res.get('roundNumber', '-')}: {res.get('encryption', 'error')} FedAvg sync",
    )
    return res


@app.get("/api/privacy/check-cctv")
def check_cctv(zone: str = Query("A"), x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    z = zone.upper()
    if role == "central-admin":
        audit_service.record(role, f"cctv.feed.{z}", z, "BLOCKED", "Central Admin prohibited from raw camera feeds.")
        return {"allowed": False, "role": role, "zone": z, "reason": "PRIVACY ENFORCED — Central Admin aggregated only."}
    allowed_z = ZONE_MAP[role]
    allowed = allowed_z == z
    audit_service.record(
        role,
        f"cctv.feed.{z}",
        z,
        "ALLOWED" if allowed else "BLOCKED",
        f"Role {role} {'authorized' if allowed else 'denied'} for Zone {z} CCTV.",
    )
    return {
        "allowed": allowed,
        "role": role,
        "zone": z,
        "reason": "Authorized" if allowed else "PRIVACY ENFORCED — Cross-zone CCTV locked.",
    }


@app.get("/api/privacy/audit")
def privacy_audit(
    role: str = Query("all"),
    zone: str = Query("all"),
    decision: str = Query("all"),
) -> dict:
    return {"logs": audit_service.query(role=role, zone=zone, decision=decision)}


@app.get("/api/privacy/permissions")
def privacy_permissions(x_atlas_role: str = Header(default="central-admin")) -> dict:
    role = normalize_role(x_atlas_role)
    return {
        "role": role,
        "isAdmin": role == "central-admin",
        "allowedZone": None if role == "central-admin" else ZONE_MAP[role],
        "canViewRawMeters": role != "central-admin",
        "canViewRawCCTV": role != "central-admin",
    }


# ============================================================================
# STEP 7 ENDPOINTS: EXTERNAL WEATHER, AIR QUALITY, TRAFFIC & PROVIDER STATUS
# ============================================================================
@app.get("/api/external/providers")
def ext_providers() -> dict:
    return external_data.get_providers_status()


@app.get("/api/external/weather")
def ext_weather(
    lat: float = Query(default=12.9716, ge=-90, le=90),
    lon: float = Query(default=77.5946, ge=-180, le=180),
    force: bool = Query(default=False),
) -> dict:
    return external_data.get_weather(lat=lat, lon=lon, force=force)


@app.get("/api/external/air-quality")
def ext_air_quality(
    lat: float = Query(default=12.9716, ge=-90, le=90),
    lon: float = Query(default=77.5946, ge=-180, le=180),
    force: bool = Query(default=False),
) -> dict:
    return external_data.get_air_quality(lat=lat, lon=lon, force=force)


@app.get("/api/external/traffic")
def ext_traffic() -> dict:
    return external_data.get_traffic_status()


@app.websocket("/ws/simulation")
async def ws_simulation(ws: WebSocket) -> None:
    await ws.accept()
    try:
        while True:
            raw = await ws.receive_json()
            snap = SimulationSnapshot.model_validate(raw)
            engine.ingest_snapshot(snap)
            await broadcast_overview()
    except WebSocketDisconnect:
        return
    except Exception:
        await ws.close(code=1011)


@app.websocket("/ws/intelligence")
async def ws_intelligence(ws: WebSocket) -> None:
    await ws.accept()
    intelligence_clients.add(ws)
    try:
        await ws.send_json(engine.get_overview())
        while True:
            await asyncio.sleep(5)
    except WebSocketDisconnect:
        intelligence_clients.discard(ws)
    except Exception:
        intelligence_clients.discard(ws)
