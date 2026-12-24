from __future__ import annotations

import asyncio
from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from ..db import database as db
from ..privacy.shield import FACE_MODEL_META, PLATE_MODEL_META, privacy_shield
from ..security.auth import _verify_token, get_current_user, require_roles

privacy_router = APIRouter(prefix="/api/privacy", tags=["Phase 4 Privacy Shield"])


class PrivacyConfigUpdateRequest(BaseModel):
    scopeId: str = Field(default="GLOBAL", min_length=1, max_length=32)
    faceEnabled: bool = True
    plateEnabled: bool = True
    method: Literal["blur", "pixelate", "both"] = "both"
    blurStrength: int = Field(default=3, ge=1, le=5)
    faceConfThreshold: float = Field(default=0.55, ge=0.2, le=0.95)
    plateConfThreshold: float = Field(default=0.25, ge=0.1, le=0.95)
    failSafeEnabled: bool = True


class SimulateFailureRequest(BaseModel):
    active: bool


@privacy_router.get("/status")
def privacy_status(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    st = privacy_shield.get_overall_status()
    # Attach recent privacy audit events & latest errors (metadata only — ZERO images/plates)
    st["recentEvents"] = db.list_privacy_audit_events(limit=25)
    st["recentErrors"] = [
        e for e in db.list_privacy_audit_events(limit=40) if e["eventType"] in ("FAILSAFE_TRIGGERED", "MODEL_ERROR", "DISABLE_ATTEMPT_BLOCKED")
    ][:12]
    return st


@privacy_router.get("/cameras/{camera_id}/status")
def privacy_camera_status(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    overall = privacy_shield.get_overall_status()
    cam = next((c for c in overall["cameras"] if c["cameraId"] == cid), None)
    if not cam:
        return {
            "cameraId": cid,
            "status": "OFFLINE",
            "framesProcessed": 0,
            "facesAnonymized": 0,
            "platesAnonymized": 0,
            "failures": 0,
            "failsafeFrames": 0,
            "lastTotalLatencyMs": 0.0,
            "avgTotalLatencyMs": 0.0,
            "lastError": None,
            "lastSuccessAt": None,
        }
    return cam


@privacy_router.get("/config")
def get_privacy_cfg(
    scope: str = Query(default="GLOBAL"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"config": db.get_privacy_config(scope)}


@privacy_router.put("/config")
def update_privacy_cfg(
    body: PrivacyConfigUpdateRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    scope = body.scopeId.strip().upper()
    # Strict privacy RBAC: ordinary operators CANNOT disable face/plate anonymization or fail-safe!
    disabling_protection = (not body.faceEnabled) or (not body.plateEnabled) or (not body.failSafeEnabled)
    if disabling_protection and user["role"] != "admin":
        db.insert_privacy_audit_event(
            camera_id=None if scope == "GLOBAL" else scope,
            event_type="DISABLE_ATTEMPT_BLOCKED",
            status="WARNING",
            error_detail="Operator attempted to disable Privacy Shield protection (blocked by RBAC).",
            model_version=f"yunet-{FACE_MODEL_META['version']}+plate-{PLATE_MODEL_META['version']}",
            actor=user["sub"],
            role=user["role"],
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operators cannot disable face anonymization, plate anonymization, or fail-safe protection. Admin authorization required.",
        )

    saved = db.save_privacy_config(scope, body.model_dump(), updated_by=user["sub"])
    db.insert_privacy_audit_event(
        camera_id=None if scope == "GLOBAL" else scope,
        event_type="CONFIG_UPDATED",
        status="ACTIVE" if (saved["faceEnabled"] and saved["plateEnabled"]) else "WARNING",
        error_detail=None,
        model_version=f"yunet-{FACE_MODEL_META['version']}+plate-{PLATE_MODEL_META['version']}",
        actor=user["sub"],
        role=user["role"],
    )
    return {"config": saved}


@privacy_router.get("/audit")
def get_privacy_audit(
    limit: int = Query(default=100, ge=1, le=500),
    camera_id: Optional[str] = Query(default=None, alias="cameraId"),
    event_type: Optional[str] = Query(default=None, alias="eventType"),
    user: Dict[str, Any] = Depends(require_roles("admin", "auditor", "operator")),
) -> Dict[str, Any]:
    return {"events": db.list_privacy_audit_events(limit=limit, camera_id=camera_id, event_type=event_type)}


@privacy_router.post("/simulate-failure")
def simulate_privacy_failure(
    body: SimulateFailureRequest,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    """Admin-only diagnostic toggle to test fail-safe video withholding without exposing raw pixels."""
    privacy_shield._force_simulate_failure = bool(body.active)
    db.insert_privacy_audit_event(
        camera_id=None,
        event_type="FAILSAFE_DIAGNOSTIC" if body.active else "FAILSAFE_CLEARED",
        status="ERROR" if body.active else "ACTIVE",
        error_detail="Admin triggered fail-safe test mode." if body.active else "Admin cleared fail-safe test mode.",
        model_version=f"yunet-{FACE_MODEL_META['version']}+plate-{PLATE_MODEL_META['version']}",
        actor=user["sub"],
        role=user["role"],
    )
    return {"simulatedFailureActive": privacy_shield._force_simulate_failure}


@privacy_router.websocket("/ws")
async def ws_privacy(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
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
            payload = privacy_shield.get_overall_status()
            payload["recentEvents"] = db.list_privacy_audit_events(limit=20)
            payload["recentErrors"] = [
                e for e in payload["recentEvents"] if e["eventType"] in ("FAILSAFE_TRIGGERED", "MODEL_ERROR", "DISABLE_ATTEMPT_BLOCKED")
            ][:10]
            await ws.send_json(payload)
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
