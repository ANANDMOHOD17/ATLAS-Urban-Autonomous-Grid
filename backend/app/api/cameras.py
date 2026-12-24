from __future__ import annotations

from typing import Any, Dict, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..db import database as db
from ..privacy.shield import privacy_shield
from ..security.auth import (
    _verify_token,
    create_session_token,
    create_stream_ticket,
    extract_bearer_token,
    get_current_user,
    require_roles,
    revoke_session_token,
    vault,
    verify_password,
    verify_stream_ticket,
)
from ..security.totp import verify_and_consume_recovery_code, verify_totp_code
from ..services import camera_manager as mgr
from ..services.video_capture import capture_manager

auth_router = APIRouter(prefix="/api/auth", tags=["Authentication"])
cameras_router = APIRouter(prefix="/api", tags=["Camera Management & Live CCTV"])


# ============================================================================
# Request Schemas
# ============================================================================
class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=256)
    totpCode: Optional[str] = Field(default=None, max_length=16)
    recoveryCode: Optional[str] = Field(default=None, max_length=32)


class ZoneUpdateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    description: str = Field(default="", max_length=300)
    defaultLocation: str = Field(default="", max_length=160)


class CameraCreateRequest(BaseModel):
    id: str = Field(..., min_length=3, max_length=32)
    cameraName: str = Field(..., min_length=2, max_length=120)
    cameraType: Literal["usb_webcam", "ip_camera", "rtsp_camera", "demo_camera"]
    zoneId: Optional[str] = Field(default=None, max_length=20)
    location: str = Field(default="", max_length=160)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    cameraSource: Optional[str] = Field(default=None, max_length=512)
    edgeDeviceId: str = Field(default="", max_length=64)
    description: str = Field(default="", max_length=400)


class CameraUpdateRequest(BaseModel):
    cameraName: Optional[str] = Field(default=None, min_length=2, max_length=120)
    cameraType: Optional[Literal["usb_webcam", "ip_camera", "rtsp_camera", "demo_camera"]] = None
    zoneId: Optional[str] = Field(default=None, max_length=20)
    location: Optional[str] = Field(default=None, max_length=160)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    cameraSource: Optional[str] = Field(default=None, max_length=512)
    edgeDeviceId: Optional[str] = Field(default=None, max_length=64)
    description: Optional[str] = Field(default=None, max_length=400)


class TestSourceRequest(BaseModel):
    cameraType: Literal["usb_webcam", "ip_camera", "rtsp_camera", "demo_camera"]
    cameraSource: str = Field(..., min_length=1, max_length=512)


# ============================================================================
# Authentication Endpoints (Real scrypt + signed HMAC Bearer tokens)
# ============================================================================
@auth_router.post("/login")
def login(body: LoginRequest, request: Request) -> Dict[str, Any]:
    from datetime import datetime, timedelta, timezone

    uname = body.username.strip().lower()[:64]
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("User-Agent", "")
    req_id = getattr(request.state, "request_id", "")
    sec_cfg = db.get_sec_config()

    user_row = db.fetch_user(uname)
    if not user_row:
        db.log_camera_event("AUTH_FAILED", uname, "anonymous", "Failed login attempt (invalid credentials).")
        db.record_login_history(uname, "FAILURE", client_ip, user_agent, "Invalid credentials")
        db.record_security_event("FAILED_LOGIN", "LOW", uname, "/api/auth/login", "Failed login attempt (unknown or invalid credentials).", req_id, "auth", dedup_key=f"fl:{uname}:{client_ip}")
        db.append_audit_chain(uname, "anonymous", "auth.login", "user", uname, "FAILURE", req_id, client_ip, "Invalid credentials.")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    u_sec = db.get_user_security(uname)
    if not u_sec["active"]:
        db.record_login_history(uname, "DEACTIVATED", client_ip, user_agent, "Account deactivated")
        db.append_audit_chain(uname, user_row["role"], "auth.login", "user", uname, "FAILURE", req_id, client_ip, "Deactivated account attempted sign-in.")
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated. Contact an administrator.")

    if u_sec["lockedUntil"]:
        try:
            lock_dt = datetime.fromisoformat(u_sec["lockedUntil"].replace("Z", "+00:00"))
            if lock_dt > datetime.now(timezone.utc):
                db.record_login_history(uname, "LOCKED", client_ip, user_agent, "Account temporarily locked")
                raise HTTPException(
                    status_code=status.HTTP_423_LOCKED,
                    detail="Account temporarily locked due to repeated failed login attempts. Try again later.",
                )
        except ValueError:
            pass

    if not verify_password(body.password, user_row["password_salt"], user_row["password_hash"]):
        attempts = u_sec["failedAttempts"] + 1
        max_att = int(sec_cfg["maxLoginAttempts"])
        fields: Dict[str, Any] = {"failedAttempts": attempts}
        if attempts >= max_att:
            lock_until = (datetime.now(timezone.utc) + timedelta(minutes=int(sec_cfg["lockoutMinutes"]))).strftime("%Y-%m-%dT%H:%M:%SZ")
            fields["lockedUntil"] = lock_until
            db.record_security_event(
                "ACCOUNT_LOCKOUT", "HIGH", uname, "/api/auth/login",
                f"Account locked after {attempts} failed login attempts (IP {client_ip}).",
                req_id, "auth", dedup_key=f"lock:{uname}",
            )
        else:
            db.record_security_event(
                "FAILED_LOGIN", "MEDIUM" if attempts >= 3 else "LOW", uname, "/api/auth/login",
                f"Failed login attempt {attempts}/{max_att} (IP {client_ip}).",
                req_id, "auth", dedup_key=f"fl:{uname}:{client_ip}",
            )
        db.update_user_security(uname, fields)
        db.log_camera_event("AUTH_FAILED", uname, "anonymous", f"Failed login attempt ({attempts}/{max_att}).")
        db.record_login_history(uname, "FAILURE", client_ip, user_agent, f"Bad password ({attempts}/{max_att})")
        db.append_audit_chain(uname, user_row["role"], "auth.login", "user", uname, "FAILURE", req_id, client_ip, f"Bad password ({attempts}/{max_att}).")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    # TOTP MFA Verification (when enabled on account)
    if u_sec["mfaEnabled"] and u_sec["mfaSecretEncrypted"]:
        if not body.totpCode and not body.recoveryCode:
            return {
                "mfaRequired": True,
                "message": "Multi-factor authentication code required.",
            }
        mfa_ok = False
        if body.totpCode:
            secret = vault.decrypt(u_sec["mfaSecretEncrypted"])
            ok_t, matched_step = verify_totp_code(secret, body.totpCode, last_used_step=u_sec["mfaLastStep"])
            if ok_t:
                mfa_ok = True
                db.update_user_security(uname, {"mfaLastStep": matched_step})
        elif body.recoveryCode:
            ok_r, rem_hashes = verify_and_consume_recovery_code(body.recoveryCode, u_sec["recoveryHashes"])
            if ok_r:
                mfa_ok = True
                db.update_user_security(uname, {"recoveryHashes": rem_hashes})
                db.append_audit_chain(uname, user_row["role"], "auth.mfa.recovery_used", "user", uname, "SUCCESS", req_id, client_ip, "One-time recovery code consumed.")
        if not mfa_ok:
            db.record_security_event("MFA_FAILURE", "HIGH", uname, "/api/auth/login", "Invalid or replayed MFA code.", req_id, "auth", dedup_key=f"mfa:{uname}")
            db.record_login_history(uname, "MFA_FAILURE", client_ip, user_agent, "Invalid or replayed MFA code")
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or replayed MFA code.")

    # Success: reset failed attempts & record persistent session
    db.update_user_security(uname, {"failedAttempts": 0, "lockedUntil": None})
    ttl_sec = max(300, int(sec_cfg["sessionTimeoutMin"]) * 60)
    token, exp = create_session_token(
        username=user_row["username"],
        display_name=user_row["display_name"],
        role=user_row["role"],
        allowed_zone=user_row["allowed_zone"],
        ttl_seconds=ttl_sec,
    )
    decoded = _verify_token(token, "session")
    db.register_session(decoded["jti"], user_row["username"], user_row["role"], exp, user_agent, client_ip)
    db.log_camera_event("AUTH_LOGIN", user_row["username"], user_row["role"], "Authenticated session started.")
    db.record_login_history(user_row["username"], "SUCCESS", client_ip, user_agent, "Session started")
    db.append_audit_chain(user_row["username"], user_row["role"], "auth.login", "session", decoded["jti"][:8], "SUCCESS", req_id, client_ip, "Authenticated session started.")
    return {
        "mfaRequired": False,
        "accessToken": token,
        "tokenType": "Bearer",
        "expiresAt": exp,
        "user": {
            "username": user_row["username"],
            "displayName": user_row["display_name"],
            "role": user_row["role"],
            "allowedZone": user_row["allowed_zone"],
            "mfaEnabled": u_sec["mfaEnabled"],
            "permissions": db.get_effective_permissions(user_row["role"]),
        },
    }


@auth_router.post("/logout")
def logout(request: Request, user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    token = extract_bearer_token(request)
    if token:
        revoke_session_token(token)
    db.log_camera_event("AUTH_LOGOUT", user["sub"], user["role"], "Session signed out.")
    db.append_audit_chain(user["sub"], user["role"], "auth.logout", "session", str(user.get("jti", ""))[:8], "SUCCESS", getattr(request.state, "request_id", ""), request.client.host if request.client else "", "Signed out.")
    return {"ok": True}


@auth_router.get("/me")
def me(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {
        "username": user["sub"],
        "displayName": user["name"],
        "role": user["role"],
        "allowedZone": user.get("allowedZone"),
        "permissions": {
            "canManageCameras": user["role"] in ("admin", "operator"),
            "canDeleteCameras": user["role"] == "admin",
            "canControlStreams": user["role"] in ("admin", "operator"),
            "canViewStreams": user["role"] in ("admin", "operator"),
            "canViewAuditLogs": user["role"] in ("admin", "auditor"),
            "canManageZones": user["role"] == "admin",
        },
    }


# ============================================================================
# Configurable City Zones
# ============================================================================
@cameras_router.get("/zones")
def get_zones(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    zones = db.list_zones()
    return {
        "zones": [
            {
                "id": z["id"],
                "name": z["name"],
                "description": z["description"],
                "defaultLocation": z["default_location"],
                "updatedAt": z["updated_at"],
            }
            for z in zones
        ]
    }


@cameras_router.put("/zones/{zone_id}")
def edit_zone(
    zone_id: str,
    body: ZoneUpdateRequest,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    zid = zone_id.strip().upper()
    updated = db.update_zone(zid, body.name, body.description, body.defaultLocation)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Zone '{zid}' not found.")
    db.log_camera_event("ZONE_UPDATED", user["sub"], user["role"], f"Updated zone '{updated['name']}'.")
    return {
        "zone": {
            "id": updated["id"],
            "name": updated["name"],
            "description": updated["description"],
            "defaultLocation": updated["default_location"],
            "updatedAt": updated["updated_at"],
        }
    }


# ============================================================================
# Camera Management Endpoints
# ============================================================================
@cameras_router.get("/cameras")
def list_all_cameras(
    zone: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    camera_type: Optional[str] = Query(default=None, alias="cameraType"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    all_rows = db.list_cameras()
    filtered_rows = db.list_cameras(zone_id=zone, status_filter=status_filter, camera_type=camera_type)
    summaries = mgr.compute_zone_summaries(all_rows)
    ps = privacy_shield.get_overall_status()
    serialized_all = [mgr.serialize_camera(r) for r in all_rows]
    stats = {
        "totalCameras": len(serialized_all),
        "onlineRealHardware": sum(1 for c in serialized_all if c["isRealHardware"] and c["status"] == "ONLINE"),
        "onlineTotal": sum(1 for c in serialized_all if c["status"] == "ONLINE"),
        "offlineCount": sum(1 for c in serialized_all if c["status"] == "OFFLINE"),
        "errorCount": sum(1 for c in serialized_all if c["status"] in ("ERROR", "UNAUTHORIZED")),
        "demoSimCount": sum(1 for c in serialized_all if not c["isRealHardware"]),
    }
    return {
        "cameras": [mgr.serialize_camera(r) for r in filtered_rows],
        "zoneSummaries": summaries["zones"],
        "unlocatedSummary": summaries["unlocated"],
        "stats": stats,
        "privacyShieldActive": bool(ps.get("privacyShieldActive")),
        "privacyNotice": "Phase 4 Privacy Shield active: real face & license plate anonymization applied before streaming.",
    }


@cameras_router.get("/cameras/webcams")
def list_webcams(user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    return capture_manager.enumerate_webcams(max_index=4)


@cameras_router.get("/cameras/system-metrics")
def get_system_metrics(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return capture_manager.get_system_metrics()


@cameras_router.get("/cameras/events")
def get_camera_events(
    limit: int = Query(default=100, ge=1, le=500),
    camera_id: Optional[str] = Query(default=None, alias="cameraId"),
    user: Dict[str, Any] = Depends(require_roles("admin", "auditor")),
) -> Dict[str, Any]:
    return {"events": db.list_camera_events(limit=limit, camera_id=camera_id)}


@cameras_router.post("/cameras/test-source")
def test_unsaved_source(
    body: TestSourceRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    validated = mgr.validate_stream_reference(body.cameraType, body.cameraSource, required=True)
    res = capture_manager.test_source(body.cameraType, validated or "")
    db.log_camera_event(
        "SOURCE_TESTED",
        user["sub"],
        user["role"],
        f"Tested {body.cameraType} source: {res['status']} — {res['message']}",
    )
    return res


@cameras_router.post("/cameras", status_code=status.HTTP_201_CREATED)
def create_camera(
    body: CameraCreateRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cam = mgr.create_camera_record(body.model_dump(), user)
    return {"camera": cam}


@cameras_router.get("/cameras/{camera_id}")
def get_camera_detail(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    row = db.get_camera(camera_id.strip().upper())
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")
    return {"camera": mgr.serialize_camera(row)}


@cameras_router.put("/cameras/{camera_id}")
def update_camera_detail(
    camera_id: str,
    body: CameraUpdateRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cam = mgr.update_camera_record(camera_id.strip().upper(), body.model_dump(exclude_unset=True), user)
    return {"camera": cam}


@cameras_router.delete("/cameras/{camera_id}")
def delete_camera_detail(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    mgr.delete_camera_record(cid, user)
    return {"ok": True, "deletedId": cid}


@cameras_router.post("/cameras/{camera_id}/connect")
def connect_camera(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cam = mgr.connect_camera_by_id(camera_id.strip().upper(), user)
    return {"camera": cam}


@cameras_router.post("/cameras/{camera_id}/disconnect")
def disconnect_camera(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cam = mgr.disconnect_camera_by_id(camera_id.strip().upper(), user)
    return {"camera": cam}


@cameras_router.post("/cameras/{camera_id}/test")
def test_camera(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    return mgr.test_camera_by_id(camera_id.strip().upper(), user)


@cameras_router.get("/cameras/{camera_id}/status")
def get_camera_status(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    row = db.get_camera(cid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{cid}' not found.")
    cam = mgr.serialize_camera(row)
    return {
        "id": cam["id"],
        "status": cam["status"],
        "lastError": cam["lastError"],
        "lastConnectedAt": cam["lastConnectedAt"],
        "live": cam["live"],
        "privacyShieldActive": False,
    }


@cameras_router.get("/cameras/{camera_id}/stream-info")
def get_stream_info(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    row = db.get_camera(cid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{cid}' not found.")
    cam = mgr.serialize_camera(row)

    ticket = None
    ticket_exp = None
    if (
        cam["isRealHardware"]
        and cam["status"] == "ONLINE"
        and user["role"] in ("admin", "operator")
    ):
        ticket, ticket_exp = create_stream_ticket(cid, user["sub"], user["role"], ttl_seconds=300)

    return {
        "id": cam["id"],
        "cameraName": cam["cameraName"],
        "cameraType": cam["cameraType"],
        "location": cam["location"],
        "status": cam["status"],
        "isRealHardware": cam["isRealHardware"],
        "lastError": cam["lastError"],
        "live": cam["live"],
        "streamUrl": f"/api/cameras/{cid}/stream?ticket={ticket}" if ticket else None,
        "ticketExpiresAt": ticket_exp,
        "privacyShieldActive": False,
        "privacyNotice": "Phase 3 Privacy Shield (face/plate blur) not yet active.",
    }


@cameras_router.get("/cameras/{camera_id}/stream")
def stream_camera(
    camera_id: str,
    request: Request,
    ticket: Optional[str] = Query(default=None),
) -> StreamingResponse:
    """
    Protected MJPEG stream endpoint.
    Requires either a valid short-lived camera-scoped ?ticket=... OR Authorization: Bearer token
    belonging to an admin or operator. Never returns fake/static frames!
    """
    cid = camera_id.strip().upper()
    if ticket:
        user_info = verify_stream_ticket(ticket, cid)
    else:
        user_info = get_current_user(request)
        if user_info.get("role") not in ("admin", "operator"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Admin or Operator roles can access live CCTV streams.",
            )

    row = db.get_camera(cid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{cid}' not found.")
    if row["camera_type"] == "demo_camera":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Demo Camera renders locally in the 3D simulation view and has no live MJPEG stream.",
        )

    worker = capture_manager.get_worker(cid)
    if not worker or worker.status != "ONLINE":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Camera '{cid}' is not currently ONLINE.",
        )

    db.log_camera_event(
        "STREAM_OPENED",
        user_info["sub"],
        user_info["role"],
        "Authorized MJPEG stream opened.",
        camera_id=cid,
    )
    return StreamingResponse(
        capture_manager.mjpeg_generator(cid),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "X-Atlas-Privacy-Shield": "inactive-phase2",
        },
    )
