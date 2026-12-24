from __future__ import annotations

import atexit
import os
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Deque, Dict, Generator, List, Optional

import cv2
import numpy as np

from ..db import database as db
from ..incidents.detector import anomaly_engine
from ..privacy.shield import privacy_shield
from ..services.video_capture import capture_manager
from .density import classify_density
from .tracker import ByteTrackLite
from .yolo_detector import SUPPORTED_VEHICLE_CLASSES, yolo_detector

try:
    import psutil  # type: ignore

    PSUTIL_AVAILABLE = True
except Exception:
    psutil = None  # type: ignore
    PSUTIL_AVAILABLE = False

EDGE_DEVICE_ID = os.getenv("ATLAS_EDGE_DEVICE_ID", "EDGE-LAPTOP-01")
SAMPLE_VIDEO_PATH = Path(__file__).resolve().parents[2] / "data" / "sample_traffic.mp4"
SAMPLE_CAMERA_ID = "SAMPLE-TEST-01"

CLASS_COLORS_BGR: Dict[str, tuple[int, int, int]] = {
    "car": (60, 215, 110),        # Emerald green
    "motorcycle": (40, 185, 255), # Amber
    "bus": (255, 140, 50),        # Electric blue
    "truck": (90, 90, 250),       # Coral red
    "bicycle": (240, 215, 65),    # Cyan-yellow
}


def _draw_overlay(
    frame: np.ndarray,
    tracks: List[Dict[str, Any]],
    cfg: Dict[str, Any],
    stats: Dict[str, Any],
    is_sample: bool,
) -> np.ndarray:
    out = frame.copy()
    h, w = out.shape[:2]

    # Optional ROI polygon outline
    roi = cfg.get("roiPolygon")
    if roi and len(roi) >= 3:
        pts = np.array([[int(p[0] * w), int(p[1] * h)] for p in roi], dtype=np.int32)
        cv2.polylines(out, [pts], True, (245, 185, 66), 2, cv2.LINE_AA)

    # Virtual counting line (BGR cyan)
    cl = cfg["countingLine"]
    x1, y1 = int(float(cl["x1"]) * w), int(float(cl["y1"]) * h)
    x2, y2 = int(float(cl["x2"]) * w), int(float(cl["y2"]) * h)
    cv2.line(out, (x1, y1), (x2, y2), (245, 214, 54), 2, cv2.LINE_AA)
    cv2.putText(
        out,
        f"COUNT LINE ({str(cl.get('inDirection', 'down')).upper()}=IN)  IN:{stats['incoming']}  OUT:{stats['outgoing']}",
        (max(8, min(x1, x2) + 4), max(40, min(y1, y2) - 8)),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.5,
        (245, 214, 54),
        1,
        cv2.LINE_AA,
    )

    # Bounding boxes + trails + ByteTrack IDs + confidence scores
    for t in tracks:
        bx1, by1, bx2, by2 = [int(v) for v in t["bbox"]]
        color = CLASS_COLORS_BGR.get(t["class"], (200, 220, 255))
        if t.get("counted"):
            # Subtle white highlight ring after counted crossing
            cv2.rectangle(out, (bx1 - 1, by1 - 1), (bx2 + 1, by2 + 1), (255, 255, 255), 1)
        cv2.rectangle(out, (bx1, by1), (bx2, by2), color, 2)

        trail = t.get("trail") or []
        if len(trail) >= 2:
            pts = np.array([[int(px), int(py)] for px, py in trail], dtype=np.int32)
            cv2.polylines(out, [pts], False, color, 1, cv2.LINE_AA)

        label = f"#{t['trackId']} {t['class']} {int(round(t['confidence'] * 100))}%"
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
        # Keep label safely below top status bar (24px) even when vehicle enters from top edge
        if by1 >= 24 + th + 6:
            ly = by1
        else:
            ly = min(h - 2, max(24 + th + 6, by1 + th + 8))
        cv2.rectangle(out, (bx1, ly - th - 5), (bx1 + tw + 6, ly), color, -1)
        cv2.putText(out, label, (bx1 + 3, ly - 3), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (10, 18, 30), 1, cv2.LINE_AA)

    # Compact status header (honest sample/live badge + FPS + density + Privacy Shield)
    mode_tag = "SAMPLE TEST VIDEO" if is_sample else "LOCAL EDGE AI LIVE"
    shield_tag = "SHIELD:ERR" if stats.get("privacyFailsafe") else "SHIELD:ON"
    density = stats["density"]["level"]
    bar_text = f"{mode_tag} | {shield_tag} | {stats['processingFps']:.1f} FPS | {stats['lastLatencyMs']:.0f}ms | ACTIVE:{stats['activeVehicles']} | TOT:{stats['total']} | {density}"
    cv2.rectangle(out, (0, 0), (w, 24), (8, 16, 30), -1)
    cv2.putText(out, bar_text, (8, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.41, (234, 243, 255), 1, cv2.LINE_AA)
    return out


@dataclass
class EdgeAIWorker:
    camera_id: str
    zone_id: Optional[str]
    is_sample: bool = False
    status: str = "STARTING"  # STARTING | RUNNING | STOPPED | ERROR
    last_error: Optional[str] = None
    processing_fps: float = 0.0
    last_latency_ms: float = 0.0
    avg_latency_ms: float = 0.0
    frames_processed: int = 0
    total: int = 0
    incoming: int = 0
    outgoing: int = 0
    counts_by_class: Dict[str, int] = field(
        default_factory=lambda: {c: 0 for c in SUPPORTED_VEHICLE_CLASSES}
    )
    active_vehicles: int = 0
    latest_detections: List[Dict[str, Any]] = field(default_factory=list)
    recent_crossings: Deque[Dict[str, Any]] = field(default_factory=lambda: deque(maxlen=40))
    crossing_timestamps: Deque[float] = field(default_factory=lambda: deque(maxlen=500))
    recent_active_counts: Deque[int] = field(default_factory=lambda: deque(maxlen=30))
    confidence_sum: float = 0.0
    confidence_count: int = 0
    confidence_min: Optional[float] = None
    confidence_max: Optional[float] = None
    latency_samples: Deque[float] = field(default_factory=lambda: deque(maxlen=60))
    frame_times: Deque[float] = field(default_factory=lambda: deque(maxlen=30))
    latest_jpeg: Optional[bytes] = None
    latest_seq: int = 0
    last_update_ts: Optional[float] = None
    started_at: float = field(default_factory=time.time)
    last_density_persist: float = 0.0
    config: Dict[str, Any] = field(default_factory=dict)
    tracker: ByteTrackLite = field(default_factory=ByteTrackLite)
    _stop_event: threading.Event = field(default_factory=threading.Event)
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _thread: Optional[threading.Thread] = None

    def reset_counts(self) -> None:
        with self._lock:
            self.total = 0
            self.incoming = 0
            self.outgoing = 0
            self.counts_by_class = {c: 0 for c in SUPPORTED_VEHICLE_CLASSES}
            self.recent_crossings.clear()
            self.crossing_timestamps.clear()
            self.recent_active_counts.clear()
            self.confidence_sum = 0.0
            self.confidence_count = 0
            self.confidence_min = None
            self.confidence_max = None
            self.tracker.reset()

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            now = time.time()
            # Vehicles per minute over rolling 60-second window
            while self.crossing_timestamps and now - self.crossing_timestamps[0] > 60.0:
                self.crossing_timestamps.popleft()
            vpm = len(self.crossing_timestamps)
            density = classify_density(
                self.active_vehicles,
                self.config.get("densityThresholds"),
                self.recent_active_counts,
            )
            avg_conf = (
                round(self.confidence_sum / self.confidence_count, 3)
                if self.confidence_count > 0
                else 0.0
            )
            return {
                "cameraId": self.camera_id,
                "zoneId": self.zone_id,
                "isSampleSource": self.is_sample,
                "sourceLabel": "SAMPLE TEST VIDEO (NOT LIVE CCTV)" if self.is_sample else "LIVE CAMERA FEED",
                "status": self.status,
                "lastError": self.last_error,
                "processingFps": round(self.processing_fps, 1),
                "lastLatencyMs": round(self.last_latency_ms, 1),
                "avgLatencyMs": round(self.avg_latency_ms, 1),
                "framesProcessed": self.frames_processed,
                "activeVehicles": self.active_vehicles,
                "total": self.total,
                "incoming": self.incoming,
                "outgoing": self.outgoing,
                "vehiclesPerMinute": vpm,
                "countsByClass": dict(self.counts_by_class),
                "confidence": {
                    "avg": avg_conf,
                    "min": round(self.confidence_min, 3) if self.confidence_min is not None else 0.0,
                    "max": round(self.confidence_max, 3) if self.confidence_max is not None else 0.0,
                },
                "density": density,
                "latestDetections": list(self.latest_detections),
                "recentCrossings": list(self.recent_crossings)[:15],
                "trackerAlgorithm": self.tracker.ALGORITHM_NAME,
                "lastUpdateTs": self.last_update_ts,
                "uptimeSeconds": round(now - self.started_at, 1),
                "ramBufferBytes": len(self.latest_jpeg) if self.latest_jpeg else 0,
                "config": dict(self.config),
            }


class EdgeAIPipelineManager:
    """
    Central coordinator for Phase 3 real-time Edge AI vehicle detection, tracking & counting.
    - Reads frames directly from Phase 2's active VideoCaptureManager RAM buffer (NO duplicate streams!).
    - Also supports an explicitly labeled local sample test video for environments with no camera hardware.
    - Zero raw video storage; persists only compact crossing & density metadata.
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._workers: Dict[str, EdgeAIWorker] = {}
        atexit.register(self.stop_all)

    def _run_worker(self, worker: EdgeAIWorker) -> None:
        if not yolo_detector.load():
            with worker._lock:
                worker.status = "ERROR"
                worker.last_error = yolo_detector.last_error or "Failed to load YOLO model."
            return

        sample_cap = None
        last_seen_seq = -1
        missing_cam_ticks = 0

        try:
            if worker.is_sample:
                if not SAMPLE_VIDEO_PATH.exists():
                    with worker._lock:
                        worker.status = "ERROR"
                        worker.last_error = f"Sample test video not found at {SAMPLE_VIDEO_PATH}."
                    return
                sample_cap = cv2.VideoCapture(str(SAMPLE_VIDEO_PATH))
                if not sample_cap.isOpened():
                    with worker._lock:
                        worker.status = "ERROR"
                        worker.last_error = "Unable to open local sample test video."
                    return

            with worker._lock:
                worker.status = "RUNNING"
                worker.last_error = None

            while not worker._stop_event.is_set():
                loop_start = time.perf_counter()
                cfg = worker.config
                target_fps = max(1.0, min(15.0, float(cfg.get("targetFps", 10.0))))
                min_interval = 1.0 / target_fps

                frame: Optional[np.ndarray] = None
                if worker.is_sample and sample_cap is not None:
                    ok, f = sample_cap.read()
                    if not ok or f is None:
                        # Loop sample video seamlessly and reset active tracks to avoid phantom jump crossings
                        sample_cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        worker.tracker.tracks.clear()
                        ok, f = sample_cap.read()
                        if not ok or f is None:
                            with worker._lock:
                                worker.status = "ERROR"
                                worker.last_error = "Sample test video failed to decode frame."
                            break
                    frame = f
                else:
                    # Read strictly from Phase 2's live worker RAM buffer (zero duplicate stream open!)
                    cam_worker = capture_manager.get_worker(worker.camera_id)
                    if not cam_worker or cam_worker.status != "ONLINE":
                        missing_cam_ticks += 1
                        if missing_cam_ticks >= 25:
                            with worker._lock:
                                worker.status = "ERROR"
                                worker.last_error = "Source camera disconnected or is not ONLINE."
                            break
                        time.sleep(0.2)
                        continue
                    missing_cam_ticks = 0
                    with cam_worker._lock:
                        if cam_worker.latest_jpeg is None or cam_worker.latest_seq == last_seen_seq:
                            jpeg_copy = None
                        else:
                            jpeg_copy = cam_worker.latest_jpeg
                            last_seen_seq = cam_worker.latest_seq
                    if jpeg_copy is None:
                        time.sleep(0.03)
                        continue
                    arr = np.frombuffer(jpeg_copy, dtype=np.uint8)
                    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                    if frame is None:
                        time.sleep(0.05)
                        continue

                # Phase 4 Privacy Shield ordering:
                # Sample video is protected HERE before YOLO detection/streaming.
                # Live cameras are ALREADY protected inside Phase 2 VideoCaptureManager!
                privacy_failsafe = False
                if worker.is_sample:
                    frame, p_meta = privacy_shield.protect_frame(frame, camera_id=worker.camera_id)
                    privacy_failsafe = bool(p_meta.get("failSafeTriggered", False))

                # Sync tracker threshold dynamically with operator config
                conf_th = float(cfg.get("confidenceThreshold", 0.35))
                iou_th = float(cfg.get("iouThreshold", 0.45))
                enabled_classes = cfg.get("enabledClasses") or list(SUPPORTED_VEHICLE_CLASSES)
                worker.tracker.high_thresh = conf_th
                worker.tracker.low_thresh = max(0.12, conf_th * 0.45)

                # If Privacy Shield fail-safe withheld this frame, skip YOLO box drawing so warning stays clean
                if privacy_failsafe:
                    active_tracks = []
                    crossings = []
                    latency_ms = 0.0
                else:
                    # Step 1: Real YOLO ONNX inference (allow low_thresh floor for ByteTrack Stage 2 recovery!)
                    infer_conf = min(conf_th, worker.tracker.low_thresh)
                    dets, latency_ms = yolo_detector.detect(
                        frame,
                        conf_threshold=infer_conf,
                        iou_threshold=iou_th,
                        enabled_classes=enabled_classes,
                    )

                    # Step 2: ByteTrack-Lite association + virtual line crossing detection
                    h, w = frame.shape[:2]
                    active_tracks, crossings = worker.tracker.update(
                        dets,
                        frame_w=w,
                        frame_h=h,
                        counting_line=cfg["countingLine"],
                        roi_polygon=cfg.get("roiPolygon"),
                    )

                    # Phase 7: feed real anonymized frame + ByteTrack trajectories into heuristic anomaly engine
                    try:
                        anomaly_engine.analyze_tracks(
                            camera_id=worker.camera_id,
                            zone_id=worker.zone_id,
                            location_label="Sample Test Video (NOT LIVE CCTV)" if worker.is_sample else worker.camera_id,
                            tracks=active_tracks,
                            frame=frame,
                            already_anonymized=True,
                            signal_is_red=False,
                        )
                    except Exception:
                        pass

                now = time.time()
                now_iso = db.utc_now_iso()

                with worker._lock:
                    worker.frames_processed += 1
                    worker.last_latency_ms = latency_ms
                    worker.latency_samples.append(latency_ms)
                    worker.avg_latency_ms = sum(worker.latency_samples) / len(worker.latency_samples)
                    worker.frame_times.append(now)
                    if len(worker.frame_times) >= 2:
                        span = worker.frame_times[-1] - worker.frame_times[0]
                        if span > 0:
                            worker.processing_fps = (len(worker.frame_times) - 1) / span

                    worker.active_vehicles = len(active_tracks)
                    worker.recent_active_counts.append(len(active_tracks))
                    worker.last_update_ts = now

                    # Update confidence statistics strictly from real detections
                    for t in active_tracks:
                        c = float(t["confidence"])
                        worker.confidence_sum += c
                        worker.confidence_count += 1
                        if worker.confidence_min is None or c < worker.confidence_min:
                            worker.confidence_min = c
                        if worker.confidence_max is None or c > worker.confidence_max:
                            worker.confidence_max = c

                    worker.latest_detections = [
                        {
                            "cameraId": worker.camera_id,
                            "trackId": t["trackId"],
                            "class": t["class"],
                            "confidence": t["confidence"],
                            "bbox": t["bbox"],
                            "counted": t["counted"],
                            "timestamp": now_iso,
                        }
                        for t in active_tracks
                    ]

                    for cr in crossings:
                        worker.total += 1
                        cls_name = cr["class"]
                        worker.counts_by_class[cls_name] = worker.counts_by_class.get(cls_name, 0) + 1
                        if cr["direction"] == "IN":
                            worker.incoming += 1
                        else:
                            worker.outgoing += 1
                        worker.crossing_timestamps.append(now)
                        ev = db.insert_vehicle_crossing(
                            camera_id=worker.camera_id,
                            zone_id=worker.zone_id,
                            track_id=cr["trackId"],
                            vehicle_class=cls_name,
                            confidence=cr["confidence"],
                            direction=cr["direction"],
                        )
                        worker.recent_crossings.appendleft(ev)

                    density_obj = classify_density(
                        worker.active_vehicles,
                        cfg.get("densityThresholds"),
                        worker.recent_active_counts,
                    )

                    # Persist density history every 3 seconds (compact metadata only)
                    if now - worker.last_density_persist >= 3.0:
                        worker.last_density_persist = now
                        avg_c = (
                            worker.confidence_sum / worker.confidence_count
                            if worker.confidence_count > 0
                            else 0.0
                        )
                        db.insert_density_sample(
                            camera_id=worker.camera_id,
                            zone_id=worker.zone_id,
                            vehicle_count=worker.active_vehicles,
                            density_level=density_obj["level"],
                            density_score=density_obj["score"],
                            avg_confidence=round(avg_c, 3),
                            fps=round(worker.processing_fps, 1),
                            latency_ms=round(worker.last_latency_ms, 1),
                        )

                    overlay_stats = {
                        "processingFps": worker.processing_fps,
                        "lastLatencyMs": worker.last_latency_ms,
                        "activeVehicles": worker.active_vehicles,
                        "total": worker.total,
                        "incoming": worker.incoming,
                        "outgoing": worker.outgoing,
                        "density": density_obj,
                        "privacyFailsafe": privacy_failsafe,
                    }

                annotated = (
                    frame
                    if privacy_failsafe
                    else _draw_overlay(frame, active_tracks, cfg, overlay_stats, worker.is_sample)
                )
                ok_enc, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 76])
                if ok_enc:
                    with worker._lock:
                        worker.latest_jpeg = buf.tobytes()
                        worker.latest_seq += 1

                elapsed = time.perf_counter() - loop_start
                sleep_time = min_interval - elapsed
                if sleep_time > 0.005:
                    time.sleep(sleep_time)
        except Exception as exc:
            with worker._lock:
                worker.status = "ERROR"
                worker.last_error = f"AI processing error: {exc}"
        finally:
            if sample_cap is not None:
                try:
                    sample_cap.release()
                except Exception:
                    pass
            with worker._lock:
                if worker.status == "RUNNING":
                    worker.status = "STOPPED"

    def start_camera(self, camera_id: str, zone_id: Optional[str], is_sample: bool = False) -> EdgeAIWorker:
        with self._lock:
            existing = self._workers.get(camera_id)
            if existing and existing._thread and existing._thread.is_alive() and existing.status in ("STARTING", "RUNNING"):
                return existing
            if existing:
                existing._stop_event.set()

            cfg = db.get_camera_ai_config(camera_id)
            worker = EdgeAIWorker(
                camera_id=camera_id,
                zone_id=zone_id,
                is_sample=is_sample,
                config=cfg,
            )
            t = threading.Thread(
                target=self._run_worker,
                args=(worker,),
                name=f"atlas-ai-{camera_id}",
                daemon=True,
            )
            worker._thread = t
            self._workers[camera_id] = worker
            t.start()
            return worker

    def stop_camera(self, camera_id: str) -> bool:
        with self._lock:
            worker = self._workers.pop(camera_id, None)
        if not worker:
            return False
        worker._stop_event.set()
        if worker._thread and worker._thread.is_alive():
            worker._thread.join(timeout=3.0)
        with worker._lock:
            worker.status = "STOPPED"
            worker.latest_jpeg = None
        return True

    def stop_all(self) -> None:
        with self._lock:
            ids = list(self._workers.keys())
        for cid in ids:
            self.stop_camera(cid)

    def refresh_worker_config(self, camera_id: str, cfg: Dict[str, Any]) -> None:
        with self._lock:
            worker = self._workers.get(camera_id)
        if worker:
            with worker._lock:
                worker.config = dict(cfg)

    def get_worker(self, camera_id: str) -> Optional[EdgeAIWorker]:
        with self._lock:
            return self._workers.get(camera_id)

    def list_worker_snapshots(self) -> List[Dict[str, Any]]:
        with self._lock:
            workers = list(self._workers.values())
        return [w.snapshot() for w in workers]

    def mjpeg_generator(self, camera_id: str) -> Generator[bytes, None, None]:
        last_seq = -1
        while True:
            worker = self.get_worker(camera_id)
            if not worker or worker._stop_event.is_set():
                break
            with worker._lock:
                if worker.status not in ("RUNNING", "STARTING"):
                    break
                if worker.latest_jpeg is not None and worker.latest_seq != last_seq:
                    frame_bytes = worker.latest_jpeg
                    last_seq = worker.latest_seq
                else:
                    frame_bytes = None
            if frame_bytes is not None:
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    + f"Content-Length: {len(frame_bytes)}\r\n\r\n".encode("ascii")
                    + frame_bytes
                    + b"\r\n"
                )
            else:
                time.sleep(0.04)

    def get_edge_device_status(self) -> Dict[str, Any]:
        snaps = self.list_worker_snapshots()
        ram_buf = sum(s["ramBufferBytes"] for s in snaps)
        running_workers = [s for s in snaps if s["status"] == "RUNNING"]
        avg_fps = (
            round(sum(s["processingFps"] for s in running_workers) / len(running_workers), 1)
            if running_workers
            else 0.0
        )
        avg_lat = (
            round(sum(s["avgLatencyMs"] for s in running_workers) / len(running_workers), 1)
            if running_workers
            else 0.0
        )

        cpu_pct: Optional[float] = None
        cpu_count: Optional[int] = os.cpu_count()
        ram_pct: Optional[float] = None
        ram_used_mb: Optional[float] = None
        ram_total_mb: Optional[float] = None

        if PSUTIL_AVAILABLE and psutil is not None:
            try:
                cpu_pct = round(float(psutil.cpu_percent(interval=None)), 1)
                vm = psutil.virtual_memory()
                ram_pct = round(float(vm.percent), 1)
                ram_used_mb = round(vm.used / (1024 * 1024), 1)
                ram_total_mb = round(vm.total / (1024 * 1024), 1)
            except Exception:
                pass

        return {
            "edgeDeviceId": EDGE_DEVICE_ID,
            "deviceStatus": "ACTIVE" if running_workers else "IDLE",
            "activeCameras": [s["cameraId"] for s in running_workers],
            "activeWorkerCount": len(running_workers),
            "processingFps": avg_fps,
            "avgInferenceLatencyMs": avg_lat,
            "cpuPercent": cpu_pct,
            "cpuCount": cpu_count,
            "ramPercent": ram_pct,
            "ramUsedMb": ram_used_mb,
            "ramTotalMb": ram_total_mb,
            "gpuAvailable": yolo_detector.gpu_accelerated,
            "gpuUtilization": None,
            "gpuNote": (
                "CUDA/TensorRT active."
                if yolo_detector.gpu_accelerated
                else "No GPU accelerator active — running locally on CPUExecutionProvider."
            ),
            "frameBufferMb": round(ram_buf / (1024 * 1024), 3),
            "psutilAvailable": PSUTIL_AVAILABLE,
            "model": yolo_detector.get_status(),
            "sampleVideoAvailable": SAMPLE_VIDEO_PATH.exists(),
            "sampleCameraId": SAMPLE_CAMERA_ID,
            "privacy": {
                "localInferenceOnly": True,
                "rawVideoStored": False,
                "cloudVideoUpload": False,
                "faceRecognition": False,
                "plateCollection": False,
                "privacyShieldPhase4Active": privacy_shield.get_overall_status()["privacyShieldActive"],
            },
            "timestamp": db.utc_now_iso(),
        }

    def get_analytics(self) -> Dict[str, Any]:
        snaps = self.list_worker_snapshots()
        counts_by_class = {c: 0 for c in SUPPORTED_VEHICLE_CLASSES}
        total = 0
        incoming = 0
        outgoing = 0
        active_vehicles = 0
        vpm = 0
        conf_vals: List[float] = []
        zone_map: Dict[str, Dict[str, Any]] = {}

        for s in snaps:
            total += s["total"]
            incoming += s["incoming"]
            outgoing += s["outgoing"]
            active_vehicles += s["activeVehicles"]
            vpm += s["vehiclesPerMinute"]
            for c, val in s["countsByClass"].items():
                counts_by_class[c] = counts_by_class.get(c, 0) + val
            if s["confidence"]["avg"] > 0:
                conf_vals.append(s["confidence"]["avg"])

            zkey = s["zoneId"] or ("TEST" if s["isSampleSource"] else "UNLOCATED")
            zb = zone_map.setdefault(
                zkey,
                {"zoneId": zkey, "activeVehicles": 0, "total": 0, "incoming": 0, "outgoing": 0, "cameraCount": 0},
            )
            zb["activeVehicles"] += s["activeVehicles"]
            zb["total"] += s["total"]
            zb["incoming"] += s["incoming"]
            zb["outgoing"] += s["outgoing"]
            zb["cameraCount"] += 1

        zones_out = []
        for zb in zone_map.values():
            zb["density"] = classify_density(zb["activeVehicles"])
            zones_out.append(zb)

        overall_density = classify_density(active_vehicles)
        history = db.list_density_history(limit=48)
        recent_crossings = db.list_vehicle_crossings(limit=25)

        return {
            "summary": {
                "totalVehicles": total,
                "activeVehicles": active_vehicles,
                "incoming": incoming,
                "outgoing": outgoing,
                "vehiclesPerMinute": vpm,
                "countsByClass": counts_by_class,
                "avgConfidence": round(sum(conf_vals) / len(conf_vals), 3) if conf_vals else 0.0,
                "overallDensity": overall_density,
            },
            "zones": sorted(zones_out, key=lambda x: x["zoneId"]),
            "cameras": snaps,
            "history": history,
            "recentCrossings": recent_crossings,
            "edgeDevice": self.get_edge_device_status(),
            "timestamp": db.utc_now_iso(),
        }


edge_pipeline = EdgeAIPipelineManager()
