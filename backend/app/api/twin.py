"""Phase 13 Smart City Digital Twin & Traffic Simulation Router."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from ..db import database as db
from ..db import twin_db as tdb
from ..privacy.shield import privacy_shield
from ..security.auth import get_current_user, require_permission
from ..twin.sim_engine import compute_optimal_route, sim_manager

twin_router = APIRouter(prefix="/api/twin", tags=["Phase 13 Digital Twin & Traffic Simulation"])


def _audit(req: Request, user: Dict[str, Any], action: str, resource: str, res_id: str, detail: str) -> None:
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=str(user.get("role", "unknown")),
        action=action,
        resource=resource,
        resource_id=res_id,
        result="SUCCESS",
        request_id=getattr(req.state, "request_id", ""),
        source_ip=req.client.host if req.client else "",
        detail=detail,
    )


class RoadCreateRequest(BaseModel):
    roadId: str = Field(..., min_length=3, max_length=32)
    roadName: str = Field(..., min_length=2, max_length=100)
    startNode: str = Field(..., min_length=2, max_length=24)
    endNode: str = Field(..., min_length=2, max_length=24)
    axis: Literal["NS", "EW"] = "EW"
    lanes: int = Field(default=2, ge=1, le=8)
    direction: Literal["TWO_WAY", "ONE_WAY"] = "TWO_WAY"
    capacityVeh: int = Field(default=24, ge=4, le=200)
    speedLimitKmh: float = Field(default=50.0, ge=10.0, le=120.0)
    lengthM: float = Field(default=400.0, ge=20.0, le=10000.0)
    status: Literal["ACTIVE", "DISABLED", "CLOSED", "BLOCKED"] = "ACTIVE"
    cameraId: Optional[str] = None


class RoadUpdateRequest(BaseModel):
    roadName: Optional[str] = Field(default=None, min_length=2, max_length=100)
    lanes: Optional[int] = Field(default=None, ge=1, le=8)
    direction: Optional[Literal["TWO_WAY", "ONE_WAY"]] = None
    capacityVeh: Optional[int] = Field(default=None, ge=4, le=200)
    speedLimitKmh: Optional[float] = Field(default=None, ge=10.0, le=120.0)
    lengthM: Optional[float] = Field(default=None, ge=20.0, le=10000.0)
    status: Optional[Literal["ACTIVE", "DISABLED", "CLOSED", "BLOCKED"]] = None
    cameraId: Optional[str] = None


class NodeUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    signalMode: Optional[Literal["FIXED", "ADAPTIVE"]] = None
    pedestrianCrossing: Optional[bool] = None
    minGreenSec: Optional[int] = Field(default=None, ge=5, le=60)
    maxGreenSec: Optional[int] = Field(default=None, ge=10, le=120)
    nsGreenSec: Optional[int] = Field(default=None, ge=5, le=120)
    ewGreenSec: Optional[int] = Field(default=None, ge=5, le=120)
    yellowSec: Optional[int] = Field(default=None, ge=2, le=8)
    allRedSec: Optional[int] = Field(default=None, ge=1, le=6)
    cameraId: Optional[str] = None


class ScenarioCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: str = Field(default="", max_length=300)
    config: Dict[str, Any]


class SimStartRequest(BaseModel):
    name: str = Field(default="Live Twin Simulation", max_length=100)
    durationSec: int = Field(default=180, ge=30, le=900)
    arrivalRatePerSec: float = Field(default=0.45, ge=0.05, le=3.0)
    speedMult: float = Field(default=1.0, ge=0.5, le=4.0)
    nsGreenSec: int = Field(default=24, ge=10, le=90)
    ewGreenSec: int = Field(default=24, ge=10, le=90)
    signalMode: Literal["FIXED", "ADAPTIVE"] = "ADAPTIVE"
    closedRoadIds: List[str] = Field(default_factory=list)
    laneClosureRoadId: Optional[str] = None
    emergencyPriority: bool = False


class SimControlRequest(BaseModel):
    action: Literal["pause", "resume", "stop", "reset", "step", "speed"]
    steps: int = Field(default=5, ge=1, le=30)
    speedMult: Optional[float] = Field(default=None, ge=0.5, le=4.0)


class WhatIfCompareRequest(BaseModel):
    scenarios: List[Dict[str, Any]] = Field(..., min_length=1, max_length=6)


class RouteRequest(BaseModel):
    startNode: str
    endNode: str
    mode: Literal["shortest", "congestion_aware", "emergency"] = "shortest"
    closedRoadIds: List[str] = Field(default_factory=list)


# ============================================================================
# 1. Digital Twin Overview (Real Infrastructure + Live Freshness + Sim State)
# ============================================================================
@twin_router.get("/overview")
def twin_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    nodes = tdb.list_nodes()
    roads = tdb.list_roads()
    cams = db.list_cameras()
    ps = privacy_shield.get_overall_status()
    conn_check = tdb.validate_network_connectivity()
    now_utc = datetime.now(timezone.utc)

    # Freshness check on real camera density samples (no stale data marked LIVE!)
    cam_meta: List[Dict[str, Any]] = []
    with db._DB_LOCK:
        conn = db._connect()
        try:
            for c in cams:
                last_s = conn.execute(
                    "SELECT density_level, vehicle_count, timestamp FROM traffic_density_samples WHERE camera_id = ? ORDER BY timestamp DESC LIMIT 1",
                    (c["id"],),
                ).fetchone()
                freshness = "UNAVAILABLE"
                if last_s and last_s["timestamp"]:
                    try:
                        ts_dt = datetime.fromisoformat(str(last_s["timestamp"]).replace("Z", "+00:00"))
                        age = (now_utc - ts_dt).total_seconds()
                        freshness = "LIVE" if age <= 60 else "STALE"
                    except ValueError:
                        freshness = "STALE"
                cam_meta.append({
                    "cameraId": c["id"],
                    "cameraName": c["camera_name"],
                    "zoneId": c["zone_id"],
                    "status": c["status"],
                    "privacyShieldActive": bool(ps.get("privacyShieldActive")),
                    "freshness": freshness,
                    "vehicleCount": last_s["vehicle_count"] if last_s else None,
                    "densityLevel": last_s["density_level"] if last_s else "UNKNOWN",
                    "lastDataAt": last_s["timestamp"] if last_s else None,
                })
        finally:
            conn.close()

    return {
        "summary": {
            "totalNodes": len(nodes),
            "intersections": sum(1 for n in nodes if n["nodeType"] == "intersection"),
            "totalRoads": len(roads),
            "activeRoads": sum(1 for r in roads if r["status"] == "ACTIVE"),
            "camerasLinked": len(cams),
            "networkValid": conn_check["valid"],
            "privacyShieldActive": bool(ps.get("privacyShieldActive")),
        },
        "nodes": nodes,
        "roads": roads,
        "cameras": cam_meta,
        "connectivity": conn_check,
        "simulation": sim_manager.get_snapshot(),
        "dataPolicy": "Real infrastructure metadata and simulated vehicles/results are strictly separated. No commands are sent to physical traffic signals.",
    }


# ============================================================================
# 2. Road Network & Intersection Configuration
# ============================================================================
@twin_router.get("/network/validate")
def validate_network(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return tdb.validate_network_connectivity()


@twin_router.get("/roads")
def list_roads(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"roads": tdb.list_roads(), "connectivity": tdb.validate_network_connectivity()}


@twin_router.post("/roads", status_code=status.HTTP_201_CREATED)
def add_road(body: RoadCreateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    if body.startNode.upper() == body.endNode.upper():
        raise HTTPException(status_code=400, detail="Start node and end node must be different.")
    nodes = {n["nodeId"] for n in tdb.list_nodes()}
    if body.startNode.upper() not in nodes or body.endNode.upper() not in nodes:
        raise HTTPException(status_code=400, detail=f"Unknown node(s). Valid: {', '.join(sorted(nodes))}")
    if any(r["roadId"] == body.roadId.upper() for r in tdb.list_roads()):
        raise HTTPException(status_code=409, detail=f"Road ID '{body.roadId.upper()}' already exists.")
    created = tdb.create_road(body.model_dump())
    _audit(request, user, "twin.road.create", "dt_roads", created["roadId"], f"{created['startNode']}->{created['endNode']} ({created['lanes']} lanes)")
    return {"road": created, "connectivity": tdb.validate_network_connectivity()}


@twin_router.put("/roads/{road_id}")
def edit_road(road_id: str, body: RoadUpdateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    upd = tdb.update_road(road_id.upper(), {k: v for k, v in body.model_dump().items() if v is not None})
    if not upd:
        raise HTTPException(status_code=404, detail=f"Road '{road_id}' not found.")
    _audit(request, user, "twin.road.update", "dt_roads", road_id.upper(), f"status={upd['status']}, lanes={upd['lanes']}")
    return {"road": upd, "connectivity": tdb.validate_network_connectivity()}


@twin_router.delete("/roads/{road_id}")
def remove_road(road_id: str, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    ok = tdb.delete_road(road_id.upper())
    if not ok:
        raise HTTPException(status_code=404, detail=f"Road '{road_id}' not found.")
    _audit(request, user, "twin.road.delete", "dt_roads", road_id.upper(), "Removed road from digital twin.")
    return {"ok": True, "deletedId": road_id.upper(), "connectivity": tdb.validate_network_connectivity()}


@twin_router.get("/nodes")
def list_nodes(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"nodes": tdb.list_nodes()}


@twin_router.put("/nodes/{node_id}")
def edit_node(node_id: str, body: NodeUpdateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    upd = tdb.update_node(node_id.upper(), {k: v for k, v in body.model_dump().items() if v is not None})
    if not upd:
        raise HTTPException(status_code=404, detail=f"Node '{node_id}' not found.")
    _audit(request, user, "twin.node.update", "dt_nodes", node_id.upper(), f"mode={upd['signalMode']}, ns={upd['nsGreenSec']}s, ew={upd['ewGreenSec']}s")
    return {"node": upd}


# ============================================================================
# 3. Route Optimization Simulation
# ============================================================================
@twin_router.post("/route")
def route_plan(body: RouteRequest, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    try:
        return compute_optimal_route(
            body.startNode,
            body.endNode,
            mode=body.mode,
            closed_road_ids=set(x.upper() for x in body.closedRoadIds),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ============================================================================
# 4. Scenarios, Live Playback Simulation & What-If Analysis
# ============================================================================
@twin_router.get("/scenarios")
def get_scenarios(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"scenarios": tdb.list_scenarios()}


@twin_router.post("/scenarios", status_code=status.HTTP_201_CREATED)
def create_scenario(body: ScenarioCreateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    sc = tdb.save_scenario(body.name, body.description, body.config, str(user.get("sub", "unknown")))
    _audit(request, user, "twin.scenario.create", "dt_scenarios", sc["scenarioId"], body.name)
    return {"scenario": sc}


@twin_router.get("/simulation/state")
def get_sim_state(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return sim_manager.get_snapshot()


@twin_router.post("/simulation/start")
def start_sim(body: SimStartRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    try:
        snap = sim_manager.start_session(body.model_dump(), str(user.get("sub", "unknown")))
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    _audit(request, user, "twin.simulation.start", "dt_sim_sessions", str(snap.get("sessionId")), body.name)
    return snap


@twin_router.post("/simulation/control")
def control_sim(body: SimControlRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    snap = sim_manager.control(body.action, steps=body.steps, speed_mult=body.speedMult)
    if body.action in ("stop", "reset"):
        _audit(request, user, f"twin.simulation.{body.action}", "dt_sim_sessions", str(snap.get("sessionId") or "none"), f"t={snap['simTimeSec']}s")
    return snap


@twin_router.post("/what-if/compare")
def compare_what_if(body: WhatIfCompareRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("traffic.configure"))) -> Dict[str, Any]:
    res = sim_manager.compare_scenarios(body.scenarios, str(user.get("sub", "unknown")))
    _audit(request, user, "twin.what_if.compare", "dt_sim_results", res["comparisonGroup"], f"Compared {len(res['results'])} scenario(s).")
    return res


@twin_router.get("/history")
def get_sim_history(limit: int = Query(default=30, ge=1, le=100), user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return tdb.list_sim_history(limit=limit)
