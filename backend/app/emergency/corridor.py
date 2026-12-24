from __future__ import annotations

import atexit
import threading
from typing import Any, Dict, List, Optional

from ..db import database as db
from ..traffic.controller import signal_manager
from .detector import emergency_detector
from .router import ROAD_NODES, plan_emergency_route


class GreenCorridorManager:
    """
    Phase 6 Emergency Verification & Intelligent Green Corridor Engine.
    - STRICTLY SIMULATION MODE (hardwareConnected: False).
    - Visual detections ALWAYS require explicit operator verification before corridor activation.
    - Coordinates directly with Phase 5 TrafficSignalManager so YELLOW & ALL-RED clearance
      and conflict-free invariants are NEVER bypassed!
    """

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._lock = threading.RLock()
        atexit.register(self.stop)

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._loop,
            name="atlas-phase6-corridor-sim",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop_event.wait(1.5):
            try:
                self.tick_simulation()
            except Exception:
                pass

    def tick_simulation(self) -> None:
        """Advances active simulated green corridors safely through planned intersections."""
        corridors = [c for c in db.list_green_corridors() if c["status"] == "ACTIVE"]
        for cor in corridors:
            cid = cor["id"]
            eid = cor["emergencyId"]
            ints = cor["intersections"]
            progress = min(100.0, float(cor["progressPct"]) + 10.0)
            total_i = max(1, len(ints))

            curr_idx = min(total_i - 1, int((progress / 100.0) * total_i))
            next_idx = curr_idx + 1 if curr_idx + 1 < total_i else None

            changed = False
            for idx, item in enumerate(ints):
                if idx < curr_idx and item["status"] != "CLEARED":
                    item["status"] = "CLEARED"
                    changed = True
                elif idx == curr_idx and item["status"] not in ("PRIORITY_ACTIVE", "CLEARED"):
                    item["status"] = "PRIORITY_ACTIVE"
                    changed = True
                    # Request safe Phase 5 priority transition (NEVER skips YELLOW/ALL-RED!)
                    try:
                        signal_manager.request_axis_override(
                            item["intersectionId"],
                            item["approachAxis"],
                            actor="corridor-engine",
                            role="system",
                            reason=f"Simulated Green Corridor {cid} ({eid}) approaching {item['intersectionId']}",
                            is_emergency=True,
                        )
                    except Exception:
                        pass

                # Refresh live simulated Phase 5 phase readout
                try:
                    item["currentPhase"] = signal_manager.get_intersection_state(item["intersectionId"])["phase"]
                except Exception:
                    pass

            curr_node = ints[curr_idx]["intersectionId"] if ints else cor["currentIntersection"]
            next_node = ints[next_idx]["intersectionId"] if next_idx is not None else None

            if progress >= 100.0:
                for item in ints:
                    item["status"] = "CLEARED"
                db.update_green_corridor(
                    cid,
                    {
                        "intersections": ints,
                        "progressPct": 100.0,
                        "currentIntersection": cor["route"]["destinationNode"],
                        "nextIntersection": None,
                        "status": "COMPLETED",
                        "completedAt": db.utc_now_iso(),
                    },
                )
                db.update_emergency_request(
                    eid,
                    {
                        "status": "COMPLETED",
                        "currentNode": cor["route"]["destinationNode"],
                        "completedAt": db.utc_now_iso(),
                    },
                )
                db.insert_emergency_event("CORRIDOR_COMPLETED", "corridor-engine", "system", f"Simulated corridor {cid} completed at {cor['route']['destinationNode']}.", eid, cid)
                db.insert_emergency_notification("EMERGENCY_COMPLETED", "INFO", f"Emergency {eid} arrived at destination (SIMULATED).", eid, cid, dedup_key=f"done:{cid}")
            elif changed or abs(progress - float(cor["progressPct"])) > 0.1:
                db.update_green_corridor(
                    cid,
                    {
                        "intersections": ints,
                        "progressPct": progress,
                        "currentIntersection": curr_node,
                        "nextIntersection": next_node,
                    },
                )
                db.update_emergency_request(eid, {"currentNode": curr_node})

    def create_request(self, payload: Dict[str, Any], user: Dict[str, Any]) -> Dict[str, Any]:
        start_node = payload["startNode"].strip().upper()
        if start_node not in ROAD_NODES:
            raise ValueError(f"Unknown start location '{start_node}'.")
        dest_node = payload.get("destinationNode")
        if dest_node:
            dest_node = dest_node.strip().upper()
            if dest_node not in ROAD_NODES:
                raise ValueError(f"Unknown destination '{dest_node}'.")
            if dest_node == start_node:
                raise ValueError("Destination must differ from starting location.")

        # Deduplicate AI CCTV detections for same anonymous tracked vehicle
        if payload.get("source") == "ai_cctv" and payload.get("sourceCameraId"):
            if not emergency_detector.should_emit_alert(
                payload["sourceCameraId"], payload.get("trackId"), payload["vehicleCategory"]
            ):
                raise ValueError("Duplicate alert suppressed for this tracked vehicle.")

        status_init = "PENDING_VERIFICATION"
        em = db.create_emergency_request({
            **payload,
            "startNode": start_node,
            "destinationNode": dest_node,
            "status": status_init,
            "assignedOperator": user["sub"],
        })
        db.insert_emergency_event(
            "EMERGENCY_CREATED",
            user["sub"],
            user["role"],
            f"{em['vehicleCategory']} ({em['vehicleLabel']}) logged via {em['source']} at {em['startNode']} [{em['locationMode']}].",
            em["id"],
        )
        db.insert_emergency_notification(
            "EMERGENCY_VERIFICATION_REQUEST",
            "HIGH",
            f"Verification required: {em['vehicleCategory']} {em['vehicleLabel']} at {em['startNode']} ({em['source']}).",
            em["id"],
            dedup_key=f"verify:{em['id']}",
        )
        return em

    def verify_emergency(self, emergency_id: str, note: str, user: Dict[str, Any]) -> Dict[str, Any]:
        em = db.get_emergency_request(emergency_id)
        if not em:
            raise KeyError(f"Emergency '{emergency_id}' not found.")
        if em["status"] not in ("DETECTED", "PENDING_VERIFICATION"):
            raise ValueError(f"Cannot verify emergency in status '{em['status']}'.")
        upd = db.update_emergency_request(
            emergency_id,
            {
                "status": "VERIFIED",
                "assignedOperator": user["sub"],
                "verificationNote": note.strip() or "Verified by authorized operator.",
                "verifiedAt": db.utc_now_iso(),
            },
        )
        db.insert_emergency_event("EMERGENCY_VERIFIED", user["sub"], user["role"], upd["verificationNote"], emergency_id)
        db.insert_emergency_notification("EMERGENCY_VERIFIED", "MEDIUM", f"Emergency {emergency_id} verified by {user['sub']}.", emergency_id, dedup_key=f"verified:{emergency_id}")
        return upd  # type: ignore[return-value]

    def reject_emergency(self, emergency_id: str, note: str, user: Dict[str, Any]) -> Dict[str, Any]:
        em = db.get_emergency_request(emergency_id)
        if not em:
            raise KeyError(f"Emergency '{emergency_id}' not found.")
        if em["status"] in ("COMPLETED", "CANCELLED"):
            raise ValueError(f"Cannot reject emergency in status '{em['status']}'.")
        upd = db.update_emergency_request(
            emergency_id,
            {"status": "REJECTED", "verificationNote": note.strip() or "Rejected as false detection / non-emergency."},
        )
        db.insert_emergency_event("EMERGENCY_REJECTED", user["sub"], user["role"], upd["verificationNote"], emergency_id)
        db.insert_emergency_notification("EMERGENCY_REJECTED", "LOW", f"Emergency {emergency_id} rejected by {user['sub']}.", emergency_id, dedup_key=f"rejected:{emergency_id}")
        return upd  # type: ignore[return-value]

    def propose_corridor(
        self,
        emergency_id: str,
        destination_node: Optional[str],
        closed_roads: Optional[List[str]],
        user: Dict[str, Any],
    ) -> Dict[str, Any]:
        em = db.get_emergency_request(emergency_id)
        if not em:
            raise KeyError(f"Emergency '{emergency_id}' not found.")
        if em["status"] not in ("VERIFIED", "ACTIVE"):
            raise ValueError("Emergency must be VERIFIED by an operator before proposing a Green Corridor.")

        dest = (destination_node or em.get("destinationNode") or "HOSP").strip().upper()
        if dest != em.get("destinationNode"):
            db.update_emergency_request(emergency_id, {"destinationNode": dest})

        ints_map = {i["id"]: i for i in signal_manager.get_overview()["intersections"]}
        route = plan_emergency_route(em["startNode"], dest, ints_map, closed_roads=closed_roads)
        cor = db.create_green_corridor(emergency_id, route)
        db.insert_emergency_event(
            "CORRIDOR_PROPOSED",
            user["sub"],
            user["role"],
            f"Proposed corridor {cor['id']}: {' -> '.join(route['nodes'])} ({route['distanceM']}m, ETA ~{route['etaSec']}s).",
            emergency_id,
            cor["id"],
        )
        db.insert_emergency_notification(
            "CORRIDOR_PROPOSED",
            "HIGH",
            f"Green Corridor {cor['id']} awaiting approval for {emergency_id} ({' → '.join(route['nodes'])}).",
            emergency_id,
            cor["id"],
            dedup_key=f"prop:{cor['id']}",
        )
        return cor

    def approve_and_activate_corridor(self, corridor_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
        cor = db.get_green_corridor(corridor_id)
        if not cor:
            raise KeyError(f"Corridor '{corridor_id}' not found.")
        if cor["status"] != "PROPOSED":
            raise ValueError(f"Corridor '{corridor_id}' cannot be approved in status '{cor['status']}'.")
        now = db.utc_now_iso()
        upd = db.update_green_corridor(
            corridor_id,
            {
                "approvalStatus": "APPROVED",
                "approvedBy": user["sub"],
                "status": "ACTIVE",
                "activatedAt": now,
            },
        )
        db.update_emergency_request(cor["emergencyId"], {"status": "ACTIVE", "activatedAt": now})
        db.insert_emergency_event(
            "CORRIDOR_ACTIVATED",
            user["sub"],
            user["role"],
            f"Approved & activated SIMULATED Green Corridor {corridor_id}. Safe signal clearance enforced.",
            cor["emergencyId"],
            corridor_id,
        )
        db.insert_emergency_notification(
            "CORRIDOR_ACTIVATED",
            "HIGH",
            f"SIMULATED Green Corridor {corridor_id} ACTIVATED for {cor['emergencyId']}.",
            cor["emergencyId"],
            corridor_id,
            dedup_key=f"act:{corridor_id}",
        )
        # Immediately prime first intersection safely
        if upd and upd["intersections"]:
            first = upd["intersections"][0]
            try:
                signal_manager.request_axis_override(
                    first["intersectionId"],
                    first["approachAxis"],
                    actor=user["sub"],
                    role=user["role"],
                    reason=f"Green Corridor {corridor_id} activated",
                    is_emergency=True,
                )
            except Exception:
                pass
        return upd  # type: ignore[return-value]

    def cancel_corridor(self, corridor_id: str, reason: str, user: Dict[str, Any]) -> Dict[str, Any]:
        cor = db.get_green_corridor(corridor_id)
        if not cor:
            raise KeyError(f"Corridor '{corridor_id}' not found.")
        if cor["status"] in ("COMPLETED", "CANCELLED"):
            raise ValueError(f"Corridor '{corridor_id}' is already {cor['status']}.")
        upd = db.update_green_corridor(corridor_id, {"status": "CANCELLED", "completedAt": db.utc_now_iso()})
        db.update_emergency_request(cor["emergencyId"], {"status": "CANCELLED", "completedAt": db.utc_now_iso()})
        db.insert_emergency_event("CORRIDOR_CANCELLED", user["sub"], user["role"], reason or "Cancelled by operator.", cor["emergencyId"], corridor_id)
        db.insert_emergency_notification("CORRIDOR_CANCELLED", "MEDIUM", f"Green Corridor {corridor_id} cancelled.", cor["emergencyId"], corridor_id, dedup_key=f"cancel:{corridor_id}")
        return upd  # type: ignore[return-value]

    def complete_emergency(self, emergency_id: str, user: Dict[str, Any]) -> Dict[str, Any]:
        em = db.get_emergency_request(emergency_id)
        if not em:
            raise KeyError(f"Emergency '{emergency_id}' not found.")
        now = db.utc_now_iso()
        upd = db.update_emergency_request(emergency_id, {"status": "COMPLETED", "completedAt": now})
        for cor in db.list_green_corridors():
            if cor["emergencyId"] == emergency_id and cor["status"] in ("PROPOSED", "ACTIVE"):
                db.update_green_corridor(cor["id"], {"status": "COMPLETED", "progressPct": 100.0, "completedAt": now})
        db.insert_emergency_event("EMERGENCY_COMPLETED", user["sub"], user["role"], "Marked completed by authorized operator.", emergency_id)
        return upd  # type: ignore[return-value]

    def get_overview(self) -> Dict[str, Any]:
        ems = db.list_emergency_requests()
        cors = db.list_green_corridors()
        return {
            "simulationMode": True,
            "hardwareConnected": False,
            "gpsConnected": False,
            "summary": {
                "totalRequests": len(ems),
                "pendingVerification": sum(1 for e in ems if e["status"] in ("DETECTED", "PENDING_VERIFICATION")),
                "verified": sum(1 for e in ems if e["status"] == "VERIFIED"),
                "active": sum(1 for e in ems if e["status"] == "ACTIVE"),
                "completed": sum(1 for e in ems if e["status"] == "COMPLETED"),
                "activeCorridors": sum(1 for c in cors if c["status"] == "ACTIVE"),
            },
            "requests": ems,
            "corridors": cors,
            "notifications": db.list_emergency_notifications(limit=40),
            "events": db.list_emergency_events(limit=60),
            "nodes": list(ROAD_NODES.values()),
            "detector": emergency_detector.get_status(),
            "timestamp": db.utc_now_iso(),
        }


corridor_manager = GreenCorridorManager()
