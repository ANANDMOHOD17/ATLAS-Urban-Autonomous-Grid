"""Phase 11 Centralized Command Center, Notifications & Event Bus SQLite Module.

Shares the exact SQLite connection factory (`database._connect`), lock
(`database._DB_LOCK`), and timestamp helper (`database.utc_now_iso`) so all
Phases 1-11 tables reside transactionally inside the same database file without
mutating Phases 2-10 schemas.
"""
from __future__ import annotations

import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from . import database as base_db

SEVERITY_PRIORITY: Dict[str, int] = {
    "INFO": 10,
    "LOW": 25,
    "MEDIUM": 50,
    "HIGH": 75,
    "CRITICAL": 100,
}

DEFAULT_NOTIFICATION_CATEGORIES: List[str] = [
    "CCTV Alerts",
    "Traffic Alerts",
    "Accident Alerts",
    "Emergency Alerts",
    "Edge Device Alerts",
    "Predictive Maintenance Alerts",
    "Federated Learning Alerts",
    "Cybersecurity Alerts",
    "System Health Alerts",
]

DEFAULT_ESCALATION_RULES: List[Dict[str, Any]] = [
    {
        "ruleId": "ESC-ACCIDENT-POSSIBLE",
        "name": "Unreviewed Possible Accident",
        "category": "Accident Alerts",
        "minSeverity": "MEDIUM",
        "afterMinutes": 5,
        "targetRole": "operator",
        "escalatedSeverity": "HIGH",
        "message": "Possible accident remains unreviewed beyond policy threshold. Requires operator verification.",
        "enabled": True,
    },
    {
        "ruleId": "ESC-ACCIDENT-VERIFIED",
        "name": "Verified Accident Response",
        "category": "Accident Alerts",
        "minSeverity": "HIGH",
        "afterMinutes": 2,
        "targetRole": "traffic_admin",
        "escalatedSeverity": "CRITICAL",
        "message": "Verified accident requires command-center coordination and authorized emergency workflow review.",
        "enabled": True,
    },
    {
        "ruleId": "ESC-DEVICE-CRITICAL",
        "name": "Critical Edge Device Failure",
        "category": "Predictive Maintenance Alerts",
        "minSeverity": "HIGH",
        "afterMinutes": 10,
        "targetRole": "maintenance_engineer",
        "escalatedSeverity": "CRITICAL",
        "message": "Critical device or AI failure unresolved. Inspect camera and AI service dependencies.",
        "enabled": True,
    },
    {
        "ruleId": "ESC-SECURITY-CRITICAL",
        "name": "Critical Cybersecurity Event",
        "category": "Cybersecurity Alerts",
        "minSeverity": "HIGH",
        "afterMinutes": 1,
        "targetRole": "security_admin",
        "escalatedSeverity": "CRITICAL",
        "message": "High/Critical security alert requires immediate investigation in the Security panel.",
        "enabled": True,
    },
]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Optional[datetime] = None) -> str:
    return (dt or _utc_now()).strftime("%Y-%m-%dT%H:%M:%SZ")


def init_command_db() -> None:
    """Create Phase 11 tables, indexes, and default escalation rules idempotently."""
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS cc_events (
                    event_id TEXT PRIMARY KEY,
                    correlation_id TEXT NOT NULL DEFAULT '',
                    source_module TEXT NOT NULL,
                    category TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    severity TEXT NOT NULL CHECK(severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    resource_type TEXT NOT NULL DEFAULT '',
                    resource_id TEXT NOT NULL DEFAULT '',
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED')),
                    is_test INTEGER NOT NULL DEFAULT 0,
                    dedup_key TEXT NOT NULL DEFAULT '',
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    acknowledged_by TEXT NULL,
                    acknowledged_at TEXT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_cc_events_created ON cc_events(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_cc_events_source ON cc_events(source_module);
                CREATE INDEX IF NOT EXISTS idx_cc_events_severity ON cc_events(severity);
                CREATE INDEX IF NOT EXISTS idx_cc_events_dedup ON cc_events(dedup_key, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_cc_events_corr ON cc_events(correlation_id);

                CREATE TABLE IF NOT EXISTS cc_notifications (
                    notification_id TEXT PRIMARY KEY,
                    event_id TEXT NULL,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL,
                    severity TEXT NOT NULL CHECK(severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    priority_score INTEGER NOT NULL DEFAULT 50,
                    resource_type TEXT NOT NULL DEFAULT '',
                    resource_id TEXT NOT NULL DEFAULT '',
                    is_read INTEGER NOT NULL DEFAULT 0,
                    assigned_to TEXT NULL,
                    action_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(action_status IN ('PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED')),
                    escalated INTEGER NOT NULL DEFAULT 0,
                    escalation_level INTEGER NOT NULL DEFAULT 0,
                    target_role TEXT NULL,
                    cooldown_key TEXT NOT NULL DEFAULT '',
                    is_test INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_cc_notif_created ON cc_notifications(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_cc_notif_read ON cc_notifications(is_read, severity);
                CREATE INDEX IF NOT EXISTS idx_cc_notif_cooldown ON cc_notifications(cooldown_key, created_at DESC);

                CREATE TABLE IF NOT EXISTS cc_notification_prefs (
                    username TEXT PRIMARY KEY,
                    enabled_categories_json TEXT NOT NULL,
                    min_severity TEXT NOT NULL DEFAULT 'INFO' CHECK(min_severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    in_app_enabled INTEGER NOT NULL DEFAULT 1,
                    email_enabled INTEGER NOT NULL DEFAULT 0,
                    sms_enabled INTEGER NOT NULL DEFAULT 0,
                    push_enabled INTEGER NOT NULL DEFAULT 0,
                    email_address TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cc_escalation_rules (
                    rule_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    min_severity TEXT NOT NULL CHECK(min_severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    after_minutes INTEGER NOT NULL DEFAULT 5,
                    target_role TEXT NOT NULL,
                    escalated_severity TEXT NOT NULL CHECK(escalated_severity IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    message TEXT NOT NULL DEFAULT '',
                    enabled INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cc_incident_assignments (
                    resource_key TEXT PRIMARY KEY,
                    resource_type TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    assigned_to TEXT NULL,
                    priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    status_override TEXT NULL,
                    notes_json TEXT NOT NULL DEFAULT '[]',
                    updated_by TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cc_service_health_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    service_name TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('Operational', 'Degraded', 'Offline', 'Unknown')),
                    response_ms REAL NULL,
                    detail TEXT NOT NULL DEFAULT '',
                    checked_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_cc_health_service ON cc_service_health_history(service_name, checked_at DESC);

                CREATE TABLE IF NOT EXISTS cc_delivery_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    notification_id TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('DELIVERED', 'PENDING', 'SKIPPED_UNCONFIGURED', 'FAILED')),
                    detail TEXT NOT NULL DEFAULT '',
                    attempted_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_cc_delivery_notif ON cc_delivery_history(notification_id, attempted_at DESC);
                """
            )
            now = _iso()
            for r in DEFAULT_ESCALATION_RULES:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO cc_escalation_rules
                    (rule_id, name, category, min_severity, after_minutes, target_role, escalated_severity, message, enabled, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["ruleId"], r["name"], r["category"], r["minSeverity"], r["afterMinutes"],
                        r["targetRole"], r["escalatedSeverity"], r["message"], 1 if r["enabled"] else 0, now,
                    ),
                )
            conn.commit()
        finally:
            conn.close()


def _row_to_event(r: Any) -> Dict[str, Any]:
    try:
        meta = json.loads(r["metadata_json"] or "{}")
    except Exception:
        meta = {}
    return {
        "eventId": r["event_id"],
        "correlationId": r["correlation_id"],
        "sourceModule": r["source_module"],
        "category": r["category"],
        "eventType": r["event_type"],
        "severity": r["severity"],
        "resourceType": r["resource_type"],
        "resourceId": r["resource_id"],
        "title": r["title"],
        "description": r["description"],
        "status": r["status"],
        "isTest": bool(r["is_test"]),
        "metadata": meta,
        "acknowledgedBy": r["acknowledged_by"],
        "acknowledgedAt": r["acknowledged_at"],
        "createdAt": r["created_at"],
    }


def _row_to_notification(r: Any) -> Dict[str, Any]:
    return {
        "notificationId": r["notification_id"],
        "eventId": r["event_id"],
        "title": r["title"],
        "description": r["description"],
        "category": r["category"],
        "severity": r["severity"],
        "priorityScore": r["priority_score"],
        "resourceType": r["resource_type"],
        "resourceId": r["resource_id"],
        "isRead": bool(r["is_read"]),
        "assignedTo": r["assigned_to"],
        "actionStatus": r["action_status"],
        "escalated": bool(r["escalated"]),
        "escalationLevel": r["escalation_level"],
        "targetRole": r["target_role"],
        "isTest": bool(r["is_test"]),
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
    }


def insert_event_dedup(
    *,
    source_module: str,
    category: str,
    event_type: str,
    severity: str,
    title: str,
    description: str = "",
    resource_type: str = "",
    resource_id: str = "",
    correlation_id: str = "",
    dedup_key: str = "",
    metadata: Optional[Dict[str, Any]] = None,
    is_test: bool = False,
    cooldown_seconds: int = 120,
    created_at: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], bool]:
    """Insert standardized event with deduplication/cooldown. Returns (event_dict, created_flag)."""
    sev = severity.upper() if severity.upper() in SEVERITY_PRIORITY else "INFO"
    now_dt = _utc_now()
    ts = created_at or _iso(now_dt)
    cutoff = _iso(now_dt - timedelta(seconds=max(0, cooldown_seconds)))
    ev_id = f"EVT-{now_dt.strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(3).upper()}"
    corr = correlation_id or dedup_key or ev_id

    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            if dedup_key and cooldown_seconds > 0:
                existing = conn.execute(
                    """
                    SELECT * FROM cc_events
                    WHERE dedup_key = ? AND (created_at >= ? OR status = 'OPEN')
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (dedup_key, cutoff),
                ).fetchone()
                if existing and not is_test:
                    return _row_to_event(existing), False
                if existing and is_test and existing["created_at"] >= cutoff:
                    return _row_to_event(existing), False

            conn.execute(
                """
                INSERT INTO cc_events
                (event_id, correlation_id, source_module, category, event_type, severity, resource_type, resource_id,
                 title, description, status, is_test, dedup_key, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)
                """,
                (
                    ev_id, corr, source_module, category, event_type, sev,
                    resource_type, resource_id, title[:180], description[:600],
                    1 if is_test else 0, dedup_key[:180], json.dumps(metadata or {}), ts,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cc_events WHERE event_id = ?", (ev_id,)).fetchone()
            return _row_to_event(row), True
        finally:
            conn.close()


def list_events(
    *,
    category: Optional[str] = None,
    source_module: Optional[str] = None,
    severity: Optional[str] = None,
    status: Optional[str] = None,
    search: str = "",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = 80,
    offset: int = 0,
) -> Dict[str, Any]:
    clauses: List[str] = []
    params: List[Any] = []
    if category and category != "ALL":
        clauses.append("category = ?")
        params.append(category)
    if source_module and source_module != "ALL":
        clauses.append("source_module = ?")
        params.append(source_module)
    if severity and severity != "ALL":
        clauses.append("severity = ?")
        params.append(severity.upper())
    if status and status != "ALL":
        clauses.append("status = ?")
        params.append(status.upper())
    if search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(title LIKE ? OR description LIKE ? OR resource_id LIKE ? OR event_type LIKE ?)")
        params.extend([like, like, like, like])
    if date_from:
        clauses.append("created_at >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("created_at <= ?")
        params.append(date_to)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            total = conn.execute(f"SELECT COUNT(*) AS c FROM cc_events {where}", params).fetchone()["c"]
            rows = conn.execute(
                f"SELECT * FROM cc_events {where} ORDER BY created_at DESC LIMIT ? OFFSET ?",
                params + [max(1, min(limit, 500)), max(0, offset)],
            ).fetchall()
            return {"events": [_row_to_event(r) for r in rows], "total": total}
        finally:
            conn.close()


def acknowledge_event(event_id: str, actor: str) -> Optional[Dict[str, Any]]:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            cur = conn.execute(
                """
                UPDATE cc_events SET status = 'ACKNOWLEDGED', acknowledged_by = ?, acknowledged_at = ?
                WHERE event_id = ?
                """,
                (actor, now, event_id),
            )
            if cur.rowcount == 0:
                return None
            conn.execute(
                "UPDATE cc_notifications SET action_status = 'ACKNOWLEDGED', updated_at = ? WHERE event_id = ? AND action_status = 'PENDING'",
                (now, event_id),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cc_events WHERE event_id = ?", (event_id,)).fetchone()
            return _row_to_event(row)
        finally:
            conn.close()


def create_notification_dedup(
    *,
    event_id: Optional[str],
    title: str,
    description: str,
    category: str,
    severity: str,
    resource_type: str = "",
    resource_id: str = "",
    cooldown_key: str = "",
    cooldown_seconds: int = 180,
    target_role: Optional[str] = None,
    is_test: bool = False,
) -> Tuple[Optional[Dict[str, Any]], bool]:
    sev = severity.upper() if severity.upper() in SEVERITY_PRIORITY else "INFO"
    prio = SEVERITY_PRIORITY[sev]
    now_dt = _utc_now()
    now = _iso(now_dt)
    cutoff = _iso(now_dt - timedelta(seconds=max(0, cooldown_seconds)))
    nid = f"NTF-{now_dt.strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(3).upper()}"

    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            if cooldown_key and cooldown_seconds > 0:
                existing = conn.execute(
                    """
                    SELECT * FROM cc_notifications
                    WHERE cooldown_key = ? AND (created_at >= ? OR action_status IN ('PENDING', 'IN_PROGRESS'))
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (cooldown_key, cutoff),
                ).fetchone()
                if existing:
                    return _row_to_notification(existing), False

            conn.execute(
                """
                INSERT INTO cc_notifications
                (notification_id, event_id, title, description, category, severity, priority_score,
                 resource_type, resource_id, is_read, action_status, escalated, escalation_level,
                 target_role, cooldown_key, is_test, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING', 0, 0, ?, ?, ?, ?, ?)
                """,
                (
                    nid, event_id, title[:180], description[:600], category, sev, prio,
                    resource_type, resource_id, target_role, cooldown_key[:180],
                    1 if is_test else 0, now, now,
                ),
            )
            conn.execute(
                """
                INSERT INTO cc_delivery_history (notification_id, channel, provider, status, detail, attempted_at)
                VALUES (?, 'IN_APP', 'atlas-sqlite', 'DELIVERED', 'Stored in persistent notification center.', ?)
                """,
                (nid, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cc_notifications WHERE notification_id = ?", (nid,)).fetchone()
            return _row_to_notification(row), True
        finally:
            conn.close()


def record_delivery(notification_id: str, channel: str, provider: str, status: str, detail: str) -> None:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO cc_delivery_history (notification_id, channel, provider, status, detail, attempted_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (notification_id, channel, provider, status, detail[:300], _iso()),
            )
            conn.commit()
        finally:
            conn.close()


def list_delivery_history(limit: int = 80) -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM cc_delivery_history ORDER BY attempted_at DESC LIMIT ?",
                (max(1, min(limit, 300)),),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "notificationId": r["notification_id"],
                    "channel": r["channel"],
                    "provider": r["provider"],
                    "status": r["status"],
                    "detail": r["detail"],
                    "attemptedAt": r["attempted_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def list_notifications(
    *,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    is_read: Optional[bool] = None,
    search: str = "",
    limit: int = 100,
    offset: int = 0,
) -> Dict[str, Any]:
    clauses: List[str] = []
    params: List[Any] = []
    if category and category != "ALL":
        clauses.append("category = ?")
        params.append(category)
    if severity and severity != "ALL":
        clauses.append("severity = ?")
        params.append(severity.upper())
    if is_read is not None:
        clauses.append("is_read = ?")
        params.append(1 if is_read else 0)
    if search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(title LIKE ? OR description LIKE ? OR resource_id LIKE ?)")
        params.extend([like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            total = conn.execute(f"SELECT COUNT(*) AS c FROM cc_notifications {where}", params).fetchone()["c"]
            unread = conn.execute("SELECT COUNT(*) AS c FROM cc_notifications WHERE is_read = 0").fetchone()["c"]
            rows = conn.execute(
                f"SELECT * FROM cc_notifications {where} ORDER BY priority_score DESC, created_at DESC LIMIT ? OFFSET ?",
                params + [max(1, min(limit, 500)), max(0, offset)],
            ).fetchall()
            return {
                "notifications": [_row_to_notification(r) for r in rows],
                "total": total,
                "unreadCount": unread,
            }
        finally:
            conn.close()


def set_notification_read(notification_id: str, is_read: bool) -> Optional[Dict[str, Any]]:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            cur = conn.execute(
                "UPDATE cc_notifications SET is_read = ?, updated_at = ? WHERE notification_id = ?",
                (1 if is_read else 0, now, notification_id),
            )
            if cur.rowcount == 0:
                return None
            conn.commit()
            row = conn.execute("SELECT * FROM cc_notifications WHERE notification_id = ?", (notification_id,)).fetchone()
            return _row_to_notification(row)
        finally:
            conn.close()


def mark_all_notifications_read() -> int:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            cur = conn.execute("UPDATE cc_notifications SET is_read = 1, updated_at = ? WHERE is_read = 0", (now,))
            conn.commit()
            return cur.rowcount
        finally:
            conn.close()


def get_notification_prefs(username: str) -> Dict[str, Any]:
    uname = username.strip().lower()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM cc_notification_prefs WHERE username = ?", (uname,)).fetchone()
            if not row:
                return {
                    "username": uname,
                    "enabledCategories": list(DEFAULT_NOTIFICATION_CATEGORIES),
                    "minSeverity": "INFO",
                    "inAppEnabled": True,
                    "emailEnabled": False,
                    "smsEnabled": False,
                    "pushEnabled": False,
                    "emailAddress": "",
                    "updatedAt": None,
                }
            return {
                "username": row["username"],
                "enabledCategories": json.loads(row["enabled_categories_json"] or "[]"),
                "minSeverity": row["min_severity"],
                "inAppEnabled": bool(row["in_app_enabled"]),
                "emailEnabled": bool(row["email_enabled"]),
                "smsEnabled": bool(row["sms_enabled"]),
                "pushEnabled": bool(row["push_enabled"]),
                "emailAddress": row["email_address"],
                "updatedAt": row["updated_at"],
            }
        finally:
            conn.close()


def save_notification_prefs(username: str, data: Dict[str, Any]) -> Dict[str, Any]:
    uname = username.strip().lower()
    now = _iso()
    cats = [c for c in data.get("enabledCategories", DEFAULT_NOTIFICATION_CATEGORIES) if isinstance(c, str)]
    min_sev = str(data.get("minSeverity", "INFO")).upper()
    if min_sev not in SEVERITY_PRIORITY:
        min_sev = "INFO"
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO cc_notification_prefs
                (username, enabled_categories_json, min_severity, in_app_enabled, email_enabled, sms_enabled, push_enabled, email_address, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(username) DO UPDATE SET
                    enabled_categories_json = excluded.enabled_categories_json,
                    min_severity = excluded.min_severity,
                    in_app_enabled = excluded.in_app_enabled,
                    email_enabled = excluded.email_enabled,
                    sms_enabled = excluded.sms_enabled,
                    push_enabled = excluded.push_enabled,
                    email_address = excluded.email_address,
                    updated_at = excluded.updated_at
                """,
                (
                    uname, json.dumps(cats), min_sev,
                    1 if data.get("inAppEnabled", True) else 0,
                    1 if data.get("emailEnabled", False) else 0,
                    1 if data.get("smsEnabled", False) else 0,
                    1 if data.get("pushEnabled", False) else 0,
                    str(data.get("emailAddress", ""))[:120],
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_notification_prefs(uname)


def list_escalation_rules() -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute("SELECT * FROM cc_escalation_rules ORDER BY rule_id ASC").fetchall()
            return [
                {
                    "ruleId": r["rule_id"],
                    "name": r["name"],
                    "category": r["category"],
                    "minSeverity": r["min_severity"],
                    "afterMinutes": r["after_minutes"],
                    "targetRole": r["target_role"],
                    "escalatedSeverity": r["escalated_severity"],
                    "message": r["message"],
                    "enabled": bool(r["enabled"]),
                    "updatedAt": r["updated_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def update_escalation_rule(rule_id: str, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM cc_escalation_rules WHERE rule_id = ?", (rule_id,)).fetchone()
            if not row:
                return None
            after_min = max(1, min(int(data.get("afterMinutes", row["after_minutes"])), 1440))
            esc_sev = str(data.get("escalatedSeverity", row["escalated_severity"])).upper()
            if esc_sev not in SEVERITY_PRIORITY:
                esc_sev = row["escalated_severity"]
            conn.execute(
                """
                UPDATE cc_escalation_rules
                SET after_minutes = ?, target_role = ?, escalated_severity = ?, message = ?, enabled = ?, updated_at = ?
                WHERE rule_id = ?
                """,
                (
                    after_min,
                    str(data.get("targetRole", row["target_role"]))[:48],
                    esc_sev,
                    str(data.get("message", row["message"]))[:300],
                    1 if data.get("enabled", bool(row["enabled"])) else 0,
                    now,
                    rule_id,
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM cc_escalation_rules WHERE rule_id = ?", (rule_id,)).fetchone()
            return {
                "ruleId": updated["rule_id"],
                "name": updated["name"],
                "category": updated["category"],
                "minSeverity": updated["min_severity"],
                "afterMinutes": updated["after_minutes"],
                "targetRole": updated["target_role"],
                "escalatedSeverity": updated["escalated_severity"],
                "message": updated["message"],
                "enabled": bool(updated["enabled"]),
                "updatedAt": updated["updated_at"],
            }
        finally:
            conn.close()


def evaluate_escalations() -> List[Dict[str, Any]]:
    """Promote unresolved pending notifications whose age exceeds enabled escalation rules."""
    now_dt = _utc_now()
    now_iso = _iso(now_dt)
    rules = [r for r in list_escalation_rules() if r["enabled"]]
    escalated_items: List[Dict[str, Any]] = []

    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            pending = conn.execute(
                "SELECT * FROM cc_notifications WHERE action_status IN ('PENDING', 'IN_PROGRESS') AND escalated = 0"
            ).fetchall()
            for n in pending:
                n_prio = SEVERITY_PRIORITY.get(n["severity"], 10)
                try:
                    created_dt = datetime.fromisoformat(str(n["created_at"]).replace("Z", "+00:00"))
                except ValueError:
                    continue
                age_min = (now_dt - created_dt).total_seconds() / 60.0
                for rule in rules:
                    if rule["category"] != n["category"]:
                        continue
                    if n_prio < SEVERITY_PRIORITY.get(rule["minSeverity"], 50):
                        continue
                    if age_min >= rule["afterMinutes"]:
                        new_sev = rule["escalatedSeverity"]
                        new_prio = max(n_prio, SEVERITY_PRIORITY.get(new_sev, 75))
                        conn.execute(
                            """
                            UPDATE cc_notifications
                            SET severity = ?, priority_score = ?, escalated = 1, escalation_level = escalation_level + 1,
                                target_role = ?, updated_at = ?
                            WHERE notification_id = ?
                            """,
                            (new_sev, new_prio, rule["targetRole"], now_iso, n["notification_id"]),
                        )
                        row = conn.execute("SELECT * FROM cc_notifications WHERE notification_id = ?", (n["notification_id"],)).fetchone()
                        escalated_items.append(_row_to_notification(row))
                        break
            if escalated_items:
                conn.commit()
            return escalated_items
        finally:
            conn.close()


def upsert_assignment(
    resource_type: str,
    resource_id: str,
    *,
    assigned_to: Optional[str] = None,
    priority: Optional[str] = None,
    status_override: Optional[str] = None,
    note: Optional[str] = None,
    actor: str = "system",
) -> Dict[str, Any]:
    key = f"{resource_type}:{resource_id}"
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM cc_incident_assignments WHERE resource_key = ?", (key,)).fetchone()
            notes = json.loads(row["notes_json"] or "[]") if row else []
            if note and note.strip():
                notes.append({"actor": actor, "text": note.strip()[:400], "timestamp": now})
                notes = notes[-50:]
            curr_assigned = assigned_to if assigned_to is not None else (row["assigned_to"] if row else None)
            curr_prio = (priority or (row["priority"] if row else "MEDIUM")).upper()
            if curr_prio not in SEVERITY_PRIORITY:
                curr_prio = "MEDIUM"
            curr_status = status_override if status_override is not None else (row["status_override"] if row else None)

            conn.execute(
                """
                INSERT INTO cc_incident_assignments
                (resource_key, resource_type, resource_id, assigned_to, priority, status_override, notes_json, updated_by, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(resource_key) DO UPDATE SET
                    assigned_to = excluded.assigned_to,
                    priority = excluded.priority,
                    status_override = excluded.status_override,
                    notes_json = excluded.notes_json,
                    updated_by = excluded.updated_by,
                    updated_at = excluded.updated_at
                """,
                (key, resource_type, resource_id, curr_assigned, curr_prio, curr_status, json.dumps(notes), actor, now),
            )
            conn.commit()
            return {
                "resourceKey": key,
                "resourceType": resource_type,
                "resourceId": resource_id,
                "assignedTo": curr_assigned,
                "priority": curr_prio,
                "statusOverride": curr_status,
                "notes": notes,
                "updatedBy": actor,
                "updatedAt": now,
            }
        finally:
            conn.close()


def get_assignments_map() -> Dict[str, Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute("SELECT * FROM cc_incident_assignments").fetchall()
            out: Dict[str, Dict[str, Any]] = {}
            for r in rows:
                out[r["resource_key"]] = {
                    "resourceKey": r["resource_key"],
                    "resourceType": r["resource_type"],
                    "resourceId": r["resource_id"],
                    "assignedTo": r["assigned_to"],
                    "priority": r["priority"],
                    "statusOverride": r["status_override"],
                    "notes": json.loads(r["notes_json"] or "[]"),
                    "updatedBy": r["updated_by"],
                    "updatedAt": r["updated_at"],
                }
            return out
        finally:
            conn.close()


def record_service_health(checks: List[Dict[str, Any]]) -> None:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.executemany(
                """
                INSERT INTO cc_service_health_history (service_name, status, response_ms, detail, checked_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                [
                    (c["serviceName"], c["status"], c.get("responseMs"), str(c.get("detail", ""))[:240], now)
                    for c in checks
                ],
            )
            # Retain only the newest 1000 snapshots to keep DB lean
            conn.execute(
                """
                DELETE FROM cc_service_health_history
                WHERE id NOT IN (SELECT id FROM cc_service_health_history ORDER BY id DESC LIMIT 1000)
                """
            )
            conn.commit()
        finally:
            conn.close()


def list_service_health_history(limit: int = 80) -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM cc_service_health_history ORDER BY id DESC LIMIT ?",
                (max(1, min(limit, 300)),),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "serviceName": r["service_name"],
                    "status": r["status"],
                    "responseMs": r["response_ms"],
                    "detail": r["detail"],
                    "checkedAt": r["checked_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()
