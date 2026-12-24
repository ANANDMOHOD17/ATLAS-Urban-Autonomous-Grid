from __future__ import annotations

import os
import secrets
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..security.auth import DATA_DIR, hash_password, scrub_sensitive_text


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _resolve_db_path() -> Path:
    env_path = os.getenv("ATLAS_DB_PATH", "").strip()
    if env_path:
        p = Path(env_path)
        if not p.is_absolute():
            p = Path(__file__).resolve().parents[2] / p
        p.parent.mkdir(parents=True, exist_ok=True)
        return p
    return DATA_DIR / "atlas.db"


DB_PATH = _resolve_db_path()
_DB_LOCK = threading.RLock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    """Create SQLite schema and seed configurable zones, clearly labeled demo cameras, and RBAC users."""
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS zones (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    default_location TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS cameras (
                    id TEXT PRIMARY KEY,
                    camera_name TEXT NOT NULL,
                    camera_type TEXT NOT NULL CHECK(camera_type IN ('usb_webcam', 'ip_camera', 'rtsp_camera', 'demo_camera')),
                    zone_id TEXT NULL REFERENCES zones(id) ON DELETE SET NULL,
                    location TEXT NOT NULL DEFAULT '',
                    latitude REAL NULL,
                    longitude REAL NULL,
                    stream_reference_encrypted TEXT NULL,
                    stream_reference_masked TEXT NOT NULL DEFAULT '',
                    has_credentials INTEGER NOT NULL DEFAULT 0,
                    edge_device_id TEXT NOT NULL DEFAULT '',
                    description TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'OFFLINE'
                        CHECK(status IN ('ONLINE', 'OFFLINE', 'CONNECTING', 'ERROR', 'UNAUTHORIZED')),
                    last_error TEXT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    last_connected_at TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS camera_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    camera_id TEXT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS users (
                    username TEXT PRIMARY KEY,
                    display_name TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('admin', 'security_admin', 'traffic_admin', 'ai_engineer', 'operator', 'maintenance_engineer', 'auditor', 'viewer')),
                    allowed_zone TEXT NULL,
                    password_salt TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS camera_ai_config (
                    camera_id TEXT PRIMARY KEY,
                    enabled_classes_json TEXT NOT NULL,
                    confidence_threshold REAL NOT NULL DEFAULT 0.35,
                    iou_threshold REAL NOT NULL DEFAULT 0.45,
                    counting_line_json TEXT NOT NULL,
                    roi_polygon_json TEXT NULL,
                    density_thresholds_json TEXT NOT NULL,
                    target_fps REAL NOT NULL DEFAULT 10.0,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS vehicle_crossings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    camera_id TEXT NOT NULL,
                    zone_id TEXT NULL,
                    track_id INTEGER NOT NULL,
                    vehicle_class TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    direction TEXT NOT NULL CHECK(direction IN ('IN', 'OUT')),
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS traffic_density_samples (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    camera_id TEXT NOT NULL,
                    zone_id TEXT NULL,
                    vehicle_count INTEGER NOT NULL,
                    density_level TEXT NOT NULL CHECK(density_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
                    density_score REAL NOT NULL,
                    avg_confidence REAL NOT NULL,
                    fps REAL NOT NULL,
                    latency_ms REAL NOT NULL,
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS privacy_config (
                    scope_id TEXT PRIMARY KEY,
                    face_enabled INTEGER NOT NULL DEFAULT 1,
                    plate_enabled INTEGER NOT NULL DEFAULT 1,
                    method TEXT NOT NULL DEFAULT 'both' CHECK(method IN ('blur', 'pixelate', 'both')),
                    blur_strength INTEGER NOT NULL DEFAULT 3,
                    face_conf_threshold REAL NOT NULL DEFAULT 0.55,
                    plate_conf_threshold REAL NOT NULL DEFAULT 0.25,
                    fail_safe_enabled INTEGER NOT NULL DEFAULT 1,
                    updated_by TEXT NOT NULL DEFAULT 'system',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS privacy_audit_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    camera_id TEXT NULL,
                    event_type TEXT NOT NULL,
                    faces_anonymized INTEGER NOT NULL DEFAULT 0,
                    plates_anonymized INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    error_detail TEXT NULL,
                    model_version TEXT NOT NULL DEFAULT '',
                    actor TEXT NOT NULL DEFAULT 'system',
                    role TEXT NOT NULL DEFAULT 'system'
                );

                CREATE TABLE IF NOT EXISTS intersections (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    zone_id TEXT NULL REFERENCES zones(id) ON DELETE SET NULL,
                    location TEXT NOT NULL DEFAULT '',
                    latitude REAL NULL,
                    longitude REAL NULL,
                    controller_mode TEXT NOT NULL DEFAULT 'SIMULATION_MODE',
                    hardware_connected INTEGER NOT NULL DEFAULT 0,
                    config_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS intersection_directions (
                    intersection_id TEXT NOT NULL REFERENCES intersections(id) ON DELETE CASCADE,
                    direction TEXT NOT NULL CHECK(direction IN ('N', 'S', 'E', 'W')),
                    camera_id TEXT NULL,
                    priority_weight REAL NOT NULL DEFAULT 1.0,
                    lanes INTEGER NOT NULL DEFAULT 2,
                    PRIMARY KEY (intersection_id, direction)
                );

                CREATE TABLE IF NOT EXISTS signal_event_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    intersection_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    phase TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS congestion_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    intersection_id TEXT NOT NULL,
                    direction TEXT NOT NULL,
                    condition TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    recommended_action TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS emergency_requests (
                    id TEXT PRIMARY KEY,
                    vehicle_category TEXT NOT NULL,
                    vehicle_label TEXT NOT NULL,
                    source TEXT NOT NULL,
                    source_camera_id TEXT NULL,
                    track_id INTEGER NULL,
                    confidence REAL NULL,
                    location_mode TEXT NOT NULL DEFAULT 'SIMULATED',
                    start_node TEXT NOT NULL,
                    destination_node TEXT NULL,
                    current_node TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
                    assigned_operator TEXT NULL,
                    verification_note TEXT NULL,
                    created_at TEXT NOT NULL,
                    verified_at TEXT NULL,
                    activated_at TEXT NULL,
                    completed_at TEXT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS green_corridors (
                    id TEXT PRIMARY KEY,
                    emergency_id TEXT NOT NULL REFERENCES emergency_requests(id) ON DELETE CASCADE,
                    route_json TEXT NOT NULL,
                    intersection_plan_json TEXT NOT NULL,
                    current_intersection TEXT NULL,
                    next_intersection TEXT NULL,
                    progress_pct REAL NOT NULL DEFAULT 0.0,
                    approval_status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
                    approved_by TEXT NULL,
                    status TEXT NOT NULL DEFAULT 'PROPOSED',
                    simulation_mode INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    activated_at TEXT NULL,
                    completed_at TEXT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS emergency_notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    dedup_key TEXT NULL UNIQUE,
                    event_type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    emergency_id TEXT NULL,
                    corridor_id TEXT NULL,
                    message TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS emergency_event_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    emergency_id TEXT NULL,
                    corridor_id TEXT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS phase7_incidents (
                    id TEXT PRIMARY KEY,
                    camera_id TEXT NOT NULL,
                    zone_id TEXT NULL,
                    location_label TEXT NOT NULL DEFAULT '',
                    category TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    detection_method TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
                    track_ids_json TEXT NOT NULL DEFAULT '[]',
                    summary TEXT NOT NULL,
                    recommended_action TEXT NOT NULL DEFAULT '',
                    evidence_path TEXT NULL,
                    evidence_status TEXT NOT NULL DEFAULT 'NONE',
                    assigned_operator TEXT NULL,
                    notes TEXT NULL,
                    duration_sec REAL NOT NULL DEFAULT 0.0,
                    linked_emergency_id TEXT NULL,
                    created_at TEXT NOT NULL,
                    verified_at TEXT NULL,
                    resolved_at TEXT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS phase7_incident_config (
                    camera_id TEXT PRIMARY KEY,
                    allowed_direction TEXT NULL,
                    stationary_seconds REAL NOT NULL DEFAULT 12.0,
                    blockage_seconds REAL NOT NULL DEFAULT 25.0,
                    congestion_threshold INTEGER NOT NULL DEFAULT 10,
                    cooldown_seconds REAL NOT NULL DEFAULT 30.0,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS phase7_incident_audit (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    incident_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS fl_edge_clients (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    zone_id TEXT NULL,
                    hardware_info TEXT NOT NULL DEFAULT 'Local CPU Test Node',
                    status TEXT NOT NULL DEFAULT 'ONLINE',
                    active INTEGER NOT NULL DEFAULT 1,
                    participating INTEGER NOT NULL DEFAULT 1,
                    is_test_client INTEGER NOT NULL DEFAULT 1,
                    current_model_version TEXT NOT NULL DEFAULT 'v1.0.0',
                    last_sync_at TEXT NULL,
                    local_train_status TEXT NOT NULL DEFAULT 'READY',
                    auth_token_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS fl_model_registry (
                    version TEXT PRIMARY KEY,
                    model_name TEXT NOT NULL,
                    architecture TEXT NOT NULL,
                    training_round INTEGER NOT NULL,
                    weights_json TEXT NOT NULL,
                    eval_status TEXT NOT NULL DEFAULT 'EVALUATED',
                    accuracy REAL NULL,
                    macro_precision REAL NULL,
                    macro_recall REAL NULL,
                    macro_f1 REAL NULL,
                    eval_samples INTEGER NOT NULL DEFAULT 0,
                    inference_latency_ms REAL NULL,
                    deployment_status TEXT NOT NULL DEFAULT 'CANDIDATE',
                    previous_stable_version TEXT NULL,
                    approved_by TEXT NULL,
                    created_at TEXT NOT NULL,
                    deployed_at TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS fl_training_rounds (
                    round_number INTEGER PRIMARY KEY,
                    model_base_version TEXT NOT NULL,
                    new_model_version TEXT NULL,
                    status TEXT NOT NULL,
                    aggregation_method TEXT NOT NULL,
                    accepted_clients INTEGER NOT NULL DEFAULT 0,
                    rejected_clients INTEGER NOT NULL DEFAULT 0,
                    epsilon_spent REAL NOT NULL DEFAULT 0.0,
                    epsilon_cumulative REAL NOT NULL DEFAULT 0.0,
                    epsilon_budget REAL NOT NULL DEFAULT 6.5,
                    clip_norm REAL NOT NULL DEFAULT 1.6,
                    noise_sigma REAL NOT NULL DEFAULT 0.045,
                    elapsed_ms REAL NOT NULL DEFAULT 0.0,
                    summary_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    completed_at TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS fl_round_updates (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    round_number INTEGER NOT NULL,
                    client_id TEXT NOT NULL,
                    nonce_hex TEXT NOT NULL UNIQUE,
                    base_version TEXT NOT NULL,
                    sample_count INTEGER NOT NULL,
                    update_norm REAL NOT NULL,
                    status TEXT NOT NULL,
                    reject_reason TEXT NULL,
                    timestamp TEXT NOT NULL,
                    UNIQUE(round_number, client_id)
                );

                CREATE TABLE IF NOT EXISTS fl_audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    target_id TEXT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS device_health_metrics (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    cpu_percent REAL NULL,
                    ram_percent REAL NULL,
                    ram_used_mb REAL NULL,
                    ram_total_mb REAL NULL,
                    disk_percent REAL NULL,
                    disk_free_gb REAL NULL,
                    disk_total_gb REAL NULL,
                    cpu_temp_c REAL NULL,
                    gpu_util REAL NULL,
                    uptime_sec REAL NULL,
                    network_latency_ms REAL NULL,
                    ai_fps REAL NULL,
                    ai_latency_ms REAL NULL,
                    active_streams INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS device_heartbeats (
                    device_id TEXT PRIMARY KEY,
                    last_heartbeat_at TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'ONLINE',
                    model_version TEXT NOT NULL DEFAULT '',
                    notes TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS maintenance_alerts (
                    id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    dedup_key TEXT NULL,
                    device_id TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    category TEXT NOT NULL,
                    title TEXT NOT NULL,
                    detail TEXT NOT NULL,
                    recommended_action TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'OPEN',
                    assigned_to TEXT NULL,
                    acknowledged_at TEXT NULL,
                    resolved_at TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS maintenance_config (
                    scope_id TEXT PRIMARY KEY,
                    interval_sec REAL NOT NULL DEFAULT 15.0,
                    cpu_warn REAL NOT NULL DEFAULT 85.0,
                    ram_warn REAL NOT NULL DEFAULT 88.0,
                    ram_crit REAL NOT NULL DEFAULT 94.0,
                    disk_warn REAL NOT NULL DEFAULT 85.0,
                    latency_warn_ms REAL NOT NULL DEFAULT 250.0,
                    heartbeat_timeout_sec REAL NOT NULL DEFAULT 60.0,
                    cooldown_sec REAL NOT NULL DEFAULT 120.0,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS maintenance_audit (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    target_id TEXT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sec_user_security (
                    username TEXT PRIMARY KEY,
                    active INTEGER NOT NULL DEFAULT 1,
                    failed_attempts INTEGER NOT NULL DEFAULT 0,
                    locked_until TEXT NULL,
                    mfa_enabled INTEGER NOT NULL DEFAULT 0,
                    mfa_secret_encrypted TEXT NULL,
                    mfa_last_step INTEGER NULL,
                    recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
                    password_changed_at TEXT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sec_sessions (
                    jti TEXT PRIMARY KEY,
                    username TEXT NOT NULL,
                    role TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    user_agent TEXT NOT NULL DEFAULT '',
                    source_ip TEXT NOT NULL DEFAULT '',
                    revoked INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS sec_login_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    username TEXT NOT NULL,
                    result TEXT NOT NULL,
                    source_ip TEXT NOT NULL DEFAULT '',
                    user_agent TEXT NOT NULL DEFAULT '',
                    detail TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS sec_roles (
                    role_name TEXT PRIMARY KEY,
                    description TEXT NOT NULL,
                    permissions_json TEXT NOT NULL,
                    is_system INTEGER NOT NULL DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS sec_events (
                    id TEXT PRIMARY KEY,
                    timestamp TEXT NOT NULL,
                    category TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    resource TEXT NOT NULL,
                    request_id TEXT NOT NULL DEFAULT '',
                    description TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'backend',
                    status TEXT NOT NULL DEFAULT 'NEW',
                    assigned_to TEXT NULL,
                    notes TEXT NULL,
                    dedup_key TEXT NULL
                );

                CREATE TABLE IF NOT EXISTS sec_audit_chain (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    role TEXT NOT NULL,
                    action TEXT NOT NULL,
                    resource TEXT NOT NULL,
                    resource_id TEXT NOT NULL DEFAULT '',
                    result TEXT NOT NULL,
                    request_id TEXT NOT NULL DEFAULT '',
                    source_ip TEXT NOT NULL DEFAULT '',
                    detail TEXT NOT NULL,
                    prev_hash TEXT NOT NULL,
                    entry_hash TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sec_config (
                    scope_id TEXT PRIMARY KEY,
                    max_login_attempts INTEGER NOT NULL DEFAULT 5,
                    lockout_minutes INTEGER NOT NULL DEFAULT 15,
                    session_timeout_min INTEGER NOT NULL DEFAULT 480,
                    rate_limit_per_min INTEGER NOT NULL DEFAULT 240,
                    login_rate_limit_per_min INTEGER NOT NULL DEFAULT 20,
                    audit_retention_days INTEGER NOT NULL DEFAULT 90,
                    require_mfa_admin INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_cameras_zone ON cameras(zone_id);
                CREATE INDEX IF NOT EXISTS idx_events_time ON camera_events(id DESC);
                CREATE INDEX IF NOT EXISTS idx_crossings_cam_time ON vehicle_crossings(camera_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_density_cam_time ON traffic_density_samples(camera_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_privacy_audit_time ON privacy_audit_events(id DESC);
                CREATE INDEX IF NOT EXISTS idx_signal_events_time ON signal_event_history(id DESC);
                CREATE INDEX IF NOT EXISTS idx_congestion_time ON congestion_events(id DESC);
                CREATE INDEX IF NOT EXISTS idx_emergency_events_time ON emergency_event_history(id DESC);
                CREATE INDEX IF NOT EXISTS idx_p7_incidents_time ON phase7_incidents(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_p7_audit_time ON phase7_incident_audit(id DESC);
                CREATE INDEX IF NOT EXISTS idx_fl_audit_time ON fl_audit_log(id DESC);
                CREATE INDEX IF NOT EXISTS idx_health_metrics_dev ON device_health_metrics(device_id, id DESC);
                CREATE INDEX IF NOT EXISTS idx_maint_alerts_time ON maintenance_alerts(id DESC);
                CREATE INDEX IF NOT EXISTS idx_sec_events_time ON sec_events(timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_sec_audit_time ON sec_audit_chain(id DESC);
                CREATE INDEX IF NOT EXISTS idx_sec_sessions_user ON sec_sessions(username);
                """
            )
            now = utc_now_iso()

            # Seed configurable zones (no invented GPS coordinates)
            default_zones = [
                ("A", "Zone A – Downtown Hub", "Central commercial corridor & J1 Downtown Plaza.", "Downtown Plaza (J1)"),
                ("B", "Zone B – Greenview Residential", "Residential park corridor & J2 Greenview Cross.", "Greenview Cross (J2)"),
                ("C", "Zone C – Tech & Logistics", "Tech Park & logistics bay near J3.", "Tech Park Ave (J3)"),
                ("D", "Zone D – Medical & Civic", "Hospital & civic junction near J4.", "Hospital Junction (J4)"),
            ]
            for zid, zname, zdesc, zloc in default_zones:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO zones (id, name, description, default_location, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (zid, zname, zdesc, zloc, now),
                )

            # Seed clearly labeled 3D Demo Camera references across ALL 4 Zones (A, B, C, D)
            # Uses ONLY actual configured ATLAS 3D landmark locations (NO fake RTSP URLs, NO fake GPS!).
            demo_cams = [
                # Zone A – Downtown Hub
                ("DEMO-A01", "Downtown Plaza 3D Sim Camera", "demo_camera", "A", "Downtown Plaza · J1 (Simulated)", "EDGE-A01", "3D simulation camera covering J1 Downtown Plaza. Not physical CCTV."),
                ("DEMO-A02", "Central Skyway Arch 3D Sim Camera", "demo_camera", "A", "Central Skyway Interchange · J0 (Simulated)", "EDGE-A01", "3D simulation camera overlooking Central Skyway Arch J0. Not physical CCTV."),
                ("DEMO-A03", "Downtown Financial Blvd 3D Sim Camera", "demo_camera", "A", "North Grand Boulevard · Zone A (Simulated)", "EDGE-A01", "3D simulation camera covering Downtown arterial approach. Not physical CCTV."),
                # Zone B – Greenview Residential
                ("DEMO-B02", "Greenview Cross 3D Sim Camera", "demo_camera", "B", "Greenview Cross · J2 (Simulated)", "EDGE-B02", "3D simulation camera covering J2 Greenview Junction. Not physical CCTV."),
                ("DEMO-B03", "Greenview Park Fountain 3D Sim Camera", "demo_camera", "B", "Greenview Central Park Plaza (Simulated)", "EDGE-B02", "3D simulation camera overlooking Greenview Central Park & Fountain. Not physical CCTV."),
                ("DEMO-B04", "Residential Courtyard 3D Sim Camera", "demo_camera", "B", "Greenview Residential Sector (Simulated)", "EDGE-B02", "3D simulation camera monitoring Greenview residential boulevard. Not physical CCTV."),
                # Zone C – Tech & Logistics
                ("DEMO-C03", "Tech Park Ave 3D Sim Camera", "demo_camera", "C", "Tech Park Ave · J3 (Simulated)", "EDGE-C03", "3D simulation camera covering J3 Tech & Logistics Junction. Not physical CCTV."),
                ("DEMO-C04", "Zone C Construction Site 3D Sim Camera", "demo_camera", "C", "Zone C Roadwork & Crane Yard (Simulated)", "EDGE-C03", "3D simulation camera monitoring Zone C construction detour. Not physical CCTV."),
                ("DEMO-C05", "Logistics Warehouse 3D Sim Camera", "demo_camera", "C", "Tech Distribution Yard (Simulated)", "EDGE-C03", "3D simulation camera overlooking logistics loading bay road. Not physical CCTV."),
                # Zone D – Medical & Civic
                ("DEMO-D04", "Hospital Junction 3D Sim Camera", "demo_camera", "D", "Medical Junction · J4 (Simulated)", "EDGE-D04", "3D simulation camera covering J4 Medical Junction. Not physical CCTV."),
                ("DEMO-D05", "ATLAS Hospital Emergency Gate 3D Sim Camera", "demo_camera", "D", "Hospital Ambulance Drop-Off Loop (Simulated)", "EDGE-D04", "3D simulation camera monitoring ATLAS Main Hospital ER approach. Not physical CCTV."),
                ("DEMO-D06", "Central Railway Station 3D Sim Camera", "demo_camera", "D", "Central Railway Station Forecourt (Simulated)", "EDGE-D04", "3D simulation camera covering Central Railway Station transit corridor. Not physical CCTV."),
            ]
            for cid, cname, ctype, cz, cloc, cedge, cdesc in demo_cams:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO cameras (
                        id, camera_name, camera_type, zone_id, location,
                        latitude, longitude, stream_reference_encrypted,
                        stream_reference_masked, has_credentials,
                        edge_device_id, description, status, last_error,
                        created_at, updated_at, last_connected_at
                    )
                    VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, '3d-sim://local', 0, ?, ?, 'OFFLINE', NULL, ?, ?, NULL)
                    """,
                    (cid, cname, ctype, cz, cloc, cedge, cdesc, now, now),
                )

            # Seed RBAC accounts with scrypt password hashes.
            # NEVER hardcode passwords in source code: use env vars or generate random once into gitignored file.
            existing_users = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if existing_users == 0:
                generated_lines: List[str] = []
                seeds = [
                    ("admin", "Central Administrator", "admin", "ATLAS_ADMIN_PASSWORD"),
                    ("operator", "Traffic Operator", "operator", "ATLAS_OPERATOR_PASSWORD"),
                    ("auditor", "Privacy Auditor", "auditor", "ATLAS_AUDITOR_PASSWORD"),
                ]
                for uname, dname, urole, env_key in seeds:
                    pw = os.getenv(env_key, "").strip()
                    if not pw:
                        pw = secrets.token_urlsafe(12)
                        generated_lines.append(f"{uname} ({urole}): {pw}")
                    salt_hex, hash_hex = hash_password(pw)
                    conn.execute(
                        """
                        INSERT INTO users (username, display_name, role, allowed_zone, password_salt, password_hash, created_at)
                        VALUES (?, ?, ?, NULL, ?, ?, ?)
                        """,
                        (uname, dname, urole, salt_hex, hash_hex, now),
                    )
                if generated_lines:
                    cred_file = DATA_DIR / "bootstrap_access.local"
                    cred_file.write_text(
                        "ATLAS Phase 2 Local Bootstrap Credentials (gitignored — do not share or commit)\n"
                        + "Generated on: "
                        + now
                        + "\n"
                        + "Override via env vars: ATLAS_ADMIN_PASSWORD, ATLAS_OPERATOR_PASSWORD, ATLAS_AUDITOR_PASSWORD\n\n"
                        + "\n".join(generated_lines)
                        + "\n",
                        encoding="utf-8",
                    )
                    try:
                        os.chmod(cred_file, 0o600)
                    except OSError:
                        pass

            # Reset any stale ONLINE/CONNECTING status left from an unclean previous shutdown
            conn.execute(
                """
                UPDATE cameras
                SET status = 'OFFLINE', updated_at = ?
                WHERE status IN ('ONLINE', 'CONNECTING')
                """,
                (now,),
            )

            # Seed logical ATLAS intersections J1-J4 (NO invented GPS coordinates, SIMULATION_MODE!)
            existing_int = conn.execute("SELECT COUNT(*) FROM intersections").fetchone()[0]
            if existing_int == 0:
                import json

                default_cfg = json.dumps({
                    "minGreenSec": 15,
                    "maxGreenSec": 60,
                    "yellowSec": 3,
                    "allRedSec": 2,
                    "pedestrianSec": 10,
                    "maxWaitFairnessSec": 90,
                    "congestionMedThreshold": 4,
                    "congestionHighThreshold": 8,
                    "congestionCritThreshold": 14,
                })
                seeds_int = [
                    ("J1", "Downtown Plaza", "A", "Zone A · Downtown Hub (Simulated)"),
                    ("J2", "Greenview Cross", "B", "Zone B · Greenview Residential (Simulated)"),
                    ("J3", "Tech Park Ave", "C", "Zone C · Tech & Logistics (Simulated)"),
                    ("J4", "Hospital Junction", "D", "Zone D · Medical & Civic (Simulated)"),
                ]
                for iid, iname, izone, iloc in seeds_int:
                    conn.execute(
                        """
                        INSERT INTO intersections (
                            id, name, zone_id, location, latitude, longitude,
                            controller_mode, hardware_connected, config_json, created_at, updated_at
                        )
                        VALUES (?, ?, ?, ?, NULL, NULL, 'SIMULATION_MODE', 0, ?, ?, ?)
                        """,
                        (iid, iname, izone, iloc, default_cfg, now, now),
                    )
                    for d in ("N", "S", "E", "W"):
                        conn.execute(
                            """
                            INSERT INTO intersection_directions (intersection_id, direction, camera_id, priority_weight, lanes)
                            VALUES (?, ?, NULL, 1.0, 2)
                            """,
                            (iid, d),
                        )

            # Safe migration: upgrade legacy users table CHECK constraint if older 4-role schema exists
            tbl_sql_row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").fetchone()
            if tbl_sql_row and "security_admin" not in (tbl_sql_row[0] or ""):
                conn.executescript(
                    """
                    CREATE TABLE users_new (
                        username TEXT PRIMARY KEY,
                        display_name TEXT NOT NULL,
                        role TEXT NOT NULL CHECK(role IN ('admin', 'security_admin', 'traffic_admin', 'ai_engineer', 'operator', 'maintenance_engineer', 'auditor', 'viewer')),
                        allowed_zone TEXT NULL,
                        password_salt TEXT NOT NULL,
                        password_hash TEXT NOT NULL,
                        created_at TEXT NOT NULL
                    );
                    INSERT INTO users_new SELECT * FROM users;
                    DROP TABLE users;
                    ALTER TABLE users_new RENAME TO users;
                    """
                )

            conn.commit()
        finally:
            conn.close()
    seed_security_defaults()


def fetch_user(username: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM users WHERE username = ?",
                (username.strip().lower(),),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def list_zones() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM zones ORDER BY id ASC").fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def update_zone(zone_id: str, name: str, description: str, default_location: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            now = utc_now_iso()
            cur = conn.execute(
                """
                UPDATE zones
                SET name = ?, description = ?, default_location = ?, updated_at = ?
                WHERE id = ?
                """,
                (name.strip(), description.strip(), default_location.strip(), now, zone_id),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM zones WHERE id = ?", (zone_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def list_cameras(
    zone_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    camera_type: Optional[str] = None,
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if zone_id:
        if zone_id.upper() == "UNLOCATED":
            clauses.append("zone_id IS NULL")
        else:
            clauses.append("zone_id = ?")
            params.append(zone_id.upper())
    if status_filter:
        clauses.append("status = ?")
        params.append(status_filter.upper())
    if camera_type:
        clauses.append("camera_type = ?")
        params.append(camera_type.lower())

    sql = "SELECT * FROM cameras"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY COALESCE(zone_id, 'ZZZ'), id ASC"

    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def get_camera(camera_id: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM cameras WHERE id = ?", (camera_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def insert_camera(data: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO cameras (
                    id, camera_name, camera_type, zone_id, location,
                    latitude, longitude, stream_reference_encrypted,
                    stream_reference_masked, has_credentials,
                    edge_device_id, description, status, last_error,
                    created_at, updated_at, last_connected_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OFFLINE', NULL, ?, ?, NULL)
                """,
                (
                    data["id"],
                    data["camera_name"],
                    data["camera_type"],
                    data.get("zone_id"),
                    data.get("location", ""),
                    data.get("latitude"),
                    data.get("longitude"),
                    data.get("stream_reference_encrypted"),
                    data.get("stream_reference_masked", ""),
                    1 if data.get("has_credentials") else 0,
                    data.get("edge_device_id", ""),
                    data.get("description", ""),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM cameras WHERE id = ?", (data["id"],)).fetchone()
            return dict(row)
        finally:
            conn.close()


def update_camera(camera_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not fields:
        return get_camera(camera_id)
    allowed = {
        "camera_name",
        "camera_type",
        "zone_id",
        "location",
        "latitude",
        "longitude",
        "stream_reference_encrypted",
        "stream_reference_masked",
        "has_credentials",
        "edge_device_id",
        "description",
    }
    updates = {k: v for k, v in fields.items() if k in allowed}
    if not updates:
        return get_camera(camera_id)
    updates["updated_at"] = utc_now_iso()

    assignments = ", ".join(f"{k} = ?" for k in updates.keys())
    params = list(updates.values()) + [camera_id]

    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(f"UPDATE cameras SET {assignments} WHERE id = ?", params)
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM cameras WHERE id = ?", (camera_id,)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()


def set_camera_status(
    camera_id: str,
    status_val: str,
    last_error: Optional[str] = None,
    mark_connected: bool = False,
) -> None:
    now = utc_now_iso()
    clean_err = scrub_sensitive_text(last_error) if last_error else None
    with _DB_LOCK:
        conn = _connect()
        try:
            if mark_connected:
                conn.execute(
                    """
                    UPDATE cameras
                    SET status = ?, last_error = ?, last_connected_at = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (status_val, clean_err, now, now, camera_id),
                )
            else:
                conn.execute(
                    """
                    UPDATE cameras
                    SET status = ?, last_error = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (status_val, clean_err, now, camera_id),
                )
            conn.commit()
        finally:
            conn.close()


def delete_camera(camera_id: str) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM cameras WHERE id = ?", (camera_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def log_camera_event(
    event_type: str,
    actor: str,
    role: str,
    detail: str,
    camera_id: Optional[str] = None,
) -> Dict[str, Any]:
    now = utc_now_iso()
    safe_detail = scrub_sensitive_text(detail)
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO camera_events (timestamp, camera_id, event_type, actor, role, detail)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (now, camera_id, event_type, actor, role, safe_detail),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "cameraId": camera_id,
                "eventType": event_type,
                "actor": actor,
                "role": role,
                "detail": safe_detail,
            }
        finally:
            conn.close()


def list_camera_events(limit: int = 100, camera_id: Optional[str] = None) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 500))
    with _DB_LOCK:
        conn = _connect()
        try:
            if camera_id:
                rows = conn.execute(
                    "SELECT * FROM camera_events WHERE camera_id = ? ORDER BY id DESC LIMIT ?",
                    (camera_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM camera_events ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "cameraId": r["camera_id"],
                    "eventType": r["event_type"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


# ============================================================================
# Phase 3 Edge AI Persistence (Metadata Only — NO Raw Frames / NO Plates)
# ============================================================================
DEFAULT_AI_CLASSES = ["car", "motorcycle", "bus", "truck", "bicycle"]
DEFAULT_COUNTING_LINE = {"x1": 0.05, "y1": 0.58, "x2": 0.95, "y2": 0.58, "inDirection": "down"}
DEFAULT_DENSITY_THRESHOLDS = {"medium": 4, "high": 8, "critical": 14}


def get_camera_ai_config(camera_id: str) -> Dict[str, Any]:
    import json

    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT * FROM camera_ai_config WHERE camera_id = ?",
                (camera_id,),
            ).fetchone()
            if not row:
                return {
                    "cameraId": camera_id,
                    "enabledClasses": list(DEFAULT_AI_CLASSES),
                    "confidenceThreshold": 0.35,
                    "iouThreshold": 0.45,
                    "countingLine": dict(DEFAULT_COUNTING_LINE),
                    "roiPolygon": None,
                    "densityThresholds": dict(DEFAULT_DENSITY_THRESHOLDS),
                    "targetFps": 10.0,
                    "updatedAt": None,
                }
            return {
                "cameraId": row["camera_id"],
                "enabledClasses": json.loads(row["enabled_classes_json"]),
                "confidenceThreshold": float(row["confidence_threshold"]),
                "iouThreshold": float(row["iou_threshold"]),
                "countingLine": json.loads(row["counting_line_json"]),
                "roiPolygon": json.loads(row["roi_polygon_json"]) if row["roi_polygon_json"] else None,
                "densityThresholds": json.loads(row["density_thresholds_json"]),
                "targetFps": float(row["target_fps"]),
                "updatedAt": row["updated_at"],
            }
        finally:
            conn.close()


def save_camera_ai_config(camera_id: str, cfg: Dict[str, Any]) -> Dict[str, Any]:
    import json

    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO camera_ai_config (
                    camera_id, enabled_classes_json, confidence_threshold, iou_threshold,
                    counting_line_json, roi_polygon_json, density_thresholds_json,
                    target_fps, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(camera_id) DO UPDATE SET
                    enabled_classes_json = excluded.enabled_classes_json,
                    confidence_threshold = excluded.confidence_threshold,
                    iou_threshold = excluded.iou_threshold,
                    counting_line_json = excluded.counting_line_json,
                    roi_polygon_json = excluded.roi_polygon_json,
                    density_thresholds_json = excluded.density_thresholds_json,
                    target_fps = excluded.target_fps,
                    updated_at = excluded.updated_at
                """,
                (
                    camera_id,
                    json.dumps(cfg["enabledClasses"]),
                    float(cfg["confidenceThreshold"]),
                    float(cfg["iouThreshold"]),
                    json.dumps(cfg["countingLine"]),
                    json.dumps(cfg["roiPolygon"]) if cfg.get("roiPolygon") else None,
                    json.dumps(cfg["densityThresholds"]),
                    float(cfg["targetFps"]),
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_camera_ai_config(camera_id)


def insert_vehicle_crossing(
    camera_id: str,
    zone_id: Optional[str],
    track_id: int,
    vehicle_class: str,
    confidence: float,
    direction: str,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO vehicle_crossings (
                    camera_id, zone_id, track_id, vehicle_class, confidence, direction, timestamp
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (camera_id, zone_id, int(track_id), vehicle_class, float(confidence), direction, now),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "cameraId": camera_id,
                "zoneId": zone_id,
                "trackId": int(track_id),
                "class": vehicle_class,
                "confidence": round(float(confidence), 4),
                "direction": direction,
                "timestamp": now,
            }
        finally:
            conn.close()


def list_vehicle_crossings(camera_id: Optional[str] = None, limit: int = 100) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 500))
    with _DB_LOCK:
        conn = _connect()
        try:
            if camera_id:
                rows = conn.execute(
                    "SELECT * FROM vehicle_crossings WHERE camera_id = ? ORDER BY id DESC LIMIT ?",
                    (camera_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM vehicle_crossings ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "cameraId": r["camera_id"],
                    "zoneId": r["zone_id"],
                    "trackId": r["track_id"],
                    "class": r["vehicle_class"],
                    "confidence": round(float(r["confidence"]), 4),
                    "direction": r["direction"],
                    "timestamp": r["timestamp"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def insert_density_sample(
    camera_id: str,
    zone_id: Optional[str],
    vehicle_count: int,
    density_level: str,
    density_score: float,
    avg_confidence: float,
    fps: float,
    latency_ms: float,
) -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO traffic_density_samples (
                    camera_id, zone_id, vehicle_count, density_level, density_score,
                    avg_confidence, fps, latency_ms, timestamp
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    camera_id,
                    zone_id,
                    int(vehicle_count),
                    density_level,
                    float(density_score),
                    float(avg_confidence),
                    float(fps),
                    float(latency_ms),
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()


def list_density_history(camera_id: Optional[str] = None, limit: int = 60) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 300))
    with _DB_LOCK:
        conn = _connect()
        try:
            if camera_id:
                rows = conn.execute(
                    "SELECT * FROM traffic_density_samples WHERE camera_id = ? ORDER BY id DESC LIMIT ?",
                    (camera_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM traffic_density_samples ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "cameraId": r["camera_id"],
                    "zoneId": r["zone_id"],
                    "vehicleCount": r["vehicle_count"],
                    "densityLevel": r["density_level"],
                    "densityScore": r["density_score"],
                    "avgConfidence": r["avg_confidence"],
                    "fps": r["fps"],
                    "latencyMs": r["latency_ms"],
                    "timestamp": r["timestamp"],
                }
                for r in reversed(rows)
            ]
        finally:
            conn.close()


def prune_old_analytics(retention_days: int = 7) -> Dict[str, int]:
    from datetime import timedelta

    cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, retention_days))).strftime("%Y-%m-%dT%H:%M:%SZ")
    with _DB_LOCK:
        conn = _connect()
        try:
            c1 = conn.execute("DELETE FROM vehicle_crossings WHERE timestamp < ?", (cutoff,)).rowcount
            c2 = conn.execute("DELETE FROM traffic_density_samples WHERE timestamp < ?", (cutoff,)).rowcount
            c3 = conn.execute("DELETE FROM privacy_audit_events WHERE timestamp < ?", (cutoff,)).rowcount
            conn.commit()
            return {
                "deletedCrossings": c1,
                "deletedDensitySamples": c2,
                "deletedPrivacyEvents": c3,
                "retentionDays": retention_days,
            }
        finally:
            conn.close()


# ============================================================================
# Phase 4 Privacy Shield Persistence (Metadata Only — ZERO Images / Plates!)
# ============================================================================
DEFAULT_PRIVACY_CONFIG: Dict[str, Any] = {
    "scopeId": "GLOBAL",
    "faceEnabled": True,
    "plateEnabled": True,
    "method": "both",
    "blurStrength": 3,
    "faceConfThreshold": 0.55,
    "plateConfThreshold": 0.25,
    "failSafeEnabled": True,
    "updatedBy": "default",
    "updatedAt": None,
}


def get_privacy_config(scope_id: str = "GLOBAL") -> Dict[str, Any]:
    sid = (scope_id or "GLOBAL").strip().upper()
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM privacy_config WHERE scope_id = ?", (sid,)).fetchone()
            if not row and sid != "GLOBAL":
                row = conn.execute("SELECT * FROM privacy_config WHERE scope_id = 'GLOBAL'").fetchone()
            if not row:
                out = dict(DEFAULT_PRIVACY_CONFIG)
                out["scopeId"] = sid
                return out
            return {
                "scopeId": row["scope_id"],
                "faceEnabled": bool(row["face_enabled"]),
                "plateEnabled": bool(row["plate_enabled"]),
                "method": row["method"],
                "blurStrength": int(row["blur_strength"]),
                "faceConfThreshold": float(row["face_conf_threshold"]),
                "plateConfThreshold": float(row["plate_conf_threshold"]),
                "failSafeEnabled": bool(row["fail_safe_enabled"]),
                "updatedBy": row["updated_by"],
                "updatedAt": row["updated_at"],
            }
        finally:
            conn.close()


def save_privacy_config(scope_id: str, cfg: Dict[str, Any], updated_by: str) -> Dict[str, Any]:
    sid = (scope_id or "GLOBAL").strip().upper()
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO privacy_config (
                    scope_id, face_enabled, plate_enabled, method, blur_strength,
                    face_conf_threshold, plate_conf_threshold, fail_safe_enabled,
                    updated_by, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scope_id) DO UPDATE SET
                    face_enabled = excluded.face_enabled,
                    plate_enabled = excluded.plate_enabled,
                    method = excluded.method,
                    blur_strength = excluded.blur_strength,
                    face_conf_threshold = excluded.face_conf_threshold,
                    plate_conf_threshold = excluded.plate_conf_threshold,
                    fail_safe_enabled = excluded.fail_safe_enabled,
                    updated_by = excluded.updated_by,
                    updated_at = excluded.updated_at
                """,
                (
                    sid,
                    1 if cfg["faceEnabled"] else 0,
                    1 if cfg["plateEnabled"] else 0,
                    cfg["method"],
                    int(cfg["blurStrength"]),
                    float(cfg["faceConfThreshold"]),
                    float(cfg["plateConfThreshold"]),
                    1 if cfg["failSafeEnabled"] else 0,
                    updated_by,
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_privacy_config(sid)


def insert_privacy_audit_event(
    camera_id: Optional[str],
    event_type: str,
    faces_anonymized: int = 0,
    plates_anonymized: int = 0,
    status: str = "ACTIVE",
    error_detail: Optional[str] = None,
    model_version: str = "",
    actor: str = "system",
    role: str = "system",
) -> Dict[str, Any]:
    now = utc_now_iso()
    safe_err = scrub_sensitive_text(error_detail) if error_detail else None
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO privacy_audit_events (
                    timestamp, camera_id, event_type, faces_anonymized, plates_anonymized,
                    status, error_detail, model_version, actor, role
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    now,
                    camera_id,
                    event_type,
                    int(faces_anonymized),
                    int(plates_anonymized),
                    status,
                    safe_err,
                    model_version,
                    actor,
                    role,
                ),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "cameraId": camera_id,
                "eventType": event_type,
                "facesAnonymized": int(faces_anonymized),
                "platesAnonymized": int(plates_anonymized),
                "status": status,
                "errorDetail": safe_err,
                "modelVersion": model_version,
                "actor": actor,
                "role": role,
            }
        finally:
            conn.close()


def list_privacy_audit_events(
    limit: int = 100,
    camera_id: Optional[str] = None,
    event_type: Optional[str] = None,
) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 500))
    clauses: List[str] = []
    params: List[Any] = []
    if camera_id and camera_id != "ALL":
        clauses.append("camera_id = ?")
        params.append(camera_id.strip().upper())
    if event_type and event_type != "ALL":
        clauses.append("event_type = ?")
        params.append(event_type.strip().upper())
    sql = "SELECT * FROM privacy_audit_events"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(sql, params).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "cameraId": r["camera_id"],
                    "eventType": r["event_type"],
                    "facesAnonymized": r["faces_anonymized"],
                    "platesAnonymized": r["plates_anonymized"],
                    "status": r["status"],
                    "errorDetail": r["error_detail"],
                    "modelVersion": r["model_version"],
                    "actor": r["actor"],
                    "role": r["role"],
                }
                for r in rows
            ]
        finally:
            conn.close()


# ============================================================================
# Phase 5 Intelligent Traffic Management Persistence
# ============================================================================
def list_intersections() -> List[Dict[str, Any]]:
    import json

    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM intersections ORDER BY id ASC").fetchall()
            out = []
            for r in rows:
                d_rows = conn.execute(
                    "SELECT * FROM intersection_directions WHERE intersection_id = ? ORDER BY direction ASC",
                    (r["id"],),
                ).fetchall()
                out.append({
                    "id": r["id"],
                    "name": r["name"],
                    "zoneId": r["zone_id"],
                    "location": r["location"],
                    "latitude": r["latitude"],
                    "longitude": r["longitude"],
                    "controllerMode": r["controller_mode"],
                    "hardwareConnected": bool(r["hardware_connected"]),
                    "config": json.loads(r["config_json"]),
                    "directions": [
                        {
                            "direction": dr["direction"],
                            "cameraId": dr["camera_id"],
                            "priorityWeight": float(dr["priority_weight"]),
                            "lanes": int(dr["lanes"]),
                        }
                        for dr in d_rows
                    ],
                    "createdAt": r["created_at"],
                    "updatedAt": r["updated_at"],
                })
            return out
        finally:
            conn.close()


def get_intersection(intersection_id: str) -> Optional[Dict[str, Any]]:
    iid = intersection_id.strip().upper()
    return next((i for i in list_intersections() if i["id"] == iid), None)


def upsert_intersection(data: Dict[str, Any]) -> Dict[str, Any]:
    import json

    now = utc_now_iso()
    iid = data["id"].strip().upper()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO intersections (
                    id, name, zone_id, location, latitude, longitude,
                    controller_mode, hardware_connected, config_json, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, 'SIMULATION_MODE', 0, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    zone_id = excluded.zone_id,
                    location = excluded.location,
                    latitude = excluded.latitude,
                    longitude = excluded.longitude,
                    config_json = excluded.config_json,
                    updated_at = excluded.updated_at
                """,
                (
                    iid,
                    data["name"].strip(),
                    data.get("zoneId"),
                    (data.get("location") or "").strip(),
                    data.get("latitude"),
                    data.get("longitude"),
                    json.dumps(data["config"]),
                    now,
                    now,
                ),
            )
            for dr in data.get("directions", []):
                conn.execute(
                    """
                    INSERT INTO intersection_directions (intersection_id, direction, camera_id, priority_weight, lanes)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(intersection_id, direction) DO UPDATE SET
                        camera_id = excluded.camera_id,
                        priority_weight = excluded.priority_weight,
                        lanes = excluded.lanes
                    """,
                    (
                        iid,
                        dr["direction"],
                        dr.get("cameraId") or None,
                        float(dr.get("priorityWeight", 1.0)),
                        int(dr.get("lanes", 2)),
                    ),
                )
            conn.commit()
        finally:
            conn.close()
    return get_intersection(iid)  # type: ignore[return-value]


def insert_signal_event(
    intersection_id: str,
    event_type: str,
    phase: str,
    actor: str,
    role: str,
    detail: str,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO signal_event_history (timestamp, intersection_id, event_type, phase, actor, role, detail)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (now, intersection_id, event_type, phase, actor, role, detail),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "intersectionId": intersection_id,
                "eventType": event_type,
                "phase": phase,
                "actor": actor,
                "role": role,
                "detail": detail,
            }
        finally:
            conn.close()


def list_signal_events(intersection_id: Optional[str] = None, limit: int = 80) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 300))
    with _DB_LOCK:
        conn = _connect()
        try:
            if intersection_id and intersection_id != "ALL":
                rows = conn.execute(
                    "SELECT * FROM signal_event_history WHERE intersection_id = ? ORDER BY id DESC LIMIT ?",
                    (intersection_id.strip().upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM signal_event_history ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "intersectionId": r["intersection_id"],
                    "eventType": r["event_type"],
                    "phase": r["phase"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def insert_congestion_event(
    intersection_id: str,
    direction: str,
    condition: str,
    severity: str,
    recommended_action: str,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO congestion_events (
                    timestamp, intersection_id, direction, condition, severity, recommended_action, acknowledged
                )
                VALUES (?, ?, ?, ?, ?, ?, 0)
                """,
                (now, intersection_id, direction, condition, severity, recommended_action),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "intersectionId": intersection_id,
                "direction": direction,
                "condition": condition,
                "severity": severity,
                "recommendedAction": recommended_action,
                "acknowledged": False,
            }
        finally:
            conn.close()


def list_congestion_events(intersection_id: Optional[str] = None, limit: int = 80) -> List[Dict[str, Any]]:
    limit = max(1, min(limit, 300))
    with _DB_LOCK:
        conn = _connect()
        try:
            if intersection_id and intersection_id != "ALL":
                rows = conn.execute(
                    "SELECT * FROM congestion_events WHERE intersection_id = ? ORDER BY id DESC LIMIT ?",
                    (intersection_id.strip().upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM congestion_events ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "intersectionId": r["intersection_id"],
                    "direction": r["direction"],
                    "condition": r["condition"],
                    "severity": r["severity"],
                    "recommendedAction": r["recommended_action"],
                    "acknowledged": bool(r["acknowledged"]),
                }
                for r in rows
            ]
        finally:
            conn.close()


def acknowledge_congestion_event(event_id: int) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("UPDATE congestion_events SET acknowledged = 1 WHERE id = ?", (event_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ============================================================================
# Phase 6 Emergency Requests, Green Corridors, Notifications & Audit
# ============================================================================
def _row_to_emergency(r: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": r["id"],
        "vehicleCategory": r["vehicle_category"],
        "vehicleLabel": r["vehicle_label"],
        "source": r["source"],
        "sourceCameraId": r["source_camera_id"],
        "trackId": r["track_id"],
        "confidence": r["confidence"],
        "locationMode": r["location_mode"],
        "startNode": r["start_node"],
        "destinationNode": r["destination_node"],
        "currentNode": r["current_node"],
        "status": r["status"],
        "assignedOperator": r["assigned_operator"],
        "verificationNote": r["verification_note"],
        "createdAt": r["created_at"],
        "verifiedAt": r["verified_at"],
        "activatedAt": r["activated_at"],
        "completedAt": r["completed_at"],
        "updatedAt": r["updated_at"],
    }


def _row_to_corridor(r: sqlite3.Row) -> Dict[str, Any]:
    import json

    return {
        "id": r["id"],
        "emergencyId": r["emergency_id"],
        "route": json.loads(r["route_json"]),
        "intersections": json.loads(r["intersection_plan_json"]),
        "currentIntersection": r["current_intersection"],
        "nextIntersection": r["next_intersection"],
        "progressPct": round(float(r["progress_pct"]), 1),
        "approvalStatus": r["approval_status"],
        "approvedBy": r["approved_by"],
        "status": r["status"],
        "simulationMode": bool(r["simulation_mode"]),
        "createdAt": r["created_at"],
        "activatedAt": r["activated_at"],
        "completedAt": r["completed_at"],
        "updatedAt": r["updated_at"],
    }


def create_emergency_request(data: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            count = conn.execute("SELECT COUNT(*) FROM emergency_requests").fetchone()[0] + 1
            eid = data.get("id") or f"EMG-{count:04d}"
            while conn.execute("SELECT 1 FROM emergency_requests WHERE id = ?", (eid,)).fetchone():
                count += 1
                eid = f"EMG-{count:04d}"
            conn.execute(
                """
                INSERT INTO emergency_requests (
                    id, vehicle_category, vehicle_label, source, source_camera_id, track_id, confidence,
                    location_mode, start_node, destination_node, current_node, status,
                    assigned_operator, verification_note, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    eid,
                    data["vehicleCategory"],
                    data["vehicleLabel"],
                    data["source"],
                    data.get("sourceCameraId"),
                    data.get("trackId"),
                    data.get("confidence"),
                    data.get("locationMode", "SIMULATED"),
                    data["startNode"],
                    data.get("destinationNode"),
                    data["startNode"],
                    data.get("status", "PENDING_VERIFICATION"),
                    data.get("assignedOperator"),
                    data.get("verificationNote"),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM emergency_requests WHERE id = ?", (eid,)).fetchone()
            return _row_to_emergency(row)
        finally:
            conn.close()


def list_emergency_requests() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM emergency_requests ORDER BY created_at DESC, id DESC").fetchall()
            return [_row_to_emergency(r) for r in rows]
        finally:
            conn.close()


def get_emergency_request(emergency_id: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM emergency_requests WHERE id = ?", (emergency_id,)).fetchone()
            return _row_to_emergency(row) if row else None
        finally:
            conn.close()


def update_emergency_request(emergency_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    col_map = {
        "destinationNode": "destination_node",
        "currentNode": "current_node",
        "status": "status",
        "assignedOperator": "assigned_operator",
        "verificationNote": "verification_note",
        "verifiedAt": "verified_at",
        "activatedAt": "activated_at",
        "completedAt": "completed_at",
    }
    updates = {col_map[k]: v for k, v in fields.items() if k in col_map}
    if not updates:
        return get_emergency_request(emergency_id)
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k} = ?" for k in updates.keys())
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(f"UPDATE emergency_requests SET {sets} WHERE id = ?", list(updates.values()) + [emergency_id])
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM emergency_requests WHERE id = ?", (emergency_id,)).fetchone()
            return _row_to_emergency(row) if row else None
        finally:
            conn.close()


def create_green_corridor(emergency_id: str, route: Dict[str, Any]) -> Dict[str, Any]:
    import json

    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            count = conn.execute("SELECT COUNT(*) FROM green_corridors").fetchone()[0] + 1
            cid = f"COR-{count:04d}"
            while conn.execute("SELECT 1 FROM green_corridors WHERE id = ?", (cid,)).fetchone():
                count += 1
                cid = f"COR-{count:04d}"
            ints = route.get("intersections", [])
            curr_i = ints[0]["intersectionId"] if ints else None
            next_i = ints[1]["intersectionId"] if len(ints) > 1 else None
            conn.execute(
                """
                INSERT INTO green_corridors (
                    id, emergency_id, route_json, intersection_plan_json,
                    current_intersection, next_intersection, progress_pct,
                    approval_status, status, simulation_mode, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, 0.0, 'PENDING_APPROVAL', 'PROPOSED', 1, ?, ?)
                """,
                (cid, emergency_id, json.dumps(route), json.dumps(ints), curr_i, next_i, now, now),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM green_corridors WHERE id = ?", (cid,)).fetchone()
            return _row_to_corridor(row)
        finally:
            conn.close()


def list_green_corridors() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM green_corridors ORDER BY created_at DESC, id DESC").fetchall()
            return [_row_to_corridor(r) for r in rows]
        finally:
            conn.close()


def get_green_corridor(corridor_id: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM green_corridors WHERE id = ?", (corridor_id,)).fetchone()
            return _row_to_corridor(row) if row else None
        finally:
            conn.close()


def update_green_corridor(corridor_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    import json

    updates: Dict[str, Any] = {}
    if "intersections" in fields:
        updates["intersection_plan_json"] = json.dumps(fields["intersections"])
    for js_key, col in [
        ("currentIntersection", "current_intersection"),
        ("nextIntersection", "next_intersection"),
        ("progressPct", "progress_pct"),
        ("approvalStatus", "approval_status"),
        ("approvedBy", "approved_by"),
        ("status", "status"),
        ("activatedAt", "activated_at"),
        ("completedAt", "completed_at"),
    ]:
        if js_key in fields:
            updates[col] = fields[js_key]
    if not updates:
        return get_green_corridor(corridor_id)
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k} = ?" for k in updates.keys())
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(f"UPDATE green_corridors SET {sets} WHERE id = ?", list(updates.values()) + [corridor_id])
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM green_corridors WHERE id = ?", (corridor_id,)).fetchone()
            return _row_to_corridor(row) if row else None
        finally:
            conn.close()


def insert_emergency_notification(
    event_type: str,
    severity: str,
    message: str,
    emergency_id: Optional[str] = None,
    corridor_id: Optional[str] = None,
    dedup_key: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            try:
                cur = conn.execute(
                    """
                    INSERT INTO emergency_notifications (
                        timestamp, dedup_key, event_type, severity, emergency_id, corridor_id, message, acknowledged
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
                    """,
                    (now, dedup_key, event_type, severity, emergency_id, corridor_id, message),
                )
                conn.commit()
                return {
                    "id": cur.lastrowid,
                    "timestamp": now,
                    "eventType": event_type,
                    "severity": severity,
                    "emergencyId": emergency_id,
                    "corridorId": corridor_id,
                    "message": message,
                    "acknowledged": False,
                }
            except sqlite3.IntegrityError:
                return None  # Deduplicated!
        finally:
            conn.close()


def list_emergency_notifications(limit: int = 60) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM emergency_notifications ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "eventType": r["event_type"],
                    "severity": r["severity"],
                    "emergencyId": r["emergency_id"],
                    "corridorId": r["corridor_id"],
                    "message": r["message"],
                    "acknowledged": bool(r["acknowledged"]),
                }
                for r in rows
            ]
        finally:
            conn.close()


def ack_emergency_notification(notif_id: int) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("UPDATE emergency_notifications SET acknowledged = 1 WHERE id = ?", (notif_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def insert_emergency_event(
    event_type: str,
    actor: str,
    role: str,
    detail: str,
    emergency_id: Optional[str] = None,
    corridor_id: Optional[str] = None,
) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO emergency_event_history (
                    timestamp, emergency_id, corridor_id, event_type, actor, role, detail
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (now, emergency_id, corridor_id, event_type, actor, role, detail),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "emergencyId": emergency_id,
                "corridorId": corridor_id,
                "eventType": event_type,
                "actor": actor,
                "role": role,
                "detail": detail,
            }
        finally:
            conn.close()


def list_emergency_events(limit: int = 100) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM emergency_event_history ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "emergencyId": r["emergency_id"],
                    "corridorId": r["corridor_id"],
                    "eventType": r["event_type"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


# ============================================================================
# Phase 7 Accident & Traffic Anomaly Persistence
# ============================================================================
def _row_to_p7_incident(r: sqlite3.Row) -> Dict[str, Any]:
    import json

    return {
        "id": r["id"],
        "cameraId": r["camera_id"],
        "zoneId": r["zone_id"],
        "locationLabel": r["location_label"],
        "category": r["category"],
        "severity": r["severity"],
        "detectionMethod": r["detection_method"],
        "status": r["status"],
        "trackIds": json.loads(r["track_ids_json"] or "[]"),
        "summary": r["summary"],
        "recommendedAction": r["recommended_action"],
        "evidencePath": r["evidence_path"],
        "evidenceStatus": r["evidence_status"],
        "assignedOperator": r["assigned_operator"],
        "notes": r["notes"],
        "durationSec": float(r["duration_sec"]),
        "linkedEmergencyId": r["linked_emergency_id"],
        "createdAt": r["created_at"],
        "verifiedAt": r["verified_at"],
        "resolvedAt": r["resolved_at"],
        "updatedAt": r["updated_at"],
    }


def insert_phase7_incident(data: Dict[str, Any]) -> Dict[str, Any]:
    import json

    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            count = conn.execute("SELECT COUNT(*) FROM phase7_incidents").fetchone()[0] + 1
            iid = f"INC-{count:04d}"
            while conn.execute("SELECT 1 FROM phase7_incidents WHERE id = ?", (iid,)).fetchone():
                count += 1
                iid = f"INC-{count:04d}"
            conn.execute(
                """
                INSERT INTO phase7_incidents (
                    id, camera_id, zone_id, location_label, category, severity,
                    detection_method, status, track_ids_json, summary, recommended_action,
                    evidence_path, evidence_status, duration_sec, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    iid,
                    data["cameraId"],
                    data.get("zoneId"),
                    data.get("locationLabel", ""),
                    data["category"],
                    data["severity"],
                    data["detectionMethod"],
                    data.get("status", "PENDING_VERIFICATION"),
                    json.dumps(data.get("trackIds", [])),
                    data["summary"],
                    data.get("recommendedAction", ""),
                    data.get("evidencePath"),
                    data.get("evidenceStatus", "NONE"),
                    float(data.get("durationSec", 0.0)),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM phase7_incidents WHERE id = ?", (iid,)).fetchone()
            return _row_to_p7_incident(row)
        finally:
            conn.close()


def list_phase7_incidents(
    status_filter: Optional[str] = None,
    category: Optional[str] = None,
    camera_id: Optional[str] = None,
    limit: int = 120,
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if status_filter and status_filter != "ALL":
        clauses.append("status = ?")
        params.append(status_filter.upper())
    if category and category != "ALL":
        clauses.append("category = ?")
        params.append(category.lower())
    if camera_id and camera_id != "ALL":
        clauses.append("camera_id = ?")
        params.append(camera_id.upper())
    sql = "SELECT * FROM phase7_incidents"
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY created_at DESC, id DESC LIMIT ?"
    params.append(max(1, min(limit, 400)))
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(sql, params).fetchall()
            return [_row_to_p7_incident(r) for r in rows]
        finally:
            conn.close()


def get_phase7_incident(incident_id: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM phase7_incidents WHERE id = ?", (incident_id.upper(),)).fetchone()
            return _row_to_p7_incident(row) if row else None
        finally:
            conn.close()


def update_phase7_incident(incident_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    col_map = {
        "status": "status",
        "evidencePath": "evidence_path",
        "evidenceStatus": "evidence_status",
        "assignedOperator": "assigned_operator",
        "notes": "notes",
        "linkedEmergencyId": "linked_emergency_id",
        "verifiedAt": "verified_at",
        "resolvedAt": "resolved_at",
    }
    updates = {col_map[k]: v for k, v in fields.items() if k in col_map}
    if not updates:
        return get_phase7_incident(incident_id)
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k} = ?" for k in updates.keys())
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(f"UPDATE phase7_incidents SET {sets} WHERE id = ?", list(updates.values()) + [incident_id.upper()])
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM phase7_incidents WHERE id = ?", (incident_id.upper(),)).fetchone()
            return _row_to_p7_incident(row) if row else None
        finally:
            conn.close()


def get_phase7_config(camera_id: str) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    with _DB_LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM phase7_incident_config WHERE camera_id = ?", (cid,)).fetchone()
            if not row:
                return {
                    "cameraId": cid,
                    "allowedDirection": None,  # Unconfigured by default (no false wrong-way alerts!)
                    "stationarySeconds": 12.0,
                    "blockageSeconds": 25.0,
                    "congestionThreshold": 10,
                    "cooldownSeconds": 30.0,
                    "updatedAt": None,
                }
            return {
                "cameraId": row["camera_id"],
                "allowedDirection": row["allowed_direction"],
                "stationarySeconds": float(row["stationary_seconds"]),
                "blockageSeconds": float(row["blockage_seconds"]),
                "congestionThreshold": int(row["congestion_threshold"]),
                "cooldownSeconds": float(row["cooldown_seconds"]),
                "updatedAt": row["updated_at"],
            }
        finally:
            conn.close()


def save_phase7_config(camera_id: str, cfg: Dict[str, Any]) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO phase7_incident_config (
                    camera_id, allowed_direction, stationary_seconds, blockage_seconds,
                    congestion_threshold, cooldown_seconds, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(camera_id) DO UPDATE SET
                    allowed_direction = excluded.allowed_direction,
                    stationary_seconds = excluded.stationary_seconds,
                    blockage_seconds = excluded.blockage_seconds,
                    congestion_threshold = excluded.congestion_threshold,
                    cooldown_seconds = excluded.cooldown_seconds,
                    updated_at = excluded.updated_at
                """,
                (
                    cid,
                    cfg.get("allowedDirection") or None,
                    float(cfg["stationarySeconds"]),
                    float(cfg["blockageSeconds"]),
                    int(cfg["congestionThreshold"]),
                    float(cfg["cooldownSeconds"]),
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_phase7_config(cid)


def insert_phase7_audit(incident_id: str, event_type: str, actor: str, role: str, detail: str) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO phase7_incident_audit (timestamp, incident_id, event_type, actor, role, detail)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (now, incident_id.upper(), event_type, actor, role, detail),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "timestamp": now,
                "incidentId": incident_id.upper(),
                "eventType": event_type,
                "actor": actor,
                "role": role,
                "detail": detail,
            }
        finally:
            conn.close()


def list_phase7_audit(incident_id: Optional[str] = None, limit: int = 120) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            if incident_id:
                rows = conn.execute(
                    "SELECT * FROM phase7_incident_audit WHERE incident_id = ? ORDER BY id DESC LIMIT ?",
                    (incident_id.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM phase7_incident_audit ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "incidentId": r["incident_id"],
                    "eventType": r["event_type"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


# ============================================================================
# Phase 8 Federated Learning Persistence
# ============================================================================
def insert_fl_audit(event_type: str, actor: str, role: str, detail: str, target_id: Optional[str] = None) -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO fl_audit_log (timestamp, event_type, actor, role, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
                (now, event_type, actor, role, target_id, detail),
            )
            conn.commit()
        finally:
            conn.close()


def list_fl_audit(limit: int = 100) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM fl_audit_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "eventType": r["event_type"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "targetId": r["target_id"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def list_fl_clients() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM fl_edge_clients ORDER BY id ASC").fetchall()
            return [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "zoneId": r["zone_id"],
                    "hardwareInfo": r["hardware_info"],
                    "status": r["status"],
                    "active": bool(r["active"]),
                    "participating": bool(r["participating"]),
                    "isTestClient": bool(r["is_test_client"]),
                    "currentModelVersion": r["current_model_version"],
                    "lastSyncAt": r["last_sync_at"],
                    "localTrainStatus": r["local_train_status"],
                    "createdAt": r["created_at"],
                    "updatedAt": r["updated_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def get_fl_client_row(client_id: str) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT * FROM fl_edge_clients WHERE id = ?", (client_id.strip().upper(),)).fetchone()
            return dict(r) if r else None
        finally:
            conn.close()


def upsert_fl_client(data: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    cid = data["id"].strip().upper()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO fl_edge_clients (
                    id, name, zone_id, hardware_info, status, active, participating,
                    is_test_client, current_model_version, local_train_status,
                    auth_token_hash, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    zone_id = excluded.zone_id,
                    hardware_info = excluded.hardware_info,
                    active = excluded.active,
                    participating = excluded.participating,
                    status = excluded.status,
                    updated_at = excluded.updated_at
                """,
                (
                    cid,
                    data["name"].strip(),
                    data.get("zoneId"),
                    data.get("hardwareInfo", "Local CPU Test Node"),
                    data.get("status", "ONLINE"),
                    1 if data.get("active", True) else 0,
                    1 if data.get("participating", True) else 0,
                    1 if data.get("isTestClient", True) else 0,
                    data.get("currentModelVersion", "v1.0.0"),
                    data.get("localTrainStatus", "READY"),
                    data["authTokenHash"],
                    now,
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return next(c for c in list_fl_clients() if c["id"] == cid)


def update_fl_client_fields(client_id: str, fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    col_map = {
        "status": "status",
        "active": "active",
        "participating": "participating",
        "currentModelVersion": "current_model_version",
        "lastSyncAt": "last_sync_at",
        "localTrainStatus": "local_train_status",
    }
    updates = {}
    for k, v in fields.items():
        if k in col_map:
            updates[col_map[k]] = int(bool(v)) if k in ("active", "participating") else v
    if not updates:
        return next((c for c in list_fl_clients() if c["id"] == client_id.upper()), None)
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k} = ?" for k in updates.keys())
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(f"UPDATE fl_edge_clients SET {sets} WHERE id = ?", list(updates.values()) + [client_id.upper()])
            conn.commit()
            if cur.rowcount == 0:
                return None
        finally:
            conn.close()
    return next((c for c in list_fl_clients() if c["id"] == client_id.upper()), None)


def delete_fl_client(client_id: str) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM fl_edge_clients WHERE id = ?", (client_id.upper(),))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def insert_fl_model(data: Dict[str, Any]) -> Dict[str, Any]:
    import json

    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT OR REPLACE INTO fl_model_registry (
                    version, model_name, architecture, training_round, weights_json,
                    eval_status, accuracy, macro_precision, macro_recall, macro_f1,
                    eval_samples, inference_latency_ms, deployment_status,
                    previous_stable_version, approved_by, created_at, deployed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    data["version"],
                    data["modelName"],
                    data["architecture"],
                    int(data["trainingRound"]),
                    json.dumps(data["weights"]),
                    data.get("evalStatus", "EVALUATED"),
                    data.get("accuracy"),
                    data.get("macroPrecision"),
                    data.get("macroRecall"),
                    data.get("macroF1"),
                    int(data.get("evalSamples", 0)),
                    data.get("inferenceLatencyMs"),
                    data.get("deploymentStatus", "CANDIDATE"),
                    data.get("previousStableVersion"),
                    data.get("approvedBy"),
                    now,
                    data.get("deployedAt"),
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_fl_model(data["version"], include_weights=False)  # type: ignore[return-value]


def _row_to_fl_model(r: sqlite3.Row, include_weights: bool = False) -> Dict[str, Any]:
    import json

    out = {
        "version": r["version"],
        "modelName": r["model_name"],
        "architecture": r["architecture"],
        "trainingRound": r["training_round"],
        "evalStatus": r["eval_status"],
        "accuracy": r["accuracy"],
        "macroPrecision": r["macro_precision"],
        "macroRecall": r["macro_recall"],
        "macroF1": r["macro_f1"],
        "evalSamples": r["eval_samples"],
        "inferenceLatencyMs": r["inference_latency_ms"],
        "deploymentStatus": r["deployment_status"],
        "previousStableVersion": r["previous_stable_version"],
        "approvedBy": r["approved_by"],
        "createdAt": r["created_at"],
        "deployedAt": r["deployed_at"],
    }
    if include_weights:
        out["weights"] = json.loads(r["weights_json"])
    return out


def list_fl_models() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM fl_model_registry ORDER BY training_round DESC, created_at DESC").fetchall()
            return [_row_to_fl_model(r, False) for r in rows]
        finally:
            conn.close()


def get_fl_model(version: str, include_weights: bool = False) -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT * FROM fl_model_registry WHERE version = ?", (version,)).fetchone()
            return _row_to_fl_model(r, include_weights) if r else None
        finally:
            conn.close()


def update_fl_model_status(version: str, status_val: str, approved_by: Optional[str] = None, previous_stable: Optional[str] = None) -> Optional[Dict[str, Any]]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            if status_val == "DEPLOYED":
                conn.execute("UPDATE fl_model_registry SET deployment_status = 'ARCHIVED' WHERE deployment_status = 'DEPLOYED' AND version != ?", (version,))
                conn.execute(
                    "UPDATE fl_model_registry SET deployment_status = 'DEPLOYED', deployed_at = ?, previous_stable_version = COALESCE(?, previous_stable_version) WHERE version = ?",
                    (now, previous_stable, version),
                )
            elif approved_by:
                conn.execute("UPDATE fl_model_registry SET deployment_status = ?, approved_by = ? WHERE version = ?", (status_val, approved_by, version))
            else:
                conn.execute("UPDATE fl_model_registry SET deployment_status = ? WHERE version = ?", (status_val, version))
            conn.commit()
        finally:
            conn.close()
    return get_fl_model(version, False)


def insert_fl_round(data: Dict[str, Any]) -> None:
    import json

    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT OR REPLACE INTO fl_training_rounds (
                    round_number, model_base_version, new_model_version, status, aggregation_method,
                    accepted_clients, rejected_clients, epsilon_spent, epsilon_cumulative,
                    epsilon_budget, clip_norm, noise_sigma, elapsed_ms, summary_json, created_at, completed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(data["roundNumber"]),
                    data["modelBaseVersion"],
                    data.get("newModelVersion"),
                    data["status"],
                    data["aggregationMethod"],
                    int(data.get("acceptedClients", 0)),
                    int(data.get("rejectedClients", 0)),
                    float(data.get("epsilonSpent", 0.0)),
                    float(data.get("epsilonCumulative", 0.0)),
                    float(data.get("epsilonBudget", 6.5)),
                    float(data.get("clipNorm", 1.6)),
                    float(data.get("noiseSigma", 0.045)),
                    float(data.get("elapsedMs", 0.0)),
                    json.dumps(data.get("summary", {})),
                    now,
                    data.get("completedAt", now),
                ),
            )
            conn.commit()
        finally:
            conn.close()


def list_fl_rounds() -> List[Dict[str, Any]]:
    import json

    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM fl_training_rounds ORDER BY round_number DESC").fetchall()
            return [
                {
                    "roundNumber": r["round_number"],
                    "modelBaseVersion": r["model_base_version"],
                    "newModelVersion": r["new_model_version"],
                    "status": r["status"],
                    "aggregationMethod": r["aggregation_method"],
                    "acceptedClients": r["accepted_clients"],
                    "rejectedClients": r["rejected_clients"],
                    "epsilonSpent": r["epsilon_spent"],
                    "epsilonCumulative": r["epsilon_cumulative"],
                    "epsilonBudget": r["epsilon_budget"],
                    "clipNorm": r["clip_norm"],
                    "noiseSigma": r["noise_sigma"],
                    "elapsedMs": r["elapsed_ms"],
                    "summary": json.loads(r["summary_json"] or "{}"),
                    "createdAt": r["created_at"],
                    "completedAt": r["completed_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def record_fl_round_update(data: Dict[str, Any]) -> Tuple[bool, Optional[str]]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO fl_round_updates (
                    round_number, client_id, nonce_hex, base_version, sample_count,
                    update_norm, status, reject_reason, timestamp
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(data["roundNumber"]),
                    data["clientId"],
                    data["nonceHex"],
                    data["baseVersion"],
                    int(data["sampleCount"]),
                    float(data["updateNorm"]),
                    data["status"],
                    data.get("rejectReason"),
                    now,
                ),
            )
            conn.commit()
            return True, None
        except sqlite3.IntegrityError as exc:
            msg = str(exc).lower()
            if "nonce" in msg:
                return False, "REPLAY_NONCE_DETECTED"
            return False, "DUPLICATE_CLIENT_UPDATE"
        finally:
            conn.close()


# ============================================================================
# Phase 9 Predictive Maintenance & Edge Device Health Persistence
# ============================================================================
def insert_device_metric(m: Dict[str, Any]) -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO device_health_metrics (
                    device_id, timestamp, cpu_percent, ram_percent, ram_used_mb, ram_total_mb,
                    disk_percent, disk_free_gb, disk_total_gb, cpu_temp_c, gpu_util,
                    uptime_sec, network_latency_ms, ai_fps, ai_latency_ms, active_streams
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    m["deviceId"],
                    now,
                    m.get("cpuPercent"),
                    m.get("ramPercent"),
                    m.get("ramUsedMb"),
                    m.get("ramTotalMb"),
                    m.get("diskPercent"),
                    m.get("diskFreeGb"),
                    m.get("diskTotalGb"),
                    m.get("cpuTempC"),
                    m.get("gpuUtil"),
                    m.get("uptimeSec"),
                    m.get("networkLatencyMs"),
                    m.get("aiFps"),
                    m.get("aiLatencyMs"),
                    int(m.get("activeStreams", 0)),
                ),
            )
            conn.commit()
        finally:
            conn.close()


def list_device_metrics(device_id: str, limit: int = 60) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT * FROM device_health_metrics WHERE device_id = ? ORDER BY id DESC LIMIT ?",
                (device_id, max(1, min(limit, 300))),
            ).fetchall()
            return [
                {
                    "id": r["id"],
                    "deviceId": r["device_id"],
                    "timestamp": r["timestamp"],
                    "cpuPercent": r["cpu_percent"],
                    "ramPercent": r["ram_percent"],
                    "ramUsedMb": r["ram_used_mb"],
                    "ramTotalMb": r["ram_total_mb"],
                    "diskPercent": r["disk_percent"],
                    "diskFreeGb": r["disk_free_gb"],
                    "diskTotalGb": r["disk_total_gb"],
                    "cpuTempC": r["cpu_temp_c"],
                    "gpuUtil": r["gpu_util"],
                    "uptimeSec": r["uptime_sec"],
                    "networkLatencyMs": r["network_latency_ms"],
                    "aiFps": r["ai_fps"],
                    "aiLatencyMs": r["ai_latency_ms"],
                    "activeStreams": r["active_streams"],
                }
                for r in reversed(rows)
            ]
        finally:
            conn.close()


def upsert_device_heartbeat(device_id: str, status: str = "ONLINE", model_version: str = "", notes: str = "") -> Dict[str, Any]:
    now = utc_now_iso()
    did = device_id.strip().upper()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO device_heartbeats (device_id, last_heartbeat_at, status, model_version, notes)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(device_id) DO UPDATE SET
                    last_heartbeat_at = excluded.last_heartbeat_at,
                    status = excluded.status,
                    model_version = excluded.model_version,
                    notes = excluded.notes
                """,
                (did, now, status, model_version, notes),
            )
            conn.commit()
        finally:
            conn.close()
    return {"deviceId": did, "lastHeartbeatAt": now, "status": status, "modelVersion": model_version, "notes": notes}


def list_device_heartbeats() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM device_heartbeats ORDER BY device_id ASC").fetchall()
            return [
                {
                    "deviceId": r["device_id"],
                    "lastHeartbeatAt": r["last_heartbeat_at"],
                    "status": r["status"],
                    "modelVersion": r["model_version"],
                    "notes": r["notes"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def insert_maintenance_alert(data: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            cnt = conn.execute("SELECT COUNT(*) FROM maintenance_alerts").fetchone()[0] + 1
            aid = f"MNT-{cnt:04d}"
            while conn.execute("SELECT 1 FROM maintenance_alerts WHERE id = ?", (aid,)).fetchone():
                cnt += 1
                aid = f"MNT-{cnt:04d}"
            conn.execute(
                """
                INSERT INTO maintenance_alerts (
                    id, timestamp, dedup_key, device_id, severity, category,
                    title, detail, recommended_action, status
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
                """,
                (
                    aid,
                    now,
                    data.get("dedupKey"),
                    data["deviceId"],
                    data["severity"],
                    data["category"],
                    data["title"],
                    data["detail"],
                    data["recommendedAction"],
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM maintenance_alerts WHERE id = ?", (aid,)).fetchone()
            return _row_to_maint_alert(row)
        finally:
            conn.close()


def _row_to_maint_alert(r: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": r["id"],
        "timestamp": r["timestamp"],
        "deviceId": r["device_id"],
        "severity": r["severity"],
        "category": r["category"],
        "title": r["title"],
        "detail": r["detail"],
        "recommendedAction": r["recommended_action"],
        "status": r["status"],
        "assignedTo": r["assigned_to"],
        "acknowledgedAt": r["acknowledged_at"],
        "resolvedAt": r["resolved_at"],
    }


def list_maintenance_alerts(limit: int = 100) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM maintenance_alerts ORDER BY timestamp DESC, id DESC LIMIT ?", (limit,)).fetchall()
            return [_row_to_maint_alert(r) for r in rows]
        finally:
            conn.close()


def update_maintenance_alert(alert_id: str, new_status: str, actor: str) -> Optional[Dict[str, Any]]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            if new_status == "ACKNOWLEDGED":
                cur = conn.execute(
                    "UPDATE maintenance_alerts SET status = ?, assigned_to = ?, acknowledged_at = ? WHERE id = ?",
                    (new_status, actor, now, alert_id.upper()),
                )
            elif new_status == "RESOLVED":
                cur = conn.execute(
                    "UPDATE maintenance_alerts SET status = ?, resolved_at = ? WHERE id = ?",
                    (new_status, now, alert_id.upper()),
                )
            else:
                return None
            conn.commit()
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM maintenance_alerts WHERE id = ?", (alert_id.upper(),)).fetchone()
            return _row_to_maint_alert(row) if row else None
        finally:
            conn.close()


def get_maintenance_config() -> Dict[str, Any]:
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT * FROM maintenance_config WHERE scope_id = 'GLOBAL'").fetchone()
            if not r:
                return {
                    "intervalSec": 15.0,
                    "cpuWarn": 85.0,
                    "ramWarn": 88.0,
                    "ramCrit": 94.0,
                    "diskWarn": 85.0,
                    "latencyWarnMs": 250.0,
                    "heartbeatTimeoutSec": 60.0,
                    "cooldownSec": 120.0,
                    "updatedAt": None,
                }
            return {
                "intervalSec": float(r["interval_sec"]),
                "cpuWarn": float(r["cpu_warn"]),
                "ramWarn": float(r["ram_warn"]),
                "ramCrit": float(r["ram_crit"]),
                "diskWarn": float(r["disk_warn"]),
                "latencyWarnMs": float(r["latency_warn_ms"]),
                "heartbeatTimeoutSec": float(r["heartbeat_timeout_sec"]),
                "cooldownSec": float(r["cooldown_sec"]),
                "updatedAt": r["updated_at"],
            }
        finally:
            conn.close()


def save_maintenance_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO maintenance_config (
                    scope_id, interval_sec, cpu_warn, ram_warn, ram_crit,
                    disk_warn, latency_warn_ms, heartbeat_timeout_sec, cooldown_sec, updated_at
                )
                VALUES ('GLOBAL', ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scope_id) DO UPDATE SET
                    interval_sec = excluded.interval_sec,
                    cpu_warn = excluded.cpu_warn,
                    ram_warn = excluded.ram_warn,
                    ram_crit = excluded.ram_crit,
                    disk_warn = excluded.disk_warn,
                    latency_warn_ms = excluded.latency_warn_ms,
                    heartbeat_timeout_sec = excluded.heartbeat_timeout_sec,
                    cooldown_sec = excluded.cooldown_sec,
                    updated_at = excluded.updated_at
                """,
                (
                    float(cfg["intervalSec"]),
                    float(cfg["cpuWarn"]),
                    float(cfg["ramWarn"]),
                    float(cfg["ramCrit"]),
                    float(cfg["diskWarn"]),
                    float(cfg["latencyWarnMs"]),
                    float(cfg["heartbeatTimeoutSec"]),
                    float(cfg["cooldownSec"]),
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_maintenance_config()


def insert_maintenance_audit(event_type: str, actor: str, role: str, detail: str, target_id: Optional[str] = None) -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO maintenance_audit (timestamp, event_type, actor, role, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
                (now, event_type, actor, role, target_id, detail),
            )
            conn.commit()
        finally:
            conn.close()


def list_maintenance_audit(limit: int = 100) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM maintenance_audit ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "eventType": r["event_type"],
                    "actor": r["actor"],
                    "role": r["role"],
                    "targetId": r["target_id"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


# ============================================================================
# Phase 10 Cybersecurity, Sessions, MFA, RBAC & Tamper-Evident Audit Chain
# ============================================================================
DEFAULT_ROLES_PERMS: Dict[str, Dict[str, Any]] = {
    "admin": {
        "description": "Super Administrator — full platform & security control.",
        "permissions": [
            "users.view", "users.create", "users.update", "users.deactivate", "roles.manage",
            "cameras.view", "cameras.create", "cameras.update", "cameras.delete", "cameras.stream.view", "cameras.credentials.manage",
            "edge_devices.view", "edge_devices.manage", "ai_models.view", "ai_models.train", "ai_models.approve", "ai_models.deploy",
            "federated_learning.manage", "incidents.view", "incidents.verify", "incidents.resolve", "evidence.view", "evidence.export",
            "traffic.view", "traffic.configure", "traffic.signal.approve", "emergency.manage",
            "maintenance.view", "maintenance.manage", "security_events.view", "audit_logs.view", "security_settings.manage",
        ],
    },
    "security_admin": {
        "description": "Security Administrator — events, alerts, account security & audit logs.",
        "permissions": ["users.view", "users.update", "security_events.view", "audit_logs.view", "security_settings.manage", "evidence.view", "edge_devices.view"],
    },
    "traffic_admin": {
        "description": "Traffic Control Administrator — zones, signals & emergency workflows.",
        "permissions": ["traffic.view", "traffic.configure", "traffic.signal.approve", "emergency.manage", "incidents.view", "incidents.verify", "incidents.resolve"],
    },
    "ai_engineer": {
        "description": "AI/ML Engineer — training configs, evaluations & FL review.",
        "permissions": ["ai_models.view", "ai_models.train", "federated_learning.manage", "edge_devices.view", "cameras.view"],
    },
    "operator": {
        "description": "CCTV & Traffic Operator — live monitoring, incidents & approved overrides.",
        "permissions": ["cameras.view", "cameras.create", "cameras.update", "cameras.stream.view", "incidents.view", "incidents.verify", "incidents.resolve", "evidence.view", "traffic.view", "traffic.signal.approve", "emergency.manage", "maintenance.view"],
    },
    "maintenance_engineer": {
        "description": "Maintenance Engineer — edge device health & alerts.",
        "permissions": ["edge_devices.view", "maintenance.view", "maintenance.manage", "cameras.view"],
    },
    "auditor": {
        "description": "Auditor / Read-Only — security logs, audit history & reports only.",
        "permissions": ["audit_logs.view", "security_events.view", "evidence.view", "incidents.view", "traffic.view", "ai_models.view", "maintenance.view", "cameras.view"],
    },
    "viewer": {
        "description": "Basic read-only viewer.",
        "permissions": ["cameras.view", "traffic.view", "maintenance.view"],
    },
}


def seed_security_defaults() -> None:
    import json

    with _DB_LOCK:
        conn = _connect()
        try:
            for rname, meta in DEFAULT_ROLES_PERMS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO sec_roles (role_name, description, permissions_json, is_system) VALUES (?, ?, ?, 1)",
                    (rname, meta["description"], json.dumps(meta["permissions"])),
                )
            # Ensure every existing user has a sec_user_security row
            now = utc_now_iso()
            for row in conn.execute("SELECT username FROM users").fetchall():
                conn.execute(
                    "INSERT OR IGNORE INTO sec_user_security (username, active, failed_attempts, mfa_enabled, recovery_hashes_json, updated_at) VALUES (?, 1, 0, 0, '[]', ?)",
                    (row["username"], now),
                )
            conn.commit()
        finally:
            conn.close()


def get_sec_config() -> Dict[str, Any]:
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT * FROM sec_config WHERE scope_id = 'GLOBAL'").fetchone()
            if not r:
                return {
                    "maxLoginAttempts": 5,
                    "lockoutMinutes": 15,
                    "sessionTimeoutMin": 480,
                    "rateLimitPerMin": 240,
                    "loginRateLimitPerMin": 20,
                    "auditRetentionDays": 90,
                    "requireMfaAdmin": False,
                    "updatedAt": None,
                }
            return {
                "maxLoginAttempts": int(r["max_login_attempts"]),
                "lockoutMinutes": int(r["lockout_minutes"]),
                "sessionTimeoutMin": int(r["session_timeout_min"]),
                "rateLimitPerMin": int(r["rate_limit_per_min"]),
                "loginRateLimitPerMin": int(r["login_rate_limit_per_min"]),
                "auditRetentionDays": int(r["audit_retention_days"]),
                "requireMfaAdmin": bool(r["require_mfa_admin"]),
                "updatedAt": r["updated_at"],
            }
        finally:
            conn.close()


def save_sec_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO sec_config (
                    scope_id, max_login_attempts, lockout_minutes, session_timeout_min,
                    rate_limit_per_min, login_rate_limit_per_min, audit_retention_days,
                    require_mfa_admin, updated_at
                )
                VALUES ('GLOBAL', ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(scope_id) DO UPDATE SET
                    max_login_attempts = excluded.max_login_attempts,
                    lockout_minutes = excluded.lockout_minutes,
                    session_timeout_min = excluded.session_timeout_min,
                    rate_limit_per_min = excluded.rate_limit_per_min,
                    login_rate_limit_per_min = excluded.login_rate_limit_per_min,
                    audit_retention_days = excluded.audit_retention_days,
                    require_mfa_admin = excluded.require_mfa_admin,
                    updated_at = excluded.updated_at
                """,
                (
                    int(cfg["maxLoginAttempts"]),
                    int(cfg["lockoutMinutes"]),
                    int(cfg["sessionTimeoutMin"]),
                    int(cfg["rateLimitPerMin"]),
                    int(cfg["loginRateLimitPerMin"]),
                    int(cfg["auditRetentionDays"]),
                    1 if cfg.get("requireMfaAdmin") else 0,
                    now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return get_sec_config()


def get_user_security(username: str) -> Dict[str, Any]:
    import json

    uname = username.strip().lower()
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT * FROM sec_user_security WHERE username = ?", (uname,)).fetchone()
            if not r:
                conn.execute(
                    "INSERT OR IGNORE INTO sec_user_security (username, active, failed_attempts, mfa_enabled, recovery_hashes_json, updated_at) VALUES (?, 1, 0, 0, '[]', ?)",
                    (uname, now),
                )
                conn.commit()
                r = conn.execute("SELECT * FROM sec_user_security WHERE username = ?", (uname,)).fetchone()
            return {
                "username": r["username"],
                "active": bool(r["active"]),
                "failedAttempts": int(r["failed_attempts"]),
                "lockedUntil": r["locked_until"],
                "mfaEnabled": bool(r["mfa_enabled"]),
                "mfaSecretEncrypted": r["mfa_secret_encrypted"],
                "mfaLastStep": r["mfa_last_step"],
                "recoveryHashes": json.loads(r["recovery_hashes_json"] or "[]"),
                "passwordChangedAt": r["password_changed_at"],
                "updatedAt": r["updated_at"],
            }
        finally:
            conn.close()


def update_user_security(username: str, fields: Dict[str, Any]) -> None:
    import json

    col_map = {
        "active": "active",
        "failedAttempts": "failed_attempts",
        "lockedUntil": "locked_until",
        "mfaEnabled": "mfa_enabled",
        "mfaSecretEncrypted": "mfa_secret_encrypted",
        "mfaLastStep": "mfa_last_step",
        "passwordChangedAt": "password_changed_at",
    }
    updates: Dict[str, Any] = {}
    for k, v in fields.items():
        if k == "recoveryHashes":
            updates["recovery_hashes_json"] = json.dumps(v)
        elif k in col_map:
            updates[col_map[k]] = int(bool(v)) if k in ("active", "mfaEnabled") else v
    if not updates:
        return
    updates["updated_at"] = utc_now_iso()
    sets = ", ".join(f"{k} = ?" for k in updates.keys())
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(f"UPDATE sec_user_security SET {sets} WHERE username = ?", list(updates.values()) + [username.strip().lower()])
            conn.commit()
        finally:
            conn.close()


def create_user_record(username: str, display_name: str, role: str, password_salt: str, password_hash: str) -> Dict[str, Any]:
    now = utc_now_iso()
    uname = username.strip().lower()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO users (username, display_name, role, allowed_zone, password_salt, password_hash, created_at) VALUES (?, ?, ?, NULL, ?, ?, ?)",
                (uname, display_name.strip(), role, password_salt, password_hash, now),
            )
            conn.execute(
                "INSERT OR REPLACE INTO sec_user_security (username, active, failed_attempts, mfa_enabled, recovery_hashes_json, password_changed_at, updated_at) VALUES (?, 1, 0, 0, '[]', ?, ?)",
                (uname, now, now),
            )
            conn.commit()
        finally:
            conn.close()
    return {"username": uname, "displayName": display_name.strip(), "role": role, "active": True, "mfaEnabled": False}


def update_user_password(username: str, salt_hex: str, hash_hex: str) -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("UPDATE users SET password_salt = ?, password_hash = ? WHERE username = ?", (salt_hex, hash_hex, username.strip().lower()))
            conn.execute("UPDATE sec_user_security SET password_changed_at = ?, updated_at = ? WHERE username = ?", (now, now, username.strip().lower()))
            conn.commit()
        finally:
            conn.close()


def list_users_safe() -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                """
                SELECT u.username, u.display_name, u.role, u.created_at,
                       COALESCE(s.active, 1) AS active,
                       COALESCE(s.failed_attempts, 0) AS failed_attempts,
                       s.locked_until,
                       COALESCE(s.mfa_enabled, 0) AS mfa_enabled,
                       s.password_changed_at
                FROM users u
                LEFT JOIN sec_user_security s ON u.username = s.username
                ORDER BY u.username ASC
                """
            ).fetchall()
            return [
                {
                    "username": r["username"],
                    "displayName": r["display_name"],
                    "role": r["role"],
                    "createdAt": r["created_at"],
                    "active": bool(r["active"]),
                    "failedAttempts": int(r["failed_attempts"]),
                    "lockedUntil": r["locked_until"],
                    "mfaEnabled": bool(r["mfa_enabled"]),
                    "passwordChangedAt": r["password_changed_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def register_session(jti: str, username: str, role: str, expires_at: float, user_agent: str = "", source_ip: str = "") -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT OR REPLACE INTO sec_sessions (jti, username, role, created_at, last_seen_at, expires_at, user_agent, source_ip, revoked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)",
                (jti, username, role, now, now, float(expires_at), user_agent[:180], source_ip[:64]),
            )
            conn.commit()
        finally:
            conn.close()


def is_session_revoked(jti: str) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute("SELECT revoked FROM sec_sessions WHERE jti = ?", (jti,)).fetchone()
            if not r:
                return False
            return bool(r["revoked"])
        finally:
            conn.close()


def revoke_session_db(jti: str) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("UPDATE sec_sessions SET revoked = 1 WHERE jti = ?", (jti,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def revoke_other_sessions(username: str, keep_jti: str) -> int:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("UPDATE sec_sessions SET revoked = 1 WHERE username = ? AND jti != ? AND revoked = 0", (username, keep_jti))
            conn.commit()
            return cur.rowcount
        finally:
            conn.close()


def list_sessions(username: Optional[str] = None) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            if username:
                rows = conn.execute("SELECT * FROM sec_sessions WHERE username = ? ORDER BY created_at DESC LIMIT 60", (username,)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM sec_sessions ORDER BY created_at DESC LIMIT 100").fetchall()
            return [
                {
                    "jti": r["jti"],
                    "username": r["username"],
                    "role": r["role"],
                    "createdAt": r["created_at"],
                    "lastSeenAt": r["last_seen_at"],
                    "expiresAt": r["expires_at"],
                    "userAgent": r["user_agent"],
                    "sourceIp": r["source_ip"],
                    "revoked": bool(r["revoked"]),
                }
                for r in rows
            ]
        finally:
            conn.close()


def record_login_history(username: str, result: str, source_ip: str = "", user_agent: str = "", detail: str = "") -> None:
    now = utc_now_iso()
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO sec_login_history (timestamp, username, result, source_ip, user_agent, detail) VALUES (?, ?, ?, ?, ?, ?)",
                (now, username[:64], result, source_ip[:64], user_agent[:180], scrub_sensitive_text(detail)[:240]),
            )
            conn.commit()
        finally:
            conn.close()


def list_login_history(username: Optional[str] = None, limit: int = 80) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            if username:
                rows = conn.execute("SELECT * FROM sec_login_history WHERE username = ? ORDER BY id DESC LIMIT ?", (username, limit)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM sec_login_history ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "username": r["username"],
                    "result": r["result"],
                    "sourceIp": r["source_ip"],
                    "userAgent": r["user_agent"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def list_sec_roles() -> List[Dict[str, Any]]:
    import json

    seed_security_defaults()
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM sec_roles ORDER BY role_name ASC").fetchall()
            return [
                {
                    "roleName": r["role_name"],
                    "description": r["description"],
                    "permissions": json.loads(r["permissions_json"]),
                    "isSystem": bool(r["is_system"]),
                }
                for r in rows
            ]
        finally:
            conn.close()


def update_sec_role(role_name: str, description: str, permissions: List[str]) -> Dict[str, Any]:
    import json

    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute(
                "INSERT INTO sec_roles (role_name, description, permissions_json, is_system) VALUES (?, ?, ?, 0) ON CONFLICT(role_name) DO UPDATE SET description = excluded.description, permissions_json = excluded.permissions_json",
                (role_name, description, json.dumps(sorted(set(permissions)))),
            )
            conn.commit()
        finally:
            conn.close()
    return next(r for r in list_sec_roles() if r["roleName"] == role_name)


def record_security_event(
    category: str,
    severity: str,
    actor: str,
    resource: str,
    description: str,
    request_id: str = "",
    source: str = "backend",
    dedup_key: Optional[str] = None,
) -> Dict[str, Any]:
    now = utc_now_iso()
    safe_desc = scrub_sensitive_text(description)
    with _DB_LOCK:
        conn = _connect()
        try:
            # Simple dedup within recent 20 events for same dedup_key
            if dedup_key:
                existing = conn.execute(
                    "SELECT id FROM sec_events WHERE dedup_key = ? AND status IN ('NEW','INVESTIGATING') ORDER BY rowid DESC LIMIT 1",
                    (dedup_key,),
                ).fetchone()
                if existing:
                    return {"id": existing["id"], "deduplicated": True}
            cnt = conn.execute("SELECT COUNT(*) FROM sec_events").fetchone()[0] + 1
            eid = f"SEC-{cnt:04d}"
            while conn.execute("SELECT 1 FROM sec_events WHERE id = ?", (eid,)).fetchone():
                cnt += 1
                eid = f"SEC-{cnt:04d}"
            conn.execute(
                "INSERT INTO sec_events (id, timestamp, category, severity, actor, resource, request_id, description, source, status, dedup_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?)",
                (eid, now, category, severity, actor[:64], resource[:120], request_id[:32], safe_desc[:300], source, dedup_key),
            )
            conn.commit()
            return {"id": eid, "timestamp": now, "category": category, "severity": severity, "actor": actor, "resource": resource, "description": safe_desc, "status": "NEW"}
        finally:
            conn.close()


def list_security_events(limit: int = 120) -> List[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM sec_events ORDER BY rowid DESC LIMIT ?", (limit,)).fetchall()
            return [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "category": r["category"],
                    "severity": r["severity"],
                    "actor": r["actor"],
                    "resource": r["resource"],
                    "requestId": r["request_id"],
                    "description": r["description"],
                    "source": r["source"],
                    "status": r["status"],
                    "assignedTo": r["assigned_to"],
                    "notes": r["notes"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def update_security_event_status(event_id: str, new_status: str, actor: str, notes: str = "") -> Optional[Dict[str, Any]]:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "UPDATE sec_events SET status = ?, assigned_to = COALESCE(assigned_to, ?), notes = COALESCE(NULLIF(?, ''), notes) WHERE id = ?",
                (new_status, actor, notes.strip(), event_id.upper()),
            )
            conn.commit()
            if cur.rowcount == 0:
                return None
            r = conn.execute("SELECT * FROM sec_events WHERE id = ?", (event_id.upper(),)).fetchone()
            return {"id": r["id"], "status": r["status"], "assignedTo": r["assigned_to"], "notes": r["notes"]}
        finally:
            conn.close()


def append_audit_chain(
    actor: str,
    role: str,
    action: str,
    resource: str,
    resource_id: str = "",
    result: str = "SUCCESS",
    request_id: str = "",
    source_ip: str = "",
    detail: str = "",
) -> Dict[str, Any]:
    """Appends a SHA-256 hash-chained audit record (tamper-evident, NOT claiming immutable WORM storage)."""
    import hashlib

    now = utc_now_iso()
    safe_detail = scrub_sensitive_text(detail)[:300]
    with _DB_LOCK:
        conn = _connect()
        try:
            last = conn.execute("SELECT entry_hash FROM sec_audit_chain ORDER BY id DESC LIMIT 1").fetchone()
            prev_hash = last["entry_hash"] if last else "GENESIS"
            payload = f"{prev_hash}|{now}|{actor}|{role}|{action}|{resource}|{resource_id}|{result}|{safe_detail}"
            entry_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
            cur = conn.execute(
                """
                INSERT INTO sec_audit_chain (
                    timestamp, actor, role, action, resource, resource_id,
                    result, request_id, source_ip, detail, prev_hash, entry_hash
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (now, actor, role, action, resource, resource_id, result, request_id, source_ip, safe_detail, prev_hash, entry_hash),
            )
            conn.commit()
            return {"id": cur.lastrowid, "timestamp": now, "entryHash": entry_hash, "prevHash": prev_hash}
        finally:
            conn.close()


def list_audit_chain(search: str = "", action: str = "", result: str = "", limit: int = 100, offset: int = 0) -> Dict[str, Any]:
    clauses: List[str] = []
    params: List[Any] = []
    if search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(actor LIKE ? OR action LIKE ? OR resource LIKE ? OR detail LIKE ?)")
        params.extend([like, like, like, like])
    if action.strip() and action != "ALL":
        clauses.append("action = ?")
        params.append(action.strip())
    if result.strip() and result != "ALL":
        clauses.append("result = ?")
        params.append(result.strip().upper())

    where = f" WHERE {' AND '.join(clauses)}" if clauses else ""
    with _DB_LOCK:
        conn = _connect()
        try:
            total = conn.execute(f"SELECT COUNT(*) FROM sec_audit_chain{where}", params).fetchone()[0]
            rows = conn.execute(
                f"SELECT * FROM sec_audit_chain{where} ORDER BY id DESC LIMIT ? OFFSET ?",
                params + [max(1, min(limit, 500)), max(0, offset)],
            ).fetchall()
            return {
                "total": total,
                "entries": [
                    {
                        "id": r["id"],
                        "timestamp": r["timestamp"],
                        "actor": r["actor"],
                        "role": r["role"],
                        "action": r["action"],
                        "resource": r["resource"],
                        "resourceId": r["resource_id"],
                        "result": r["result"],
                        "requestId": r["request_id"],
                        "sourceIp": r["source_ip"],
                        "detail": r["detail"],
                        "prevHash": r["prev_hash"],
                        "entryHash": r["entry_hash"],
                    }
                    for r in rows
                ],
            }
        finally:
            conn.close()


def verify_audit_chain_integrity() -> Dict[str, Any]:
    import hashlib

    with _DB_LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM sec_audit_chain ORDER BY id ASC").fetchall()
            prev = "GENESIS"
            for r in rows:
                if r["prev_hash"] != prev:
                    return {"valid": False, "checkedCount": len(rows), "brokenAtId": r["id"], "reason": "prev_hash mismatch"}
                payload = f"{prev}|{r['timestamp']}|{r['actor']}|{r['role']}|{r['action']}|{r['resource']}|{r['resource_id']}|{r['result']}|{r['detail']}"
                expected = hashlib.sha256(payload.encode("utf-8")).hexdigest()
                if expected != r["entry_hash"]:
                    return {"valid": False, "checkedCount": len(rows), "brokenAtId": r["id"], "reason": "entry_hash mismatch"}
                prev = r["entry_hash"]
            return {
                "valid": True,
                "checkedCount": len(rows),
                "brokenAtId": None,
                "note": "SHA-256 hash chain verified intact (tamper-evident software chain, not hardware WORM).",
            }
        finally:
            conn.close()


def update_user_role(username: str, new_role: str) -> bool:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "UPDATE users SET role = ? WHERE username = ?",
                (new_role.strip().lower(), username.strip().lower()),
            )
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def get_effective_permissions(role_name: str) -> List[str]:
    import json

    rname = (role_name or "").strip().lower()
    with _DB_LOCK:
        conn = _connect()
        try:
            r = conn.execute(
                "SELECT permissions_json FROM sec_roles WHERE role_name = ?",
                (rname,),
            ).fetchone()
            if r:
                return list(json.loads(r["permissions_json"] or "[]"))
        finally:
            conn.close()
    return list(DEFAULT_ROLES_PERMS.get(rname, {}).get("permissions", []))


def revoke_all_user_sessions(username: str) -> int:
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "UPDATE sec_sessions SET revoked = 1 WHERE username = ? AND revoked = 0",
                (username.strip().lower(),),
            )
            conn.commit()
            return cur.rowcount
        finally:
            conn.close()
