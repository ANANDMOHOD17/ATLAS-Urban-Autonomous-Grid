from __future__ import annotations

import threading
import time
from typing import Dict

from ..db import database as db
from .video_capture import capture_manager


class CameraHealthMonitor:
    """
    Lightweight background health monitor (runs every 10s, zero excessive polling).
    Detects stalled streams (>8s without new frames) and persists status transitions.
    """

    def __init__(self, interval_seconds: float = 10.0, stall_seconds: float = 8.0) -> None:
        self.interval_seconds = interval_seconds
        self.stall_seconds = stall_seconds
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_seen_status: Dict[str, str] = {}

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._loop,
            name="atlas-camera-health-monitor",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop_event.wait(self.interval_seconds):
            try:
                self.check_once()
            except Exception:
                pass

    def check_once(self) -> None:
        snapshots = capture_manager.get_all_snapshots()
        for cam_id, snap in snapshots.items():
            status = snap["status"]
            age = snap["lastFrameAgeSeconds"]
            if status == "ONLINE" and age is not None and age > self.stall_seconds:
                msg = f"Stream stalled: no video frames received for {age:.1f}s."
                worker = capture_manager.get_worker(cam_id)
                if worker:
                    with worker._lock:
                        worker.status = "ERROR"
                        worker.last_error = msg
                db.set_camera_status(cam_id, "ERROR", msg, mark_connected=False)
                db.log_camera_event("HEALTH_STALL", "health-monitor", "system", msg, camera_id=cam_id)
                self._last_seen_status[cam_id] = "ERROR"
                continue

            prev = self._last_seen_status.get(cam_id)
            if prev != status:
                self._last_seen_status[cam_id] = status
                if status in ("ERROR", "UNAUTHORIZED"):
                    db.log_camera_event(
                        "HEALTH_ALERT",
                        "health-monitor",
                        "system",
                        snap.get("lastError") or f"Status transitioned to {status}",
                        camera_id=cam_id,
                    )


health_monitor = CameraHealthMonitor()
