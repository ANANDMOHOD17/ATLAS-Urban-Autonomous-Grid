from __future__ import annotations

from collections import deque
from typing import Any, Deque, Dict, Optional

DEFAULT_DENSITY_THRESHOLDS = {
    "medium": 4,
    "high": 8,
    "critical": 14,
}


def classify_density(
    active_count: int,
    thresholds: Optional[Dict[str, int]] = None,
    recent_counts: Optional[Deque[int]] = None,
) -> Dict[str, Any]:
    """
    Deterministic, threshold-based traffic density estimation from real active YOLO vehicle counts.
    Never returns random values; transparently marks output as estimated when road capacity is unknown.
    """
    th = {**DEFAULT_DENSITY_THRESHOLDS, **(thresholds or {})}
    med = max(1, int(th.get("medium", 4)))
    high = max(med + 1, int(th.get("high", 8)))
    crit = max(high + 1, int(th.get("critical", 14)))

    if active_count >= crit:
        level = "CRITICAL"
        label = "Severe congestion"
    elif active_count >= high:
        level = "HIGH"
        label = "Heavy traffic"
    elif active_count >= med:
        level = "MEDIUM"
        label = "Moderate traffic"
    else:
        level = "LOW"
        label = "Normal traffic"

    # Normalized 0..100 estimated score relative to critical threshold
    score = round(min(100.0, (float(active_count) / float(crit)) * 100.0), 1)

    trend = "STABLE"
    if recent_counts and len(recent_counts) >= 6:
        vals = list(recent_counts)
        half = len(vals) // 2
        prev_avg = sum(vals[:half]) / max(1, half)
        curr_avg = sum(vals[half:]) / max(1, len(vals) - half)
        if curr_avg - prev_avg >= 1.2:
            trend = "RISING"
        elif prev_avg - curr_avg >= 1.2:
            trend = "FALLING"

    return {
        "level": level,
        "label": label,
        "score": score,
        "activeVehicles": active_count,
        "trend": trend,
        "thresholds": {"medium": med, "high": high, "critical": crit},
        "isEstimated": True,
        "basis": "Estimated density score from active tracked vehicle count (road capacity not provided).",
    }
