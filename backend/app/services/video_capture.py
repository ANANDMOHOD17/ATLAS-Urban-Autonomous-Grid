from __future__ import annotations

import atexit
import os
import socket
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, Generator, List, Optional, Tuple
from urllib.parse import urlsplit

from ..security.auth import scrub_sensitive_text

try:
    import cv2  # type: ignore

    CV2_AVAILABLE = True
except Exception:
    cv2 = None  # type: ignore
    CV2_AVAILABLE = False

try:
    import psutil  # type: ignore

    PSUTIL_AVAILABLE = True
except Exception:
    psutil = None  # type: ignore
    PSUTIL_AVAILABLE = False


CAMERA_TIMEOUT_MS = int(os.getenv("ATLAS_CAMERA_TIMEOUT_MS", "5000"))

# Ensure FFmpeg RTSP backend respects socket timeouts rather than hanging 30s+
os.environ.setdefault(
    "OPENCV_FFMPEG_CAPTURE_OPTIONS",
    (
        f"rtsp_transport;tcp|timeout;{CAMERA_TIMEOUT_MS * 1000}"
        f"|stimeout;{CAMERA_TIMEOUT_MS * 1000}|rw_timeout;{CAMERA_TIMEOUT_MS * 1000}"
    ),
)


def _tcp_preflight(url: str, timeout_sec: float = 3.0) -> Optional[str]:
    """Fast TCP socket preflight so unreachable RTSP/IP hosts fail in <=3s instead of 30s."""
    try:
        parts = urlsplit(url)
        host = parts.hostname
        if not host:
            return "Invalid camera URL: missing hostname."
        scheme = parts.scheme.lower()
        port = parts.port or (554 if scheme == "rtsp" else 322 if scheme == "rtsps" else 443 if scheme == "https" else 80)
        with socket.create_connection((host, port), timeout=timeout_sec):
            return None
    except socket.timeout:
        return f"Network timeout connecting to camera host (>{int(timeout_sec * 1000)}ms)."
    except ConnectionRefusedError:
        return "Camera host refused the connection (check IP, port, and RTSP service)."
    except socket.gaierror:
        return "Unable to resolve camera hostname (DNS/address lookup failed)."
    except OSError as exc:
        return f"Network error reaching camera host: {scrub_sensitive_text(str(exc))}"


def apply_privacy_shield_hook(frame: Any, camera_id: str = "GLOBAL") -> Tuple[Any, Dict[str, Any]]:
    """
    Phase 4 Privacy Shield active!
    Runs real local YuNet face detection + YOLOv8 license-plate detection & blur/pixelation
    BEFORE frames are buffered or streamed to routine monitoring users.
    Fail-safe: returns a dark protective warning frame on any error (NEVER raw pixels).
    """
    from ..privacy.shield import privacy_shield

    return privacy_shield.protect_frame(frame, camera_id=camera_id)


def _open_capture(camera_type: str, source: str) -> Tuple[Optional[Any], Optional[str], str]:
    """
    Opens an OpenCV VideoCapture cleanly with bounded timeouts.
    Returns (cap_or_none, sanitized_error_or_none, status_code).
    """
    if not CV2_AVAILABLE:
        return None, "OpenCV (cv2) is not installed on the backend server.", "ERROR"

    if camera_type == "demo_camera":
        return None, "Demo Camera maps to the ATLAS 3D simulation view; no live OpenCV stream.", "OFFLINE"

    if camera_type == "usb_webcam":
        try:
            idx = int(source.strip())
        except ValueError:
            return None, "Invalid webcam device index. Expected an integer such as 0 or 1.", "ERROR"
        if idx < 0 or idx > 16:
            return None, "Webcam device index out of valid range (0–16).", "ERROR"

        backends = [cv2.CAP_DSHOW, cv2.CAP_MSMF, cv2.CAP_ANY] if os.name == "nt" else [cv2.CAP_ANY]
        for backend in backends:
            cap = None
            try:
                cap = cv2.VideoCapture(idx, backend)
                if cap is not None and cap.isOpened():
                    ret, frame = cap.read()
                    if ret and frame is not None:
                        return cap, None, "ONLINE"
                    cap.release()
                elif cap is not None:
                    cap.release()
            except Exception:
                if cap is not None:
                    try:
                        cap.release()
                    except Exception:
                        pass
        return (
            None,
            f"Webcam device #{idx} not found, unavailable, or already in use by another application.",
            "OFFLINE",
        )

    # IP Camera or RTSP Camera
    clean = source.strip()
    if not clean:
        return None, "Camera stream URL is empty.", "ERROR"

    # Fast TCP reachability check (avoids OpenCV FFmpeg 30s blocking hang on offline hosts)
    preflight_err = _tcp_preflight(clean, timeout_sec=min(3.5, CAMERA_TIMEOUT_MS / 1000.0))
    if preflight_err:
        return None, preflight_err, "ERROR"

    cap = None
    try:
        cap = cv2.VideoCapture()
        if hasattr(cv2, "CAP_PROP_OPEN_TIMEOUT_MSEC"):
            cap.set(cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, CAMERA_TIMEOUT_MS)
        if hasattr(cv2, "CAP_PROP_READ_TIMEOUT_MSEC"):
            cap.set(cv2.CAP_PROP_READ_TIMEOUT_MSEC, CAMERA_TIMEOUT_MS)

        opened = cap.open(clean, cv2.CAP_FFMPEG) if camera_type == "rtsp_camera" else cap.open(clean)
        if not opened or not cap.isOpened():
            cap.release()
            # Provide clear, safe error without ever echoing raw credentials
            return (
                None,
                (
                    "Unable to open camera stream (connection refused, timeout, unsupported format, "
                    "or authentication rejected)."
                ),
                "ERROR",
            )
        ret, frame = cap.read()
        if not ret or frame is None:
            cap.release()
            return None, "Stream opened but returned no video frame before timeout.", "ERROR"
        return cap, None, "ONLINE"
    except Exception as exc:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass
        safe_msg = scrub_sensitive_text(str(exc))
        lower = safe_msg.lower()
        if "401" in lower or "unauthorized" in lower or "auth" in lower:
            return None, "Stream authentication failed (401 Unauthorized).", "UNAUTHORIZED"
        if "timeout" in lower or "timed out" in lower:
            return None, f"Stream connection timed out after {CAMERA_TIMEOUT_MS}ms.", "ERROR"
        return None, f"Failed to open stream: {safe_msg}", "ERROR"


@dataclass
class CaptureWorker:
    camera_id: str
    camera_type: str
    status: str = "CONNECTING"
    last_error: Optional[str] = None
    width: int = 0
    height: int = 0
    fps: float = 0.0
    frame_count: int = 0
    connected_at: Optional[float] = None
    last_frame_at: Optional[float] = None
    latest_jpeg: Optional[bytes] = None
    latest_seq: int = 0
    privacy_shield_active: bool = False
    _stop_event: threading.Event = field(default_factory=threading.Event)
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _thread: Optional[threading.Thread] = None
    _timestamps: Deque[float] = field(default_factory=lambda: deque(maxlen=30))

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            duration = round(time.time() - self.connected_at, 1) if self.connected_at else 0.0
            age = round(time.time() - self.last_frame_at, 2) if self.last_frame_at else None
            return {
                "cameraId": self.camera_id,
                "status": self.status,
                "lastError": self.last_error,
                "width": self.width,
                "height": self.height,
                "resolution": f"{self.width}x{self.height}" if self.width and self.height else None,
                "fps": round(self.fps, 1),
                "frameCount": self.frame_count,
                "frameAvailable": self.latest_jpeg is not None and (age is not None and age < 5.0),
                "lastFrameAgeSeconds": age,
                "streamDurationSeconds": duration if self.status == "ONLINE" else 0.0,
                "ramBufferBytes": len(self.latest_jpeg) if self.latest_jpeg else 0,
                "privacyShieldActive": self.privacy_shield_active,
            }


class VideoCaptureManager:
    """
    Singleton manager for active OpenCV VideoCapture workers.
    - Guarantees at most ONE capture thread per camera_id.
    - Releases hardware/network handles cleanly on stop or app exit.
    - Never writes raw video to disk (RAM-only latest frame buffer).
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._workers: Dict[str, CaptureWorker] = {}
        atexit.register(self.stop_all)

    def _run_loop(self, worker: CaptureWorker, source: str, on_status_change) -> None:
        cap = None
        try:
            cap, err, open_status = _open_capture(worker.camera_type, source)
            if cap is None:
                with worker._lock:
                    worker.status = open_status
                    worker.last_error = err
                    worker.latest_jpeg = None
                on_status_change(worker.camera_id, open_status, err, False)
                return

            with worker._lock:
                worker.status = "ONLINE"
                worker.last_error = None
                worker.connected_at = time.time()
                worker.last_frame_at = time.time()
            on_status_change(worker.camera_id, "ONLINE", None, True)

            consecutive_failures = 0
            while not worker._stop_event.is_set():
                ok, frame = cap.read()
                if not ok or frame is None:
                    consecutive_failures += 1
                    if consecutive_failures >= 15:
                        err_msg = "Camera disconnected or stopped delivering video frames."
                        with worker._lock:
                            worker.status = "ERROR"
                            worker.last_error = err_msg
                            worker.latest_jpeg = None
                        on_status_change(worker.camera_id, "ERROR", err_msg, False)
                        break
                    time.sleep(0.15)
                    continue

                consecutive_failures = 0
                now = time.time()
                h, w = frame.shape[:2]

                # Phase 4 Privacy Shield: anonymize faces & plates BEFORE buffering/streaming!
                processed, shield_meta = apply_privacy_shield_hook(frame, camera_id=worker.camera_id)

                # Downscale very large feeds (>1280px wide) to keep RAM & MJPEG latency lean
                if w > 1280:
                    scale = 1280.0 / float(w)
                    processed = cv2.resize(processed, (1280, max(1, int(h * scale))))
                    h, w = processed.shape[:2]

                ok_enc, buf = cv2.imencode(".jpg", processed, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
                if not ok_enc:
                    continue

                jpeg_bytes = buf.tobytes()
                with worker._lock:
                    worker.width = int(w)
                    worker.height = int(h)
                    worker.frame_count += 1
                    worker.last_frame_at = now
                    worker.latest_jpeg = jpeg_bytes
                    worker.latest_seq += 1
                    worker.privacy_shield_active = bool(shield_meta.get("privacyShieldActive", False))
                    worker._timestamps.append(now)
                    if len(worker._timestamps) >= 2:
                        span = worker._timestamps[-1] - worker._timestamps[0]
                        if span > 0:
                            worker.fps = (len(worker._timestamps) - 1) / span

                # Yield gently (~30 FPS ceiling) to prevent busy-looping CPU
                time.sleep(0.01)
        except Exception as exc:
            err_msg = f"Capture error: {scrub_sensitive_text(str(exc))}"
            with worker._lock:
                worker.status = "ERROR"
                worker.last_error = err_msg
                worker.latest_jpeg = None
            on_status_change(worker.camera_id, "ERROR", err_msg, False)
        finally:
            if cap is not None:
                try:
                    cap.release()
                except Exception:
                    pass

    def start(self, camera_id: str, camera_type: str, source: str, on_status_change) -> CaptureWorker:
        with self._lock:
            existing = self._workers.get(camera_id)
            if existing and existing._thread and existing._thread.is_alive():
                if existing.status in ("ONLINE", "CONNECTING"):
                    return existing
            # Stop any finished leftover worker before spawning a fresh one
            if existing:
                existing._stop_event.set()

            worker = CaptureWorker(camera_id=camera_id, camera_type=camera_type, status="CONNECTING")
            t = threading.Thread(
                target=self._run_loop,
                args=(worker, source, on_status_change),
                name=f"atlas-cam-{camera_id}",
                daemon=True,
            )
            worker._thread = t
            self._workers[camera_id] = worker
            on_status_change(camera_id, "CONNECTING", None, False)
            t.start()
            return worker

    def stop(self, camera_id: str) -> bool:
        with self._lock:
            worker = self._workers.pop(camera_id, None)
        if not worker:
            return False
        worker._stop_event.set()
        if worker._thread and worker._thread.is_alive():
            worker._thread.join(timeout=2.5)
        with worker._lock:
            worker.status = "OFFLINE"
            worker.latest_jpeg = None
        try:
            from ..privacy.shield import privacy_shield

            privacy_shield.mark_camera_offline(camera_id)
        except Exception:
            pass
        return True

    def stop_all(self) -> None:
        with self._lock:
            ids = list(self._workers.keys())
        for cid in ids:
            self.stop(cid)

    def get_worker(self, camera_id: str) -> Optional[CaptureWorker]:
        with self._lock:
            return self._workers.get(camera_id)

    def get_all_snapshots(self) -> Dict[str, Dict[str, Any]]:
        with self._lock:
            workers = list(self._workers.values())
        return {w.camera_id: w.snapshot() for w in workers}

    def mjpeg_generator(self, camera_id: str) -> Generator[bytes, None, None]:
        """Yields multipart MJPEG frames strictly from an active ONLINE capture worker."""
        last_seq = -1
        while True:
            worker = self.get_worker(camera_id)
            if not worker or worker._stop_event.is_set():
                break
            with worker._lock:
                if worker.status != "ONLINE":
                    if worker.status == "CONNECTING":
                        frame_bytes = None
                    else:
                        break
                else:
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
                time.sleep(0.05)

    def test_source(self, camera_type: str, source: str) -> Dict[str, Any]:
        """Bounded connection probe without creating a persistent capture thread."""
        t0 = time.perf_counter()
        if camera_type == "demo_camera":
            return {
                "ok": True,
                "status": "DEMO_ONLY",
                "message": "Demo Camera uses the local Three.js 3D simulation view (not a physical camera feed).",
                "latencyMs": 0.0,
            }
        cap, err, status_code = _open_capture(camera_type, source)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        if cap is None:
            return {
                "ok": False,
                "status": status_code,
                "message": err or "Connection test failed.",
                "latencyMs": latency_ms,
            }
        try:
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            fps = round(float(cap.get(cv2.CAP_PROP_FPS) or 0.0), 1)
            return {
                "ok": True,
                "status": "ONLINE",
                "message": "Connection successful. Valid video frame received.",
                "resolution": f"{w}x{h}" if w and h else None,
                "reportedFps": fps if fps > 0 else None,
                "latencyMs": latency_ms,
            }
        finally:
            try:
                cap.release()
            except Exception:
                pass

    def enumerate_webcams(self, max_index: int = 4) -> Dict[str, Any]:
        """Safely probes local USB/integrated webcam indices without leaving devices locked."""
        if not CV2_AVAILABLE:
            return {"cv2Available": False, "devices": [], "note": "OpenCV is not installed."}

        devices: List[Dict[str, Any]] = []
        active_indices: set[int] = set()
        with self._lock:
            for w in self._workers.values():
                if w.camera_type == "usb_webcam" and w.status in ("ONLINE", "CONNECTING"):
                    # Note busy status via camera worker count
                    active_indices.add(-1)

        backends = [cv2.CAP_DSHOW, cv2.CAP_MSMF, cv2.CAP_ANY] if os.name == "nt" else [cv2.CAP_ANY]
        for idx in range(max_index):
            opened = False
            res = None
            backend_name = ""
            for b in backends:
                cap = None
                try:
                    cap = cv2.VideoCapture(idx, b)
                    if cap is not None and cap.isOpened():
                        ret, frame = cap.read()
                        if ret and frame is not None:
                            h, w = frame.shape[:2]
                            res = f"{w}x{h}"
                            opened = True
                            backend_name = (
                                "DSHOW"
                                if os.name == "nt" and b == cv2.CAP_DSHOW
                                else "MSMF"
                                if os.name == "nt" and b == cv2.CAP_MSMF
                                else "DEFAULT"
                            )
                            break
                except Exception:
                    pass
                finally:
                    if cap is not None:
                        try:
                            cap.release()
                        except Exception:
                            pass
            if opened:
                devices.append(
                    {
                        "index": idx,
                        "label": f"Webcam Device #{idx} ({backend_name})",
                        "resolution": res,
                        "available": True,
                    }
                )
        return {
            "cv2Available": True,
            "cv2Version": getattr(cv2, "__version__", "unknown"),
            "devices": devices,
            "note": (
                None
                if devices
                else "No accessible local USB/laptop webcam detected on this machine."
            ),
        }

    def get_system_metrics(self) -> Dict[str, Any]:
        snaps = self.get_all_snapshots()
        active_count = sum(1 for s in snaps.values() if s["status"] == "ONLINE")
        ram_bytes = sum(s["ramBufferBytes"] for s in snaps.values())
        metrics: Dict[str, Any] = {
            "cv2Available": CV2_AVAILABLE,
            "cv2Version": getattr(cv2, "__version__", None) if CV2_AVAILABLE else None,
            "activeStreams": active_count,
            "trackedWorkers": len(snaps),
            "frameBufferBytes": ram_bytes,
            "frameBufferMb": round(ram_bytes / (1024 * 1024), 3),
            "cpuPercent": None,
            "memoryPercent": None,
            "psutilAvailable": PSUTIL_AVAILABLE,
            "privacyShieldActive": False,
        }
        if PSUTIL_AVAILABLE and psutil is not None:
            try:
                metrics["cpuPercent"] = round(float(psutil.cpu_percent(interval=None)), 1)
                metrics["memoryPercent"] = round(float(psutil.virtual_memory().percent), 1)
            except Exception:
                pass
        return metrics


capture_manager = VideoCaptureManager()
