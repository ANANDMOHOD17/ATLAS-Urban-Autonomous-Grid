from __future__ import annotations

import heapq
from typing import Any, Dict, List, Optional, Set, Tuple

# Logical ATLAS City Road Network Graph (Simulation coordinates — NOT invented real-world GPS!)
ROAD_NODES: Dict[str, Dict[str, Any]] = {
    "J1": {"id": "J1", "name": "Downtown Plaza (J1)", "type": "intersection", "zone": "A", "x": 64, "y": -64},
    "J2": {"id": "J2", "name": "Greenview Cross (J2)", "type": "intersection", "zone": "B", "x": -64, "y": -64},
    "J3": {"id": "J3", "name": "Tech Park Ave (J3)", "type": "intersection", "zone": "C", "x": 64, "y": 64},
    "J4": {"id": "J4", "name": "Hospital Junction (J4)", "type": "intersection", "zone": "D", "x": -64, "y": 64},
    "HOSP": {"id": "HOSP", "name": "ATLAS General Hospital", "type": "hospital", "zone": "D", "x": -110, "y": 64},
    "FIRE_STN": {"id": "FIRE_STN", "name": "Central Fire Station", "type": "fire_station", "zone": "C", "x": 110, "y": 64},
    "POLICE_HQ": {"id": "POLICE_HQ", "name": "Metro Police HQ", "type": "police_station", "zone": "A", "x": 110, "y": -64},
    "NORTH_GATE": {"id": "NORTH_GATE", "name": "Greenview North Gate", "type": "entry", "zone": "B", "x": -64, "y": -110},
}

# Undirected edges with logical distance (m) and approach axis into target intersection
ROAD_EDGES: List[Dict[str, Any]] = [
    {"u": "J1", "v": "J2", "distanceM": 420, "axis": "EW", "road": "Central Spine Ave"},
    {"u": "J1", "v": "J3", "distanceM": 460, "axis": "NS", "road": "Downtown Express"},
    {"u": "J2", "v": "J4", "distanceM": 450, "axis": "NS", "road": "Greenview Blvd"},
    {"u": "J3", "v": "J4", "distanceM": 430, "axis": "EW", "road": "Hospital Corridor"},
    {"u": "J4", "v": "HOSP", "distanceM": 160, "axis": "EW", "road": "Hospital Access Rd"},
    {"u": "J3", "v": "FIRE_STN", "distanceM": 180, "axis": "EW", "road": "Tech Fire Access Rd"},
    {"u": "J1", "v": "POLICE_HQ", "distanceM": 170, "axis": "EW", "road": "Civic Precinct Rd"},
    {"u": "J2", "v": "NORTH_GATE", "distanceM": 190, "axis": "NS", "road": "North Ring Entry"},
]

CONGESTION_PENALTY = {
    "UNKNOWN": 1.0,
    "LOW": 1.0,
    "MEDIUM": 1.35,
    "HIGH": 1.85,
    "CRITICAL": 2.6,
}


def _dijkstra(
    start: str,
    goal: str,
    node_penalties: Dict[str, float],
    closed_edges: Set[Tuple[str, str]],
    edge_penalties: Optional[Dict[Tuple[str, str], float]] = None,
) -> Optional[Tuple[List[str], float, float]]:
    """Returns (path_nodes, distance_m, est_time_sec) or None if unreachable."""
    adj: Dict[str, List[Tuple[str, float, float]]] = {k: [] for k in ROAD_NODES}
    for e in ROAD_EDGES:
        u, v = e["u"], e["v"]
        ek = tuple(sorted((u, v)))
        if ek in closed_edges:
            continue
        base_m = float(e["distanceM"])
        mult = 0.5 * (node_penalties.get(u, 1.0) + node_penalties.get(v, 1.0))
        if edge_penalties and ek in edge_penalties:
            mult *= edge_penalties[ek]
        # Emergency vehicle baseline speed ~12.5 m/s (~45 km/h) adjusted by congestion
        time_s = (base_m / 12.5) * mult
        adj[u].append((v, base_m, time_s))
        adj[v].append((u, base_m, time_s))

    pq: List[Tuple[float, float, str, List[str]]] = [(0.0, 0.0, start, [start])]
    best: Dict[str, float] = {start: 0.0}
    while pq:
        cost_t, dist_m, node, path = heapq.heappop(pq)
        if node == goal:
            return path, round(dist_m, 1), round(cost_t, 1)
        if cost_t > best.get(node, float("inf")):
            continue
        for nxt, d_m, step_t in adj.get(node, []):
            nt = cost_t + step_t
            if nt < best.get(nxt, float("inf")):
                best[nxt] = nt
                heapq.heappush(pq, (nt, dist_m + d_m, nxt, path + [nxt]))
    return None


def _edge_axis(u: str, v: str) -> str:
    for e in ROAD_EDGES:
        if (e["u"] == u and e["v"] == v) or (e["u"] == v and e["v"] == u):
            return str(e["axis"])
    return "NS"


def _edge_road_name(u: str, v: str) -> str:
    for e in ROAD_EDGES:
        if (e["u"] == u and e["v"] == v) or (e["u"] == v and e["v"] == u):
            return str(e["road"])
    return "Corridor Segment"


def plan_emergency_route(
    start_node: str,
    destination_node: str,
    intersections_state: Dict[str, Dict[str, Any]],
    closed_roads: Optional[List[str]] = None,
) -> Dict[str, Any]:
    s = start_node.strip().upper()
    g = destination_node.strip().upper()
    if s not in ROAD_NODES or g not in ROAD_NODES:
        raise ValueError(f"Unknown route node. Valid nodes: {', '.join(sorted(ROAD_NODES.keys()))}.")
    if s == g:
        raise ValueError("Start location and destination must be different.")

    closed_set: Set[Tuple[str, str]] = set()
    for pair in closed_roads or []:
        if "-" in pair:
            a, b = pair.split("-", 1)
            closed_set.add(tuple(sorted((a.strip().upper(), b.strip().upper()))))

    node_penalties: Dict[str, float] = {}
    for nid, ninfo in ROAD_NODES.items():
        if ninfo["type"] != "intersection":
            node_penalties[nid] = 1.0
            continue
        st = intersections_state.get(nid)
        if not st:
            node_penalties[nid] = 1.0
            continue
        worst = "LOW"
        rank = {"UNKNOWN": 0, "LOW": 1, "MEDIUM": 2, "HIGH": 3, "CRITICAL": 4}
        for d in ("N", "S", "E", "W"):
            lvl = st["directions"][d]["density"]["level"]
            if rank.get(lvl, 0) > rank.get(worst, 0):
                worst = lvl
        node_penalties[nid] = CONGESTION_PENALTY.get(worst, 1.0)

    primary = _dijkstra(s, g, node_penalties, closed_set)
    if not primary:
        raise ValueError("No passable route found between selected locations (check road closures).")

    path, dist_m, eta_s = primary
    segments = [
        {
            "from": path[i],
            "to": path[i + 1],
            "road": _edge_road_name(path[i], path[i + 1]),
            "axis": _edge_axis(path[i], path[i + 1]),
        }
        for i in range(len(path) - 1)
    ]

    # Build intersection approach plan strictly along route
    intersections_plan = []
    for idx, node in enumerate(path):
        if ROAD_NODES[node]["type"] == "intersection":
            # Determine approach axis from incoming segment (or outgoing if starting at intersection)
            if idx > 0:
                axis = _edge_axis(path[idx - 1], node)
            elif idx + 1 < len(path):
                axis = _edge_axis(node, path[idx + 1])
            else:
                axis = "NS"
            intersections_plan.append({
                "intersectionId": node,
                "name": ROAD_NODES[node]["name"],
                "approachAxis": axis,
                "status": "PENDING",
                "currentPhase": intersections_state.get(node, {}).get("phase", "UNKNOWN"),
            })

    # Compute alternative route by penalizing primary edges
    primary_penalties = {tuple(sorted((path[i], path[i + 1]))): 3.2 for i in range(len(path) - 1)}
    alt = _dijkstra(s, g, node_penalties, closed_set, edge_penalties=primary_penalties)
    alternative = None
    if alt and alt[0] != path:
        alternative = {
            "nodes": alt[0],
            "distanceM": alt[1],
            "etaSec": alt[2],
        }

    return {
        "algorithm": "dijkstra-congestion-weighted",
        "locationDisclosure": "Logical ATLAS city road graph (SIMULATION — NOT live GPS coordinates).",
        "startNode": s,
        "destinationNode": g,
        "nodes": path,
        "segments": segments,
        "intersections": intersections_plan,
        "distanceM": dist_m,
        "etaSec": eta_s,
        "alternativeRoute": alternative,
        "closedRoads": sorted(f"{a}-{b}" for a, b in closed_set),
    }
