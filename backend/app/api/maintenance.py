from __future__ import annotations

import asyncio
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..db import database as db
from ..maintenance.monitor import maintenance_monitor
from ..security.auth import _verify_token, get_current_user, require_roles

maintenance_router = APIRouter(prefix="/api/maintenance", tags=["Phase 9 Predictive Maintenance & Health"])


class HeartbeatRequest(BaseModel):
    deviceId: str = Field(..., min_length=2, max_length=48)
    status: str = Field(default="ONLINE", max_length=24)
    modelVersion: str = Field(default="", max_length=32)
    notes: str = Field(default="", max_length=160)


class MaintenanceConfigRequest(BaseModel):
    intervalSec: float = Field(default=15.0, ge=10.0, le=120.0)
    cpuWarn: float = Field(default=85.0, ge=20.0, le=100.0)
    ramWarn: float = Field(default=88.0, ge=20.0, le=100.0)
    ramCrit: float = Field(default=94.0, ge=30.0, le=100.0)
    diskWarn: float = Field(default=85.0, ge=20.0, le=99.0)
    latencyWarnMs: float = Field(default=250.0, ge=20.0, le=5000.0)
    heartbeatTimeoutSec: float = Field(default=60.0, ge=15.0, le=600.0)
    cooldownSec: float = Field(default=120.0, ge=10.0, le=1800.0)


@maintenance_router.get("/overview")
def get_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return maintenance_monitor.get_overview()


@maintenance_router.post("/collect-now")
def collect_now(user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    return maintenance_monitor.collect_once()


@maintenance_router.get("/devices/{device_id}/history")
def get_device_history(
    device_id: str,
    limit: int = Query(default=60, ge=1, le=300),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"deviceId": device_id, "history": db.list_device_metrics(device_id, limit=limit)}


@maintenance_router.post("/heartbeat")
def record_heartbeat(
    body: HeartbeatRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    hb = db.upsert_device_heartbeat(body.deviceId, body.status, body.modelVersion, body.notes)
    return {"heartbeat": hb}


@maintenance_router.get("/alerts")
def list_alerts(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"alerts": db.list_maintenance_alerts(limit=100)}


@maintenance_router.post("/alerts/{alert_id}/ack")
def ack_alert(alert_id: str, user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    upd = db.update_maintenance_alert(alert_id, "ACKNOWLEDGED", user["sub"])
    if not upd:
        raise HTTPException(status_code=404, detail=f"Alert '{alert_id}' not found.")
    db.insert_maintenance_audit("ALERT_ACKNOWLEDGED", user["sub"], user["role"], f"Acknowledged {alert_id}.", upd["deviceId"])
    return {"alert": upd}


@maintenance_router.post("/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str, user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    upd = db.update_maintenance_alert(alert_id, "RESOLVED", user["sub"])
    if not upd:
        raise HTTPException(status_code=404, detail=f"Alert '{alert_id}' not found.")
    db.insert_maintenance_audit("ALERT_RESOLVED", user["sub"], user["role"], f"Resolved {alert_id}.", upd["deviceId"])
    return {"alert": upd}


@maintenance_router.get("/config")
def get_cfg(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"config": db.get_maintenance_config()}


@maintenance_router.put("/config")
def save_cfg(body: MaintenanceConfigRequest, user: Dict[str, Any] = Depends(require_roles("admin"))) -> Dict[str, Any]:
    if body.ramCrit <= body.ramWarn:
        raise HTTPException(status_code=400, detail="ramCrit must be > ramWarn.")
    saved = db.save_maintenance_config(body.model_dump())
    db.insert_maintenance_audit("CONFIG_UPDATED", user["sub"], user["role"], "Updated predictive maintenance thresholds.")
    return {"config": saved}


@maintenance_router.get("/audit")
def list_audit(user: Dict[str, Any] = Depends(require_roles("admin", "auditor"))) -> Dict[str, Any]:
    return {"audit": db.list_maintenance_audit(limit=100)}


@maintenance_router.websocket("/ws")
async def ws_maintenance(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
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
            await ws.send_json(maintenance_monitor.get_overview())
            await asyncio.sleep(2.0)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
