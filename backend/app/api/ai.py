from __future__ import annotations

import asyncio
import os
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..ai.edge_pipeline import SAMPLE_CAMERA_ID, SAMPLE_VIDEO_PATH, edge_pipeline
from ..ai.yolo_detector import SUPPORTED_VEHICLE_CLASSES, yolo_detector
from ..db import database as db
from ..security.auth import (
    create_stream_ticket,
    get_current_user,
    require_roles,
    verify_stream_ticket,
)
from ..services.video_capture import capture_manager

ai_router = APIRouter(prefix="/api/ai", tags=["Phase 3 Edge AI & Vehicle Detection"])


class CountingLineConfig(BaseModel):
    x1: float = Field(..., ge=0.0, le=1.0)
    y1: float = Field(..., ge=0.0, le=1.0)
    x2: float = Field(..., ge=0.0, le=1.0)
    y2: float = Field(..., ge=0.0, le=1.0)
    inDirection: Literal["down", "up", "left", "right"] = "down"


class DensityThresholdsConfig(BaseModel):
    medium: int = Field(..., ge=1, le=200)
    high: int = Field(..., ge=2, le=300)
    critical: int = Field(..., ge=3, le=500)


class CameraAIConfigRequest(BaseModel):
    enabledClasses: List[str] = Field(..., min_length=1)
    confidenceThreshold: float = Field(..., ge=0.1, le=0.95)
    iouThreshold: float = Field(default=0.45, ge=0.1, le=0.9)
    countingLine: CountingLineConfig
    roiPolygon: Optional[List[List[float]]] = None
    densityThresholds: DensityThresholdsConfig
    targetFps: float = Field(default=10.0, ge=1.0, le=15.0)


@ai_router.get("/status")
def ai_status(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return edge_pipeline.get_edge_device_status()


@ai_router.get("/analytics")
def ai_analytics(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return edge_pipeline.get_analytics()


@ai_router.get("/sample/available")
def sample_available(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {
        "available": SAMPLE_VIDEO_PATH.exists(),
        "cameraId": SAMPLE_CAMERA_ID,
        "label": "Intel IoT DevKit Sample Traffic Video (TEST SOURCE — NOT LIVE CCTV)",
        "sizeMb": round(SAMPLE_VIDEO_PATH.stat().st_size / (1024 * 1024), 2) if SAMPLE_VIDEO_PATH.exists() else None,
    }


@ai_router.post("/sample/start")
def start_sample_ai(user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    if not SAMPLE_VIDEO_PATH.exists():
        raise HTTPException(status_code=404, detail="Sample test video is not present on backend.")
    worker = edge_pipeline.start_camera(SAMPLE_CAMERA_ID, zone_id="A", is_sample=True)
    db.log_camera_event(
        "AI_SAMPLE_STARTED",
        user["sub"],
        user["role"],
        "Started local YOLOv8n Edge AI test on labeled sample traffic video.",
        camera_id=SAMPLE_CAMERA_ID,
    )
    return {"worker": worker.snapshot()}


@ai_router.post("/sample/stop")
def stop_sample_ai(user: Dict[str, Any] = Depends(require_roles("admin", "operator"))) -> Dict[str, Any]:
    stopped = edge_pipeline.stop_camera(SAMPLE_CAMERA_ID)
    db.log_camera_event(
        "AI_SAMPLE_STOPPED",
        user["sub"],
        user["role"],
        "Stopped local Edge AI sample test video.",
        camera_id=SAMPLE_CAMERA_ID,
    )
    return {"ok": True, "stopped": stopped}


@ai_router.get("/cameras/{camera_id}/config")
def get_ai_config(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    return {"config": db.get_camera_ai_config(cid)}


@ai_router.put("/cameras/{camera_id}/config")
def update_ai_config(
    camera_id: str,
    body: CameraAIConfigRequest,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    invalid = [c for c in body.enabledClasses if c not in SUPPORTED_VEHICLE_CLASSES]
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported vehicle class(es): {', '.join(invalid)}. Supported: {', '.join(SUPPORTED_VEHICLE_CLASSES)}.",
        )
    if body.densityThresholds.high <= body.densityThresholds.medium:
        raise HTTPException(status_code=400, detail="High density threshold must be greater than Medium.")
    if body.densityThresholds.critical <= body.densityThresholds.high:
        raise HTTPException(status_code=400, detail="Critical density threshold must be greater than High.")
    if body.roiPolygon is not None:
        if len(body.roiPolygon) < 3 or any(
            len(p) != 2 or not (0.0 <= p[0] <= 1.0 and 0.0 <= p[1] <= 1.0) for p in body.roiPolygon
        ):
            raise HTTPException(
                status_code=400,
                detail="ROI polygon must contain at least 3 normalized [x, y] points within [0, 1].",
            )

    saved = db.save_camera_ai_config(cid, body.model_dump())
    edge_pipeline.refresh_worker_config(cid, saved)
    db.log_camera_event(
        "AI_CONFIG_UPDATED",
        user["sub"],
        user["role"],
        f"Updated Edge AI config (conf={saved['confidenceThreshold']}, fps={saved['targetFps']}).",
        camera_id=cid,
    )
    return {"config": saved}


@ai_router.post("/cameras/{camera_id}/start")
def start_camera_ai(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    if cid == SAMPLE_CAMERA_ID:
        return start_sample_ai(user)

    row = db.get_camera(cid)
    if not row:
        raise HTTPException(status_code=404, detail=f"Camera '{cid}' not found.")
    if row["camera_type"] == "demo_camera":
        raise HTTPException(
            status_code=400,
            detail="Demo 3D Camera has no live video stream for YOLO inference. Connect a real camera or run the labeled sample test video.",
        )

    cam_worker = capture_manager.get_worker(cid)
    if not cam_worker or cam_worker.status != "ONLINE":
        raise HTTPException(
            status_code=409,
            detail=f"Camera '{cid}' must be connected (ONLINE) before starting Edge AI detection.",
        )

    worker = edge_pipeline.start_camera(cid, zone_id=row["zone_id"], is_sample=False)
    db.log_camera_event(
        "AI_STARTED",
        user["sub"],
        user["role"],
        f"Started real-time YOLO ({yolo_detector.model_name}) vehicle detection.",
        camera_id=cid,
    )
    return {"worker": worker.snapshot()}


@ai_router.post("/cameras/{camera_id}/stop")
def stop_camera_ai(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    stopped = edge_pipeline.stop_camera(cid)
    db.log_camera_event(
        "AI_STOPPED",
        user["sub"],
        user["role"],
        "Stopped real-time Edge AI vehicle detection.",
        camera_id=cid,
    )
    return {"ok": True, "stopped": stopped}


@ai_router.post("/cameras/{camera_id}/reset-counts")
def reset_camera_counts(
    camera_id: str,
    user: Dict[str, Any] = Depends(require_roles("admin", "operator")),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    worker = edge_pipeline.get_worker(cid)
    if not worker:
        raise HTTPException(status_code=404, detail=f"No active AI worker for '{cid}'.")
    worker.reset_counts()
    db.log_camera_event(
        "AI_COUNTS_RESET",
        user["sub"],
        user["role"],
        "Reset live vehicle counts and tracking IDs.",
        camera_id=cid,
    )
    return {"worker": worker.snapshot()}


@ai_router.get("/cameras/{camera_id}/stats")
def get_camera_ai_stats(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    worker = edge_pipeline.get_worker(cid)
    if not worker:
        return {"active": False, "cameraId": cid, "worker": None}
    return {"active": True, "cameraId": cid, "worker": worker.snapshot()}


@ai_router.get("/cameras/{camera_id}/events")
def get_camera_ai_events(
    camera_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    return {"events": db.list_vehicle_crossings(camera_id=cid, limit=limit)}


@ai_router.get("/cameras/{camera_id}/stream-info")
def get_ai_stream_info(
    camera_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    cid = camera_id.strip().upper()
    worker = edge_pipeline.get_worker(cid)
    ticket = None
    exp = None
    if worker and worker.status in ("RUNNING", "STARTING") and user["role"] in ("admin", "operator"):
        ticket, exp = create_stream_ticket(cid, user["sub"], user["role"], ttl_seconds=300)
    return {
        "cameraId": cid,
        "status": worker.status if worker else "STOPPED",
        "isSampleSource": worker.is_sample if worker else cid == SAMPLE_CAMERA_ID,
        "streamUrl": f"/api/ai/cameras/{cid}/stream?ticket={ticket}" if ticket else None,
        "ticketExpiresAt": exp,
        "privacyShieldPhase4Active": False,
    }


@ai_router.get("/cameras/{camera_id}/stream")
def stream_ai_annotated(
    camera_id: str,
    request: Request,
    ticket: Optional[str] = Query(default=None),
) -> StreamingResponse:
    cid = camera_id.strip().upper()
    if ticket:
        user_info = verify_stream_ticket(ticket, cid)
    else:
        user_info = get_current_user(request)
        if user_info.get("role") not in ("admin", "operator"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Admin or Operator roles can view annotated Edge AI streams.",
            )

    worker = edge_pipeline.get_worker(cid)
    if not worker or worker.status not in ("RUNNING", "STARTING"):
        raise HTTPException(status_code=409, detail=f"Edge AI worker for '{cid}' is not running.")

    return StreamingResponse(
        edge_pipeline.mjpeg_generator(cid),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "X-Atlas-Edge-AI": "yolov8n-onnx-local",
            "X-Atlas-Privacy-Shield": "phase4-pending",
        },
    )


@ai_router.post("/maintenance/prune")
def prune_analytics(
    retention_days: int = Query(default=int(os.getenv("ATLAS_RETENTION_DAYS", "7")), ge=1, le=365),
    user: Dict[str, Any] = Depends(require_roles("admin")),
) -> Dict[str, Any]:
    res = db.prune_old_analytics(retention_days=retention_days)
    db.log_camera_event(
        "ANALYTICS_PRUNED",
        user["sub"],
        user["role"],
        f"Pruned analytics older than {retention_days}d (crossings={res['deletedCrossings']}, density={res['deletedDensitySamples']}).",
    )
    return res


@ai_router.websocket("/ws/traffic")
async def ws_traffic_ai(ws: WebSocket, token: Optional[str] = Query(default=None)) -> None:
    """
    Real-time authenticated WebSocket pushing live YOLO Edge AI analytics every 1 second.
    Eliminates unnecessary HTTP polling from the dashboard.
    """
    from ..security.auth import _verify_token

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
            await ws.send_json(edge_pipeline.get_analytics())
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await ws.close(code=1011)
        except Exception:
            pass
