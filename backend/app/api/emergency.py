from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..db import database as db
from ..emergency.corridor import corridor_manager
from ..emergency.detector import emergency_detector
from ..emergency.router import ROAD_NODES, plan_emergency_route
from ..security.auth import _verify_token, get_current_user, require_roles
from ..traffic.controller import signal_manager

emergency_router = APIRouter(prefix="/api/emergency", tags=["Phase 6 Emergency & Green Corridor"])


class CreateEmergencyRequest(BaseModel):
    vehicleCategory: Literal["ambulance", "fire_brigade", "police_vehicle", "other_emergency"]
    vehicleLabel: str = Field(..., min_length=2, max_length=48)
    source: Literal["ai_cctv", "operator", "dispatch"] = "operator"
    sourceCameraId: Optional[str] = None
    trackId: Optional[int] = None
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    locationMode: Literal["SIMULATED", "MANUAL", "GPS"] = "MANUAL"
    startNode: str = Field(..., min_length=2, max_length=24)
    destinationNode: Optional[str] = Field(default="HOSP", max_length=24)
    verificationNote: Optional[str] = Field(default=None, max_length=240)


class VerifyRejectRequest(BaseModel):
    note: str = Field(default="", max_length=240)


class ProposeCorridorRequest(BaseModel):
    destinationNode: Optional[str] = None
    closedRoads: List[str] = Field(default_factory=list)


class RoutePreviewRequest(BaseModel):
    startNode: str
    destinationNode: str
    closedRoads: List[str] = Field(default_factory=list)


@emergency_router.get("/overview")
def get_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return corridor_manager.get_overview()


@emergency_router.get("/detector/status")
def get_detector_status(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return emergency_detector.get_status()


@emergency_router.get("/nodes")
def get_route_nodes(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"nodes": list(ROAD_NODES.values()), "disclosure": "Logical ATLAS graph (SIMULATION — NOT live GPS)."}


@emergency_router.post("/route/preview")
def preview_route(
    body: RoutePreviewRequest,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    try:
        ints = {i["id"]: i for i in signal_manager.get_overview()["intersections"]}
        return plan_emergency_route(body.startNode, body.destinationNode, ints, closed_roads=body.closedRoads)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.get("/requests")
def list_requests(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"requests": db.list_emergency_requests()}


@emergency_router.post("/requests")
def create_request(
    body: CreateEmergencyRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        em = corridor_manager.create_request(body.model_dump(), user)
        return {"request": em}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.post("/requests/{emergency_id}/verify")
def verify_request(
    emergency_id: str,
    body: VerifyRejectRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        return {"request": corridor_manager.verify_emergency(emergency_id, body.note, user)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.post("/requests/{emergency_id}/reject")
def reject_request(
    emergency_id: str,
    body: VerifyRejectRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        return {"request": corridor_manager.reject_emergency(emergency_id, body.note, user)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.post("/requests/{emergency_id}/complete")
def complete_request(
    emergency_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        return {"request": corridor_manager.complete_emergency(emergency_id, user)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@emergency_router.post("/requests/{emergency_id}/corridor")
def propose_corridor(
    emergency_id: str,
    body: ProposeCorridorRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        cor = corridor_manager.propose_corridor(
            emergency_id, body.destinationNode, body.closedRoads, user
        )
        return {"corridor": cor}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.get("/corridors")
def list_corridors(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"corridors": db.list_green_corridors()}


@emergency_router.post("/corridors/{corridor_id}/approve")
def approve_corridor(
    corridor_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        return {"corridor": corridor_manager.approve_and_activate_corridor(corridor_id, user)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.post("/corridors/{corridor_id}/cancel")
def cancel_corridor(
    corridor_id: str,
    body: VerifyRejectRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    try:
        return {"corridor": corridor_manager.cancel_corridor(corridor_id, body.note, user)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@emergency_router.get("/notifications")
def list_notifications(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"notifications": db.list_emergency_notifications(limit=60)}


@emergency_router.post("/notifications/{notif_id}/ack")
def ack_notification(
    notif_id: int,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    ok = db.ack_emergency_notification(notif_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"ok": True}


@emergency_router.get("/events")
def list_events(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"events": db.list_emergency_events(limit=100)}


@emergency_router.websocket("/ws")
async def ws_emergency(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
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
            await ws.send_json(corridor_manager.get_overview())
            await asyncio.sleep(1.2)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
