"""Phase 13 Smart City Digital Twin & Traffic Simulation SQLite Module.

All simulated scenarios, sessions, and results live strictly in `dt_*` tables
and NEVER contaminate real operational records (`vehicle_crossings`,
`traffic_density_samples`, `phase7_incidents`, `emergency_requests`).
"""
from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from ..emergency.router import ROAD_EDGES, ROAD_NODES
from . import database as base_db


def _iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def init_twin_db() -> None:
    """Create Phase 13 tables and seed the existing logical ATLAS road network idempotently."""
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS dt_nodes (
                    node_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    node_type TEXT NOT NULL DEFAULT 'intersection',
                    zone_id TEXT NULL,
                    logical_x REAL NOT NULL DEFAULT 0.0,
                    logical_y REAL NOT NULL DEFAULT 0.0,
                    latitude REAL NULL,
                    longitude REAL NULL,
                    signal_mode TEXT NOT NULL DEFAULT 'ADAPTIVE' CHECK(signal_mode IN ('FIXED', 'ADAPTIVE')),
                    pedestrian_crossing INTEGER NOT NULL DEFAULT 1,
                    min_green_sec INTEGER NOT NULL DEFAULT 10,
                    max_green_sec INTEGER NOT NULL DEFAULT 60,
                    yellow_sec INTEGER NOT NULL DEFAULT 3,
                    all_red_sec INTEGER NOT NULL DEFAULT 2,
                    ns_green_sec INTEGER NOT NULL DEFAULT 24,
                    ew_green_sec INTEGER NOT NULL DEFAULT 24,
                    camera_id TEXT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS dt_roads (
                    road_id TEXT PRIMARY KEY,
                    road_name TEXT NOT NULL,
                    start_node TEXT NOT NULL,
                    end_node TEXT NOT NULL,
                    axis TEXT NOT NULL DEFAULT 'EW' CHECK(axis IN ('NS', 'EW')),
                    lanes INTEGER NOT NULL DEFAULT 2,
                    direction TEXT NOT NULL DEFAULT 'TWO_WAY' CHECK(direction IN ('TWO_WAY', 'ONE_WAY')),
                    capacity_veh INTEGER NOT NULL DEFAULT 24,
                    speed_limit_kmh REAL NOT NULL DEFAULT 50.0,
                    length_m REAL NOT NULL DEFAULT 400.0,
                    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'DISABLED', 'CLOSED', 'BLOCKED')),
                    camera_id TEXT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_dt_roads_nodes ON dt_roads(start_node, end_node);

                CREATE TABLE IF NOT EXISTS dt_scenarios (
                    scenario_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    config_json TEXT NOT NULL,
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS dt_sim_sessions (
                    session_id TEXT PRIMARY KEY,
                    scenario_id TEXT NULL,
                    scenario_name TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('RUNNING', 'PAUSED', 'STOPPED', 'COMPLETED')),
                    sim_time_sec REAL NOT NULL DEFAULT 0.0,
                    duration_sec REAL NOT NULL DEFAULT 180.0,
                    speed_mult REAL NOT NULL DEFAULT 1.0,
                    config_json TEXT NOT NULL,
                    summary_json TEXT NOT NULL DEFAULT '{}',
                    started_by TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_dt_sess_ts ON dt_sim_sessions(started_at DESC);

                CREATE TABLE IF NOT EXISTS dt_sim_results (
                    result_id TEXT PRIMARY KEY,
                    session_id TEXT NULL,
                    scenario_name TEXT NOT NULL,
                    comparison_group TEXT NULL,
                    throughput INTEGER NOT NULL DEFAULT 0,
                    avg_wait_sec REAL NOT NULL DEFAULT 0.0,
                    max_queue_len INTEGER NOT NULL DEFAULT 0,
                    avg_travel_sec REAL NOT NULL DEFAULT 0.0,
                    congestion_level TEXT NOT NULL DEFAULT 'LOW',
                    road_utilization_pct REAL NOT NULL DEFAULT 0.0,
                    assumptions_json TEXT NOT NULL DEFAULT '{}',
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_dt_res_ts ON dt_sim_results(created_at DESC);
                """
            )
            now = _iso()
            # Map existing demo cameras cleanly to their intersections (zero camera duplication)
            zone_cam_map = {
                r["zone_id"]: r["id"]
                for r in conn.execute("SELECT id, zone_id FROM cameras WHERE zone_id IS NOT NULL").fetchall()
            }
            for nid, nd in ROAD_NODES.items():
                cam_id = zone_cam_map.get(nd.get("zone")) if nd.get("type") == "intersection" else None
                conn.execute(
                    """
                    INSERT OR IGNORE INTO dt_nodes
                    (node_id, name, node_type, zone_id, logical_x, logical_y, latitude, longitude, camera_id, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                    """,
                    (nid, nd["name"], nd["type"], nd.get("zone"), nd["x"], nd["y"], cam_id, now),
                )
            for idx, e in enumerate(ROAD_EDGES, start=1):
                rid = f"RD-{e['u']}-{e['v']}"
                conn.execute(
                    """
                    INSERT OR IGNORE INTO dt_roads
                    (road_id, road_name, start_node, end_node, axis, lanes, direction, capacity_veh, speed_limit_kmh, length_m, status, updated_at)
                    VALUES (?, ?, ?, ?, ?, 2, 'TWO_WAY', 24, 50.0, ?, 'ACTIVE', ?)
                    """,
                    (rid, e["road"], e["u"], e["v"], e["axis"], float(e["distanceM"]), now),
                )
            conn.commit()
        finally:
            conn.close()


def list_nodes() -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute("SELECT * FROM dt_nodes ORDER BY node_id ASC").fetchall()
            return [
                {
                    "nodeId": r["node_id"],
                    "name": r["name"],
                    "nodeType": r["node_type"],
                    "zoneId": r["zone_id"],
                    "logicalX": r["logical_x"],
                    "logicalY": r["logical_y"],
                    "latitude": r["latitude"],
                    "longitude": r["longitude"],
                    "signalMode": r["signal_mode"],
                    "pedestrianCrossing": bool(r["pedestrian_crossing"]),
                    "minGreenSec": r["min_green_sec"],
                    "maxGreenSec": r["max_green_sec"],
                    "yellowSec": r["yellow_sec"],
                    "allRedSec": r["all_red_sec"],
                    "nsGreenSec": r["ns_green_sec"],
                    "ewGreenSec": r["ew_green_sec"],
                    "cameraId": r["camera_id"],
                    "updatedAt": r["updated_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def update_node(node_id: str, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM dt_nodes WHERE node_id = ?", (node_id,)).fetchone()
            if not row:
                return None
            min_g = max(5, min(int(data.get("minGreenSec", row["min_green_sec"])), 60))
            max_g = max(min_g, min(int(data.get("maxGreenSec", row["max_green_sec"])), 120))
            ns_g = max(min_g, min(int(data.get("nsGreenSec", row["ns_green_sec"])), max_g))
            ew_g = max(min_g, min(int(data.get("ewGreenSec", row["ew_green_sec"])), max_g))
            yel = max(2, min(int(data.get("yellowSec", row["yellow_sec"])), 8))
            ar = max(1, min(int(data.get("allRedSec", row["all_red_sec"])), 6))
            conn.execute(
                """
                UPDATE dt_nodes
                SET name = ?, latitude = ?, longitude = ?, signal_mode = ?, pedestrian_crossing = ?,
                    min_green_sec = ?, max_green_sec = ?, yellow_sec = ?, all_red_sec = ?,
                    ns_green_sec = ?, ew_green_sec = ?, camera_id = ?, updated_at = ?
                WHERE node_id = ?
                """,
                (
                    str(data.get("name", row["name"]))[:100],
                    data.get("latitude", row["latitude"]),
                    data.get("longitude", row["longitude"]),
                    str(data.get("signalMode", row["signal_mode"])).upper(),
                    1 if data.get("pedestrianCrossing", bool(row["pedestrian_crossing"])) else 0,
                    min_g, max_g, yel, ar, ns_g, ew_g,
                    data.get("cameraId", row["camera_id"]),
                    now,
                    node_id,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return next((n for n in list_nodes() if n["nodeId"] == node_id), None)


def list_roads() -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute("SELECT * FROM dt_roads ORDER BY road_id ASC").fetchall()
            return [
                {
                    "roadId": r["road_id"],
                    "roadName": r["road_name"],
                    "startNode": r["start_node"],
                    "endNode": r["end_node"],
                    "axis": r["axis"],
                    "lanes": r["lanes"],
                    "direction": r["direction"],
                    "capacityVeh": r["capacity_veh"],
                    "speedLimitKmh": r["speed_limit_kmh"],
                    "lengthM": r["length_m"],
                    "status": r["status"],
                    "cameraId": r["camera_id"],
                    "updatedAt": r["updated_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def create_road(data: Dict[str, Any]) -> Dict[str, Any]:
    rid = str(data["roadId"]).strip().upper()
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO dt_roads
                (road_id, road_name, start_node, end_node, axis, lanes, direction, capacity_veh, speed_limit_kmh, length_m, status, camera_id, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rid, str(data["roadName"])[:100], str(data["startNode"]).upper(), str(data["endNode"]).upper(),
                    str(data.get("axis", "EW")).upper(), int(data.get("lanes", 2)),
                    str(data.get("direction", "TWO_WAY")).upper(), int(data.get("capacityVeh", 24)),
                    float(data.get("speedLimitKmh", 50.0)), float(data.get("lengthM", 400.0)),
                    str(data.get("status", "ACTIVE")).upper(), data.get("cameraId"), now,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return next(r for r in list_roads() if r["roadId"] == rid)


def update_road(road_id: str, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM dt_roads WHERE road_id = ?", (road_id,)).fetchone()
            if not row:
                return None
            conn.execute(
                """
                UPDATE dt_roads
                SET road_name = ?, lanes = ?, direction = ?, capacity_veh = ?,
                    speed_limit_kmh = ?, length_m = ?, status = ?, camera_id = ?, updated_at = ?
                WHERE road_id = ?
                """,
                (
                    str(data.get("roadName", row["road_name"]))[:100],
                    int(data.get("lanes", row["lanes"])),
                    str(data.get("direction", row["direction"])).upper(),
                    int(data.get("capacityVeh", row["capacity_veh"])),
                    float(data.get("speedLimitKmh", row["speed_limit_kmh"])),
                    float(data.get("lengthM", row["length_m"])),
                    str(data.get("status", row["status"])).upper(),
                    data.get("cameraId", row["camera_id"]),
                    now,
                    road_id,
                ),
            )
            conn.commit()
        finally:
            conn.close()
    return next((r for r in list_roads() if r["roadId"] == road_id), None)


def delete_road(road_id: str) -> bool:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            cur = conn.execute("DELETE FROM dt_roads WHERE road_id = ?", (road_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def validate_network_connectivity() -> Dict[str, Any]:
    nodes = {n["nodeId"] for n in list_nodes()}
    roads = list_roads()
    active_roads = [r for r in roads if r["status"] == "ACTIVE"]
    warnings: List[str] = []
    adj: Dict[str, List[str]] = {nid: [] for nid in nodes}
    for r in active_roads:
        if r["startNode"] not in nodes or r["endNode"] not in nodes:
            warnings.append(f"Road {r['roadId']} references unknown node(s).")
            continue
        adj[r["startNode"]].append(r["endNode"])
        if r["direction"] == "TWO_WAY":
            adj[r["endNode"]].append(r["startNode"])

    isolated = [nid for nid, nbrs in adj.items() if not nbrs]
    if isolated:
        warnings.append(f"Disconnected/isolated nodes under ACTIVE roads: {', '.join(sorted(isolated))}.")

    visited = set()
    if nodes:
        start = next(iter(nodes))
        stack = [start]
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            stack.extend(adj.get(cur, []))
    unreachable = sorted(nodes - visited)
    if unreachable:
        warnings.append(f"Nodes unreachable from primary component: {', '.join(unreachable)}.")

    return {
        "valid": len(warnings) == 0,
        "nodeCount": len(nodes),
        "totalRoads": len(roads),
        "activeRoads": len(active_roads),
        "isolatedNodes": sorted(isolated),
        "unreachableNodes": unreachable,
        "warnings": warnings,
    }


def save_scenario(name: str, description: str, config: Dict[str, Any], actor: str) -> Dict[str, Any]:
    sid = f"SCN-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(2).upper()}"
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                "INSERT INTO dt_scenarios (scenario_id, name, description, config_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (sid, name[:100], description[:300], json.dumps(config), actor, now, now),
            )
            conn.commit()
            return {"scenarioId": sid, "name": name, "description": description, "config": config, "createdBy": actor, "createdAt": now}
        finally:
            conn.close()


def list_scenarios() -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute("SELECT * FROM dt_scenarios ORDER BY created_at DESC LIMIT 80").fetchall()
            return [
                {
                    "scenarioId": r["scenario_id"],
                    "name": r["name"],
                    "description": r["description"],
                    "config": json.loads(r["config_json"] or "{}"),
                    "createdBy": r["created_by"],
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def record_sim_session(session_id: str, scenario_id: Optional[str], scenario_name: str, status: str, duration_sec: float, speed_mult: float, config: Dict[str, Any], summary: Dict[str, Any], actor: str, ended_at: Optional[str] = None) -> None:
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO dt_sim_sessions
                (session_id, scenario_id, scenario_name, status, sim_time_sec, duration_sec, speed_mult, config_json, summary_json, started_by, started_at, ended_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(session_id) DO UPDATE SET
                    status = excluded.status,
                    sim_time_sec = excluded.sim_time_sec,
                    summary_json = excluded.summary_json,
                    ended_at = excluded.ended_at
                """,
                (
                    session_id, scenario_id, scenario_name[:100], status,
                    float(summary.get("simTimeSec", 0.0)), duration_sec, speed_mult,
                    json.dumps(config), json.dumps(summary), actor, now, ended_at,
                ),
            )
            conn.commit()
        finally:
            conn.close()


def save_sim_result(res: Dict[str, Any], actor: str, comparison_group: Optional[str] = None, session_id: Optional[str] = None) -> Dict[str, Any]:
    rid = f"RES-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(2).upper()}"
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO dt_sim_results
                (result_id, session_id, scenario_name, comparison_group, throughput, avg_wait_sec, max_queue_len,
                 avg_travel_sec, congestion_level, road_utilization_pct, assumptions_json, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rid, session_id, str(res["scenarioName"])[:100], comparison_group,
                    int(res["throughput"]), float(res["avgWaitSec"]), int(res["maxQueueLen"]),
                    float(res["avgTravelSec"]), str(res["congestionLevel"]), float(res["roadUtilizationPct"]),
                    json.dumps(res.get("assumptions", {})), actor, now,
                ),
            )
            conn.commit()
            return {"resultId": rid, **res, "comparisonGroup": comparison_group, "createdAt": now}
        finally:
            conn.close()


def list_sim_history(limit: int = 40) -> Dict[str, Any]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            sess = conn.execute("SELECT * FROM dt_sim_sessions ORDER BY started_at DESC LIMIT ?", (limit,)).fetchall()
            ress = conn.execute("SELECT * FROM dt_sim_results ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
            return {
                "sessions": [
                    {
                        "sessionId": s["session_id"],
                        "scenarioName": s["scenario_name"],
                        "status": s["status"],
                        "simTimeSec": s["sim_time_sec"],
                        "durationSec": s["duration_sec"],
                        "summary": json.loads(s["summary_json"] or "{}"),
                        "startedBy": s["started_by"],
                        "startedAt": s["started_at"],
                        "endedAt": s["ended_at"],
                    }
                    for s in sess
                ],
                "results": [
                    {
                        "resultId": r["result_id"],
                        "sessionId": r["session_id"],
                        "scenarioName": r["scenario_name"],
                        "comparisonGroup": r["comparison_group"],
                        "throughput": r["throughput"],
                        "avgWaitSec": r["avg_wait_sec"],
                        "maxQueueLen": r["max_queue_len"],
                        "avgTravelSec": r["avg_travel_sec"],
                        "congestionLevel": r["congestion_level"],
                        "roadUtilizationPct": r["road_utilization_pct"],
                        "assumptions": json.loads(r["assumptions_json"] or "{}"),
                        "createdBy": r["created_by"],
                        "createdAt": r["created_at"],
                    }
                    for r in ress
                ],
            }
        finally:
            conn.close()
