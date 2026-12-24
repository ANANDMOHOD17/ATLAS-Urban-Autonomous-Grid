from __future__ import annotations

import csv
import io
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from ..db import database as db
from ..security.auth import (
    get_current_user,
    hash_password,
    require_permission,
    require_roles,
    vault,
    verify_password,
)
from ..security.totp import (
    build_otpauth_uri,
    generate_recovery_codes,
    generate_totp_secret,
    validate_password_policy,
    verify_totp_code,
)

security_router = APIRouter(prefix="/api/security", tags=["Phase 10 Cybersecurity, RBAC & Audit"])

ALL_PERMISSIONS: List[str] = [
    "users.view", "users.create", "users.update", "users.deactivate", "roles.manage",
    "cameras.view", "cameras.create", "cameras.update", "cameras.delete", "cameras.stream.view", "cameras.credentials.manage",
    "edge_devices.view", "edge_devices.manage", "ai_models.view", "ai_models.train", "ai_models.approve", "ai_models.deploy",
    "federated_learning.manage", "incidents.view", "incidents.verify", "incidents.resolve", "evidence.view", "evidence.export",
    "traffic.view", "traffic.configure", "traffic.signal.approve", "emergency.manage",
    "maintenance.view", "maintenance.manage", "security_events.view", "audit_logs.view", "security_settings.manage",
]


class CreateUserRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    displayName: str = Field(..., min_length=2, max_length=80)
    role: Literal[
        "admin", "security_admin", "traffic_admin", "ai_engineer",
        "operator", "maintenance_engineer", "auditor", "viewer",
    ] = "operator"
    password: str = Field(..., min_length=10, max_length=128)


class UpdateUserRequest(BaseModel):
    role: Optional[
        Literal[
            "admin", "security_admin", "traffic_admin", "ai_engineer",
            "operator", "maintenance_engineer", "auditor", "viewer",
        ]
    ] = None
    active: Optional[bool] = None
    unlockAccount: Optional[bool] = None


class ChangePasswordRequest(BaseModel):
    currentPassword: str
    newPassword: str = Field(..., min_length=10, max_length=128)


class MfaVerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=8)


class MfaDisableRequest(BaseModel):
    currentPassword: str


class RoleUpdateRequest(BaseModel):
    description: str = Field(..., min_length=3, max_length=240)
    permissions: List[str]


class EventStatusUpdateRequest(BaseModel):
    status: Literal["NEW", "INVESTIGATING", "CONFIRMED", "FALSE_POSITIVE", "RESOLVED", "CLOSED"]
    notes: str = Field(default="", max_length=300)


class SecurityConfigRequest(BaseModel):
    maxLoginAttempts: int = Field(default=5, ge=3, le=15)
    lockoutMinutes: int = Field(default=15, ge=1, le=120)
    sessionTimeoutMin: int = Field(default=480, ge=15, le=1440)
    rateLimitPerMin: int = Field(default=240, ge=30, le=2000)
    loginRateLimitPerMin: int = Field(default=20, ge=5, le=100)
    auditRetentionDays: int = Field(default=90, ge=7, le=3650)
    requireMfaAdmin: bool = False


def _audit(req: Request, user: Dict[str, Any], action: str, resource: str, res_id: str, result: str, detail: str) -> None:
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=str(user.get("role", "unknown")),
        action=action,
        resource=resource,
        resource_id=res_id,
        result=result,
        request_id=getattr(req.state, "request_id", ""),
        source_ip=req.client.host if req.client else "",
        detail=detail,
    )


# ============================================================================
# Security Overview & Architecture Assessment Report
# ============================================================================
@security_router.get("/overview")
def get_security_overview(user: Dict[str, Any] = Depends(require_permission("security_events.view"))) -> Dict[str, Any]:
    events = db.list_security_events(limit=200)
    users = db.list_users_safe()
    clients = db.list_fl_clients()
    audit_integrity = db.verify_audit_chain_integrity()
    by_sev: Dict[str, int] = {"INFO": 0, "LOW": 0, "MEDIUM": 0, "HIGH": 0, "CRITICAL": 0}
    by_cat: Dict[str, int] = {}
    for e in events:
        if e["severity"] in by_sev:
            by_sev[e["severity"]] += 1
        by_cat[e["category"]] = by_cat.get(e["category"], 0) + 1

    return {
        "summary": {
            "totalEvents": len(events),
            "criticalEvents": by_sev["CRITICAL"],
            "highEvents": by_sev["HIGH"],
            "failedLogins": by_cat.get("FAILED_LOGIN", 0),
            "accountLockouts": by_cat.get("ACCOUNT_LOCKOUT", 0),
            "unauthorizedAttempts": by_cat.get("PERMISSION_DENIED", 0),
            "rateLimitViolations": by_cat.get("RATE_LIMIT_EXCEEDED", 0),
            "activeAlerts": sum(1 for e in events if e["status"] in ("NEW", "INVESTIGATING", "CONFIRMED")),
        },
        "users": {
            "total": len(users),
            "active": sum(1 for u in users if u["active"]),
            "inactive": sum(1 for u in users if not u["active"]),
            "mfaEnabled": sum(1 for u in users if u["mfaEnabled"]),
            "locked": sum(1 for u in users if u["lockedUntil"]),
        },
        "devices": {
            "total": len(clients),
            "active": sum(1 for c in clients if c["active"]),
            "revoked": sum(1 for c in clients if not c["active"]),
        },
        "bySeverity": by_sev,
        "byCategory": by_cat,
        "auditIntegrity": audit_integrity,
        "events": events[:40],
        "timestamp": db.utc_now_iso(),
    }


@security_router.get("/report")
def get_security_assessment_report(user: Dict[str, Any] = Depends(require_permission("security_events.view"))) -> Dict[str, Any]:
    return {
        "generatedAt": db.utc_now_iso(),
        "findings": [
            {"id": "AUD-01", "issue": "Legacy /api/smart-grid & /api/federated routes trust X-Atlas-Role header", "severity": "HIGH", "affected": "backend/app/main.py (Steps 4–7 legacy routes)", "fix": "Migrate legacy routes to Bearer session auth or deprecate.", "status": "OPEN (preserved for backward compat)"},
            {"id": "AUD-02", "issue": "In-memory token revocation lost on restart", "severity": "MEDIUM", "affected": "backend/app/security/auth.py", "fix": "Added SQLite sec_sessions persistent revocation check.", "status": "FIXED"},
            {"id": "AUD-03", "issue": "No login lockout or failed-attempt tracking", "severity": "HIGH", "affected": "backend/app/api/cameras.py (/api/auth/login)", "fix": "Added configurable failed-attempt lockout + security events.", "status": "FIXED"},
            {"id": "AUD-04", "issue": "No MFA (TOTP) support", "severity": "MEDIUM", "affected": "Authentication flow", "fix": "Implemented RFC 6238 TOTP MFA + encrypted secrets + recovery codes + anti-replay step check.", "status": "FIXED"},
            {"id": "AUD-05", "issue": "No SSRF protection on IP/RTSP camera URLs", "severity": "HIGH", "affected": "backend/app/services/camera_manager.py", "fix": "Added ssrf.py blocking link-local/metadata, loopback (by default), multicast, and optional CIDR allowlist.", "status": "FIXED"},
            {"id": "AUD-06", "issue": "No HTTP security headers, body limit, or API rate limiting", "severity": "MEDIUM", "affected": "FastAPI app middleware", "fix": "Added SecurityHardeningMiddleware (413, 429, nosniff, DENY, no-referrer, X-Request-ID).", "status": "FIXED"},
            {"id": "AUD-07", "issue": "Plain append logs lack tamper-evident integrity check", "severity": "MEDIUM", "affected": "Audit subsystem", "fix": "Added SHA-256 hash-chained sec_audit_chain + /api/security/audit/verify.", "status": "FIXED"},
            {"id": "AUD-08", "issue": "Local dev runs over HTTP (no TLS/mTLS termination)", "severity": "HIGH (PROD)", "affected": "Deployment infrastructure", "fix": "Terminate HTTPS/TLS & mTLS at reverse proxy (Nginx/Caddy) in production.", "status": "PROD INFRA REQUIRED"},
        ],
    }


# ============================================================================
# Users & Granular RBAC / Role Management
# ============================================================================
@security_router.get("/users")
def list_users(user: Dict[str, Any] = Depends(require_permission("users.view"))) -> Dict[str, Any]:
    return {"users": db.list_users_safe()}


@security_router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(body: CreateUserRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("users.create"))) -> Dict[str, Any]:
    uname = body.username.strip().lower()
    if db.fetch_user(uname):
        raise HTTPException(status_code=409, detail=f"Username '{uname}' already exists.")
    pw_err = validate_password_policy(body.password)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)
    salt, pw_hash = hash_password(body.password)
    created = db.create_user_record(uname, body.displayName, body.role, salt, pw_hash)
    _audit(request, user, "user.create", "user", uname, "SUCCESS", f"Created account with role '{body.role}'.")
    return {"user": created}


@security_router.put("/users/{username}")
def update_user(username: str, body: UpdateUserRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("users.update"))) -> Dict[str, Any]:
    uname = username.strip().lower()
    if not db.fetch_user(uname):
        raise HTTPException(status_code=404, detail=f"User '{uname}' not found.")
    if body.role is not None:
        if "roles.manage" not in db.get_effective_permissions(user["role"]):
            raise HTTPException(status_code=403, detail="Changing roles requires 'roles.manage' permission.")
        db.update_user_role(uname, body.role)
        _audit(request, user, "user.role_change", "user", uname, "SUCCESS", f"Role updated to '{body.role}'.")
    sec_updates: Dict[str, Any] = {}
    if body.active is not None:
        sec_updates["active"] = body.active
        if not body.active:
            db.revoke_all_user_sessions(uname)
        _audit(request, user, "user.status_change", "user", uname, "SUCCESS", f"Active set to {body.active}.")
    if body.unlockAccount:
        sec_updates["failedAttempts"] = 0
        sec_updates["lockedUntil"] = None
        _audit(request, user, "user.unlock", "user", uname, "SUCCESS", "Account unlocked by administrator.")
    if sec_updates:
        db.update_user_security(uname, sec_updates)
    return {"user": next(u for u in db.list_users_safe() if u["username"] == uname)}


@security_router.post("/users/change-password")
def change_password(body: ChangePasswordRequest, request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    uname = user["sub"]
    u_row = db.fetch_user(uname)
    if not u_row or not verify_password(body.currentPassword, u_row["password_salt"], u_row["password_hash"]):
        _audit(request, user, "auth.password_change", "user", uname, "FAILURE", "Incorrect current password.")
        raise HTTPException(status_code=401, detail="Current password is incorrect.")
    pw_err = validate_password_policy(body.newPassword)
    if pw_err:
        raise HTTPException(status_code=400, detail=pw_err)
    salt, pw_hash = hash_password(body.newPassword)
    db.update_user_password(uname, salt, pw_hash)
    revoked = db.revoke_other_sessions(uname, user.get("jti", ""))
    _audit(request, user, "auth.password_change", "user", uname, "SUCCESS", f"Password changed; revoked {revoked} other session(s).")
    return {"ok": True, "revokedOtherSessions": revoked}


@security_router.get("/roles")
def get_roles(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"roles": db.list_sec_roles(), "allPermissions": ALL_PERMISSIONS}


@security_router.put("/roles/{role_name}")
def upsert_role(role_name: str, body: RoleUpdateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("roles.manage"))) -> Dict[str, Any]:
    rname = role_name.strip().lower()
    invalid = [p for p in body.permissions if p not in ALL_PERMISSIONS]
    if invalid:
        raise HTTPException(status_code=400, detail=f"Unknown permissions: {', '.join(invalid)}")
    updated = db.update_sec_role(rname, body.description, body.permissions)
    _audit(request, user, "role.update", "role", rname, "SUCCESS", f"Updated role with {len(updated['permissions'])} permission(s).")
    return {"role": updated}


# ============================================================================
# Multi-Factor Authentication (RFC 6238 TOTP + Recovery Codes)
# ============================================================================
@security_router.get("/mfa/status")
def mfa_status(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    sec = db.get_user_security(user["sub"])
    return {
        "mfaEnabled": sec["mfaEnabled"],
        "recoveryCodesRemaining": len(sec["recoveryHashes"]),
    }


@security_router.post("/mfa/setup")
def mfa_setup(request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    secret = generate_totp_secret()
    db.update_user_security(user["sub"], {"mfaSecretEncrypted": vault.encrypt(secret), "mfaEnabled": False})
    uri = build_otpauth_uri(user["sub"], secret)
    _audit(request, user, "auth.mfa.setup_initiated", "user", user["sub"], "SUCCESS", "Generated encrypted TOTP setup secret.")
    return {
        "otpauthUri": uri,
        "setupKeyOnce": secret,
        "note": "Scan or enter setupKeyOnce in your authenticator app (shown ONCE), then verify a 6-digit code to enable.",
    }


@security_router.post("/mfa/enable")
def mfa_enable(body: MfaVerifyRequest, request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    sec = db.get_user_security(user["sub"])
    if not sec["mfaSecretEncrypted"]:
        raise HTTPException(status_code=400, detail="Run /mfa/setup first.")
    secret = vault.decrypt(sec["mfaSecretEncrypted"])
    ok, step = verify_totp_code(secret, body.code, last_used_step=sec["mfaLastStep"])
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid 6-digit TOTP code.")
    plain_codes, hashed_codes = generate_recovery_codes(8)
    db.update_user_security(user["sub"], {"mfaEnabled": True, "mfaLastStep": step, "recoveryHashes": hashed_codes})
    _audit(request, user, "auth.mfa.enabled", "user", user["sub"], "SUCCESS", "Enabled TOTP MFA & issued 8 hashed recovery codes.")
    return {"mfaEnabled": True, "recoveryCodesOnce": plain_codes}


@security_router.post("/mfa/disable")
def mfa_disable(body: MfaDisableRequest, request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    u_row = db.fetch_user(user["sub"])
    if not u_row or not verify_password(body.currentPassword, u_row["password_salt"], u_row["password_hash"]):
        raise HTTPException(status_code=401, detail="Password verification required to disable MFA.")
    db.update_user_security(user["sub"], {"mfaEnabled": False, "mfaSecretEncrypted": None, "recoveryHashes": [], "mfaLastStep": None})
    _audit(request, user, "auth.mfa.disabled", "user", user["sub"], "SUCCESS", "Disabled TOTP MFA after re-authentication.")
    return {"mfaEnabled": False}


# ============================================================================
# Sessions & Login History
# ============================================================================
@security_router.get("/sessions")
def list_my_sessions(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    all_flag = "security_events.view" in db.get_effective_permissions(user["role"])
    rows = db.list_sessions(None if all_flag else user["sub"])
    curr_jti = user.get("jti", "")
    for r in rows:
        r["isCurrent"] = r["jti"] == curr_jti
        r["sessionRef"] = r["jti"][:8]
    return {"sessions": rows}


@security_router.post("/sessions/{jti}/revoke")
def revoke_session(jti: str, request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    can_manage_all = "security_events.view" in db.get_effective_permissions(user["role"])
    existing = next((s for s in db.list_sessions(None if can_manage_all else user["sub"]) if s["jti"] == jti), None)
    if not existing:
        # Check whether it exists under another user so we can audit IDOR attempt as 403
        if not can_manage_all and any(s["jti"] == jti for s in db.list_sessions(None)):
            db.record_security_event(
                "PERMISSION_DENIED", "HIGH", str(user.get("sub", "unknown")),
                f"/api/security/sessions/{jti[:8]}/revoke",
                "Attempted to revoke another user's session (IDOR blocked).",
                getattr(request.state, "request_id", ""), "rbac",
                dedup_key=f"idor:{user.get('sub')}:{jti[:8]}",
            )
            raise HTTPException(status_code=403, detail="You can only revoke your own sessions.")
        raise HTTPException(status_code=404, detail="Session not found.")
    ok = db.revoke_session_db(jti)
    if not ok:
        raise HTTPException(status_code=404, detail="Session not found.")
    _audit(request, user, "session.revoke", "session", jti[:8], "SUCCESS", "Server-side session revoked.")
    return {"ok": True}


@security_router.post("/sessions/revoke-others")
def revoke_others(request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    count = db.revoke_other_sessions(user["sub"], user.get("jti", ""))
    _audit(request, user, "session.revoke_others", "user", user["sub"], "SUCCESS", f"Revoked {count} other session(s).")
    return {"ok": True, "revokedCount": count}


@security_router.get("/login-history")
def login_history(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    all_flag = "security_events.view" in db.get_effective_permissions(user["role"])
    return {"history": db.list_login_history(None if all_flag else user["sub"])}


# ============================================================================
# Security Events, Alerts & Hash-Chained Audit Viewer + CSV Export
# ============================================================================
@security_router.get("/events")
def list_events(user: Dict[str, Any] = Depends(require_permission("security_events.view"))) -> Dict[str, Any]:
    return {"events": db.list_security_events(limit=120)}


@security_router.post("/events/{event_id}/update")
def update_event(event_id: str, body: EventStatusUpdateRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("security_events.view"))) -> Dict[str, Any]:
    upd = db.update_security_event_status(event_id, body.status, user["sub"], body.notes)
    if not upd:
        raise HTTPException(status_code=404, detail=f"Security event '{event_id}' not found.")
    _audit(request, user, "security_event.update", "security_event", event_id, "SUCCESS", f"Status -> {body.status}.")
    return {"event": upd}


@security_router.get("/audit")
def list_audit(
    search: str = Query(default=""),
    action: str = Query(default="ALL"),
    result: str = Query(default="ALL"),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: Dict[str, Any] = Depends(require_permission("audit_logs.view")),
) -> Dict[str, Any]:
    return db.list_audit_chain(search=search, action=action, result=result, limit=limit, offset=offset)


@security_router.get("/audit/verify")
def verify_audit(user: Dict[str, Any] = Depends(require_permission("audit_logs.view"))) -> Dict[str, Any]:
    return db.verify_audit_chain_integrity()


def _csv_safe(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


@security_router.get("/audit/export.csv")
def export_audit_csv(request: Request, user: Dict[str, Any] = Depends(require_permission("audit_logs.view"))) -> Response:
    data = db.list_audit_chain(limit=500)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "timestamp", "actor", "role", "action", "resource", "resource_id", "result", "source_ip", "detail", "entry_hash"])
    for e in data["entries"]:
        w.writerow([_csv_safe(e["id"]), _csv_safe(e["timestamp"]), _csv_safe(e["actor"]), _csv_safe(e["role"]), _csv_safe(e["action"]), _csv_safe(e["resource"]), _csv_safe(e["resourceId"]), _csv_safe(e["result"]), _csv_safe(e["sourceIp"]), _csv_safe(e["detail"]), _csv_safe(e["entryHash"])])
    _audit(request, user, "audit.export_csv", "audit_chain", "ALL", "SUCCESS", f"Exported {len(data['entries'])} audit row(s) to CSV.")
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=atlas_audit_report.csv", "Cache-Control": "no-store"},
    )


# ============================================================================
# Security Configuration
# ============================================================================
@security_router.get("/config")
def get_config(user: Dict[str, Any] = Depends(require_permission("security_settings.manage"))) -> Dict[str, Any]:
    return {"config": db.get_sec_config()}


@security_router.put("/config")
def save_config(body: SecurityConfigRequest, request: Request, user: Dict[str, Any] = Depends(require_permission("security_settings.manage"))) -> Dict[str, Any]:
    saved = db.save_sec_config(body.model_dump())
    _audit(request, user, "security.config_update", "sec_config", "GLOBAL", "SUCCESS", f"maxLogin={saved['maxLoginAttempts']}, lockout={saved['lockoutMinutes']}m, rateLimit={saved['rateLimitPerMin']}/m.")
    return {"config": saved}
