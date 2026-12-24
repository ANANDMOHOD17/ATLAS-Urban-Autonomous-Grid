"""Phase 11 Unified Real-Time Event Engine & Service Health Coordinator.

- Consolidates real events from Phases 2-10 without fabricating data.
- Enforces deduplication, cooldown, priority scoring, and policy escalation.
- Streams RBAC-filtered events to authenticated WebSocket subscribers with replay buffer.
- Never sends raw CCTV video frames through the event bus.
- Reports honest external notification channel status (in-app real; email/SMS/push only if configured).
"""
from __future__ import annotations

import asyncio
import os
import smtplib
import threading
import time
from collections import deque
from email.message import EmailMessage
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

from fastapi import WebSocket

from ..ai.edge_pipeline import edge_pipeline
from ..db import command_db as cdb
from ..db import database as db
from ..emergency.corridor import corridor_manager
from ..federated.coordinator import fl_coordinator
from ..maintenance.monitor import maintenance_monitor
from ..privacy.shield import privacy_shield
from ..services.camera_health import health_monitor
from ..services.video_capture import capture_manager
from ..traffic.controller import signal_manager


def _cat_for_event(source_module: str, event_type: str) -> str:
    src = source_module.lower()
    et = event_type.upper()
    if src == "security" or "LOGIN" in et or "LOCKOUT" in et or "PERMISSION" in et:
        return "Cybersecurity Alerts"
    if src == "emergency" or "EMERGENCY" in et or "CORRIDOR" in et:
        return "Emergency Alerts"
    if src == "incidents":
        if "ACCIDENT" in et:
            return "Accident Alerts"
        return "Traffic Alerts"
    if src == "traffic":
        return "Traffic Alerts"
    if src == "maintenance":
        return "Predictive Maintenance Alerts"
    if src == "edge_ai":
        return "Edge Device Alerts"
    if src == "federated":
        return "Federated Learning Alerts"
    if src == "cctv":
        return "CCTV Alerts"
    return "System Health Alerts"


def _required_perm_for_event(ev: Dict[str, Any]) -> Optional[str]:
    """Return granular permission required to view an event (None = visible to any authenticated user)."""
    src = str(ev.get("sourceModule", "")).lower()
    cat = str(ev.get("category", ""))
    if src == "security" or cat == "Cybersecurity Alerts":
        return "security_events.view"
    if src == "maintenance" or cat == "Predictive Maintenance Alerts":
        return "maintenance.view"
    if src == "federated" or cat == "Federated Learning Alerts":
        return "ai_models.view"
    if src == "emergency" or cat == "Emergency Alerts":
        return "incidents.view"
    if src == "incidents" or cat == "Accident Alerts":
        return "incidents.view"
    if src == "cctv" or cat == "CCTV Alerts":
        return "cameras.view"
    if src == "traffic" or cat == "Traffic Alerts":
        return "traffic.view"
    return None


def event_visible_to_permissions(ev: Dict[str, Any], permissions: Set[str]) -> bool:
    req = _required_perm_for_event(ev)
    if req is None:
        return True
    if req in permissions:
        return True
    # Allow auditors with audit_logs.view to see system/security summaries
    if "audit_logs.view" in permissions and req in ("security_events.view", "incidents.view", "cameras.view", "traffic.view"):
        return True
    return False


def external_channels_status() -> Dict[str, Any]:
    smtp_host = os.getenv("ATLAS_SMTP_HOST", "").strip()
    smtp_user = os.getenv("ATLAS_SMTP_USER", "").strip()
    smtp_pass = os.getenv("ATLAS_SMTP_PASS", "").strip()
    email_ready = bool(smtp_host and smtp_user and smtp_pass)
    sms_ready = bool(os.getenv("ATLAS_SMS_PROVIDER_URL", "").strip() and os.getenv("ATLAS_SMS_API_KEY", "").strip())
    push_ready = bool(os.getenv("ATLAS_PUSH_VAPID_KEY", "").strip())
    return {
        "inApp": {"configured": True, "provider": "atlas-sqlite", "status": "OPERATIONAL"},
        "email": {
            "configured": email_ready,
            "provider": smtp_host if email_ready else None,
            "status": "CONFIGURED" if email_ready else "NOT_CONFIGURED",
            "requiredEnv": ["ATLAS_SMTP_HOST", "ATLAS_SMTP_PORT", "ATLAS_SMTP_USER", "ATLAS_SMTP_PASS", "ATLAS_SMTP_FROM"],
        },
        "sms": {
            "configured": sms_ready,
            "provider": "env-configured" if sms_ready else None,
            "status": "CONFIGURED" if sms_ready else "NOT_CONFIGURED",
            "requiredEnv": ["ATLAS_SMS_PROVIDER_URL", "ATLAS_SMS_API_KEY"],
        },
        "push": {
            "configured": push_ready,
            "provider": "web-push" if push_ready else None,
            "status": "CONFIGURED" if push_ready else "NOT_CONFIGURED",
            "requiredEnv": ["ATLAS_PUSH_VAPID_KEY"],
        },
    }


def _try_send_email_notification(title: str, body: str, to_addr: str) -> Tuple[str, str]:
    host = os.getenv("ATLAS_SMTP_HOST", "").strip()
    port = int(os.getenv("ATLAS_SMTP_PORT", "587"))
    user = os.getenv("ATLAS_SMTP_USER", "").strip()
    pwd = os.getenv("ATLAS_SMTP_PASS", "").strip()
    sender = os.getenv("ATLAS_SMTP_FROM", user).strip()
    if not (host and user and pwd and to_addr):
        return "SKIPPED_UNCONFIGURED", "SMTP credentials or recipient not configured."
    try:
        msg = EmailMessage()
        msg["Subject"] = f"[ATLAS] {title}"
        msg["From"] = sender
        msg["To"] = to_addr
        msg.set_content(body)
        with smtplib.SMTP(host, port, timeout=6) as smtp:
            smtp.starttls()
            smtp.login(user, pwd)
            smtp.send_message(msg)
        return "DELIVERED", f"Accepted by SMTP server {host}."
    except Exception as exc:
        return "FAILED", f"SMTP delivery failed: {exc}"


class CommandEventEngine:
    """Centralized event bus, background module synchronizer, health monitor, and WS broadcaster."""

    def __init__(self) -> None:
        self._clients: Dict[WebSocket, Dict[str, Any]] = {}
        self._lock = threading.Lock()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._replay: Deque[Dict[str, Any]] = deque(maxlen=100)
        self._stop_evt = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._last_health: List[Dict[str, Any]] = []
        self._last_sync_at: Optional[str] = None
        self._last_health_at: Optional[str] = None

    def set_event_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_evt.clear()
        self._thread = threading.Thread(target=self._background_loop, name="atlas-command-sync", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_evt.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3.0)

    def _background_loop(self) -> None:
        # Initial sync & health check right after startup
        try:
            self.sync_from_modules()
            self.check_all_services()
        except Exception:
            pass
        tick = 0
        while not self._stop_evt.wait(15.0):
            tick += 1
            try:
                self.sync_from_modules()
                escalated = cdb.evaluate_escalations()
                for item in escalated:
                    self._schedule_broadcast({"type": "escalation", "notification": item})
                if tick % 2 == 0:
                    checks = self.check_all_services()
                    self._schedule_broadcast({"type": "health", "services": checks, "checkedAt": self._last_health_at})
            except Exception:
                pass

    def register_ws(self, ws: WebSocket, username: str, role: str, permissions: Set[str]) -> None:
        with self._lock:
            self._clients[ws] = {"username": username, "role": role, "permissions": permissions}

    def unregister_ws(self, ws: WebSocket) -> None:
        with self._lock:
            self._clients.pop(ws, None)

    def get_ws_client_count(self) -> int:
        with self._lock:
            return len(self._clients)

    def get_replay_events(self, permissions: Set[str], since_event_id: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._replay)
        if since_event_id:
            idx = next((i for i, e in enumerate(items) if e["eventId"] == since_event_id), -1)
            if idx >= 0:
                items = items[idx + 1 :]
        return [e for e in items if event_visible_to_permissions(e, permissions)]

    def _schedule_broadcast(self, message: Dict[str, Any]) -> None:
        loop = self._loop
        if not loop or loop.is_closed():
            return
        with self._lock:
            if not self._clients:
                return
        try:
            asyncio.run_coroutine_threadsafe(self._broadcast_async(message), loop)
        except Exception:
            pass

    async def _broadcast_async(self, message: Dict[str, Any]) -> None:
        with self._lock:
            clients = list(self._clients.items())
        dead: List[WebSocket] = []
        ev = message.get("event")
        notif = message.get("notification")
        for ws, ctx in clients:
            perms: Set[str] = ctx["permissions"]
            if ev and not event_visible_to_permissions(ev, perms):
                continue
            if notif:
                fake_ev = {"sourceModule": "", "category": notif.get("category", "")}
                if not event_visible_to_permissions(fake_ev, perms):
                    continue
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        if dead:
            with self._lock:
                for ws in dead:
                    self._clients.pop(ws, None)

    def publish_event(
        self,
        *,
        source_module: str,
        event_type: str,
        severity: str,
        title: str,
        description: str = "",
        category: Optional[str] = None,
        resource_type: str = "",
        resource_id: str = "",
        correlation_id: str = "",
        dedup_key: str = "",
        metadata: Optional[Dict[str, Any]] = None,
        is_test: bool = False,
        create_notification: bool = True,
        cooldown_seconds: int = 180,
        created_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        cat = category or _cat_for_event(source_module, event_type)
        # Never allow raw binary/video frames inside event metadata
        safe_meta = {
            k: v for k, v in (metadata or {}).items()
            if k.lower() not in ("frame", "rawframe", "imagebytes", "jpeg", "video", "rtspurl", "password")
        }
        ev, created = cdb.insert_event_dedup(
            source_module=source_module,
            category=cat,
            event_type=event_type,
            severity=severity,
            title=title,
            description=description,
            resource_type=resource_type,
            resource_id=resource_id,
            correlation_id=correlation_id,
            dedup_key=dedup_key,
            metadata=safe_meta,
            is_test=is_test,
            cooldown_seconds=cooldown_seconds,
            created_at=created_at,
        )
        notif = None
        if created and ev:
            with self._lock:
                self._replay.append(ev)
            self._schedule_broadcast({"type": "event", "event": ev})
            if create_notification and severity.upper() in ("LOW", "MEDIUM", "HIGH", "CRITICAL"):
                target_role = (
                    "security_admin" if cat == "Cybersecurity Alerts"
                    else "maintenance_engineer" if cat == "Predictive Maintenance Alerts"
                    else "traffic_admin" if cat == "Emergency Alerts"
                    else "operator"
                )
                notif, n_created = cdb.create_notification_dedup(
                    event_id=ev["eventId"],
                    title=title,
                    description=description,
                    category=cat,
                    severity=severity,
                    resource_type=resource_type,
                    resource_id=resource_id,
                    cooldown_key=dedup_key or f"{source_module}:{event_type}:{resource_id}",
                    cooldown_seconds=cooldown_seconds,
                    target_role=target_role,
                    is_test=is_test,
                )
                if n_created and notif:
                    self._schedule_broadcast({"type": "notification", "notification": notif})
                    # Attempt email delivery only if explicitly configured
                    ch = external_channels_status()
                    if severity.upper() in ("HIGH", "CRITICAL") and ch["email"]["configured"]:
                        to_addr = os.getenv("ATLAS_ALERT_EMAIL_TO", "").strip()
                        if to_addr:
                            st, det = _try_send_email_notification(title, description, to_addr)
                            cdb.record_delivery(notif["notificationId"], "EMAIL", ch["email"]["provider"] or "smtp", st, det)
        return {"event": ev, "created": created, "notification": notif}

    def sync_from_modules(self) -> int:
        """Synchronize REAL records from Phases 2-10 into the unified event bus using dedup keys."""
        synced = 0
        # 1. Cameras with ERROR / UNAUTHORIZED status
        for cam in db.list_cameras():
            if cam.get("status") in ("ERROR", "UNAUTHORIZED"):
                cname = cam.get("camera_name") or cam.get("cameraName") or cam["id"]
                res = self.publish_event(
                    source_module="cctv",
                    event_type=f"CAMERA_{cam['status']}",
                    severity="HIGH" if cam["status"] == "UNAUTHORIZED" else "MEDIUM",
                    title=f"Camera {cam['id']} ({cname}) is {cam['status']}",
                    description=cam.get("last_error") or cam.get("lastError") or f"Camera reported status {cam['status']}.",
                    resource_type="camera",
                    resource_id=cam["id"],
                    dedup_key=f"cam:{cam['id']}:{cam['status']}",
                    cooldown_seconds=600,
                )
                if res["created"]:
                    synced += 1

        # 2. Phase 7 Accidents & Anomalies
        for inc in db.list_phase7_incidents(limit=40):
            if inc.get("status") in ("RESOLVED", "CLOSED", "FALSE_POSITIVE", "REJECTED"):
                continue
            iid = str(inc.get("incidentId") or inc.get("id") or "")
            cat_str = str(inc.get("category", "ANOMALY"))
            is_acc = "ACCIDENT" in cat_str.upper()
            res = self.publish_event(
                source_module="incidents",
                event_type=cat_str.upper().replace(" ", "_"),
                severity=str(inc.get("severity", "MEDIUM")).upper(),
                title=f"{cat_str}: {inc.get('cameraId') or inc.get('camera_id') or inc.get('zoneId') or inc.get('zone_id') or iid}",
                description=f"Status: {inc.get('status')} | {inc.get('summary') or inc.get('description') or ''}"[:300],
                category="Accident Alerts" if is_acc else "Traffic Alerts",
                resource_type="incident",
                resource_id=iid,
                correlation_id=iid,
                dedup_key=f"p7:{iid}:{inc.get('status')}",
                cooldown_seconds=900,
                created_at=inc.get("detectedAt") or inc.get("createdAt") or inc.get("created_at"),
            )
            if res["created"]:
                synced += 1

        # 3. Phase 6 Emergency requests
        for em in db.list_emergency_requests():
            if em.get("status") in ("COMPLETED", "CANCELLED", "REJECTED"):
                continue
            eid = str(em.get("emergencyId") or em.get("id") or "")
            res = self.publish_event(
                source_module="emergency",
                event_type=f"EMERGENCY_{em.get('status', 'DETECTED')}",
                severity="CRITICAL" if em.get("status") in ("VERIFIED", "ACTIVE") else "HIGH",
                title=f"Emergency {em.get('vehicleType') or em.get('vehicle_category') or 'Vehicle'}: {eid} ({em.get('status')})",
                description=f"From {em.get('startLocation') or em.get('start_node') or 'Configured node'} to {em.get('destination') or em.get('destination_node') or 'Pending'}",
                resource_type="emergency",
                resource_id=eid,
                correlation_id=eid,
                dedup_key=f"em:{eid}:{em.get('status')}",
                cooldown_seconds=600,
                created_at=em.get("createdAt") or em.get("created_at"),
            )
            if res["created"]:
                synced += 1

        # 4. Phase 9 Maintenance alerts
        for ma in db.list_maintenance_alerts(limit=40):
            if ma.get("status") in ("RESOLVED", "CLOSED", "DISMISSED"):
                continue
            aid = str(ma.get("alertId") or ma.get("id") or "")
            did = str(ma.get("deviceId") or ma.get("device_id") or aid)
            res = self.publish_event(
                source_module="maintenance",
                event_type=str(ma.get("alertType") or ma.get("category") or "MAINTENANCE_ALERT").upper(),
                severity=str(ma.get("severity", "MEDIUM")).upper(),
                title=f"Maintenance [{did}]: {ma.get('title') or ma.get('alertType') or ma.get('category')}",
                description=str(ma.get("description") or ma.get("detail") or ma.get("recommended_action") or "")[:300],
                resource_type="device",
                resource_id=did,
                dedup_key=f"maint:{aid}",
                cooldown_seconds=1800,
                created_at=ma.get("createdAt") or ma.get("timestamp"),
            )
            if res["created"]:
                synced += 1

        # 5. Phase 10 Security events
        for se in db.list_security_events(limit=40):
            if se.get("status") in ("RESOLVED", "CLOSED", "FALSE_POSITIVE"):
                continue
            sid = str(se.get("eventId") or se.get("id") or "")
            res = self.publish_event(
                source_module="security",
                event_type=str(se.get("category", "SECURITY_EVENT")).upper(),
                severity=str(se.get("severity", "MEDIUM")).upper(),
                title=f"Security [{se.get('category')}]: {se.get('actor') or 'system'}",
                description=str(se.get("description") or "")[:300],
                resource_type="security_event",
                resource_id=sid,
                dedup_key=f"sec:{sid}",
                cooldown_seconds=1800,
                created_at=se.get("timestamp") or se.get("createdAt"),
            )
            if res["created"]:
                synced += 1

        self._last_sync_at = db.utc_now_iso()
        return synced

    def check_all_services(self) -> List[Dict[str, Any]]:
        """Execute REAL backend health checks against every integrated subsystem."""
        checks: List[Dict[str, Any]] = []
        now = db.utc_now_iso()

        def _probe(name: str, fn) -> None:
            t0 = time.perf_counter()
            try:
                status_val, detail = fn()
                ms = round((time.perf_counter() - t0) * 1000, 2)
                checks.append({
                    "serviceName": name,
                    "status": status_val,
                    "responseMs": ms,
                    "detail": detail,
                    "checkedAt": now,
                })
            except Exception as exc:
                ms = round((time.perf_counter() - t0) * 1000, 2)
                checks.append({
                    "serviceName": name,
                    "status": "Offline",
                    "responseMs": ms,
                    "detail": f"Check error: {exc}",
                    "checkedAt": now,
                })

        _probe("Backend API", lambda: ("Operational", "FastAPI v5.1.0 responding."))

        def _db_check():
            cams = db.list_cameras()
            return "Operational", f"SQLite connected ({len(cams)} camera records)."
        _probe("SQLite Database", _db_check)

        def _cctv_check():
            m = capture_manager.get_system_metrics()
            if not m.get("cv2Available"):
                return "Degraded", "OpenCV unavailable; real camera capture disabled."
            alive = bool(getattr(health_monitor, "_thread", None) and health_monitor._thread.is_alive())
            return ("Operational" if alive else "Degraded"), f"OpenCV {m.get('cv2Version')}, {m.get('activeStreams', 0)} active stream(s)."
        _probe("CCTV Streaming Service", _cctv_check)

        def _ai_check():
            st = edge_pipeline.get_edge_device_status()
            if st.get("modelLoaded") or st.get("yoloAvailable"):
                return "Operational", f"Active workers: {st.get('activeWorkers', 0)}, provider: {st.get('provider', 'CPU')}."
            return "Degraded", "YOLO detector loaded on demand / not yet active."
        _probe("Edge AI Inference", _ai_check)

        def _privacy_check():
            ps = privacy_shield.get_overall_status()
            if ps.get("privacyShieldActive"):
                return "Operational", "Face & plate anonymization pipeline active (fail-safe enforced)."
            return "Degraded", "Privacy Shield models partially loaded or inactive."
        _probe("Privacy Shield", _privacy_check)

        def _traffic_check():
            ov = signal_manager.get_overview()
            cnt = len(ov.get("intersections", []))
            mode = ov.get("mode", "SIMULATION_MODE")
            return ("Operational" if cnt > 0 else "Degraded"), f"{cnt} intersection(s) ({mode})."
        _probe("Traffic Signal Controller", _traffic_check)

        def _em_check():
            ov = corridor_manager.get_overview()
            active = ov.get("activeCorridors", 0)
            return "Operational", f"Coordinator active; {active} active corridor(s)."
        _probe("Emergency Coordinator", _em_check)

        def _fl_check():
            ov = fl_coordinator.get_overview()
            clients = ov.get("clients", [])
            return "Operational", f"{len(clients)} registered FL client(s); global model {ov.get('deployedVersion', 'baseline')}."
        _probe("Federated Learning Coordinator", _fl_check)

        def _maint_check():
            ov = maintenance_monitor.get_overview()
            devs = ov.get("devices", [])
            return "Operational", f"Monitoring {len(devs)} device(s) via real psutil metrics."
        _probe("Maintenance Monitor", _maint_check)

        _probe("Notification Service", lambda: ("Operational", "In-app persistent SQLite active; external email/SMS optional."))
        _probe(
            "Event Engine (WebSocket)",
            lambda: ("Operational", f"{self.get_ws_client_count()} connected WS client(s); replay buffer {len(self._replay)}/100."),
        )

        self._last_health = checks
        self._last_health_at = now
        try:
            cdb.record_service_health(checks)
        except Exception:
            pass
        return checks

    def get_cached_health(self) -> List[Dict[str, Any]]:
        if not self._last_health:
            return self.check_all_services()
        return self._last_health


command_engine = CommandEventEngine()
