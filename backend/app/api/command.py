"""Phase 11 Centralized Command Center, Notifications & Real-Time WebSocket Router."""
from __future__ import annotations

import asyncio
import csv
import io
import threading
import time
from typing import Any, Dict, List, Literal, Optional, Set, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from ..ai.edge_pipeline import edge_pipeline
from ..command.event_engine import (
    command_engine,
    event_visible_to_permissions,
    external_channels_status,
)
from ..db import command_db as cdb
from ..db import database as db
from ..emergency.corridor import corridor_manager
from ..federated.coordinator import fl_coordinator
from ..maintenance.monitor import maintenance_monitor
from ..privacy.shield import privacy_shield
from ..security.auth import _verify_token, get_current_user, require_permission
from ..services.video_capture import capture_manager
from ..traffic.controller import signal_manager

command_router = APIRouter(prefix="/api/command", tags=["Phase 11 Centralized Command Center"])

# Phase 16 role-isolated short-TTL cache for /api/command/overview (never shares data across roles!)
_OVERVIEW_CACHE_TTL_SEC = 3.0
_overview_cache: Dict[Tuple[str, Tuple[str, ...]], Tuple[float, Dict[str, Any]]] = {}
_overview_cache_lock = threading.Lock()


def invalidate_overview_cache() -> None:
    with _overview_cache_lock:
        _overview_cache.clear()


def _user_perms(user: Dict[str, Any]) -> Set[str]:
    return set(db.get_effective_permissions(str(user.get("role", "viewer"))))


def _audit(req: Optional[Request], user: Dict[str, Any], action: str, resource: str, res_id: str, result: str, detail: str) -> None:
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=str(user.get("role", "unknown")),
        action=action,
        resource=resource,
        resource_id=res_id,
        result=result,
        request_id=getattr(req.state, "request_id", "") if req else "",
        source_ip=req.client.host if (req and req.client) else "",
        detail=detail,
    )


def _csv_safe(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


# ============================================================================
# Schemas
# ============================================================================
class EventIngestRequest(BaseModel):
    sourceModule: str = Field(..., min_length=2, max_length=40)
    eventType: str = Field(..., min_length=2, max_length=80)
    severity: Literal["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"] = "INFO"
    title: str = Field(..., min_length=3, max_length=180)
    description: str = Field(default="", max_length=600)
    category: Optional[str] = Field(default=None, max_length=64)
    resourceType: str = Field(default="", max_length=40)
    resourceId: str = Field(default="", max_length=64)
    correlationId: str = Field(default="", max_length=80)
    dedupKey: str = Field(default="", max_length=180)
    isTest: bool = False
    cooldownSeconds: int = Field(default=120, ge=0, le=3600)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class NotificationPrefsRequest(BaseModel):
    enabledCategories: List[str]
    minSeverity: Literal["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"] = "INFO"
    inAppEnabled: bool = True
    emailEnabled: bool = False
    smsEnabled: bool = False
    pushEnabled: bool = False
    emailAddress: str = Field(default="", max_length=120)


class EscalationRuleUpdateRequest(BaseModel):
    afterMinutes: int = Field(..., ge=1, le=1440)
    targetRole: str = Field(..., min_length=2, max_length=48)
    escalatedSeverity: Literal["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]
    message: str = Field(default="", max_length=300)
    enabled: bool = True


class AssignmentUpdateRequest(BaseModel):
    resourceType: Literal["incident", "emergency", "camera", "device", "security_event"]
    resourceId: str = Field(..., min_length=1, max_length=80)
    assignedTo: Optional[str] = Field(default=None, max_length=64)
    priority: Optional[Literal["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]] = None
    statusOverride: Optional[str] = Field(default=None, max_length=40)
    note: Optional[str] = Field(default=None, max_length=400)


# ============================================================================
# 1. Centralized Command Center Overview
# ============================================================================
@command_router.get("/overview")
def get_command_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    perms = _user_perms(user)
    cache_key = (str(user.get("role", "viewer")), tuple(sorted(perms)))
    now_mono = time.monotonic()
    with _overview_cache_lock:
        hit = _overview_cache.get(cache_key)
        if hit and (now_mono - hit[0]) < _OVERVIEW_CACHE_TTL_SEC:
            return hit[1]

    cameras = db.list_cameras()
    online_cams = sum(1 for c in cameras if c.get("status") == "ONLINE")
    offline_cams = sum(1 for c in cameras if c.get("status") in ("OFFLINE", "ERROR", "UNAUTHORIZED"))

    maint_ov = maintenance_monitor.get_overview()
    devices = maint_ov.get("devices", []) if isinstance(maint_ov, dict) else []
    active_devs = sum(1 for d in devices if d.get("status") in ("Online", "ONLINE", "Healthy", "HEALTHY"))
    offline_devs = max(0, len(devices) - active_devs)

    ai_workers = edge_pipeline.list_worker_snapshots()
    active_ai_nodes = sum(1 for w in ai_workers if w.get("running"))

    incidents = db.list_phase7_incidents(limit=150)
    active_incidents = [i for i in incidents if i.get("status") not in ("RESOLVED", "CLOSED", "FALSE_POSITIVE", "REJECTED")]
    pending_accidents = [
        i for i in active_incidents
        if "ACCIDENT" in str(i.get("category", "")).upper() and i.get("status") in ("DETECTED", "PENDING", "PENDING_VERIFICATION", "OPEN", "NEW")
    ]

    emergencies = db.list_emergency_requests()
    active_emergencies = [e for e in emergencies if e.get("status") not in ("COMPLETED", "CANCELLED", "REJECTED")]

    maint_alerts = db.list_maintenance_alerts(limit=150)
    active_maint_alerts = [a for a in maint_alerts if a.get("status") not in ("RESOLVED", "CLOSED", "DISMISSED")]

    sec_events = db.list_security_events(limit=150) if "security_events.view" in perms else []
    crit_sec = [s for s in sec_events if s.get("severity") == "CRITICAL" and s.get("status") not in ("RESOLVED", "CLOSED", "FALSE_POSITIVE")]

    traffic_ov = signal_manager.get_overview()
    intersections = traffic_ov.get("intersections", []) if isinstance(traffic_ov, dict) else []
    high_cong = sum(1 for i in intersections if str(i.get("densityLevel", "")).upper() in ("HIGH", "CRITICAL"))
    traffic_condition = "CRITICAL" if high_cong >= 2 else ("HIGH" if high_cong == 1 else ("UNKNOWN" if not intersections else "NORMAL"))

    health_checks = command_engine.get_cached_health()
    by_name = {h["serviceName"]: h["status"] for h in health_checks}
    all_statuses = list(by_name.values())
    overall_status = (
        "Offline" if "Offline" in all_statuses
        else "Degraded" if "Degraded" in all_statuses
        else "Operational" if all_statuses
        else "Unknown"
    )

    ev_data = cdb.list_events(limit=60)
    visible_events = [e for e in ev_data["events"] if event_visible_to_permissions(e, perms)][:25]
    notif_stats = cdb.list_notifications(limit=1)

    payload = {
        "kpis": {
            "totalCameras": len(cameras),
            "onlineCameras": online_cams,
            "offlineCameras": offline_cams,
            "activeEdgeDevices": active_devs,
            "offlineEdgeDevices": offline_devs,
            "activeAiNodes": active_ai_nodes,
            "trafficCondition": traffic_condition,
            "activeIncidents": len(active_incidents),
            "pendingAccidents": len(pending_accidents),
            "activeEmergencies": len(active_emergencies),
            "activeMaintenanceAlerts": len(active_maint_alerts),
            "criticalSecurityAlerts": len(crit_sec) if "security_events.view" in perms else None,
            "unreadNotifications": notif_stats["unreadCount"],
        },
        "operationalStatus": {
            "overall": overall_status,
            "cctv": by_name.get("CCTV Streaming Service", "Unknown"),
            "edgeAi": by_name.get("Edge AI Inference", "Unknown"),
            "privacyShield": by_name.get("Privacy Shield", "Unknown"),
            "federatedLearning": by_name.get("Federated Learning Coordinator", "Unknown"),
            "trafficManagement": by_name.get("Traffic Signal Controller", "Unknown"),
            "emergencyManagement": by_name.get("Emergency Coordinator", "Unknown"),
            "maintenance": by_name.get("Maintenance Monitor", "Unknown"),
            "cybersecurity": "Operational" if ("security_events.view" in perms or True) else "Unknown",
        },
        "recentActivity": visible_events,
        "wsClientsConnected": command_engine.get_ws_client_count(),
        "externalChannels": external_channels_status(),
        "role": user.get("role"),
        "timestamp": db.utc_now_iso(),
    }
    with _overview_cache_lock:
        if len(_overview_cache) > 32:
            _overview_cache.clear()
        _overview_cache[cache_key] = (now_mono, payload)
    return payload


# ============================================================================
# 2. Unified Events (List, Controlled Ingest, Acknowledge)
# ============================================================================
@command_router.get("/events")
def get_events(
    category: str = Query(default="ALL"),
    sourceModule: str = Query(default="ALL"),
    severity: str = Query(default="ALL"),
    eventStatus: str = Query(default="ALL", alias="status"),
    search: str = Query(default=""),
    limit: int = Query(default=80, ge=1, le=300),
    offset: int = Query(default=0, ge=0),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    perms = _user_perms(user)
    data = cdb.list_events(
        category=category,
        source_module=sourceModule,
        severity=severity,
        status=eventStatus,
        search=search,
        limit=limit,
        offset=offset,
    )
    filtered = [e for e in data["events"] if event_visible_to_permissions(e, perms)]
    return {"events": filtered, "total": data["total"], "visibleCount": len(filtered)}


@command_router.post("/events/ingest", status_code=status.HTTP_201_CREATED)
def ingest_event(
    body: EventIngestRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    role = str(user.get("role", "viewer"))
    if role not in ("admin", "security_admin", "traffic_admin", "ai_engineer", "maintenance_engineer", "operator"):
        raise HTTPException(status_code=403, detail="Your role cannot ingest command-center events.")
    res = command_engine.publish_event(
        source_module=body.sourceModule,
        event_type=body.eventType,
        severity=body.severity,
        title=body.title,
        description=body.description,
        category=body.category,
        resource_type=body.resourceType,
        resource_id=body.resourceId,
        correlation_id=body.correlationId,
        dedup_key=body.dedupKey,
        metadata=body.metadata,
        is_test=body.isTest,
        cooldown_seconds=body.cooldownSeconds,
    )
    _audit(
        request, user, "command.event.ingest", "cc_event",
        str((res.get("event") or {}).get("eventId", "")), "SUCCESS",
        f"Ingested {'TEST ' if body.isTest else ''}{body.sourceModule}/{body.eventType} ({body.severity}).",
    )
    invalidate_overview_cache()
    return res


@command_router.post("/events/{event_id}/acknowledge")
def ack_event(
    event_id: str,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    role = str(user.get("role", "viewer"))
    if role == "viewer" or role == "auditor":
        raise HTTPException(status_code=403, detail="Read-only roles cannot acknowledge events.")
    ev = cdb.acknowledge_event(event_id, str(user.get("sub", "unknown")))
    if not ev:
        raise HTTPException(status_code=404, detail=f"Event '{event_id}' not found.")
    _audit(request, user, "command.event.acknowledge", "cc_event", event_id, "SUCCESS", f"Acknowledged by {user.get('sub')}.")
    invalidate_overview_cache()
    return {"event": ev}


# ============================================================================
# 3. Unified Notification Center & Preferences
# ============================================================================
@command_router.get("/notifications")
def list_notifs(
    category: str = Query(default="ALL"),
    severity: str = Query(default="ALL"),
    readFilter: str = Query(default="ALL"),
    search: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=300),
    offset: int = Query(default=0, ge=0),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    perms = _user_perms(user)
    is_read_val = True if readFilter == "READ" else (False if readFilter == "UNREAD" else None)
    data = cdb.list_notifications(
        category=category,
        severity=severity,
        is_read=is_read_val,
        search=search,
        limit=limit,
        offset=offset,
    )
    visible = [
        n for n in data["notifications"]
        if event_visible_to_permissions({"sourceModule": "", "category": n["category"]}, perms)
    ]
    return {
        "notifications": visible,
        "total": data["total"],
        "unreadCount": sum(1 for n in visible if not n["isRead"]),
        "categories": cdb.DEFAULT_NOTIFICATION_CATEGORIES,
        "deliveryHistory": cdb.list_delivery_history(limit=25),
        "externalChannels": external_channels_status(),
    }


@command_router.post("/notifications/{notification_id}/read")
def mark_read(notification_id: str, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    n = cdb.set_notification_read(notification_id, True)
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"notification": n}


@command_router.post("/notifications/{notification_id}/unread")
def mark_unread(notification_id: str, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    n = cdb.set_notification_read(notification_id, False)
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    return {"notification": n}


@command_router.post("/notifications/mark-all-read")
def mark_all_read(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    count = cdb.mark_all_notifications_read()
    return {"ok": True, "updatedCount": count}


@command_router.get("/notifications/preferences")
def get_prefs(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {
        "preferences": cdb.get_notification_prefs(user["sub"]),
        "allCategories": cdb.DEFAULT_NOTIFICATION_CATEGORIES,
        "externalChannels": external_channels_status(),
    }


@command_router.put("/notifications/preferences")
def save_prefs(body: NotificationPrefsRequest, request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    saved = cdb.save_notification_prefs(user["sub"], body.model_dump())
    _audit(request, user, "command.notifications.prefs", "cc_notification_prefs", user["sub"], "SUCCESS", f"Updated notification preferences (min={saved['minSeverity']}).")
    return {"preferences": saved}


# ============================================================================
# 4. Escalation Rules
# ============================================================================
@command_router.get("/escalation-rules")
def get_esc_rules(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"rules": cdb.list_escalation_rules()}


@command_router.put("/escalation-rules/{rule_id}")
def put_esc_rule(
    rule_id: str,
    body: EscalationRuleUpdateRequest,
    request: Request,
    user: Dict[str, Any] = Depends(require_permission("security_settings.manage")),
) -> Dict[str, Any]:
    upd = cdb.update_escalation_rule(rule_id, body.model_dump())
    if not upd:
        raise HTTPException(status_code=404, detail=f"Rule '{rule_id}' not found.")
    _audit(request, user, "command.escalation.update", "cc_escalation_rules", rule_id, "SUCCESS", f"after={upd['afterMinutes']}m -> {upd['escalatedSeverity']} ({upd['targetRole']}).")
    return {"rule": upd}


@command_router.post("/escalations/evaluate")
def run_escalations(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    items = cdb.evaluate_escalations()
    return {"escalatedCount": len(items), "escalated": items}


# ============================================================================
# 5. Unified Incidents & Operator Assignments
# ============================================================================
@command_router.get("/incidents/unified")
def get_unified_incidents(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    perms = _user_perms(user)
    assignments = cdb.get_assignments_map()
    unified: List[Dict[str, Any]] = []

    def _attach_assign(rtype: str, rid: str, default_prio: str) -> Dict[str, Any]:
        a = assignments.get(f"{rtype}:{rid}", {})
        return {
            "assignedTo": a.get("assignedTo"),
            "priority": a.get("priority", default_prio),
            "statusOverride": a.get("statusOverride"),
            "notes": a.get("notes", []),
            "updatedBy": a.get("updatedBy"),
        }

    # Phase 7 accidents & anomalies
    if "incidents.view" in perms or "audit_logs.view" in perms:
        for inc in db.list_phase7_incidents(limit=60):
            rid = str(inc.get("incidentId") or inc.get("id") or "")
            sev = str(inc.get("severity", "MEDIUM")).upper()
            cam_ref = inc.get("cameraId") or inc.get("camera_id")
            zone_ref = inc.get("zoneId") or inc.get("zone_id")
            unified.append({
                "key": f"incident:{rid}",
                "resourceType": "incident",
                "resourceId": rid,
                "sourceModule": "incidents",
                "category": inc.get("category", "Incident"),
                "title": f"{inc.get('category', 'Incident')} · {cam_ref or zone_ref or rid}",
                "status": inc.get("status", "DETECTED"),
                "severity": sev,
                "relatedCamera": cam_ref,
                "relatedDevice": None,
                "timestamp": inc.get("detectedAt") or inc.get("createdAt") or inc.get("created_at"),
                **_attach_assign("incident", rid, sev),
            })

        for em in db.list_emergency_requests():
            rid = str(em.get("emergencyId") or em.get("id") or "")
            sev = "CRITICAL" if em.get("status") in ("VERIFIED", "ACTIVE") else "HIGH"
            unified.append({
                "key": f"emergency:{rid}",
                "resourceType": "emergency",
                "resourceId": rid,
                "sourceModule": "emergency",
                "category": "Emergency Response",
                "title": f"{em.get('vehicleType') or em.get('vehicle_category') or 'Emergency'} · {em.get('startLocation') or em.get('start_node') or rid} → {em.get('destination') or em.get('destination_node') or 'TBD'}",
                "status": em.get("status", "DETECTED"),
                "severity": sev,
                "relatedCamera": em.get("cameraId") or em.get("source_camera_id"),
                "relatedDevice": None,
                "timestamp": em.get("createdAt") or em.get("created_at"),
                **_attach_assign("emergency", rid, sev),
            })

    # Cameras with errors/offline
    if "cameras.view" in perms or "audit_logs.view" in perms:
        for cam in db.list_cameras():
            if cam.get("status") in ("ERROR", "UNAUTHORIZED"):
                rid = cam["id"]
                sev = "HIGH" if cam["status"] == "UNAUTHORIZED" else "MEDIUM"
                cname = cam.get("camera_name") or cam.get("cameraName") or rid
                unified.append({
                    "key": f"camera:{rid}",
                    "resourceType": "camera",
                    "resourceId": rid,
                    "sourceModule": "cctv",
                    "category": "Camera Failure",
                    "title": f"{cname} ({cam['status']})",
                    "status": cam["status"],
                    "severity": sev,
                    "relatedCamera": rid,
                    "relatedDevice": cam.get("edge_device_id") or cam.get("edgeDeviceId"),
                    "timestamp": cam.get("updated_at") or cam.get("updatedAt"),
                    **_attach_assign("camera", rid, sev),
                })

    # Maintenance alerts
    if "maintenance.view" in perms:
        for ma in db.list_maintenance_alerts(limit=40):
            if ma.get("status") in ("RESOLVED", "CLOSED", "DISMISSED"):
                continue
            rid = str(ma.get("alertId") or ma.get("id") or "")
            did = ma.get("deviceId") or ma.get("device_id")
            sev = str(ma.get("severity", "MEDIUM")).upper()
            unified.append({
                "key": f"device:{rid}",
                "resourceType": "device",
                "resourceId": rid,
                "sourceModule": "maintenance",
                "category": "Device Maintenance",
                "title": f"{did}: {ma.get('title') or ma.get('alertType') or ma.get('category')}",
                "status": ma.get("status", "OPEN"),
                "severity": sev,
                "relatedCamera": None,
                "relatedDevice": did,
                "timestamp": ma.get("createdAt") or ma.get("timestamp"),
                **_attach_assign("device", rid, sev),
            })

    # Security events
    if "security_events.view" in perms:
        for se in db.list_security_events(limit=40):
            if se.get("status") in ("RESOLVED", "CLOSED", "FALSE_POSITIVE"):
                continue
            rid = str(se.get("eventId") or se.get("id") or "")
            sev = str(se.get("severity", "MEDIUM")).upper()
            unified.append({
                "key": f"security_event:{rid}",
                "resourceType": "security_event",
                "resourceId": rid,
                "sourceModule": "security",
                "category": f"Security: {se.get('category')}",
                "title": f"{se.get('actor') or 'system'} — {se.get('description', '')[:80]}",
                "status": se.get("status", "NEW"),
                "severity": sev,
                "relatedCamera": None,
                "relatedDevice": None,
                "timestamp": se.get("timestamp") or se.get("createdAt"),
                **_attach_assign("security_event", rid, sev),
            })

    prio_rank = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3, "INFO": 4}
    unified.sort(key=lambda x: (prio_rank.get(str(x.get("priority", "MEDIUM")), 2), str(x.get("timestamp", ""))), reverse=False)
    return {"incidents": unified, "total": len(unified)}


@command_router.post("/assignments")
def update_assignment(
    body: AssignmentUpdateRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    role = str(user.get("role", "viewer"))
    if role in ("viewer", "auditor"):
        raise HTTPException(status_code=403, detail="Read-only roles cannot assign incidents or add operator notes.")
    updated = cdb.upsert_assignment(
        body.resourceType,
        body.resourceId,
        assigned_to=body.assignedTo,
        priority=body.priority,
        status_override=body.statusOverride,
        note=body.note,
        actor=str(user.get("sub", "unknown")),
    )
    _audit(
        request, user, "command.incident.assign", body.resourceType, body.resourceId, "SUCCESS",
        f"assigned={body.assignedTo}, priority={body.priority}, note={'yes' if body.note else 'no'}.",
    )
    return {"assignment": updated}


# ============================================================================
# 6. Map Resources (STRICTLY Real Configured Coordinates — Zero Invented GPS)
# ============================================================================
@command_router.get("/map-resources")
def get_map_resources(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    located: List[Dict[str, Any]] = []
    unlocated: List[Dict[str, Any]] = []
    for cam in db.list_cameras():
        item = {
            "id": cam["id"],
            "name": cam.get("camera_name") or cam.get("cameraName") or cam["id"],
            "type": "camera",
            "status": cam["status"],
            "zoneId": cam.get("zone_id") or cam.get("zoneId"),
            "location": cam.get("location"),
            "latitude": cam.get("latitude"),
            "longitude": cam.get("longitude"),
            "updatedAt": cam.get("updated_at") or cam.get("updatedAt"),
            "alerts": 1 if cam["status"] in ("ERROR", "UNAUTHORIZED") else 0,
        }
        if cam.get("latitude") is not None and cam.get("longitude") is not None:
            located.append(item)
        else:
            unlocated.append(item)

    for inter in db.list_intersections():
        item_i = {
            "id": inter["id"],
            "name": inter.get("name", inter["id"]),
            "type": "intersection",
            "status": inter.get("controllerMode") or inter.get("controllerStatus", "SIMULATION_MODE"),
            "zoneId": inter.get("zoneId"),
            "location": inter.get("location"),
            "latitude": inter.get("latitude"),
            "longitude": inter.get("longitude"),
            "updatedAt": inter.get("updatedAt"),
            "alerts": 0,
        }
        if item_i["latitude"] is not None and item_i["longitude"] is not None:
            located.append(item_i)
        else:
            unlocated.append(item_i)

    for dev in (maintenance_monitor.get_overview().get("devices", []) or []):
        unlocated.append({
            "id": dev.get("deviceId", "EDGE"),
            "name": dev.get("deviceName") or dev.get("deviceId", "Edge Node"),
            "type": "edge_device",
            "status": dev.get("status", "UNKNOWN"),
            "zoneId": None,
            "location": "Configured Edge Host",
            "latitude": None,
            "longitude": None,
            "updatedAt": dev.get("lastHeartbeat"),
            "alerts": 0,
        })

    return {
        "located": located,
        "unlocated": unlocated,
        "coordinatePolicy": "Only verified/configured lat/lon coordinates are plotted. No GPS coordinates are invented.",
    }


# ============================================================================
# 7. Combined Camera & Traffic + Emergency Views
# ============================================================================
@command_router.get("/camera-traffic-overview")
def get_camera_traffic_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    ps = privacy_shield.get_overall_status()
    workers = {w["cameraId"]: w for w in edge_pipeline.list_worker_snapshots()}
    cams = []
    for c in db.list_cameras():
        w = workers.get(c["id"], {})
        cams.append({
            "id": c["id"],
            "name": c.get("camera_name") or c.get("cameraName") or c["id"],
            "zoneId": c.get("zone_id") or c.get("zoneId"),
            "status": c["status"],
            "streamType": c.get("camera_type") or c.get("cameraType") or "demo_camera",
            "aiRunning": bool(w.get("running")),
            "vehicleCount": w.get("activeVehicles", 0),
            "densityLevel": w.get("densityLevel", "UNKNOWN"),
            "privacyShieldActive": bool(ps.get("privacyShieldActive")),
        })
    traffic_ov = signal_manager.get_overview()
    return {
        "cameras": cams,
        "intersections": traffic_ov.get("intersections", []),
        "signalMode": traffic_ov.get("mode", "SIMULATION_MODE"),
        "privacyShieldActive": bool(ps.get("privacyShieldActive")),
    }


@command_router.get("/emergency-overview")
def get_emergency_overview(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    ov = corridor_manager.get_overview()
    return {
        "requests": db.list_emergency_requests(),
        "corridors": db.list_green_corridors(),
        "coordinator": ov,
        "safetyNotice": "Manual authorized operator verification & signal state-machine safety rules remain strictly enforced. No automatic public dispatch occurs.",
    }


# ============================================================================
# 8. System Health Monitoring (Real Backend Dependency Checks)
# ============================================================================
@command_router.get("/health")
def get_system_health(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    services = command_engine.get_cached_health()
    return {
        "services": services,
        "history": cdb.list_service_health_history(limit=60),
        "externalChannels": external_channels_status(),
    }


@command_router.post("/health/check")
def run_health_check_now(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    services = command_engine.check_all_services()
    return {"services": services, "checkedAt": db.utc_now_iso()}


# ============================================================================
# 9. Operational Reporting & Safe CSV Export
# ============================================================================
@command_router.get("/reports")
def get_reports(
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    category: str = Query(default="ALL"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    perms = _user_perms(user)
    ev_data = cdb.list_events(category=category, date_from=dateFrom, date_to=dateTo, limit=500)
    evs = [e for e in ev_data["events"] if event_visible_to_permissions(e, perms)]
    by_cat: Dict[str, int] = {}
    by_sev: Dict[str, int] = {"INFO": 0, "LOW": 0, "MEDIUM": 0, "HIGH": 0, "CRITICAL": 0}
    for e in evs:
        by_cat[e["category"]] = by_cat.get(e["category"], 0) + 1
        by_sev[e["severity"]] = by_sev.get(e["severity"], 0) + 1
    cams = db.list_cameras()
    return {
        "generatedAt": db.utc_now_iso(),
        "dateFrom": dateFrom,
        "dateTo": dateTo,
        "totalEvents": len(evs),
        "byCategory": by_cat,
        "bySeverity": by_sev,
        "cameraAvailability": {
            "total": len(cams),
            "online": sum(1 for c in cams if c["status"] == "ONLINE"),
            "offline": sum(1 for c in cams if c["status"] != "ONLINE"),
        },
        "incidentCount": len(db.list_phase7_incidents(limit=200)),
        "emergencyCount": len(db.list_emergency_requests()),
        "maintenanceAlertCount": len(db.list_maintenance_alerts(limit=200)),
        "flRoundsCount": len(db.list_fl_rounds()),
        "securityEventCount": len(db.list_security_events(limit=200)) if "security_events.view" in perms else None,
        "rows": evs[:120],
        "dataNote": "All figures derive directly from stored SQLite records. Unavailable metrics return null.",
    }


@command_router.get("/reports/export.csv")
def export_report_csv(
    request: Request,
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    category: str = Query(default="ALL"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Response:
    perms = _user_perms(user)
    ev_data = cdb.list_events(category=category, date_from=dateFrom, date_to=dateTo, limit=500)
    evs = [e for e in ev_data["events"] if event_visible_to_permissions(e, perms)]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["event_id", "created_at", "source_module", "category", "event_type", "severity", "resource_id", "status", "is_test", "title", "description"])
    for e in evs:
        w.writerow([
            _csv_safe(e["eventId"]), _csv_safe(e["createdAt"]), _csv_safe(e["sourceModule"]),
            _csv_safe(e["category"]), _csv_safe(e["eventType"]), _csv_safe(e["severity"]),
            _csv_safe(e["resourceId"]), _csv_safe(e["status"]), _csv_safe(e["isTest"]),
            _csv_safe(e["title"]), _csv_safe(e["description"]),
        ])
    _audit(request, user, "command.report.export_csv", "cc_events", category, "SUCCESS", f"Exported {len(evs)} command-center event row(s) to CSV.")
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=atlas_command_report.csv", "Cache-Control": "no-store"},
    )


# ============================================================================
# 10. Authenticated, RBAC-Filtered Real-Time WebSocket Stream
# ============================================================================
@command_router.websocket("/ws")
async def command_ws(ws: WebSocket, token: Optional[str] = Query(default=None), since: Optional[str] = Query(default=None)) -> None:
    raw_token = token
    if not raw_token:
        auth_h = ws.headers.get("authorization", "")
        if auth_h.lower().startswith("bearer "):
            raw_token = auth_h[7:].strip()
    if not raw_token:
        await ws.close(code=4401)
        return
    try:
        user = _verify_token(raw_token, "session")
    except HTTPException:
        await ws.close(code=4401)
        return

    perms = set(db.get_effective_permissions(str(user.get("role", "viewer"))))
    await ws.accept()
    command_engine.register_ws(ws, str(user.get("sub")), str(user.get("role")), perms)
    try:
        await ws.send_json({
            "type": "connected",
            "username": user.get("sub"),
            "role": user.get("role"),
            "replay": command_engine.get_replay_events(perms, since_event_id=since),
            "timestamp": db.utc_now_iso(),
        })
        while True:
            try:
                msg = await asyncio.wait_for(ws.receive_text(), timeout=25.0)
                if msg == "ping":
                    await ws.send_json({"type": "pong", "timestamp": db.utc_now_iso()})
            except asyncio.TimeoutError:
                await ws.send_json({"type": "heartbeat", "timestamp": db.utc_now_iso()})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        command_engine.unregister_ws(ws)
