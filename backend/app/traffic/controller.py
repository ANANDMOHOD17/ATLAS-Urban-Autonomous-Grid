from __future__ import annotations

import atexit
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from ..ai.edge_pipeline import edge_pipeline
from ..db import database as db
from .optimizer import (
    DEFAULT_SIGNAL_CONFIG,
    DIRECTIONS,
    DIRECTION_LABELS,
    classify_direction_density,
    compute_adaptive_recommendations,
    detect_congestion_alerts,
    forecast_traffic_baseline,
    verify_conflict_free,
)

# Conflict-free state -> per-direction lamp colors
PHASE_LAMP_MAP: Dict[str, Dict[str, str]] = {
    "NS_GREEN": {"N": "GREEN", "S": "GREEN", "E": "RED", "W": "RED"},
    "NS_YELLOW": {"N": "YELLOW", "S": "YELLOW", "E": "RED", "W": "RED"},
    "ALL_RED_TO_EW": {"N": "RED", "S": "RED", "E": "RED", "W": "RED"},
    "EW_GREEN": {"N": "RED", "S": "RED", "E": "GREEN", "W": "GREEN"},
    "EW_YELLOW": {"N": "RED", "S": "RED", "E": "YELLOW", "W": "YELLOW"},
    "ALL_RED_TO_NS": {"N": "RED", "S": "RED", "E": "RED", "W": "RED"},
    "PEDESTRIAN_WALK": {"N": "RED", "S": "RED", "E": "RED", "W": "RED"},
    "ALL_RED_AFTER_PED": {"N": "RED", "S": "RED", "E": "RED", "W": "RED"},
    "SAFE_ALL_RED": {"N": "RED", "S": "RED", "E": "RED", "W": "RED"},
}


@dataclass
class IntersectionRuntime:
    intersection_id: str
    phase: str = "NS_GREEN"
    countdown_sec: int = 25
    active_green_ns: int = 25
    active_green_ew: int = 25
    pedestrian_requested: bool = False
    pedestrian_active: bool = False
    next_axis_after_clearance: Optional[str] = None  # 'NS' | 'EW' | 'PED'
    manual_override_active: bool = False
    emergency_pending: Optional[Dict[str, Any]] = None
    emergency_active: bool = False
    emergency_axis: Optional[str] = None
    wait_times_sec: Dict[str, float] = field(default_factory=lambda: {"N": 0.0, "S": 0.0, "E": 0.0, "W": 0.0})
    last_alert_ts: float = 0.0
    safety_violations_blocked: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def current_lamps(self) -> Dict[str, str]:
        lamps = dict(PHASE_LAMP_MAP.get(self.phase, PHASE_LAMP_MAP["SAFE_ALL_RED"]))
        if not verify_conflict_free(lamps):
            # Impossible under PHASE_LAMP_MAP, double-enforced as hard invariant
            self.safety_violations_blocked += 1
            return dict(PHASE_LAMP_MAP["SAFE_ALL_RED"])
        return lamps


class TrafficSignalManager:
    """
    Phase 5 Software-Simulated Adaptive Signal Controller Manager.
    - Controller Mode is STRICTLY 'SIMULATION_MODE' (hardwareConnected: False).
    - Reads real Phase 3 Edge AI counts & densities per direction (displays UNKNOWN when missing).
    - Enforces conflict-free transitions: NEVER skips YELLOW or ALL-RED clearance intervals!
    - Emergency priority requires explicit authorized operator/admin approval.
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._runtimes: Dict[str, IntersectionRuntime] = {}
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        atexit.register(self.stop)

    def start(self) -> None:
        self._sync_runtimes()
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._loop,
            name="atlas-phase5-signal-controller",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _sync_runtimes(self) -> None:
        rows = db.list_intersections()
        with self._lock:
            for r in rows:
                if r["id"] not in self._runtimes:
                    cfg = {**DEFAULT_SIGNAL_CONFIG, **r.get("config", {})}
                    init_g = max(int(cfg["minGreenSec"]), min(int(cfg["maxGreenSec"]), 25))
                    self._runtimes[r["id"]] = IntersectionRuntime(
                        intersection_id=r["id"],
                        phase="NS_GREEN",
                        countdown_sec=init_g,
                        active_green_ns=init_g,
                        active_green_ew=init_g,
                    )

    def _loop(self) -> None:
        while not self._stop_event.wait(1.0):
            try:
                self.tick_once()
            except Exception:
                pass

    def _gather_direction_data(self, row: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
        cfg = {**DEFAULT_SIGNAL_CONFIG, **row.get("config", {})}
        out: Dict[str, Dict[str, Any]] = {}
        dir_map = {d["direction"]: d for d in row.get("directions", [])}

        for d in DIRECTIONS:
            dcfg = dir_map.get(d, {"direction": d, "cameraId": None, "priorityWeight": 1.0, "lanes": 2})
            cam_id = dcfg.get("cameraId")
            worker = edge_pipeline.get_worker(cam_id) if cam_id else None
            snap = worker.snapshot() if (worker and worker.status == "RUNNING") else None

            if snap is not None:
                vc = int(snap["activeVehicles"])
                density = classify_direction_density(vc, cfg)
                out[d] = {
                    "direction": d,
                    "label": DIRECTION_LABELS[d],
                    "cameraId": cam_id,
                    "cameraConnected": True,
                    "priorityWeight": dcfg.get("priorityWeight", 1.0),
                    "lanes": dcfg.get("lanes", 2),
                    "dataAvailable": True,
                    "vehicleCount": vc,
                    "totalCounted": snap["total"],
                    "countsByClass": snap["countsByClass"],
                    "density": density,
                    "trend": snap["density"]["trend"],
                    "queueEstimate": vc,  # Transparent proxy: active tracked vehicles inside view
                    "avgSpeedKmh": None,  # Honest: camera is uncalibrated for physical speed!
                    "source": "SAMPLE_TEST_VIDEO" if snap["isSampleSource"] else "LIVE_EDGE_AI",
                }
            else:
                out[d] = {
                    "direction": d,
                    "label": DIRECTION_LABELS[d],
                    "cameraId": cam_id,
                    "cameraConnected": False,
                    "priorityWeight": dcfg.get("priorityWeight", 1.0),
                    "lanes": dcfg.get("lanes", 2),
                    "dataAvailable": False,
                    "vehicleCount": None,
                    "totalCounted": None,
                    "countsByClass": None,
                    "density": classify_direction_density(None, cfg),
                    "trend": "UNKNOWN",
                    "queueEstimate": None,
                    "avgSpeedKmh": None,
                    "source": "NO_LIVE_DATA",
                }
        return out

    def _safe_transition(self, rt: IntersectionRuntime, cfg: Dict[str, Any], directions_data: Dict[str, Dict[str, Any]]) -> None:
        yellow = max(3, int(cfg.get("yellowSec", 3)))
        all_red = max(2, int(cfg.get("allRedSec", 2)))
        ped_sec = max(6, int(cfg.get("pedestrianSec", 10)))

        rec = compute_adaptive_recommendations(directions_data, rt.wait_times_sec, cfg)
        rt.active_green_ns = rec["recommendedGreenNS"]
        rt.active_green_ew = rec["recommendedGreenEW"]

        if rt.phase == "NS_GREEN":
            rt.phase = "NS_YELLOW"
            rt.countdown_sec = yellow
            if rt.pedestrian_requested:
                rt.next_axis_after_clearance = "PED"
                rt.pedestrian_requested = False
            elif rt.next_axis_after_clearance not in ("NS", "EW"):
                rt.next_axis_after_clearance = "EW"
        elif rt.phase == "NS_YELLOW":
            rt.phase = "ALL_RED_TO_EW"
            rt.countdown_sec = all_red
        elif rt.phase == "ALL_RED_TO_EW":
            if rt.next_axis_after_clearance == "PED":
                rt.phase = "PEDESTRIAN_WALK"
                rt.pedestrian_active = True
                rt.countdown_sec = ped_sec
                rt.next_axis_after_clearance = "EW"
            elif rt.next_axis_after_clearance == "NS":
                rt.phase = "NS_GREEN"
                rt.countdown_sec = rt.active_green_ns
                rt.next_axis_after_clearance = None
            else:
                rt.phase = "EW_GREEN"
                rt.countdown_sec = rt.active_green_ew
                rt.next_axis_after_clearance = None
        elif rt.phase == "EW_GREEN":
            rt.phase = "EW_YELLOW"
            rt.countdown_sec = yellow
            if rt.pedestrian_requested:
                rt.next_axis_after_clearance = "PED"
                rt.pedestrian_requested = False
            elif rt.next_axis_after_clearance not in ("NS", "EW"):
                rt.next_axis_after_clearance = "NS"
        elif rt.phase == "EW_YELLOW":
            rt.phase = "ALL_RED_TO_NS"
            rt.countdown_sec = all_red
        elif rt.phase == "ALL_RED_TO_NS":
            if rt.next_axis_after_clearance == "PED":
                rt.phase = "PEDESTRIAN_WALK"
                rt.pedestrian_active = True
                rt.countdown_sec = ped_sec
                rt.next_axis_after_clearance = "NS"
            elif rt.next_axis_after_clearance == "EW":
                rt.phase = "EW_GREEN"
                rt.countdown_sec = rt.active_green_ew
                rt.next_axis_after_clearance = None
            else:
                rt.phase = "NS_GREEN"
                rt.countdown_sec = rt.active_green_ns
                rt.next_axis_after_clearance = None
        elif rt.phase == "PEDESTRIAN_WALK":
            rt.pedestrian_active = False
            rt.phase = "ALL_RED_AFTER_PED"
            rt.countdown_sec = all_red
        elif rt.phase == "ALL_RED_AFTER_PED":
            target = rt.next_axis_after_clearance or "NS"
            rt.next_axis_after_clearance = None
            if target == "EW":
                rt.phase = "EW_GREEN"
                rt.countdown_sec = rt.active_green_ew
            else:
                rt.phase = "NS_GREEN"
                rt.countdown_sec = rt.active_green_ns
        elif rt.phase == "SAFE_ALL_RED":
            # Stay safe until operator explicitly resumes or clears
            rt.countdown_sec = all_red
        else:
            rt.phase = "SAFE_ALL_RED"
            rt.countdown_sec = all_red

        # Verify conflict-free safety invariant after EVERY transition
        assert verify_conflict_free(rt.current_lamps()), "Conflict-free signal invariant violated!"

    def tick_once(self) -> None:
        self._sync_runtimes()
        rows = db.list_intersections()
        now = time.time()
        for r in rows:
            iid = r["id"]
            cfg = {**DEFAULT_SIGNAL_CONFIG, **r.get("config", {})}
            with self._lock:
                rt = self._runtimes[iid]
            dir_data = self._gather_direction_data(r)

            with rt._lock:
                # Update accumulated wait times (directions at RED accumulate wait!)
                lamps = rt.current_lamps()
                for d in DIRECTIONS:
                    if lamps[d] == "GREEN":
                        rt.wait_times_sec[d] = 0.0
                    else:
                        rt.wait_times_sec[d] += 1.0

                rt.countdown_sec -= 1
                if rt.countdown_sec <= 0:
                    prev_phase = rt.phase
                    self._safe_transition(rt, cfg, dir_data)
                    if rt.phase != prev_phase and rt.phase in ("NS_GREEN", "EW_GREEN", "PEDESTRIAN_WALK", "SAFE_ALL_RED"):
                        rt.manual_override_active = False
                        if rt.emergency_active and (
                            (rt.emergency_axis == "NS" and rt.phase == "EW_GREEN")
                            or (rt.emergency_axis == "EW" and rt.phase == "NS_GREEN")
                        ):
                            rt.emergency_active = False
                            rt.emergency_axis = None

                # Detect & persist congestion alerts (rate-limited every 20s per intersection)
                if now - rt.last_alert_ts >= 20.0:
                    alerts = detect_congestion_alerts(iid, dir_data, rt.wait_times_sec, cfg)
                    if alerts:
                        rt.last_alert_ts = now
                        for a in alerts:
                            db.insert_congestion_event(
                                a["intersectionId"], a["direction"], a["condition"], a["severity"], a["recommendedAction"]
                            )

    def request_axis_override(
        self,
        intersection_id: str,
        target_axis: str,
        actor: str,
        role: str,
        reason: str = "Manual operator override",
        is_emergency: bool = False,
    ) -> Dict[str, Any]:
        """
        Safely transitions to NS, EW, PED, or SAFE_ALL_RED.
        CRITICAL: NEVER skips YELLOW or ALL-RED clearance intervals!
        """
        self._sync_runtimes()
        iid = intersection_id.strip().upper()
        row = db.get_intersection(iid)
        if not row:
            raise KeyError(f"Intersection '{iid}' not found.")
        cfg = {**DEFAULT_SIGNAL_CONFIG, **row.get("config", {})}
        yellow = max(3, int(cfg.get("yellowSec", 3)))
        all_red = max(2, int(cfg.get("allRedSec", 2)))
        target = target_axis.strip().upper()
        if target not in ("NS", "EW", "PED", "ALL_RED"):
            raise ValueError("Target axis must be NS, EW, PED, or ALL_RED.")

        with self._lock:
            rt = self._runtimes[iid]
        with rt._lock:
            rt.manual_override_active = True
            if is_emergency and target in ("NS", "EW"):
                rt.emergency_active = True
                rt.emergency_axis = target
                rt.emergency_pending = None

            if target == "ALL_RED":
                # If currently green, transition via yellow first!
                if rt.phase == "NS_GREEN":
                    rt.phase = "NS_YELLOW"
                    rt.countdown_sec = yellow
                    rt.next_axis_after_clearance = None
                    # Mark emergency/safe clear after yellow via SAFE_ALL_RED next
                elif rt.phase == "EW_GREEN":
                    rt.phase = "EW_YELLOW"
                    rt.countdown_sec = yellow
                    rt.next_axis_after_clearance = None
                else:
                    rt.phase = "SAFE_ALL_RED"
                    rt.countdown_sec = all_red
            elif target == "PED":
                if rt.phase in ("NS_GREEN", "EW_GREEN"):
                    rt.pedestrian_requested = True
                    rt.countdown_sec = min(rt.countdown_sec, 1)  # Trigger safe YELLOW -> ALL-RED -> PED next tick!
                elif rt.phase in ("ALL_RED_TO_EW", "ALL_RED_TO_NS", "SAFE_ALL_RED"):
                    rt.phase = "PEDESTRIAN_WALK"
                    rt.pedestrian_active = True
                    rt.countdown_sec = max(6, int(cfg.get("pedestrianSec", 10)))
                    rt.next_axis_after_clearance = "NS"
            elif target == "NS":
                if rt.phase == "EW_GREEN":
                    rt.phase = "EW_YELLOW"
                    rt.countdown_sec = yellow
                    rt.next_axis_after_clearance = "NS"
                elif rt.phase == "SAFE_ALL_RED":
                    rt.phase = "ALL_RED_TO_NS"
                    rt.countdown_sec = all_red
                    rt.next_axis_after_clearance = "NS"
                elif rt.phase != "NS_GREEN":
                    rt.next_axis_after_clearance = "NS"
            elif target == "EW":
                if rt.phase == "NS_GREEN":
                    rt.phase = "NS_YELLOW"
                    rt.countdown_sec = yellow
                    rt.next_axis_after_clearance = "EW"
                elif rt.phase == "SAFE_ALL_RED":
                    rt.phase = "ALL_RED_TO_EW"
                    rt.countdown_sec = all_red
                    rt.next_axis_after_clearance = "EW"
                elif rt.phase != "EW_GREEN":
                    rt.next_axis_after_clearance = "EW"

            phase_now = rt.phase

        db.insert_signal_event(
            iid,
            "EMERGENCY_APPROVED" if is_emergency else "MANUAL_OVERRIDE",
            phase_now,
            actor,
            role,
            f"{reason} (target={target}; safe clearance enforced).",
        )
        return self.get_intersection_state(iid)

    def submit_emergency_request(
        self,
        intersection_id: str,
        target_axis: str,
        vehicle_ref: str,
        actor: str,
        role: str,
    ) -> Dict[str, Any]:
        """Creates a pending emergency priority recommendation requiring authorized operator approval."""
        self._sync_runtimes()
        iid = intersection_id.strip().upper()
        with self._lock:
            rt = self._runtimes.get(iid)
        if not rt:
            raise KeyError(f"Intersection '{iid}' not found.")
        axis = target_axis.strip().upper()
        if axis not in ("NS", "EW"):
            raise ValueError("Emergency priority axis must be NS or EW.")
        req_obj = {
            "intersectionId": iid,
            "targetAxis": axis,
            "vehicleRef": vehicle_ref.strip()[:48],
            "requestedBy": actor,
            "requestedAt": db.utc_now_iso(),
            "status": "PENDING_APPROVAL",
            "safetyNote": "Cross-traffic clears safely via YELLOW -> ALL-RED before granting emergency green.",
        }
        with rt._lock:
            rt.emergency_pending = req_obj
        db.insert_signal_event(
            iid,
            "EMERGENCY_REQUESTED",
            rt.phase,
            actor,
            role,
            f"Emergency priority requested for {axis} ({req_obj['vehicleRef']}). Awaiting operator approval.",
        )
        return req_obj

    def approve_emergency(self, intersection_id: str, actor: str, role: str) -> Dict[str, Any]:
        self._sync_runtimes()
        iid = intersection_id.strip().upper()
        with self._lock:
            rt = self._runtimes.get(iid)
        if not rt or not rt.emergency_pending:
            raise ValueError("No pending emergency priority request for this intersection.")
        axis = rt.emergency_pending["targetAxis"]
        vref = rt.emergency_pending["vehicleRef"]
        return self.request_axis_override(
            iid,
            axis,
            actor,
            role,
            reason=f"Authorized emergency priority approved for {vref}",
            is_emergency=True,
        )

    def get_intersection_state(self, intersection_id: str) -> Dict[str, Any]:
        self._sync_runtimes()
        iid = intersection_id.strip().upper()
        row = db.get_intersection(iid)
        if not row:
            raise KeyError(f"Intersection '{iid}' not found.")
        cfg = {**DEFAULT_SIGNAL_CONFIG, **row.get("config", {})}
        with self._lock:
            rt = self._runtimes[iid]
        dir_data = self._gather_direction_data(row)

        with rt._lock:
            lamps = rt.current_lamps()
            recs = compute_adaptive_recommendations(dir_data, rt.wait_times_sec, cfg)
            alerts = detect_congestion_alerts(iid, dir_data, rt.wait_times_sec, cfg)
            waits = {d: round(rt.wait_times_sec[d], 1) for d in DIRECTIONS}
            phase = rt.phase
            countdown = max(0, rt.countdown_sec)
            g_ns = rt.active_green_ns
            g_ew = rt.active_green_ew
            manual = rt.manual_override_active
            ped_active = rt.pedestrian_active
            ped_req = rt.pedestrian_requested
            em_pending = rt.emergency_pending
            em_active = rt.emergency_active
            blocked = rt.safety_violations_blocked

        # Attach live lamp & wait time directly into each direction
        for d in DIRECTIONS:
            dir_data[d]["signalState"] = lamps[d]
            dir_data[d]["waitingSeconds"] = waits[d]
            dir_data[d]["recommendedGreenSec"] = recs["directions"][d]["recommendedGreenSec"]

        return {
            "id": row["id"],
            "name": row["name"],
            "zoneId": row["zoneId"],
            "location": row["location"],
            "latitude": row["latitude"],
            "longitude": row["longitude"],
            "controllerMode": "SIMULATION_MODE",
            "hardwareConnected": False,
            "controllerStatusLabel": "SIMULATION MODE (NO PHYSICAL HARDWARE CONNECTED)",
            "phase": phase,
            "countdownSec": countdown,
            "activeGreenNS": g_ns,
            "activeGreenEW": g_ew,
            "lamps": lamps,
            "conflictFreeVerified": verify_conflict_free(lamps),
            "safetyViolationsBlocked": blocked,
            "pedestrianActive": ped_active,
            "pedestrianRequested": ped_req,
            "manualOverrideActive": manual,
            "emergencyActive": em_active,
            "emergencyPending": em_pending,
            "config": cfg,
            "directions": dir_data,
            "recommendation": recs,
            "activeAlerts": alerts,
            "timestamp": db.utc_now_iso(),
        }

    def get_overview(self) -> Dict[str, Any]:
        self._sync_runtimes()
        rows = db.list_intersections()
        items = [self.get_intersection_state(r["id"]) for r in rows]
        history = db.list_density_history(limit=60)
        forecast = forecast_traffic_baseline(history)
        return {
            "mode": "SIMULATION_MODE",
            "hardwareConnected": False,
            "intersections": items,
            "recentSignalEvents": db.list_signal_events(limit=25),
            "congestionEvents": db.list_congestion_events(limit=25),
            "forecast": forecast,
            "history": history,
            "safety": {
                "conflictFreeEnforced": True,
                "yellowAllRedSkipBlocked": True,
                "emergencyApprovalRequired": True,
                "hardwareControlEnabled": False,
            },
            "timestamp": db.utc_now_iso(),
        }


signal_manager = TrafficSignalManager()
