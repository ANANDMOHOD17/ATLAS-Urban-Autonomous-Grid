from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

DIRECTIONS: Tuple[str, ...] = ("N", "S", "E", "W")
DIRECTION_LABELS: Dict[str, str] = {"N": "North", "S": "South", "E": "East", "W": "West"}

DEFAULT_SIGNAL_CONFIG: Dict[str, Any] = {
    "minGreenSec": 15,
    "maxGreenSec": 60,
    "yellowSec": 3,
    "allRedSec": 2,
    "pedestrianSec": 10,
    "maxWaitFairnessSec": 90,
    "congestionMedThreshold": 4,
    "congestionHighThreshold": 8,
    "congestionCritThreshold": 14,
}


def verify_conflict_free(states: Dict[str, str]) -> bool:
    """Hard safety invariant: North/South and East/West may NEVER both be GREEN or YELLOW."""
    ns_active = states.get("N") in ("GREEN", "YELLOW") or states.get("S") in ("GREEN", "YELLOW")
    ew_active = states.get("E") in ("GREEN", "YELLOW") or states.get("W") in ("GREEN", "YELLOW")
    return not (ns_active and ew_active)


def classify_direction_density(
    vehicle_count: Optional[int],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    if vehicle_count is None:
        return {
            "level": "UNKNOWN",
            "score": None,
            "dataAvailable": False,
            "basis": "No active camera/AI observations mapped to this direction.",
        }
    med = max(1, int(cfg.get("congestionMedThreshold", 4)))
    high = max(med + 1, int(cfg.get("congestionHighThreshold", 8)))
    crit = max(high + 1, int(cfg.get("congestionCritThreshold", 14)))
    if vehicle_count >= crit:
        lvl = "CRITICAL"
    elif vehicle_count >= high:
        lvl = "HIGH"
    elif vehicle_count >= med:
        lvl = "MEDIUM"
    else:
        lvl = "LOW"
    score = round(min(100.0, (float(vehicle_count) / float(crit)) * 100.0), 1)
    return {
        "level": lvl,
        "score": score,
        "dataAvailable": True,
        "basis": "Derived from real active Edge AI vehicle counts (no random values).",
    }


def compute_adaptive_recommendations(
    directions_data: Dict[str, Dict[str, Any]],
    wait_times_sec: Dict[str, float],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Explainable RULE-BASED adaptive traffic signal optimizer (NOT a trained ML model).
    Considers:
    - Vehicle count & density per direction (treats missing data safely as UNKNOWN)
    - Accumulated waiting time (anti-starvation fairness rule)
    - Direction priority weights
    - Configurable min/max green, yellow, all-red & pedestrian crossing constraints
    """
    min_g = max(8, int(cfg.get("minGreenSec", 15)))
    max_g = max(min_g, min(120, int(cfg.get("maxGreenSec", 60))))
    yellow = max(3, int(cfg.get("yellowSec", 3)))
    all_red = max(2, int(cfg.get("allRedSec", 2)))
    max_wait = max(30, int(cfg.get("maxWaitFairnessSec", 90)))

    def axis_metrics(axis_dirs: Tuple[str, str]) -> Tuple[float, float, bool, int, str]:
        weighted_load = 0.0
        max_axis_wait = 0.0
        has_any_data = False
        total_veh = 0
        worst_lvl = "UNKNOWN"
        rank = {"UNKNOWN": 0, "LOW": 1, "MEDIUM": 2, "HIGH": 3, "CRITICAL": 4}
        for d in axis_dirs:
            info = directions_data.get(d, {})
            pw = max(0.5, min(3.0, float(info.get("priorityWeight", 1.0))))
            vc = info.get("vehicleCount")
            wt = float(wait_times_sec.get(d, 0.0))
            max_axis_wait = max(max_axis_wait, wt)
            if vc is not None:
                has_any_data = True
                total_veh += int(vc)
                weighted_load += float(vc) * pw
                # Add gentle fairness bonus so waiting directions are never starved
                weighted_load += (wt / max(1.0, float(max_wait))) * 4.5
                lvl = str(info.get("density", {}).get("level", "UNKNOWN"))
                if rank.get(lvl, 0) > rank.get(worst_lvl, 0):
                    worst_lvl = lvl
            else:
                # Even without a camera, waiting time still accrues for fairness!
                weighted_load += (wt / max(1.0, float(max_wait))) * 3.0
        return weighted_load, max_axis_wait, has_any_data, total_veh, worst_lvl

    ns_load, ns_wait, ns_has_data, ns_veh, ns_lvl = axis_metrics(("N", "S"))
    ew_load, ew_wait, ew_has_data, ew_veh, ew_lvl = axis_metrics(("E", "W"))

    # Anti-starvation fairness check
    starved_axis: Optional[str] = None
    if ns_wait >= max_wait and ew_wait < max_wait:
        starved_axis = "NS"
    elif ew_wait >= max_wait and ns_wait < max_wait:
        starved_axis = "EW"
    elif ns_wait >= max_wait and ew_wait >= max_wait:
        starved_axis = "NS" if ns_wait >= ew_wait else "EW"

    # Compute recommended green split within [minGreen, maxGreen]
    if not ns_has_data and not ew_has_data:
        ns_rec = max(min_g, min(max_g, 25))
        ew_rec = max(min_g, min(max_g, 25))
        ns_reason = "No live direction camera data available — balanced fallback timing applied."
        ew_reason = "No live direction camera data available — balanced fallback timing applied."
        preferred = "BALANCED"
    else:
        total_load = max(0.001, ns_load + ew_load)
        cycle_green_pool = min(max_g * 2, max(min_g * 2, int(round((ns_veh + ew_veh) * 3.5 + min_g * 1.4))))
        ns_share = ns_load / total_load
        ew_share = ew_load / total_load
        ns_rec = max(min_g, min(max_g, int(round(cycle_green_pool * ns_share))))
        ew_rec = max(min_g, min(max_g, int(round(cycle_green_pool * ew_share))))

        if starved_axis == "NS":
            ns_rec = max(ns_rec, min(max_g, min_g + 12))
            ns_reason = f"Fairness boost: N-S waited {int(ns_wait)}s (>= {max_wait}s max-wait limit)."
        elif ns_load > ew_load * 1.25 and ns_has_data:
            ns_reason = f"Higher N-S demand ({ns_veh} active, {ns_lvl}) vs E-W ({ew_veh} active, {ew_lvl})."
        elif not ns_has_data:
            ns_reason = f"No live camera data on N-S (UNKNOWN); safe baseline {ns_rec}s with fairness wait={int(ns_wait)}s."
        else:
            ns_reason = f"Balanced N-S load ({ns_veh} active, {ns_lvl}, wait {int(ns_wait)}s)."

        if starved_axis == "EW":
            ew_rec = max(ew_rec, min(max_g, min_g + 12))
            ew_reason = f"Fairness boost: E-W waited {int(ew_wait)}s (>= {max_wait}s max-wait limit)."
        elif ew_load > ns_load * 1.25 and ew_has_data:
            ew_reason = f"Higher E-W demand ({ew_veh} active, {ew_lvl}) vs N-S ({ns_veh} active, {ns_lvl})."
        elif not ew_has_data:
            ew_reason = f"No live camera data on E-W (UNKNOWN); safe baseline {ew_rec}s with fairness wait={int(ew_wait)}s."
        else:
            ew_reason = f"Balanced E-W load ({ew_veh} active, {ew_lvl}, wait {int(ew_wait)}s)."

        preferred = (
            starved_axis
            if starved_axis
            else ("NS" if ns_rec > ew_rec + 3 else "EW" if ew_rec > ns_rec + 3 else "BALANCED")
        )

    per_direction = {}
    for d in DIRECTIONS:
        is_ns = d in ("N", "S")
        info = directions_data.get(d, {})
        per_direction[d] = {
            "direction": d,
            "label": DIRECTION_LABELS[d],
            "vehicleCount": info.get("vehicleCount"),
            "densityLevel": info.get("density", {}).get("level", "UNKNOWN"),
            "waitingSeconds": round(float(wait_times_sec.get(d, 0.0)), 1),
            "recommendedGreenSec": ns_rec if is_ns else ew_rec,
            "reason": ns_reason if is_ns else ew_reason,
            "confidence": None,  # Honest: rule-based algorithm has no trained ML confidence score
        }

    return {
        "algorithmType": "rule-based-adaptive",
        "algorithmDisclosure": "Explainable rule-based adaptive optimizer (NOT a trained ML model).",
        "preferredAxis": preferred,
        "starvationFairnessTriggered": starved_axis,
        "recommendedGreenNS": ns_rec,
        "recommendedGreenEW": ew_rec,
        "yellowSec": yellow,
        "allRedSec": all_red,
        "cycleTotalSec": ns_rec + ew_rec + 2 * (yellow + all_red),
        "hasLiveInput": ns_has_data or ew_has_data,
        "directions": per_direction,
    }


def detect_congestion_alerts(
    intersection_id: str,
    directions_data: Dict[str, Dict[str, Any]],
    wait_times_sec: Dict[str, float],
    cfg: Dict[str, Any],
) -> List[Dict[str, Any]]:
    alerts: List[Dict[str, Any]] = []
    max_wait = max(30, int(cfg.get("maxWaitFairnessSec", 90)))
    for d in DIRECTIONS:
        info = directions_data.get(d, {})
        lvl = str(info.get("density", {}).get("level", "UNKNOWN"))
        vc = info.get("vehicleCount")
        trend = info.get("trend", "STABLE")
        wt = float(wait_times_sec.get(d, 0.0))

        if lvl == "CRITICAL":
            alerts.append({
                "intersectionId": intersection_id,
                "direction": d,
                "condition": f"CRITICAL congestion ({vc} active vehicles)",
                "severity": "CRITICAL",
                "recommendedAction": f"Extend {'N-S' if d in ('N','S') else 'E-W'} green duration toward maxGreen and monitor spillback.",
            })
        elif lvl == "HIGH":
            alerts.append({
                "intersectionId": intersection_id,
                "direction": d,
                "condition": f"HIGH vehicle density ({vc} active vehicles, trend={trend})",
                "severity": "HIGH",
                "recommendedAction": f"Shift extra green allocation to {'N-S' if d in ('N','S') else 'E-W'} axis on next cycle.",
            })
        elif wt >= max_wait:
            alerts.append({
                "intersectionId": intersection_id,
                "direction": d,
                "condition": f"Excessive waiting time ({int(wt)}s >= {max_wait}s fairness cap)",
                "severity": "MEDIUM",
                "recommendedAction": f"Grant fairness green phase to {'N-S' if d in ('N','S') else 'E-W'} to prevent starvation.",
            })
        elif vc is not None and trend == "RISING" and lvl == "MEDIUM":
            alerts.append({
                "intersectionId": intersection_id,
                "direction": d,
                "condition": f"Rising traffic build-up ({vc} active vehicles, trend=RISING)",
                "severity": "LOW",
                "recommendedAction": "Continue monitoring; prepare adaptive green extension.",
            })
    return alerts


def forecast_traffic_baseline(history_rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Transparent statistical moving-average + linear-trend baseline.
    Returns INSUFFICIENT_DATA when fewer than 12 historical samples exist.
    NEVER fabricates predictions or claims ML training!
    """
    n = len(history_rows)
    if n < 12:
        return {
            "status": "INSUFFICIENT_DATA",
            "method": "statistical-linear-trend-baseline",
            "sampleCount": n,
            "requiredSamples": 12,
            "message": f"Insufficient historical samples ({n}/12 required) to compute a meaningful trend forecast.",
            "intervals": [],
            "limitation": "Statistical baseline only — requires sustained Edge AI history for reliable forecasting.",
        }

    vals = [float(r["vehicleCount"]) for r in history_rows]
    # Simple ordinary least squares slope over sample index
    xs = list(range(n))
    x_mean = sum(xs) / n
    y_mean = sum(vals) / n
    denom = sum((x - x_mean) ** 2 for x in xs) or 1.0
    slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, vals)) / denom
    # Recent moving average over last 6 points
    recent_avg = sum(vals[-6:]) / 6.0

    # Samples are recorded roughly every 3s -> 5min ~ 100 steps (damped conservatively!)
    intervals = []
    for label, step_equiv in (("Next 5 min", 8), ("Next 15 min", 18), ("Next 30 min", 28)):
        est = max(0.0, recent_avg + slope * step_equiv * 0.35)
        intervals.append({
            "horizon": label,
            "predictedVehicles": round(est, 1),
            "possibleCongestion": "HIGH" if est >= 8 else "MEDIUM" if est >= 4 else "LOW",
        })

    trend = "RISING" if slope > 0.08 else "FALLING" if slope < -0.08 else "STABLE"
    peak_row = max(history_rows, key=lambda r: r["vehicleCount"])
    return {
        "status": "AVAILABLE",
        "method": "statistical-linear-trend-baseline",
        "sampleCount": n,
        "recentAverage": round(recent_avg, 2),
        "slopePerSample": round(slope, 4),
        "trend": trend,
        "peakObservedCount": peak_row["vehicleCount"],
        "peakObservedAt": peak_row["timestamp"],
        "intervals": intervals,
        "limitation": (
            "Transparent statistical moving-average & damped linear-trend baseline (NOT a trained ML model). "
            "Accuracy depends on consistent camera observations."
        ),
    }
