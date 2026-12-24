from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlsplit

from fastapi import HTTPException, status

from ..db import database as db
from ..privacy.shield import privacy_shield
from ..security.auth import sanitize_stream_source, scrub_sensitive_text, vault
from ..security.ssrf import validate_camera_url_ssrf
from .video_capture import capture_manager

CameraType = Literal["usb_webcam", "ip_camera", "rtsp_camera", "demo_camera"]
VALID_CAMERA_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{2,31}$")


def validate_camera_id(cam_id: str) -> str:
    cleaned = cam_id.strip().upper()
    if not VALID_CAMERA_ID_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Camera ID must be 3–32 characters using letters, digits, hyphens, or underscores.",
        )
    return cleaned


def validate_stream_reference(camera_type: str, raw_source: Optional[str], required: bool = True) -> Optional[str]:
    if camera_type == "demo_camera":
        return "3d-sim://local"

    val = (raw_source or "").strip()
    if not val:
        if required:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Camera source is required for USB Webcam, IP Camera, and RTSP Camera.",
            )
        return None

    if camera_type == "usb_webcam":
        try:
            idx = int(val)
            if idx < 0 or idx > 16:
                raise ValueError()
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="USB Webcam source must be a device index between 0 and 16.",
            ) from exc
        return str(idx)

    parts = urlsplit(val)
    scheme = parts.scheme.lower()
    if camera_type == "rtsp_camera":
        if scheme not in ("rtsp", "rtsps") or not parts.hostname:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="RTSP Camera source must be a valid rtsp:// or rtsps:// URL with a hostname.",
            )
        ssrf_err = validate_camera_url_ssrf(val, camera_type)
        if ssrf_err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=ssrf_err)
        return val

    if camera_type == "ip_camera":
        if scheme not in ("http", "https", "rtsp", "rtsps") or not parts.hostname:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="IP Camera source must be a valid http://, https://, rtsp://, or rtsps:// URL.",
            )
        ssrf_err = validate_camera_url_ssrf(val, camera_type)
        if ssrf_err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=ssrf_err)
        return val

    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported camera type.")


def validate_zone_id(zone_id: Optional[str]) -> Optional[str]:
    if zone_id is None or zone_id.strip() == "" or zone_id.strip().upper() == "UNLOCATED":
        return None
    zid = zone_id.strip().upper()
    zones = {z["id"] for z in db.list_zones()}
    if zid not in zones:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown zone '{zid}'. Valid zones: {', '.join(sorted(zones))}.",
        )
    return zid


def serialize_camera(row: Dict[str, Any]) -> Dict[str, Any]:
    """Converts DB row + live worker metrics into a safe API payload (ZERO credentials exposed!)."""
    worker = capture_manager.get_worker(row["id"])
    snap = worker.snapshot() if worker else None
    effective_status = snap["status"] if snap else row["status"]
    effective_error = snap["lastError"] if snap else row.get("last_error")

    return {
        "id": row["id"],
        "cameraName": row["camera_name"],
        "cameraType": row["camera_type"],
        "zoneId": row["zone_id"],
        "location": row["location"] or "",
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "streamReferenceMasked": row["stream_reference_masked"] or "",
        "hasCredentials": bool(row["has_credentials"]),
        "edgeDeviceId": row["edge_device_id"] or "",
        "description": row["description"] or "",
        "status": effective_status,
        "lastError": scrub_sensitive_text(effective_error) if effective_error else None,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "lastConnectedAt": row["last_connected_at"],
        "isRealHardware": row["camera_type"] != "demo_camera",
        "privacyShieldActive": bool(privacy_shield.get_overall_status().get("privacyShieldActive")),
        "live": {
            "resolution": snap["resolution"] if snap else None,
            "width": snap["width"] if snap else 0,
            "height": snap["height"] if snap else 0,
            "fps": snap["fps"] if snap else 0.0,
            "frameAvailable": snap["frameAvailable"] if snap else False,
            "frameCount": snap["frameCount"] if snap else 0,
            "streamDurationSeconds": snap["streamDurationSeconds"] if snap else 0.0,
            "lastFrameAgeSeconds": snap["lastFrameAgeSeconds"] if snap else None,
        },
    }


def compute_zone_summaries(all_rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    zones = db.list_zones()
    summaries: List[Dict[str, Any]] = []
    unlocated = {"zoneId": "UNLOCATED", "name": "Unlocated Cameras", "total": 0, "online": 0, "offline": 0, "error": 0, "unauthorized": 0}

    live_map = capture_manager.get_all_snapshots()
    by_zone: Dict[str, Dict[str, Any]] = {
        z["id"]: {
            "zoneId": z["id"],
            "name": z["name"],
            "defaultLocation": z["default_location"],
            "total": 0,
            "online": 0,
            "offline": 0,
            "error": 0,
            "unauthorized": 0,
        }
        for z in zones
    }

    for row in all_rows:
        live_snap = live_map.get(row["id"])
        st = live_snap["status"] if live_snap else row["status"]
        bucket = by_zone.get(row["zone_id"]) if row["zone_id"] else unlocated
        if bucket is None:
            bucket = unlocated
        bucket["total"] += 1
        if st == "ONLINE":
            bucket["online"] += 1
        elif st == "ERROR":
            bucket["error"] += 1
        elif st == "UNAUTHORIZED":
            bucket["unauthorized"] += 1
        else:
            bucket["offline"] += 1

    for z in zones:
        summaries.append(by_zone[z["id"]])
    return {"zones": summaries, "unlocated": unlocated}


def _on_worker_status(camera_id: str, new_status: str, err: Optional[str], connected: bool) -> None:
    db.set_camera_status(camera_id, new_status, last_error=err, mark_connected=connected)
    if new_status == "ONLINE":
        db.log_camera_event("CONNECTED", "capture-worker", "system", "Camera stream established.", camera_id=camera_id)
    elif new_status in ("ERROR", "UNAUTHORIZED"):
        db.log_camera_event(
            "STREAM_ERROR",
            "capture-worker",
            "system",
            err or f"Stream entered {new_status}",
            camera_id=camera_id,
        )


def create_camera_record(payload: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
    cam_id = validate_camera_id(payload["id"])
    if db.get_camera(cam_id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Camera ID '{cam_id}' already exists. Camera IDs must be unique.",
        )

    cam_type = payload["cameraType"]
    zone_id = validate_zone_id(payload.get("zoneId"))
    validated_source = validate_stream_reference(cam_type, payload.get("cameraSource"), required=True)
    masked, has_creds = sanitize_stream_source(validated_source, cam_type)
    encrypted = vault.encrypt(validated_source) if (validated_source and cam_type != "demo_camera") else None

    lat = payload.get("latitude")
    lon = payload.get("longitude")
    if (lat is None) != (lon is None):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide both latitude and longitude, or leave both empty.",
        )

    row = db.insert_camera(
        {
            "id": cam_id,
            "camera_name": payload["cameraName"].strip(),
            "camera_type": cam_type,
            "zone_id": zone_id,
            "location": (payload.get("location") or "").strip(),
            "latitude": lat,
            "longitude": lon,
            "stream_reference_encrypted": encrypted,
            "stream_reference_masked": masked,
            "has_credentials": has_creds,
            "edge_device_id": (payload.get("edgeDeviceId") or "").strip(),
            "description": (payload.get("description") or "").strip(),
        }
    )
    db.log_camera_event(
        "CAMERA_ADDED",
        user["sub"],
        user["role"],
        f"Added {cam_type} '{row['camera_name']}' (source: {masked}).",
        camera_id=cam_id,
    )
    return serialize_camera(row)


def update_camera_record(camera_id: str, payload: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
    existing = db.get_camera(camera_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")

    fields: Dict[str, Any] = {}
    new_type = payload.get("cameraType") or existing["camera_type"]
    if "cameraName" in payload and payload["cameraName"] is not None:
        fields["camera_name"] = payload["cameraName"].strip()
    if "cameraType" in payload and payload["cameraType"] is not None:
        fields["camera_type"] = new_type
    if "zoneId" in payload:
        fields["zone_id"] = validate_zone_id(payload.get("zoneId"))
    if "location" in payload and payload["location"] is not None:
        fields["location"] = payload["location"].strip()
    if "edgeDeviceId" in payload and payload["edgeDeviceId"] is not None:
        fields["edge_device_id"] = payload["edgeDeviceId"].strip()
    if "description" in payload and payload["description"] is not None:
        fields["description"] = payload["description"].strip()
    if "latitude" in payload or "longitude" in payload:
        lat = payload.get("latitude", existing["latitude"])
        lon = payload.get("longitude", existing["longitude"])
        if (lat is None) != (lon is None):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Provide both latitude and longitude, or leave both empty.",
            )
        fields["latitude"] = lat
        fields["longitude"] = lon

    # Update encrypted source ONLY when caller explicitly sends a new non-empty value (or switches to demo)
    raw_src = payload.get("cameraSource")
    if new_type == "demo_camera":
        fields["stream_reference_encrypted"] = None
        fields["stream_reference_masked"] = "3d-sim://local"
        fields["has_credentials"] = 0
    elif raw_src is not None and raw_src.strip() != "":
        validated_source = validate_stream_reference(new_type, raw_src, required=True)
        masked, has_creds = sanitize_stream_source(validated_source, new_type)
        fields["stream_reference_encrypted"] = vault.encrypt(validated_source) if validated_source else None
        fields["stream_reference_masked"] = masked
        fields["has_credentials"] = 1 if has_creds else 0

    updated = db.update_camera(camera_id, fields)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")

    db.log_camera_event(
        "CAMERA_UPDATED",
        user["sub"],
        user["role"],
        f"Updated camera metadata/configuration (source: {updated['stream_reference_masked']}).",
        camera_id=camera_id,
    )
    return serialize_camera(updated)


def delete_camera_record(camera_id: str, user: Dict[str, Any]) -> None:
    existing = db.get_camera(camera_id)
    if not existing:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")
    capture_manager.stop(camera_id)
    deleted = db.delete_camera(camera_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")
    db.log_camera_event(
        "CAMERA_DELETED",
        user["sub"],
        user["role"],
        f"Deleted camera '{existing['camera_name']}'.",
        camera_id=camera_id,
    )


def connect_camera_by_id(camera_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
    row = db.get_camera(camera_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")

    if row["camera_type"] == "demo_camera":
        db.log_camera_event(
            "DEMO_SELECTED",
            user["sub"],
            user["role"],
            "Demo 3D camera selected (renders locally in browser Three.js canvas).",
            camera_id=camera_id,
        )
        return serialize_camera(row)

    enc = row.get("stream_reference_encrypted")
    if not enc:
        msg = "No stream source configured for this camera."
        db.set_camera_status(camera_id, "ERROR", msg)
        raise HTTPException(status_code=400, detail=msg)

    try:
        plain_source = vault.decrypt(enc)
    except ValueError as exc:
        msg = "Stored camera credentials could not be decrypted. Re-enter source URL."
        db.set_camera_status(camera_id, "ERROR", msg)
        raise HTTPException(status_code=500, detail=msg) from exc

    db.log_camera_event(
        "CONNECT_REQUESTED",
        user["sub"],
        user["role"],
        f"Requested connection to {row['stream_reference_masked']}.",
        camera_id=camera_id,
    )
    capture_manager.start(camera_id, row["camera_type"], plain_source, _on_worker_status)
    return serialize_camera(db.get_camera(camera_id) or row)


def disconnect_camera_by_id(camera_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
    row = db.get_camera(camera_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")
    capture_manager.stop(camera_id)
    db.set_camera_status(camera_id, "OFFLINE", None)
    db.log_camera_event(
        "DISCONNECTED",
        user["sub"],
        user["role"],
        "Camera disconnected by operator.",
        camera_id=camera_id,
    )
    return serialize_camera(db.get_camera(camera_id) or row)


def test_camera_by_id(camera_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
    row = db.get_camera(camera_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{camera_id}' not found.")

    if row["camera_type"] == "demo_camera":
        res = capture_manager.test_source("demo_camera", "3d-sim://local")
        db.log_camera_event("TEST_OK", user["sub"], user["role"], res["message"], camera_id=camera_id)
        return res

    enc = row.get("stream_reference_encrypted")
    if not enc:
        return {"ok": False, "status": "ERROR", "message": "No stream source configured."}

    try:
        plain_source = vault.decrypt(enc)
    except ValueError:
        return {"ok": False, "status": "ERROR", "message": "Unable to decrypt stored source. Re-save source URL."}

    # If already ONLINE, report live worker metrics instead of opening a duplicate webcam handle!
    worker = capture_manager.get_worker(camera_id)
    if worker and worker.status == "ONLINE":
        snap = worker.snapshot()
        return {
            "ok": True,
            "status": "ONLINE",
            "message": "Camera is actively streaming.",
            "resolution": snap["resolution"],
            "reportedFps": snap["fps"],
            "latencyMs": 0.0,
        }

    res = capture_manager.test_source(row["camera_type"], plain_source)
    db.log_camera_event(
        "TEST_OK" if res["ok"] else "TEST_FAILED",
        user["sub"],
        user["role"],
        res["message"],
        camera_id=camera_id,
    )
    if not res["ok"]:
        db.set_camera_status(camera_id, res.get("status", "ERROR"), res["message"])
    return res
