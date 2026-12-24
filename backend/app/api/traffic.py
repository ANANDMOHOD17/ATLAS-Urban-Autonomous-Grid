from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..db import database as db
from ..security.auth import _verify_token, get_current_user, require_roles
from ..traffic.controller import signal_manager
from ..traffic.optimizer import DEFAULT_SIGNAL_CONFIG, forecast_traffic_baseline

traffic_mgmt_router = APIRouter(prefix="/api/traffic-mgmt", tags=["Phase 5 Adaptive Traffic Management"])


class DirectionConfigItem(BaseModel):
    direction: Literal["N", "S", "E", "W"]
    cameraId: Optional[str] = None
    priorityWeight: float = Field(default=1.0, ge=0.5, le=3.0)
    lanes: int = Field(default=2, ge=1, le=6)


class SignalConfigItem(BaseModel):
    minGreenSec: int = Field(default=15, ge=8, le=60)
    maxGreenSec: int = Field(default=60, ge=15, le=120)
    yellowSec: int = Field(default=3, ge=3, le=8)
    allRedSec: int = Field(default=2, ge=2, le=6)
    pedestrianSec: int = Field(default=10, ge=6, le=30)
    maxWaitFairnessSec: int = Field(default=90, ge=30, le=240)
    congestionMedThreshold: int = Field(default=4, ge=1, le=100)
    congestionHighThreshold: int = Field(default=8, ge=2, le=200)
    congestionCritThreshold: int = Field(default=14, ge=3, le=300)


class IntersectionUpsertRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=16)
    name: str = Field(..., min_length=2, max_length=120)
    zoneId: Optional[str] = None
    location: str = Field(default="", max_length=160)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    config: SignalConfigItem = Field(default_factory=SignalConfigItem)
    directions: List[DirectionConfigItem] = Field(default_factory=list)


class OverrideRequest(BaseModel):
    targetAxis: Literal["NS", "EW", "PED", "ALL_RED"]
    reason: str = Field(default="Manual operator override", max_length=200)


class EmergencyPriorityRequest(BaseModel):
    targetAxis: Literal["NS", "EW"]
    vehicleRef: str = Field(..., min_length=2, max_length=48)


@traffic_mgmt_router.get("/overview")
def get_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return signal_manager.get_overview()


@traffic_mgmt_router.get("/intersections")
def list_intersections(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {
        "mode": "SIMULATION_MODE",
        "hardwareConnected": False,
        "intersections": signal_manager.get_overview()["intersections"],
    }


@traffic_mgmt_router.get("/intersections/{intersection_id}")
def get_intersection(
    intersection_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    try:
        return signal_manager.get_intersection_state(intersection_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@traffic_mgmt_router.post("/intersections")
def create_or_update_intersection(
    body: IntersectionUpsertRequest,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    cfg = body.config.model_dump()
    if cfg["maxGreenSec"] < cfg["minGreenSec"]:
        raise HTTPException(status_code=400, detail="maxGreenSec must be >= minGreenSec.")
    if cfg["congestionHighThreshold"] <= cfg["congestionMedThreshold"]:
        raise HTTPException(status_code=400, detail="congestionHighThreshold must be > congestionMedThreshold.")
    if cfg["congestionCritThreshold"] <= cfg["congestionHighThreshold"]:
        raise HTTPException(status_code=400, detail="congestionCritThreshold must be > congestionHighThreshold.")
    if (body.latitude is None) != (body.longitude is None):
        raise HTTPException(status_code=400, detail="Provide both latitude and longitude, or leave both empty.")

    dirs = body.directions if body.directions else [
        DirectionConfigItem(direction=d) for d in ("N", "S", "E", "W")
    ]
    saved = db.upsert_intersection({
        "id": body.id.strip().upper(),
        "name": body.name,
        "zoneId": body.zoneId if body.zoneId and body.zoneId != "UNLOCATED" else None,
        "location": body.location,
        "latitude": body.latitude,
        "longitude": body.longitude,
        "config": {**DEFAULT_SIGNAL_CONFIG, **cfg},
        "directions": [d.model_dump() for d in dirs],
    })
    db.insert_signal_event(
        saved["id"],
        "CONFIG_UPDATED",
        "N/A",
        user["sub"],
        user["role"],
        f"Updated intersection '{saved['name']}' signal constraints & camera mappings.",
    )
    return {"intersection": signal_manager.get_intersection_state(saved["id"])}


@traffic_mgmt_router.get("/intersections/{intersection_id}/recommendations")
def get_recommendations(
    intersection_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    try:
        st = signal_manager.get_intersection_state(intersection_id)
        return st["recommendation"]
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@traffic_mgmt_router.post("/intersections/{intersection_id}/override")
def override_signal(
    intersection_id: str,
    body: OverrideRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        st = signal_manager.request_axis_override(
            intersection_id, body.targetAxis, user["sub"], user["role"], reason=body.reason
        )
        return {"intersection": st}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@traffic_mgmt_router.post("/intersections/{intersection_id}/emergency/request")
def request_emergency(
    intersection_id: str,
    body: EmergencyPriorityRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        req_obj = signal_manager.submit_emergency_request(
            intersection_id, body.targetAxis, body.vehicleRef, user["sub"], user["role"]
        )
        return {"emergencyRequest": req_obj}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@traffic_mgmt_router.post("/intersections/{intersection_id}/emergency/approve")
def approve_emergency(
    intersection_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        st = signal_manager.approve_emergency(intersection_id, user["sub"], user["role"])
        return {"intersection": st}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@traffic_mgmt_router.get("/alerts")
def get_congestion_alerts(
    intersection_id: Optional[str] = Query(default=None, alias="intersectionId"),
    limit: int = Query(default=80, ge=1, le=300),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"alerts": db.list_congestion_events(intersection_id=intersection_id, limit=limit)}


@traffic_mgmt_router.post("/alerts/{event_id}/acknowledge")
def ack_alert(
    event_id: int,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    ok = db.acknowledge_congestion_event(event_id)
    if not ok:
        raise HTTPException(status_code=404, detail=f"Alert {event_id} not found.")
    return {"ok": True}


@traffic_mgmt_router.get("/events")
def get_signal_events(
    intersection_id: Optional[str] = Query(default=None, alias="intersectionId"),
    limit: int = Query(default=80, ge=1, le=300),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"events": db.list_signal_events(intersection_id=intersection_id, limit=limit)}


@traffic_mgmt_router.get("/forecast")
def get_traffic_forecast(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return forecast_traffic_baseline(db.list_density_history(limit=80))


@traffic_mgmt_router.websocket("/ws")
async def ws_traffic_mgmt(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
    if not token:
        await ws.close(code=4401, reason="Authentication token required.")
        return
    try:
        _verify_token(token, "session")
    except HTTPException:
        await ws.close(code=4401, reason="Invalid or expired token.")
        return

    await ws.accept()
    try:
        while True:
            await ws.send_json(signal_manager.get_overview())
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
