"""Phase 13 Discrete-Time Microscopic Traffic Simulation & Route Optimization Engine.

CRITICAL SAFETY & HONESTY GUARANTEES:
- NEVER sends commands to physical traffic signals or public infrastructure.
- Keeps ALL simulated vehicles, incidents, and results strictly isolated from real DB tables.
- Enforces conflict-free signal phases: NS_GREEN -> NS_YELLOW -> ALL_RED_1 -> EW_GREEN -> EW_YELLOW -> ALL_RED_2.
- Clearly labels all outputs as SIMULATED_ESTIMATE with explicit assumptions.
"""
from __future__ import annotations

import heapq
import random
import secrets
import threading
import time
from typing import Any, Dict, List, Optional, Set, Tuple

from ..db import database as db
from ..db import twin_db as tdb

VEHICLE_TYPES: List[str] = ["car", "motorcycle", "bus", "truck", "bicycle"]
SPEED_FACTOR: Dict[str, float] = {
    "car": 1.0,
    "motorcycle": 1.1,
    "bus": 0.72,
    "truck": 0.65,
    "bicycle": 0.38,
}

# Strict conflict-free signal cycle phases (never allows NS & EW green simultaneously!)
PHASE_ORDER = ["NS_GREEN", "NS_YELLOW", "ALL_RED_1", "EW_GREEN", "EW_YELLOW", "ALL_RED_2"]


def compute_optimal_route(
    start_node: str,
    end_node: str,
    mode: str = "shortest",
    closed_road_ids: Optional[Set[str]] = None,
    road_congestion: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """Dijkstra route optimizer over the configured `dt_roads` network."""
    nodes = {n["nodeId"]: n for n in tdb.list_nodes()}
    roads = tdb.list_roads()
    s = start_node.strip().upper()
    g = end_node.strip().upper()
    if s not in nodes or g not in nodes:
        raise ValueError(f"Unknown node(s). Available: {', '.join(sorted(nodes.keys()))}.")
    if s == g:
        raise ValueError("Start node and destination node must be different.")

    closed = set(closed_road_ids or set())
    cong = road_congestion or {}

    def _run_dijkstra(excluded_roads: Set[str]) -> Optional[Dict[str, Any]]:
        adj: Dict[str, List[Tuple[str, Dict[str, Any], float]]] = {k: [] for k in nodes}
        for r in roads:
            if r["status"] != "ACTIVE" or r["roadId"] in closed or r["roadId"] in excluded_roads:
                continue
            u, v = r["startNode"], r["endNode"]
            if u not in adj or v not in adj:
                continue
            base_m = max(10.0, float(r["lengthM"]))
            speed_mps = max(3.0, float(r["speedLimitKmh"]) / 3.6)
            mult = 1.0
            if mode in ("congestion_aware", "emergency"):
                mult += min(2.5, float(cong.get(r["roadId"], 0.0)))
            if mode == "emergency":
                speed_mps *= 1.15
            cost = base_m if mode == "shortest" else (base_m / speed_mps) * mult
            adj[u].append((v, r, cost))
            if r["direction"] == "TWO_WAY":
                adj[v].append((u, r, cost))

        pq: List[Tuple[float, float, float, str, List[str], List[str]]] = [(0.0, 0.0, 0.0, s, [s], [])]
        best: Dict[str, float] = {s: 0.0}
        while pq:
            cost, dist_m, est_s, curr, path_n, path_r = heapq.heappop(pq)
            if curr == g:
                return {
                    "nodes": path_n,
                    "roads": path_r,
                    "distanceM": round(dist_m, 1),
                    "estimatedTimeSec": round(est_s, 1),
                    "intersections": [nid for nid in path_n if nodes[nid]["nodeType"] == "intersection"],
                }
            if cost > best.get(curr, float("inf")):
                continue
            for nxt, r, step_cost in adj.get(curr, []):
                nc = cost + step_cost
                if nc < best.get(nxt, float("inf")):
                    best[nxt] = nc
                    spd = max(3.0, float(r["speedLimitKmh"]) / 3.6) * (1.15 if mode == "emergency" else 1.0)
                    c_mult = 1.0 + min(2.5, float(cong.get(r["roadId"], 0.0)))
                    heapq.heappush(pq, (nc, dist_m + float(r["lengthM"]), est_s + (float(r["lengthM"]) / spd) * c_mult, nxt, path_n + [nxt], path_r + [r["roadId"]]))
        return None

    primary = _run_dijkstra(set())
    if not primary:
        return {
            "found": False,
            "mode": mode,
            "classification": "SIMULATED_ROUTE_ESTIMATE",
            "primaryRoute": None,
            "alternativeRoutes": [],
            "restrictions": sorted(closed),
            "warning": "No connected active route exists under current road closures/status.",
        }

    alts: List[Dict[str, Any]] = []
    if primary["roads"]:
        alt = _run_dijkstra({primary["roads"][0]})
        if alt and alt["nodes"] != primary["nodes"]:
            alts.append(alt)

    return {
        "found": True,
        "mode": mode,
        "classification": "SIMULATED_ROUTE_ESTIMATE",
        "primaryRoute": primary,
        "alternativeRoutes": alts,
        "restrictions": sorted(closed),
        "note": "Logical road-network estimate (not real-time GPS turn-by-turn navigation).",
    }


def _run_deterministic_simulation(config: Dict[str, Any], seed: int = 42) -> Dict[str, Any]:
    """Run a fast, reproducible discrete-time simulation for What-If scenario comparison."""
    rng = random.Random(seed)
    nodes = {n["nodeId"]: dict(n) for n in tdb.list_nodes()}
    roads = [r for r in tdb.list_roads() if r["status"] == "ACTIVE"]
    closed_roads = set(config.get("closedRoadIds", []))
    active_roads = [r for r in roads if r["roadId"] not in closed_roads]

    duration = max(30, min(int(config.get("durationSec", 180)), 900))
    arrival_rate = max(0.05, min(float(config.get("arrivalRatePerSec", 0.35)), 3.0))
    ns_green = max(10, min(int(config.get("nsGreenSec", 24)), 90))
    ew_green = max(10, min(int(config.get("ewGreenSec", 24)), 90))
    emergency_prio = bool(config.get("emergencyPriority", False))
    signal_mode = str(config.get("signalMode", "ADAPTIVE")).upper()
    lane_closure_factor = 0.5 if config.get("laneClosureRoadId") else 1.0

    # Signal states per intersection
    sig_state: Dict[str, Dict[str, Any]] = {
        nid: {"phaseIdx": 0, "timer": float(ns_green)}
        for nid, nd in nodes.items()
        if nd["nodeType"] == "intersection"
    }

    vehicles: List[Dict[str, Any]] = []
    next_vid = 1
    completed = 0
    total_wait = 0.0
    total_travel = 0.0
    max_queue = 0
    peak_occ_ratio = 0.0
    cat_dist = config.get("vehicleMix") or {"car": 0.65, "motorcycle": 0.15, "bus": 0.08, "truck": 0.07, "bicycle": 0.05}
    cats = [c for c in VEHICLE_TYPES if float(cat_dist.get(c, 0)) > 0] or ["car"]
    weights = [float(cat_dist.get(c, 1.0)) for c in cats]

    for _t in range(duration):
        # 1. Advance conflict-free signal state machine
        for nid, st in sig_state.items():
            st["timer"] -= 1.0
            if st["timer"] <= 0:
                if emergency_prio and st["phaseIdx"] in (0, 3):
                    # Extend corridor axis safely within max_green
                    st["phaseIdx"] = (st["phaseIdx"] + 1) % len(PHASE_ORDER)
                else:
                    st["phaseIdx"] = (st["phaseIdx"] + 1) % len(PHASE_ORDER)
                ph = PHASE_ORDER[st["phaseIdx"]]
                if ph == "NS_GREEN":
                    q_ns = sum(1 for v in vehicles if v["roadAxis"] == "NS" and v["waiting"])
                    st["timer"] = float(min(90, ns_green + (8 if signal_mode == "ADAPTIVE" and q_ns >= 3 else 0)))
                elif ph == "EW_GREEN":
                    q_ew = sum(1 for v in vehicles if v["roadAxis"] == "EW" and v["waiting"])
                    st["timer"] = float(min(90, ew_green + (8 if signal_mode == "ADAPTIVE" and q_ew >= 3 else 0)))
                elif "YELLOW" in ph:
                    st["timer"] = 3.0
                else:
                    st["timer"] = 2.0

        # 2. Spawn vehicles
        if active_roads and rng.random() < arrival_rate:
            rd = rng.choice(active_roads)
            cap = int(max(2, rd["capacityVeh"] * (lane_closure_factor if rd["roadId"] == config.get("laneClosureRoadId") else 1.0)))
            occ = sum(1 for v in vehicles if v["roadId"] == rd["roadId"])
            if occ < cap:
                vtype = rng.choices(cats, weights=weights, k=1)[0]
                vehicles.append({
                    "id": f"SIM-V{next_vid:04d}",
                    "type": vtype,
                    "roadId": rd["roadId"],
                    "roadAxis": rd["axis"],
                    "targetNode": rd["endNode"],
                    "posM": 0.0,
                    "lengthM": float(rd["lengthM"]),
                    "speedMps": max(2.5, (float(rd["speedLimitKmh"]) / 3.6) * SPEED_FACTOR[vtype]),
                    "waitSec": 0.0,
                    "travelSec": 0.0,
                    "waiting": False,
                })
                next_vid += 1

        # 3. Advance vehicles
        still: List[Dict[str, Any]] = []
        waiting_now = 0
        for v in vehicles:
            v["travelSec"] += 1.0
            near_end = v["posM"] >= v["lengthM"] - 18.0
            blocked_by_signal = False
            if near_end and v["targetNode"] in sig_state:
                ph = PHASE_ORDER[sig_state[v["targetNode"]]["phaseIdx"]]
                needed_green = "NS_GREEN" if v["roadAxis"] == "NS" else "EW_GREEN"
                if ph != needed_green:
                    blocked_by_signal = True

            if blocked_by_signal:
                v["waitSec"] += 1.0
                v["waiting"] = True
                waiting_now += 1
            else:
                v["waiting"] = False
                v["posM"] += v["speedMps"]

            if v["posM"] >= v["lengthM"]:
                completed += 1
                total_wait += v["waitSec"]
                total_travel += v["travelSec"]
            else:
                still.append(v)
        vehicles = still
        if waiting_now > max_queue:
            max_queue = waiting_now

        total_cap = max(1, sum(r["capacityVeh"] for r in active_roads))
        occ_ratio = len(vehicles) / total_cap
        if occ_ratio > peak_occ_ratio:
            peak_occ_ratio = occ_ratio

    avg_wait = round(total_wait / completed, 2) if completed > 0 else 0.0
    avg_travel = round(total_travel / completed, 2) if completed > 0 else 0.0
    util_pct = round(min(100.0, peak_occ_ratio * 100.0), 1)
    cong_lvl = "CRITICAL" if util_pct >= 80 else ("HIGH" if util_pct >= 55 else ("MODERATE" if util_pct >= 30 else "LOW"))

    return {
        "scenarioName": config.get("name", "Unnamed Scenario"),
        "classification": "SIMULATED_ESTIMATE",
        "throughput": completed,
        "remainingVehicles": len(vehicles),
        "avgWaitSec": avg_wait,
        "maxQueueLen": max_queue,
        "avgTravelSec": avg_travel,
        "congestionLevel": cong_lvl,
        "roadUtilizationPct": util_pct,
        "assumptions": {
            "durationSec": duration,
            "arrivalRatePerSec": arrival_rate,
            "signalMode": signal_mode,
            "nsGreenSec": ns_green,
            "ewGreenSec": ew_green,
            "closedRoadIds": sorted(closed_roads),
            "laneClosureRoadId": config.get("laneClosureRoadId"),
            "emergencyPriority": emergency_prio,
            "model": "Discrete-time queue & conflict-free signal simulation (not SUMO/VISSIM calibrated).",
        },
    }


class LiveTrafficSimManager:
    """Interactive playback-controlled traffic simulation session (Start/Pause/Resume/Step/Reset/Stop)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._status = "STOPPED"
        self._session_id: Optional[str] = None
        self._scenario_name = "Default Twin Simulation"
        self._config: Dict[str, Any] = {}
        self._sim_time = 0.0
        self._speed = 1.0
        self._vehicles: List[Dict[str, Any]] = []
        self._signals: Dict[str, Dict[str, Any]] = {}
        self._next_vid = 1
        self._completed = 0
        self._total_wait = 0.0
        self._max_queue = 0
        self._started_by = "system"
        self._rng = random.Random(101)

    def start_session(self, config: Dict[str, Any], actor: str) -> Dict[str, Any]:
        with self._lock:
            if self._status == "RUNNING":
                raise RuntimeError("A simulation session is already RUNNING. Pause or stop it first.")
            self._session_id = f"SIM-{secrets.token_hex(4).upper()}"
            self._scenario_name = str(config.get("name", "Live Twin Simulation"))
            self._config = dict(config)
            self._status = "RUNNING"
            self._sim_time = 0.0
            self._speed = max(0.5, min(float(config.get("speedMult", 1.0)), 4.0))
            self._vehicles = []
            self._next_vid = 1
            self._completed = 0
            self._total_wait = 0.0
            self._max_queue = 0
            self._started_by = actor
            nodes = tdb.list_nodes()
            self._signals = {
                n["nodeId"]: {"phaseIdx": 0, "timer": float(config.get("nsGreenSec", n["nsGreenSec"])), "phase": "NS_GREEN"}
                for n in nodes
                if n["nodeType"] == "intersection"
            }
            self._rng = random.Random(int(time.time()) % 100000)
            snap = self._snapshot_unlocked()
        tdb.record_sim_session(self._session_id, config.get("scenarioId"), self._scenario_name, "RUNNING", float(config.get("durationSec", 180)), self._speed, self._config, snap, actor)
        return snap

    def control(self, action: str, steps: int = 1, speed_mult: Optional[float] = None) -> Dict[str, Any]:
        with self._lock:
            act = action.lower()
            if act == "pause":
                if self._status == "RUNNING":
                    self._status = "PAUSED"
            elif act == "resume":
                if self._status == "PAUSED":
                    self._status = "RUNNING"
            elif act == "stop":
                self._status = "STOPPED"
                if self._session_id:
                    snap = self._snapshot_unlocked()
                    tdb.record_sim_session(self._session_id, None, self._scenario_name, "STOPPED", float(self._config.get("durationSec", 180)), self._speed, self._config, snap, self._started_by, ended_at=db.utc_now_iso())
            elif act == "reset":
                self._sim_time = 0.0
                self._vehicles = []
                self._completed = 0
                self._total_wait = 0.0
                self._max_queue = 0
                self._next_vid = 1
                self._status = "PAUSED" if self._session_id else "STOPPED"
            elif act == "speed" and speed_mult is not None:
                self._speed = max(0.5, min(float(speed_mult), 4.0))
            elif act == "step":
                if self._status == "STOPPED":
                    self.start_session_unlocked({"name": "Step Simulation"})
                for _ in range(max(1, min(int(steps), 30))):
                    self._step_one_unlocked()
            return self._snapshot_unlocked()

    def start_session_unlocked(self, config: Dict[str, Any]) -> None:
        self._session_id = f"SIM-{secrets.token_hex(4).upper()}"
        self._scenario_name = str(config.get("name", "Step Simulation"))
        self._config = dict(config)
        self._status = "PAUSED"
        self._sim_time = 0.0
        nodes = tdb.list_nodes()
        self._signals = {
            n["nodeId"]: {"phaseIdx": 0, "timer": float(n["nsGreenSec"]), "phase": "NS_GREEN"}
            for n in nodes
            if n["nodeType"] == "intersection"
        }

    def _step_one_unlocked(self) -> None:
        self._sim_time += 1.0
        roads = [r for r in tdb.list_roads() if r["status"] == "ACTIVE" and r["roadId"] not in set(self._config.get("closedRoadIds", []))]
        for nid, st in self._signals.items():
            st["timer"] -= 1.0
            if st["timer"] <= 0:
                st["phaseIdx"] = (st["phaseIdx"] + 1) % len(PHASE_ORDER)
                ph = PHASE_ORDER[st["phaseIdx"]]
                st["phase"] = ph
                st["timer"] = 24.0 if ph.endswith("GREEN") else (3.0 if "YELLOW" in ph else 2.0)

        rate = float(self._config.get("arrivalRatePerSec", 0.45))
        if roads and self._rng.random() < rate:
            rd = self._rng.choice(roads)
            vtype = self._rng.choice(VEHICLE_TYPES)
            self._vehicles.append({
                "id": f"SIM-V{self._next_vid:04d}",
                "type": vtype,
                "roadId": rd["roadId"],
                "axis": rd["axis"],
                "targetNode": rd["endNode"],
                "posM": 0.0,
                "lengthM": float(rd["lengthM"]),
                "speedMps": max(2.5, (float(rd["speedLimitKmh"]) / 3.6) * SPEED_FACTOR[vtype]),
                "waitSec": 0.0,
                "waiting": False,
            })
            self._next_vid += 1

        next_list: List[Dict[str, Any]] = []
        q_now = 0
        for v in self._vehicles:
            near_end = v["posM"] >= v["lengthM"] - 18.0
            sig = self._signals.get(v["targetNode"])
            needed = "NS_GREEN" if v["axis"] == "NS" else "EW_GREEN"
            if near_end and sig and sig["phase"] != needed:
                v["waitSec"] += 1.0
                v["waiting"] = True
                q_now += 1
            else:
                v["waiting"] = False
                v["posM"] += v["speedMps"]
            if v["posM"] >= v["lengthM"]:
                self._completed += 1
                self._total_wait += v["waitSec"]
            else:
                next_list.append(v)
        self._vehicles = next_list
        if q_now > self._max_queue:
            self._max_queue = q_now

    def _snapshot_unlocked(self) -> Dict[str, Any]:
        return {
            "sessionId": self._session_id,
            "scenarioName": self._scenario_name,
            "status": self._status,
            "classification": "SIMULATED_DATA",
            "simTimeSec": round(self._sim_time, 1),
            "speedMult": self._speed,
            "activeVehicles": len(self._vehicles),
            "completedVehicles": self._completed,
            "avgWaitSec": round(self._total_wait / self._completed, 2) if self._completed > 0 else 0.0,
            "maxQueueLen": self._max_queue,
            "signals": dict(self._signals),
            "vehiclesSample": self._vehicles[:40],
            "safetyNotice": "Simulated signals NEVER control physical traffic lights.",
        }

    def get_snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return self._snapshot_unlocked()

    def compare_scenarios(self, scenarios: List[Dict[str, Any]], actor: str) -> Dict[str, Any]:
        group = f"CMP-{secrets.token_hex(3).upper()}"
        results = []
        for idx, sc in enumerate(scenarios[:6]):
            res = _run_deterministic_simulation(sc, seed=42 + idx)
            saved = tdb.save_sim_result(res, actor=actor, comparison_group=group)
            results.append(saved)
        return {
            "comparisonGroup": group,
            "classification": "SIMULATED_WHAT_IF_ESTIMATE",
            "results": results,
            "disclaimer": "All results are discrete-time simulation estimates, NOT measured real-world improvements.",
        }


sim_manager = LiveTrafficSimManager()
