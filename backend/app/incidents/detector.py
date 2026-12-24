from __future__ import annotations

import math
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

import cv2
import numpy as np

from ..db import database as db
from ..privacy.shield import make_failsafe_frame, privacy_shield

EVIDENCE_DIR = Path(__file__).resolve().parents[2] / "data" / "evidence"
EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)

INCIDENT_CATEGORIES = (
    "possible_accident",
    "stationary_vehicle",
    "wrong_way_driving",
    "road_blockage",
    "abnormal_congestion",
    "unusual_traffic_movement",
)


def _iou(a: List[float], b: List[float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    ua = max(0.0, a[2] - a[0]) * max(0.0, a[3] - a[1])
    ub = max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])
    union = ua + ub - inter
    return inter / union if union > 0.0 else 0.0


def _center(b: List[float]) -> Tuple[float, float]:
    return ((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5)


def _save_anonymized_evidence(
    frame: Optional[np.ndarray],
    incident_id: str,
    camera_id: str,
    already_anonymized: bool = False,
) -> Tuple[Optional[str], str]:
    """
    Saves privacy-protected JPEG evidence ONLY.
    If Privacy Shield fails, refuses to store raw pixels and returns ('', 'BLOCKED_FAILSAFE').
    """
    if frame is None or getattr(frame, "size", 0) == 0:
        return None, "NONE"

    try:
        if already_anonymized:
            safe_frame = frame
        else:
            safe_frame, meta = privacy_shield.protect_frame(frame, camera_id=camera_id)
            if meta.get("failSafeTriggered"):
                # Do NOT persist raw or fail-safe identifiable pixels
                return None, "BLOCKED_FAILSAFE"

        out_path = EVIDENCE_DIR / f"{incident_id}.jpg"
        ok, buf = cv2.imencode(".jpg", safe_frame, [int(cv2.IMWRITE_JPEG_QUALITY), 78])
        if not ok:
            return None, "BLOCKED_FAILSAFE"
        out_path.write_bytes(buf.tobytes())
        return str(out_path.name), "ANONYMIZED"
    except Exception:
        return None, "BLOCKED_FAILSAFE"


@dataclass
class TrackMotionMemory:
    first_seen_ts: float
    last_seen_ts: float
    anchor_pos: Tuple[float, float]
    stationary_since: float
    speeds: Deque[float] = field(default_factory=lambda: deque(maxlen=12))
    positions: Deque[Tuple[float, float]] = field(default_factory=lambda: deque(maxlen=12))


class TrafficAnomalyEngine:
    """
    Transparent HEURISTIC / RULE-BASED Accident & Traffic Anomaly Detection Engine.
    - NOT a trained deep-learning collision model (explicitly labeled in every event!).
    - Reuses Phase 3 ByteTrack-Lite trajectories with ZERO duplicate camera opens.
    - Applies cooldown/debouncing per (camera_id, category, track_key) to suppress spam.
    - Stores ONLY Privacy Shield-anonymized evidence frames (blocked on failure!).
    """

    DETECTION_METHOD = "heuristic-trajectory-and-density"

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._motion: Dict[str, Dict[int, TrackMotionMemory]] = {}
        self._cooldowns: Dict[str, float] = {}

    def _cooldown_ok(self, key: str, cooldown_sec: float, now: float) -> bool:
        last = self._cooldowns.get(key, 0.0)
        if now - last < cooldown_sec:
            return False
        self._cooldowns[key] = now
        if len(self._cooldowns) > 4000:
            self._cooldowns.clear()
        return True

    def _emit_incident(
        self,
        camera_id: str,
        zone_id: Optional[str],
        location_label: str,
        category: str,
        severity: str,
        summary: str,
        recommended_action: str,
        track_ids: List[int],
        frame: Optional[np.ndarray],
        already_anonymized: bool,
        duration_sec: float = 0.0,
        method_override: Optional[str] = None,
    ) -> Dict[str, Any]:
        # First insert metadata row to reserve ID
        inc = db.insert_phase7_incident({
            "cameraId": camera_id,
            "zoneId": zone_id,
            "locationLabel": location_label,
            "category": category,
            "severity": severity,
            "detectionMethod": method_override or self.DETECTION_METHOD,
            "status": "PENDING_VERIFICATION",
            "trackIds": track_ids,
            "summary": summary,
            "recommendedAction": recommended_action,
            "evidencePath": None,
            "evidenceStatus": "NONE",
            "durationSec": round(duration_sec, 1),
        })
        ev_name, ev_status = _save_anonymized_evidence(
            frame, inc["id"], camera_id, already_anonymized=already_anonymized
        )
        if ev_name or ev_status != "NONE":
            inc = db.update_phase7_incident(
                inc["id"], {"evidencePath": ev_name, "evidenceStatus": ev_status}
            ) or inc

        db.insert_phase7_audit(
            inc["id"],
            "INCIDENT_DETECTED",
            "anomaly-engine",
            "system",
            f"[{category}] {summary} (evidence={ev_status}, method={inc['detectionMethod']}).",
        )
        return inc

    def analyze_tracks(
        self,
        camera_id: str,
        zone_id: Optional[str],
        location_label: str,
        tracks: List[Dict[str, Any]],
        frame: Optional[np.ndarray] = None,
        already_anonymized: bool = True,
        signal_is_red: bool = False,
        now_ts: Optional[float] = None,
    ) -> List[Dict[str, Any]]:
        """Evaluates real Phase 3 tracked vehicles against heuristic anomaly rules."""
        now = now_ts if now_ts is not None else time.time()
        cfg = db.get_phase7_config(camera_id)
        allowed_dir = cfg.get("allowedDirection")  # None = uncalibrated -> no wrong-way alerts!
        stat_sec = float(cfg.get("stationarySeconds", 12.0))
        block_sec = float(cfg.get("blockageSeconds", 25.0))
        cong_thresh = int(cfg.get("congestionThreshold", 10))
        cooldown = float(cfg.get("cooldownSeconds", 30.0))

        created: List[Dict[str, Any]] = []
        with self._lock:
            cam_mem = self._motion.setdefault(camera_id, {})
            live_ids = set()

            for t in tracks:
                tid = int(t["trackId"])
                live_ids.add(tid)
                cx, cy = _center(t["bbox"])
                mem = cam_mem.get(tid)
                if mem is None:
                    mem = TrackMotionMemory(
                        first_seen_ts=now,
                        last_seen_ts=now,
                        anchor_pos=(cx, cy),
                        stationary_since=now,
                    )
                    mem.positions.append((cx, cy))
                    cam_mem[tid] = mem
                    continue

                dt = max(0.05, now - mem.last_seen_ts)
                px, py = mem.positions[-1]
                dx, dy = cx - px, cy - py
                spd = math.hypot(dx, dy) / dt
                mem.last_seen_ts = now
                mem.positions.append((cx, cy))
                mem.speeds.append(spd)

                # Update stationary anchor
                if math.hypot(cx - mem.anchor_pos[0], cy - mem.anchor_pos[1]) > 8.0:
                    mem.anchor_pos = (cx, cy)
                    mem.stationary_since = now

                stat_dur = now - mem.stationary_since

                # Rule A: Wrong-Way Driving (ONLY when lane direction is explicitly configured!)
                if allowed_dir in ("down", "up", "left", "right") and len(mem.positions) >= 4:
                    ox, oy = mem.positions[0]
                    tdx, tdy = cx - ox, cy - oy
                    if math.hypot(tdx, tdy) >= 28.0:
                        wrong = (
                            (allowed_dir == "down" and tdy < -24.0)
                            or (allowed_dir == "up" and tdy > 24.0)
                            or (allowed_dir == "right" and tdx < -24.0)
                            or (allowed_dir == "left" and tdx > 24.0)
                        )
                        if wrong and self._cooldown_ok(f"{camera_id}:ww:{tid}", cooldown, now):
                            created.append(self._emit_incident(
                                camera_id, zone_id, location_label,
                                "wrong_way_driving", "HIGH",
                                f"Possible wrong-way movement detected for anonymous track #{tid} (expected {allowed_dir}).",
                                "Alert control room operator immediately and inspect anonymized feed.",
                                [tid], frame, already_anonymized,
                            ))

                # Rule B & D: Stationary Vehicle & Road Blockage (skips normal RED-signal waits!)
                if not signal_is_red and stat_dur >= block_sec:
                    if self._cooldown_ok(f"{camera_id}:blk:{tid}", cooldown, now):
                        created.append(self._emit_incident(
                            camera_id, zone_id, location_label,
                            "road_blockage", "HIGH",
                            f"Prolonged lane obstruction by track #{tid} (~{int(stat_dur)}s stationary).",
                            "Review anonymized feed; prepare traffic diversion recommendation in Phase 5.",
                            [tid], frame, already_anonymized, duration_sec=stat_dur,
                        ))
                elif not signal_is_red and stat_dur >= stat_sec:
                    if self._cooldown_ok(f"{camera_id}:st:{tid}", cooldown, now):
                        created.append(self._emit_incident(
                            camera_id, zone_id, location_label,
                            "stationary_vehicle", "MEDIUM",
                            f"Vehicle track #{tid} stationary outside red phase for ~{int(stat_dur)}s.",
                            "Verify whether vehicle is stalled, parked, or waiting in queue.",
                            [tid], frame, already_anonymized, duration_sec=stat_dur,
                        ))

                # Rule E: Unusual abrupt deceleration (>80% drop from moving speed outside red signal)
                if not signal_is_red and len(mem.speeds) >= 5:
                    prev_avg = sum(list(mem.speeds)[:-2]) / max(1, len(mem.speeds) - 2)
                    curr_spd = mem.speeds[-1]
                    if prev_avg >= 45.0 and curr_spd <= prev_avg * 0.18:
                        if self._cooldown_ok(f"{camera_id}:un:{tid}", cooldown, now):
                            created.append(self._emit_incident(
                                camera_id, zone_id, location_label,
                                "unusual_traffic_movement", "MEDIUM",
                                f"Abrupt deceleration on track #{tid} ({prev_avg:.0f} → {curr_spd:.0f} px/s). Not confirmed intent or collision.",
                                "Inspect anonymized frame for hazard or queue backup.",
                                [tid], frame, already_anonymized,
                            ))

            # Rule F: Possible Collision-like overlap + sudden simultaneous stop (heuristic!)
            if len(tracks) >= 2:
                for i in range(len(tracks)):
                    for j in range(i + 1, len(tracks)):
                        ta, tb = tracks[i], tracks[j]
                        if _iou(ta["bbox"], tb["bbox"]) >= 0.30:
                            ma = cam_mem.get(int(ta["trackId"]))
                            mb = cam_mem.get(int(tb["trackId"]))
                            if ma and mb and len(ma.speeds) >= 3 and len(mb.speeds) >= 3:
                                prev_a = max(list(ma.speeds)[:-1])
                                prev_b = max(list(mb.speeds)[:-1])
                                stopped_now = ma.speeds[-1] <= 12.0 and mb.speeds[-1] <= 12.0
                                if (prev_a >= 30.0 or prev_b >= 30.0) and stopped_now:
                                    pair_key = f"{camera_id}:acc:{min(ta['trackId'], tb['trackId'])}-{max(ta['trackId'], tb['trackId'])}"
                                    if self._cooldown_ok(pair_key, cooldown, now):
                                        created.append(self._emit_incident(
                                            camera_id, zone_id, location_label,
                                            "possible_accident", "CRITICAL",
                                            f"Heuristic collision-like overlap + sudden stop involving tracks #{ta['trackId']} & #{tb['trackId']}. Requires operator verification.",
                                            "Verify anonymized evidence immediately; if confirmed, escalate & consider Phase 6 emergency response.",
                                            [int(ta["trackId"]), int(tb["trackId"])], frame, already_anonymized,
                                        ))

            # Rule C: Abnormal Congestion
            if len(tracks) >= cong_thresh:
                if self._cooldown_ok(f"{camera_id}:cong", cooldown * 1.5, now):
                    created.append(self._emit_incident(
                        camera_id, zone_id, location_label,
                        "abnormal_congestion", "HIGH" if len(tracks) >= cong_thresh + 4 else "MEDIUM",
                        f"Active vehicle count ({len(tracks)}) exceeded configured threshold ({cong_thresh}).",
                        "Review Phase 5 adaptive timing recommendation & check for upstream incidents.",
                        [int(t["trackId"]) for t in tracks[:6]], frame, already_anonymized,
                    ))

            # Evict stale track motion memory (>20s unseen)
            stale = [k for k, v in cam_mem.items() if k not in live_ids and now - v.last_seen_ts > 20.0]
            for k in stale:
                del cam_mem[k]

        return created

    def get_evidence_bytes(self, incident: Dict[str, Any]) -> Tuple[Optional[bytes], str]:
        if incident.get("evidenceStatus") == "BLOCKED_FAILSAFE":
            img = make_failsafe_frame(reason="Evidence blocked by Privacy Shield fail-safe.")
            ok, buf = cv2.imencode(".jpg", img)
            return (buf.tobytes() if ok else None), "BLOCKED_FAILSAFE"
        name = incident.get("evidencePath")
        if not name:
            return None, "NONE"
        p = (EVIDENCE_DIR / Path(name).name).resolve()
        if not str(p).startswith(str(EVIDENCE_DIR.resolve())) or not p.exists():
            return None, "NONE"
        return p.read_bytes(), "ANONYMIZED"


anomaly_engine = TrafficAnomalyEngine()
