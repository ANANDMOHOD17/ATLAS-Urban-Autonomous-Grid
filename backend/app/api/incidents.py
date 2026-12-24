from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from ..db import database as db
from ..emergency.corridor import corridor_manager
from ..incidents.detector import INCIDENT_CATEGORIES, anomaly_engine
from ..security.auth import _verify_token, get_current_user, require_roles

anomaly_router = APIRouter(prefix="/api/anomaly", tags=["Phase 7 Accident & Anomaly Detection"])


class ManualIncidentRequest(BaseModel):
    cameraId: str = Field(..., min_length=2, max_length=32)
    zoneId: Optional[str] = None
    locationLabel: str = Field(default="", max_length=120)
    category: Literal[
        "possible_accident",
        "stationary_vehicle",
        "wrong_way_driving",
        "road_blockage",
        "abnormal_congestion",
        "unusual_traffic_movement",
    ]
    severity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"] = "MEDIUM"
    summary: str = Field(..., min_length=4, max_length=300)
    recommendedAction: str = Field(default="Operator review required.", max_length=240)


class IncidentActionRequest(BaseModel):
    notes: str = Field(default="", max_length=300)
    assignedOperator: Optional[str] = None


class IncidentConfigRequest(BaseModel):
    allowedDirection: Optional[Literal["down", "up", "left", "right"]] = None
    stationarySeconds: float = Field(default=12.0, ge=3.0, le=300.0)
    blockageSeconds: float = Field(default=25.0, ge=5.0, le=600.0)
    congestionThreshold: int = Field(default=10, ge=2, le=200)
    cooldownSeconds: float = Field(default=30.0, ge=5.0, le=300.0)


class InitiateEmergencyFromIncidentRequest(BaseModel):
    vehicleCategory: Literal["ambulance", "fire_brigade", "police_vehicle", "other_emergency"] = "ambulance"
    vehicleLabel: str = Field(default="AMB-RESP", max_length=48)
    startNode: str = Field(default="J4")
    destinationNode: str = Field(default="HOSP")


def _build_overview() -> Dict[str, Any]:
    incidents = db.list_phase7_incidents(limit=200)
    by_cat = {c: 0 for c in INCIDENT_CATEGORIES}
    cam_counts: Dict[str, int] = {}
    for inc in incidents:
        if inc["category"] in by_cat:
            by_cat[inc["category"]] += 1
        cam_counts[inc["cameraId"]] = cam_counts.get(inc["cameraId"], 0) + 1

    return {
        "detectionMethod": anomaly_engine.DETECTION_METHOD,
        "methodDisclosure": (
            "Transparent rule-based trajectory/motion/density heuristic detector — NOT a trained deep-learning collision model."
        ),
        "summary": {
            "total": len(incidents),
            "pendingVerification": sum(1 for i in incidents if i["status"] in ("DETECTED", "PENDING_VERIFICATION")),
            "verified": sum(1 for i in incidents if i["status"] == "VERIFIED"),
            "falsePositives": sum(1 for i in incidents if i["status"] == "FALSE_POSITIVE"),
            "escalated": sum(1 for i in incidents if i["status"] == "ESCALATED"),
            "resolved": sum(1 for i in incidents if i["status"] == "RESOLVED"),
            "activeAccidents": sum(1 for i in incidents if i["category"] == "possible_accident" and i["status"] in ("PENDING_VERIFICATION", "VERIFIED", "ESCALATED")),
            "wrongWayAlerts": by_cat["wrong_way_driving"],
            "blockageAlerts": by_cat["road_blockage"],
            "congestionAlerts": by_cat["abnormal_congestion"],
        },
        "byCategory": by_cat,
        "byCamera": [{"cameraId": k, "count": v} for k, v in sorted(cam_counts.items())],
        "incidents": incidents[:80],
        "recentAudit": db.list_phase7_audit(limit=40),
        "timestamp": db.utc_now_iso(),
    }


@anomaly_router.get("/overview")
def get_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return _build_overview()


@anomaly_router.get("/incidents")
def list_incidents(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    category: Optional[str] = Query(default=None),
    camera_id: Optional[str] = Query(default=None, alias="cameraId"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"incidents": db.list_phase7_incidents(status_filter=status_filter, category=category, camera_id=camera_id)}


@anomaly_router.get("/incidents/{incident_id}")
def get_incident(
    incident_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    return {"incident": inc, "audit": db.list_phase7_audit(incident_id=incident_id, limit=40)}


@anomaly_router.post("/incidents")
def create_manual_incident(
    body: ManualIncidentRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    inc = db.insert_phase7_incident({
        "cameraId": body.cameraId.strip().upper(),
        "zoneId": body.zoneId,
        "locationLabel": body.locationLabel,
        "category": body.category,
        "severity": body.severity,
        "detectionMethod": "operator-manual",
        "status": "PENDING_VERIFICATION",
        "trackIds": [],
        "summary": body.summary,
        "recommendedAction": body.recommendedAction,
        "evidencePath": None,
        "evidenceStatus": "NONE",
    })
    db.insert_phase7_audit(inc["id"], "MANUAL_CREATED", user["sub"], user["role"], f"Logged {body.category}: {body.summary}")
    return {"incident": inc}


def _transition(incident_id: str, new_status: str, event_type: str, body: IncidentActionRequest, user: Dict[str, Any], extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    fields: Dict[str, Any] = {"status": new_status}
    if body.notes.strip():
        fields["notes"] = body.notes.strip()
    if body.assignedOperator:
        fields["assignedOperator"] = body.assignedOperator.strip()
    elif new_status in ("VERIFIED", "ESCALATED") and not inc.get("assignedOperator"):
        fields["assignedOperator"] = user["sub"]
    if extra:
        fields.update(extra)
    upd = db.update_phase7_incident(incident_id, fields)
    db.insert_phase7_audit(incident_id, event_type, user["sub"], user["role"], body.notes.strip() or f"Status transitioned to {new_status}.")
    return {"incident": upd}


@anomaly_router.post("/incidents/{incident_id}/verify")
def verify_incident(
    incident_id: str,
    body: IncidentActionRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    return _transition(incident_id, "VERIFIED", "INCIDENT_VERIFIED", body, user, {"verifiedAt": db.utc_now_iso()})


@anomaly_router.post("/incidents/{incident_id}/false-positive")
def mark_false_positive(
    incident_id: str,
    body: IncidentActionRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    return _transition(incident_id, "FALSE_POSITIVE", "MARKED_FALSE_POSITIVE", body, user)


@anomaly_router.post("/incidents/{incident_id}/assign")
def assign_incident(
    incident_id: str,
    body: IncidentActionRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    assignee = (body.assignedOperator or user["sub"]).strip()
    upd = db.update_phase7_incident(incident_id, {"assignedOperator": assignee, "notes": body.notes.strip() or inc.get("notes")})
    db.insert_phase7_audit(incident_id, "ASSIGNED", user["sub"], user["role"], f"Assigned to {assignee}.")
    return {"incident": upd}


@anomaly_router.post("/incidents/{incident_id}/escalate")
def escalate_incident(
    incident_id: str,
    body: IncidentActionRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    if inc["status"] not in ("VERIFIED", "ESCALATED"):
        raise HTTPException(status_code=400, detail="Only VERIFIED incidents may be escalated.")
    res = _transition(incident_id, "ESCALATED", "INCIDENT_ESCALATED", body, user)
    res["trafficRecommendation"] = (
        f"Phase 5 Advisory (SIMULATION): Consider diversion/restriction around Zone {inc.get('zoneId') or 'N/A'} "
        f"for verified {inc['category']}. Manual approval required before any signal change."
    )
    return res


@anomaly_router.post("/incidents/{incident_id}/resolve")
def resolve_incident(
    incident_id: str,
    body: IncidentActionRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    return _transition(incident_id, "RESOLVED", "INCIDENT_RESOLVED", body, user, {"resolvedAt": db.utc_now_iso()})


@anomaly_router.post("/incidents/{incident_id}/initiate-emergency")
def initiate_emergency(
    incident_id: str,
    body: InitiateEmergencyFromIncidentRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    if inc["status"] not in ("VERIFIED", "ESCALATED"):
        raise HTTPException(status_code=400, detail="Incident must be VERIFIED before initiating emergency response.")
    em = corridor_manager.create_request(
        {
            "vehicleCategory": body.vehicleCategory,
            "vehicleLabel": body.vehicleLabel,
            "source": "operator",
            "locationMode": "MANUAL",
            "startNode": body.startNode,
            "destinationNode": body.destinationNode,
            "verificationNote": f"Initiated from verified incident {incident_id} ({inc['category']}).",
        },
        user,
    )
    db.update_phase7_incident(incident_id, {"linkedEmergencyId": em["id"]})
    db.insert_phase7_audit(
        incident_id,
        "EMERGENCY_INITIATED",
        user["sub"],
        user["role"],
        f"Created Phase 6 emergency request {em['id']} (PENDING_VERIFICATION; no auto-dispatch).",
    )
    return {"incident": db.get_phase7_incident(incident_id), "emergencyRequest": em}


@anomaly_router.get("/incidents/{incident_id}/evidence")
def get_incident_evidence(
    incident_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator", "auditor")),
) -> Response:
    inc = db.get_phase7_incident(incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail=f"Incident '{incident_id}' not found.")
    data, status_tag = anomaly_engine.get_evidence_bytes(inc)
    db.insert_phase7_audit(
        incident_id,
        "EVIDENCE_ACCESSED",
        user["sub"],
        user["role"],
        f"Accessed anonymized incident evidence (status={status_tag}).",
    )
    if data is None:
        raise HTTPException(status_code=404, detail="No anonymized evidence frame stored for this incident.")
    return Response(
        content=data,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "no-store",
            "X-Atlas-Evidence-Status": status_tag,
        },
    )


@anomaly_router.get("/config/{camera_id}")
def get_cfg(camera_id: str, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"config": db.get_phase7_config(camera_id)}


@anomaly_router.put("/config/{camera_id}")
def save_cfg(
    camera_id: str,
    body: IncidentConfigRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    saved = db.save_phase7_config(camera_id, body.model_dump())
    return {"config": saved}


@anomaly_router.get("/audit")
def get_audit(
    incident_id: Optional[str] = Query(default=None, alias="incidentId"),
    limit: int = Query(default=120, ge=1, le=400),
    user: Dict[str, Any] = Depends(require_roles("admin", "auditor", "operator")),
) -> Dict[str, Any]:
    return {"audit": db.list_phase7_audit(incident_id=incident_id, limit=limit)}


@anomaly_router.websocket("/ws")
async def ws_anomaly(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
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
            await ws.send_json(_build_overview())
            await asyncio.sleep(1.5)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
