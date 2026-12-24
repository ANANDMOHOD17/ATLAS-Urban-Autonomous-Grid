"""Phase 12 Advanced Analytics, Explainable AI Insights & Time-Series Forecasting Engine.

Strict Integrity Principles:
- Uses REAL SQL aggregations directly from Phases 2-11 SQLite tables.
- Zero fabricated historical records, zero fake accuracy numbers, zero invented probabilities.
- Explicitly labels every output as HISTORICAL_DATA, RULE_BASED_ESTIMATE, or BASELINE_FORECAST.
- Clearly warns when historical records are insufficient (`INSUFFICIENT_DATA`).
- States explicitly that statistical correlation does not prove causation.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from ..db import analytics_db as adb
from ..db import database as db

PERIOD_HOURS: Dict[str, int] = {
    "24h": 24,
    "7d": 24 * 7,
    "30d": 24 * 30,
    "90d": 24 * 90,
}

SUPPORTED_VEHICLE_CATEGORIES = ["car", "motorcycle", "bus", "truck", "bicycle"]
MIN_FORECAST_SAMPLES = 6


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve_date_range(
    period: str = "7d",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Tuple[str, str, str]:
    now = _now_utc()
    p = (period or "7d").lower()
    if p == "custom" and (date_from or date_to):
        start_s = (date_from or _iso(now - timedelta(days=7))).strip()
        end_s = (date_to or _iso(now)).strip()
        if len(start_s) == 10:
            start_s += "T00:00:00Z"
        if len(end_s) == 10:
            end_s += "T23:59:59Z"
        return start_s, end_s, "custom"
    hours = PERIOD_HOURS.get(p, 24 * 7)
    return _iso(now - timedelta(hours=hours)), _iso(now), p if p in PERIOD_HOURS else "7d"


def _pearson(xs: List[float], ys: List[float]) -> Optional[float]:
    n = min(len(xs), len(ys))
    if n < 5:
        return None
    mx = sum(xs[:n]) / n
    my = sum(ys[:n]) / n
    num = sum((xs[i] - mx) * (ys[i] - my) for i in range(n))
    dx = math.sqrt(sum((xs[i] - mx) ** 2 for i in range(n)))
    dy = math.sqrt(sum((ys[i] - my) ** 2 for i in range(n)))
    if dx == 0 or dy == 0:
        return None
    return round(num / (dx * dy), 3)


def _mae_rmse_mape(actual: List[float], pred: List[float]) -> Tuple[Optional[float], Optional[float], Optional[float]]:
    n = min(len(actual), len(pred))
    if n == 0:
        return None, None, None
    mae = sum(abs(actual[i] - pred[i]) for i in range(n)) / n
    rmse = math.sqrt(sum((actual[i] - pred[i]) ** 2 for i in range(n)) / n)
    nonzero = [abs((actual[i] - pred[i]) / actual[i]) * 100.0 for i in range(n) if abs(actual[i]) > 1e-6]
    mape = sum(nonzero) / len(nonzero) if nonzero else None
    return round(mae, 3), round(rmse, 3), (round(mape, 2) if mape is not None else None)


# ============================================================================
# 1. Data Readiness Audit
# ============================================================================
def get_data_readiness() -> Dict[str, Any]:
    specs = [
        ("cameras", "created_at"),
        ("zones", "updated_at"),
        ("vehicle_crossings", "timestamp"),
        ("traffic_density_samples", "timestamp"),
        ("intersections", "updated_at"),
        ("signal_event_history", "timestamp"),
        ("congestion_events", "timestamp"),
        ("emergency_requests", "created_at"),
        ("phase7_incidents", "created_at"),
        ("device_health_metrics", "timestamp"),
        ("maintenance_alerts", "timestamp"),
        ("fl_edge_clients", "registered_at"),
        ("fl_model_registry", "created_at"),
        ("fl_training_rounds", "started_at"),
        ("sec_events", "timestamp"),
        ("cc_events", "created_at"),
    ]
    sources: List[Dict[str, Any]] = []
    warnings: List[str] = []
    with db._DB_LOCK:
        conn = db._connect()
        try:
            for tbl, ts_col in specs:
                try:
                    cnt = conn.execute(f"SELECT COUNT(1) AS c FROM {tbl}").fetchone()["c"]
                    rng = conn.execute(f"SELECT MIN({ts_col}) AS mn, MAX({ts_col}) AS mx FROM {tbl}").fetchone()
                    status = "READY" if cnt >= 20 else ("LIMITED" if cnt > 0 else "EMPTY")
                    sources.append({
                        "table": tbl,
                        "rowCount": cnt,
                        "earliest": rng["mn"],
                        "latest": rng["mx"],
                        "readiness": status,
                    })
                    if cnt == 0 and tbl in ("vehicle_crossings", "traffic_density_samples"):
                        warnings.append(f"'{tbl}' has 0 records — start Edge AI detection to populate real traffic analytics.")
                except Exception as exc:
                    sources.append({"table": tbl, "rowCount": 0, "earliest": None, "latest": None, "readiness": "ERROR", "error": str(exc)})
        finally:
            conn.close()
    return {
        "sources": sources,
        "warnings": warnings,
        "supportedVehicleCategories": SUPPORTED_VEHICLE_CATEGORIES,
        "forecastMinSamples": MIN_FORECAST_SAMPLES,
        "generatedAt": _iso(_now_utc()),
    }


# ============================================================================
# 2 & 3. Traffic Overview & Historical Trends (SQL Aggregation)
# ============================================================================
def get_traffic_analytics(
    period: str = "7d",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    camera_id: Optional[str] = None,
    zone_id: Optional[str] = None,
) -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period, date_from, date_to)
    vc_where = ["timestamp >= ?", "timestamp <= ?"]
    vc_params: List[Any] = [start_s, end_s]
    tds_where = ["timestamp >= ?", "timestamp <= ?"]
    tds_params: List[Any] = [start_s, end_s]
    if camera_id and camera_id != "ALL":
        vc_where.append("camera_id = ?")
        vc_params.append(camera_id)
        tds_where.append("camera_id = ?")
        tds_params.append(camera_id)
    if zone_id and zone_id != "ALL":
        vc_where.append("zone_id = ?")
        vc_params.append(zone_id)
        tds_where.append("zone_id = ?")
        tds_params.append(zone_id)

    vc_sql = " AND ".join(vc_where)
    tds_sql = " AND ".join(tds_where)

    with db._DB_LOCK:
        conn = db._connect()
        try:
            total_crossings = conn.execute(f"SELECT COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql}", vc_params).fetchone()["c"]
            distinct_tracks = conn.execute(f"SELECT COUNT(DISTINCT camera_id || ':' || track_id) AS c FROM vehicle_crossings WHERE {vc_sql}", vc_params).fetchone()["c"]
            cat_rows = conn.execute(
                f"SELECT LOWER(vehicle_class) AS cls, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY LOWER(vehicle_class) ORDER BY c DESC",
                vc_params,
            ).fetchall()
            dir_rows = conn.execute(
                f"SELECT direction, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY direction",
                vc_params,
            ).fetchall()
            cam_rows = conn.execute(
                f"SELECT camera_id, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY camera_id ORDER BY c DESC",
                vc_params,
            ).fetchall()
            zone_rows = conn.execute(
                f"SELECT COALESCE(zone_id, 'UNLOCATED') AS z, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY z ORDER BY c DESC",
                vc_params,
            ).fetchall()
            hourly_rows = conn.execute(
                f"SELECT SUBSTR(timestamp, 12, 2) AS hr, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY hr ORDER BY hr ASC",
                vc_params,
            ).fetchall()
            daily_rows = conn.execute(
                f"SELECT SUBSTR(timestamp, 1, 10) AS dy, COUNT(1) AS c FROM vehicle_crossings WHERE {vc_sql} GROUP BY dy ORDER BY dy ASC",
                vc_params,
            ).fetchall()
            tds_agg = conn.execute(
                f"""
                SELECT COUNT(1) AS samples,
                       AVG(vehicle_count) AS avg_cnt,
                       MIN(vehicle_count) AS min_cnt,
                       MAX(vehicle_count) AS max_cnt,
                       AVG(density_score) AS avg_score
                FROM traffic_density_samples WHERE {tds_sql}
                """,
                tds_params,
            ).fetchone()
            cong_freq = conn.execute(
                f"SELECT density_level, COUNT(1) AS c FROM traffic_density_samples WHERE {tds_sql} GROUP BY density_level",
                tds_params,
            ).fetchall()
            density_trend = conn.execute(
                f"""
                SELECT SUBSTR(timestamp, 1, 16) AS bucket,
                       AVG(vehicle_count) AS avg_vehicles,
                       AVG(density_score) AS avg_density
                FROM traffic_density_samples WHERE {tds_sql}
                GROUP BY bucket ORDER BY bucket ASC LIMIT 120
                """,
                tds_params,
            ).fetchall()
        finally:
            conn.close()

    by_category = {r["cls"]: r["c"] for r in cat_rows}
    by_direction = {r["direction"]: r["c"] for r in dir_rows}
    has_data = total_crossings > 0 or (tds_agg["samples"] or 0) > 0

    return {
        "classification": "HISTORICAL_DATA",
        "period": norm_period,
        "dateFrom": start_s,
        "dateTo": end_s,
        "hasData": has_data,
        "summary": {
            "totalCrossings": total_crossings,
            "uniqueTrackedVehicles": distinct_tracks,
            "densitySamples": tds_agg["samples"] or 0,
            "avgVehicleCount": round(tds_agg["avg_cnt"], 2) if tds_agg["avg_cnt"] is not None else None,
            "minVehicleCount": tds_agg["min_cnt"],
            "maxVehicleCount": tds_agg["max_cnt"],
            "avgDensityScore": round(tds_agg["avg_score"], 2) if tds_agg["avg_score"] is not None else None,
            "inCount": by_direction.get("IN", 0),
            "outCount": by_direction.get("OUT", 0),
        },
        "byCategory": [{"category": k, "count": v} for k, v in by_category.items()],
        "byDirection": by_direction,
        "byCamera": [{"cameraId": r["camera_id"], "count": r["c"]} for r in cam_rows],
        "byZone": [{"zoneId": r["z"], "count": r["c"]} for r in zone_rows],
        "congestionFrequency": {r["density_level"]: r["c"] for r in cong_freq},
        "hourlyVolume": [{"hour": f"{r['hr']}:00", "count": r["c"]} for r in hourly_rows],
        "dailyVolume": [{"date": r["dy"], "count": r["c"]} for r in daily_rows],
        "densityTrend": [
            {
                "time": r["bucket"],
                "avgVehicles": round(r["avg_vehicles"], 2),
                "avgDensity": round(r["avg_density"], 2),
            }
            for r in density_trend
        ],
        "note": None if has_data else "No real vehicle crossings or density samples recorded for this period yet.",
    }


# ============================================================================
# 4. Peak-Hour & Traffic Pattern Discovery
# ============================================================================
def get_peak_patterns(period: str = "30d", zone_id: Optional[str] = None) -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    where = ["timestamp >= ?", "timestamp <= ?"]
    params: List[Any] = [start_s, end_s]
    if zone_id and zone_id != "ALL":
        where.append("zone_id = ?")
        params.append(zone_id)
    w_sql = " AND ".join(where)

    with db._DB_LOCK:
        conn = db._connect()
        try:
            hr_rows = conn.execute(
                f"SELECT CAST(SUBSTR(timestamp, 12, 2) AS INTEGER) AS hr, COUNT(1) AS c FROM vehicle_crossings WHERE {w_sql} GROUP BY hr ORDER BY c DESC",
                params,
            ).fetchall()
            dow_rows = conn.execute(
                f"SELECT CAST(STRFTIME('%w', timestamp) AS INTEGER) AS dow, COUNT(1) AS c FROM vehicle_crossings WHERE {w_sql} GROUP BY dow ORDER BY dow ASC",
                params,
            ).fetchall()
        finally:
            conn.close()

    if not hr_rows:
        return {
            "classification": "HISTORICAL_DATA",
            "period": norm_period,
            "hasData": False,
            "peakHour": None,
            "lowHour": None,
            "hourlyRanked": [],
            "weekdayDistribution": [],
            "summaries": [],
            "note": "Insufficient historical crossing data to identify peak hours. No peak hours are hardcoded.",
        }

    dow_names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    peak = hr_rows[0]
    low = hr_rows[-1]
    avg_hr = sum(r["c"] for r in hr_rows) / len(hr_rows)
    summaries = [
        f"Highest observed UTC hour: {peak['hr']:02d}:00 with {peak['c']} crossings (average across active hours: {avg_hr:.1f}).",
        f"Lowest observed UTC hour: {low['hr']:02d}:00 with {low['c']} crossings.",
    ]
    return {
        "classification": "HISTORICAL_DATA",
        "period": norm_period,
        "hasData": True,
        "peakHour": {"hour": f"{peak['hr']:02d}:00", "count": peak["c"]},
        "lowHour": {"hour": f"{low['hr']:02d}:00", "count": low["c"]},
        "hourlyRanked": [{"hour": f"{r['hr']:02d}:00", "count": r["c"]} for r in hr_rows],
        "weekdayDistribution": [{"day": dow_names[r["dow"]], "count": r["c"]} for r in dow_rows],
        "summaries": summaries,
        "note": "Timestamps evaluated in UTC directly from stored records.",
    }


# ============================================================================
# 5. Predictive Traffic Forecasting (SMA / SES vs Naive Baseline + Time-Aware Eval)
# ============================================================================
def run_traffic_forecast(
    camera_id: str = "ALL",
    horizon_minutes: int = 30,
    method: str = "EXP_SMOOTHING",
    persist_model: bool = False,
    trained_by: str = "system",
) -> Dict[str, Any]:
    h_min = horizon_minutes if horizon_minutes in (15, 30, 60) else 30
    method_norm = method.upper() if method.upper() in ("SMA", "EXP_SMOOTHING", "NAIVE") else "EXP_SMOOTHING"

    with db._DB_LOCK:
        conn = db._connect()
        try:
            if camera_id and camera_id != "ALL":
                rows = conn.execute(
                    "SELECT timestamp, vehicle_count, density_score FROM traffic_density_samples WHERE camera_id = ? ORDER BY timestamp ASC LIMIT 500",
                    (camera_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT SUBSTR(timestamp, 1, 16) || ':00Z' AS timestamp,
                           AVG(vehicle_count) AS vehicle_count,
                           AVG(density_score) AS density_score
                    FROM traffic_density_samples
                    GROUP BY SUBSTR(timestamp, 1, 16)
                    ORDER BY timestamp ASC LIMIT 500
                    """
                ).fetchall()
        finally:
            conn.close()

    n = len(rows)
    if n < MIN_FORECAST_SAMPLES:
        return {
            "status": "INSUFFICIENT_DATA",
            "classification": "BASELINE_FORECAST",
            "cameraId": camera_id,
            "horizonMinutes": h_min,
            "method": method_norm,
            "sampleCount": n,
            "minRequired": MIN_FORECAST_SAMPLES,
            "predictions": [],
            "evaluation": None,
            "note": f"Need at least {MIN_FORECAST_SAMPLES} real traffic_density_samples for time-aware validation (currently {n}). No synthetic forecasts generated.",
        }

    values = [float(r["vehicle_count"]) for r in rows]
    densities = [float(r["density_score"]) for r in rows]
    data_from = rows[0]["timestamp"]
    data_to = rows[-1]["timestamp"]

    # Time-aware chronological split (75% train, 25% test — zero leakage!)
    split = max(3, int(n * 0.75))
    train = values[:split]
    test = values[split:]

    alpha = 0.35
    sma_w = min(5, len(train))

    def _predict_next(hist: List[float]) -> float:
        if method_norm == "NAIVE":
            return hist[-1]
        if method_norm == "SMA":
            w = min(sma_w, len(hist))
            return sum(hist[-w:]) / w
        # Simple Exponential Smoothing (SES)
        s = hist[0]
        for v in hist[1:]:
            s = alpha * v + (1.0 - alpha) * s
        return s

    # Walk-forward evaluation on test slice (no future leakage)
    preds_test: List[float] = []
    naive_test: List[float] = []
    rolling = list(train)
    for actual in test:
        preds_test.append(_predict_next(rolling))
        naive_test.append(rolling[-1])
        rolling.append(actual)

    mae, rmse, mape = _mae_rmse_mape(test, preds_test)
    base_mae, _, _ = _mae_rmse_mape(test, naive_test)
    beats_baseline = (mae is not None and base_mae is not None and mae < base_mae)

    # Multi-step forecast projection (15m steps)
    steps = max(1, h_min // 15)
    proj_val = _predict_next(values)
    last_dens = sum(densities[-min(5, len(densities)):]) / min(5, len(densities))
    ratio = (proj_val / max(values[-1], 1.0)) if values[-1] > 0 else 1.0
    proj_dens = max(0.0, min(100.0, last_dens * ratio))
    now = _now_utc()
    predictions = [
        {
            "stepMinutes": (i + 1) * 15,
            "targetTime": _iso(now + timedelta(minutes=(i + 1) * 15)),
            "predictedVehicleCount": round(max(0.0, proj_val), 2),
            "predictedDensityScore": round(proj_dens, 2),
        }
        for i in range(steps)
    ]

    model_record = None
    if persist_model:
        model_record = adb.save_forecast_model({
            "cameraId": camera_id,
            "method": method_norm,
            "horizonMinutes": h_min,
            "trainSamples": len(train),
            "testSamples": len(test),
            "mae": mae,
            "rmse": rmse,
            "mape": mape,
            "baselineMae": base_mae,
            "beatsBaseline": beats_baseline,
            "dataFrom": data_from,
            "dataTo": data_to,
            "params": {"alpha": alpha, "smaWindow": sma_w},
            "trainedBy": trained_by,
        })

    return {
        "status": "OK",
        "classification": "STATISTICAL_BASELINE_FORECAST",
        "cameraId": camera_id,
        "horizonMinutes": h_min,
        "method": method_norm,
        "sampleCount": n,
        "dataFrom": data_from,
        "dataTo": data_to,
        "evaluation": {
            "trainSamples": len(train),
            "testSamples": len(test),
            "mae": mae,
            "rmse": rmse,
            "mape": mape,
            "naiveBaselineMae": base_mae,
            "beatsNaiveBaseline": beats_baseline,
            "validationType": "Chronological walk-forward (75/25 split, zero leakage)",
        },
        "predictions": predictions,
        "modelVersion": model_record,
        "note": "Statistical time-series baseline (SMA/SES), NOT a deep neural LSTM model.",
    }


# ============================================================================
# 6. Rule-Based Congestion Risk Prediction (Honest, No Fake Probability %)
# ============================================================================
def get_congestion_risk(camera_id: Optional[str] = None, zone_id: Optional[str] = None) -> Dict[str, Any]:
    results: List[Dict[str, Any]] = []
    with db._DB_LOCK:
        conn = db._connect()
        try:
            cams = conn.execute("SELECT id, camera_name, zone_id, status FROM cameras").fetchall()
            for c in cams:
                if camera_id and camera_id != "ALL" and c["id"] != camera_id:
                    continue
                if zone_id and zone_id != "ALL" and c["zone_id"] != zone_id:
                    continue
                recent = conn.execute(
                    "SELECT vehicle_count, density_score, density_level, timestamp FROM traffic_density_samples WHERE camera_id = ? ORDER BY timestamp DESC LIMIT 5",
                    (c["id"],),
                ).fetchall()
                blockages = conn.execute(
                    "SELECT COUNT(1) AS c FROM phase7_incidents WHERE camera_id = ? AND status NOT IN ('RESOLVED','CLOSED','FALSE_POSITIVE','REJECTED') AND UPPER(category) LIKE '%BLOCKAGE%'",
                    (c["id"],),
                ).fetchone()["c"]
                if not recent:
                    results.append({
                        "cameraId": c["id"],
                        "cameraName": c["camera_name"],
                        "zoneId": c["zone_id"],
                        "currentCondition": "UNKNOWN",
                        "riskLevel": "UNKNOWN",
                        "horizonMinutes": 30,
                        "contributingFactors": ["No traffic density samples collected yet."],
                        "dataTimestamp": None,
                        "method": "RULE_BASED_HEURISTIC",
                    })
                    continue
                avg_d = sum(float(r["density_score"]) for r in recent) / len(recent)
                latest = recent[0]
                factors = [f"Recent avg density score: {avg_d:.1f} across {len(recent)} sample(s)."]
                score = avg_d
                if len(recent) >= 2 and float(recent[0]["vehicle_count"]) > float(recent[-1]["vehicle_count"]) * 1.25:
                    score += 12.0
                    factors.append("Upward short-term vehicle arrival trend (+>25%).")
                if blockages > 0:
                    score += 20.0
                    factors.append(f"{blockages} active road blockage incident(s) detected.")
                level = "CRITICAL" if score >= 80 else ("HIGH" if score >= 60 else ("MODERATE" if score >= 35 else "LOW"))
                results.append({
                    "cameraId": c["id"],
                    "cameraName": c["camera_name"],
                    "zoneId": c["zone_id"],
                    "currentCondition": latest["density_level"],
                    "riskLevel": level,
                    "horizonMinutes": 30,
                    "contributingFactors": factors,
                    "dataTimestamp": latest["timestamp"],
                    "method": "RULE_BASED_HEURISTIC",
                })
        finally:
            conn.close()

    return {
        "classification": "RULE_BASED_ESTIMATE",
        "items": results,
        "note": "Heuristic risk categories only — no uncalibrated probability percentage is displayed.",
    }


# ============================================================================
# 7 & 8. Intersection Performance & Signal Optimization Insights
# ============================================================================
def get_intersection_analytics(period: str = "7d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    items: List[Dict[str, Any]] = []
    with db._DB_LOCK:
        conn = db._connect()
        try:
            inters = conn.execute("SELECT id, name, zone_id, location, controller_mode FROM intersections ORDER BY id ASC").fetchall()
            for it in inters:
                sig_events = conn.execute(
                    "SELECT event_type, phase, COUNT(1) AS c FROM signal_event_history WHERE intersection_id = ? AND timestamp >= ? AND timestamp <= ? GROUP BY event_type, phase",
                    (it["id"], start_s, end_s),
                ).fetchall()
                cong_cnt = conn.execute(
                    "SELECT COUNT(1) AS c FROM congestion_events WHERE intersection_id = ? AND timestamp >= ? AND timestamp <= ?",
                    (it["id"], start_s, end_s),
                ).fetchone()["c"]
                zone_crossings = 0
                if it["zone_id"]:
                    zone_crossings = conn.execute(
                        "SELECT COUNT(1) AS c FROM vehicle_crossings WHERE zone_id = ? AND timestamp >= ? AND timestamp <= ?",
                        (it["zone_id"], start_s, end_s),
                    ).fetchone()["c"]
                total_sig = sum(r["c"] for r in sig_events)
                rec = (
                    "Review green-time split (frequent congestion logged)."
                    if cong_cnt >= 3
                    else ("Collect more signal & camera telemetry before tuning timings." if total_sig == 0 and zone_crossings == 0 else "No timing change suggested based on available records.")
                )
                items.append({
                    "intersectionId": it["id"],
                    "name": it["name"],
                    "zoneId": it["zone_id"],
                    "controllerMode": it["controller_mode"],
                    "signalEvents": total_sig,
                    "congestionEvents": cong_cnt,
                    "zoneVehicleCrossings": zone_crossings,
                    "recommendation": rec,
                    "safetyNote": "Advisory only — does not override live traffic signal state machine.",
                })
        finally:
            conn.close()

    return {
        "classification": "HISTORICAL_DATA_AND_RULE_RECOMMENDATION",
        "period": norm_period,
        "intersections": items,
        "note": "Exact queue length is omitted because cameras lack geometric ground-plane calibration.",
    }


# ============================================================================
# 9. Accident & Anomaly Analytics (Phase 7)
# ============================================================================
def get_incident_analytics(period: str = "30d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    with db._DB_LOCK:
        conn = db._connect()
        try:
            by_cat = conn.execute(
                "SELECT category, status, COUNT(1) AS c FROM phase7_incidents WHERE created_at >= ? AND created_at <= ? GROUP BY category, status",
                (start_s, end_s),
            ).fetchall()
            by_cam = conn.execute(
                "SELECT camera_id, COUNT(1) AS c FROM phase7_incidents WHERE created_at >= ? AND created_at <= ? GROUP BY camera_id ORDER BY c DESC",
                (start_s, end_s),
            ).fetchall()
            by_zone = conn.execute(
                "SELECT COALESCE(zone_id, 'UNLOCATED') AS z, COUNT(1) AS c FROM phase7_incidents WHERE created_at >= ? AND created_at <= ? GROUP BY z ORDER BY c DESC",
                (start_s, end_s),
            ).fetchall()
            total = sum(r["c"] for r in by_cat)
            possible = sum(r["c"] for r in by_cat if r["status"] in ("DETECTED", "PENDING_VERIFICATION", "OPEN", "NEW"))
            verified = sum(r["c"] for r in by_cat if r["status"] in ("VERIFIED", "CONFIRMED", "ACTIVE", "RESOLVED"))
            false_pos = sum(r["c"] for r in by_cat if r["status"] in ("FALSE_POSITIVE", "REJECTED"))
        finally:
            conn.close()

    return {
        "classification": "HISTORICAL_DATA",
        "period": norm_period,
        "totalIncidents": total,
        "possibleDetections": possible,
        "verifiedIncidents": verified,
        "falsePositives": false_pos,
        "byCategoryStatus": [{"category": r["category"], "status": r["status"], "count": r["c"]} for r in by_cat],
        "byCamera": [{"cameraId": r["camera_id"], "count": r["c"]} for r in by_cam],
        "byZone": [{"zoneId": r["z"], "count": r["c"]} for r in by_zone],
        "note": "False positives are strictly excluded from verified accident totals.",
    }


# ============================================================================
# 10. Emergency Response Analytics (Phase 6)
# ============================================================================
def get_emergency_analytics(period: str = "30d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    with db._DB_LOCK:
        conn = db._connect()
        try:
            rows = conn.execute(
                "SELECT status, vehicle_category, created_at, verified_at, completed_at FROM emergency_requests WHERE created_at >= ? AND created_at <= ?",
                (start_s, end_s),
            ).fetchall()
            corridors = conn.execute("SELECT COUNT(1) AS c FROM green_corridors WHERE created_at >= ? AND created_at <= ?", (start_s, end_s)).fetchone()["c"]
        finally:
            conn.close()

    by_status: Dict[str, int] = {}
    ver_secs: List[float] = []
    for r in rows:
        by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        if r["verified_at"] and r["created_at"]:
            try:
                c_dt = datetime.fromisoformat(str(r["created_at"]).replace("Z", "+00:00"))
                v_dt = datetime.fromisoformat(str(r["verified_at"]).replace("Z", "+00:00"))
                ver_secs.append(max(0.0, (v_dt - c_dt).total_seconds()))
            except ValueError:
                pass
    return {
        "classification": "HISTORICAL_DATA",
        "period": norm_period,
        "totalRequests": len(rows),
        "byStatus": by_status,
        "greenCorridorsCount": corridors,
        "avgVerificationSeconds": round(sum(ver_secs) / len(ver_secs), 1) if ver_secs else None,
        "note": "Travel-time improvement claims are omitted without real-world baseline GPS comparisons.",
    }


# ============================================================================
# 11. Predictive Maintenance Analytics (Phase 9)
# ============================================================================
def get_maintenance_analytics(period: str = "7d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    with db._DB_LOCK:
        conn = db._connect()
        try:
            trend = conn.execute(
                """
                SELECT SUBSTR(timestamp, 1, 16) AS bucket,
                       AVG(cpu_percent) AS cpu,
                       AVG(ram_percent) AS ram,
                       AVG(disk_percent) AS disk
                FROM device_health_metrics
                WHERE timestamp >= ? AND timestamp <= ?
                GROUP BY bucket ORDER BY bucket ASC LIMIT 120
                """,
                (start_s, end_s),
            ).fetchall()
            per_dev = conn.execute(
                """
                SELECT device_id, COUNT(1) AS samples, AVG(cpu_percent) AS avg_cpu,
                       MAX(cpu_percent) AS max_cpu, AVG(ram_percent) AS avg_ram, AVG(disk_percent) AS avg_disk
                FROM device_health_metrics
                WHERE timestamp >= ? AND timestamp <= ?
                GROUP BY device_id
                """,
                (start_s, end_s),
            ).fetchall()
            alerts = conn.execute(
                "SELECT severity, category, COUNT(1) AS c FROM maintenance_alerts WHERE timestamp >= ? AND timestamp <= ? GROUP BY severity, category",
                (start_s, end_s),
            ).fetchall()
        finally:
            conn.close()

    return {
        "classification": "HISTORICAL_DATA_REAL_PSUTIL",
        "period": norm_period,
        "resourceTrend": [
            {
                "time": r["bucket"],
                "cpuPercent": round(r["cpu"], 1) if r["cpu"] is not None else None,
                "ramPercent": round(r["ram"], 1) if r["ram"] is not None else None,
                "diskPercent": round(r["disk"], 1) if r["disk"] is not None else None,
            }
            for r in trend
        ],
        "deviceSummaries": [
            {
                "deviceId": r["device_id"],
                "samples": r["samples"],
                "avgCpu": round(r["avg_cpu"], 1) if r["avg_cpu"] is not None else None,
                "maxCpu": round(r["max_cpu"], 1) if r["max_cpu"] is not None else None,
                "avgRam": round(r["avg_ram"], 1) if r["avg_ram"] is not None else None,
                "avgDisk": round(r["avg_disk"], 1) if r["avg_disk"] is not None else None,
            }
            for r in per_dev
        ],
        "alertsBySeverityCategory": [{"severity": r["severity"], "category": r["category"], "count": r["c"]} for r in alerts],
        "note": "Predicted failure dates are intentionally omitted; risk rules are heuristic estimates.",
    }


# ============================================================================
# 12 & 13. AI Model Performance & Federated Learning Analytics (Phase 8)
# ============================================================================
def get_models_and_fl_analytics() -> Dict[str, Any]:
    models = db.list_fl_models()
    rounds = db.list_fl_rounds()
    clients = db.list_fl_clients()
    forecast_models = adb.list_forecast_models(limit=25)
    return {
        "classification": "HISTORICAL_DATA",
        "flModels": [
            {
                "version": m.get("version"),
                "modelName": m.get("modelName"),
                "trainingRound": m.get("trainingRound"),
                "accuracy": m.get("accuracy"),
                "macroPrecision": m.get("macroPrecision"),
                "macroRecall": m.get("macroRecall"),
                "macroF1": m.get("macroF1"),
                "evalSamples": m.get("evalSamples"),
                "inferenceLatencyMs": m.get("inferenceLatencyMs"),
                "deploymentStatus": m.get("deploymentStatus"),
                "createdAt": m.get("createdAt"),
            }
            for m in models
        ],
        "flRoundsCount": len(rounds),
        "flRounds": rounds[:30],
        "flClientsCount": len(clients),
        "flClientsActive": sum(1 for c in clients if c.get("active")),
        "forecastModels": forecast_models,
        "note": "No model improvement is claimed without comparative evaluation metrics across compatible datasets.",
    }


# ============================================================================
# 14. Security Analytics (Phase 10 — RBAC Gated, Zero Secrets)
# ============================================================================
def get_security_analytics(period: str = "30d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    with db._DB_LOCK:
        conn = db._connect()
        try:
            by_cat = conn.execute(
                "SELECT category, COUNT(1) AS c FROM sec_events WHERE timestamp >= ? AND timestamp <= ? GROUP BY category ORDER BY c DESC",
                (start_s, end_s),
            ).fetchall()
            by_sev = conn.execute(
                "SELECT severity, COUNT(1) AS c FROM sec_events WHERE timestamp >= ? AND timestamp <= ? GROUP BY severity",
                (start_s, end_s),
            ).fetchall()
            daily = conn.execute(
                "SELECT SUBSTR(timestamp, 1, 10) AS dy, COUNT(1) AS c FROM sec_events WHERE timestamp >= ? AND timestamp <= ? GROUP BY dy ORDER BY dy ASC",
                (start_s, end_s),
            ).fetchall()
        finally:
            conn.close()
    total = sum(r["c"] for r in by_cat)
    return {
        "classification": "HISTORICAL_DATA",
        "period": norm_period,
        "totalEvents": total,
        "byCategory": [{"category": r["category"], "count": r["c"]} for r in by_cat],
        "bySeverity": {r["severity"]: r["c"] for r in by_sev},
        "dailyTrend": [{"date": r["dy"], "count": r["c"]} for r in daily],
        "note": "Sensitive credentials, tokens, hashes, and passwords are never included in analytics.",
    }


# ============================================================================
# 15. Explainable Cross-Module AI Insights
# ============================================================================
def get_cross_module_insights(period: str = "30d") -> Dict[str, Any]:
    start_s, end_s, norm_period = resolve_date_range(period)
    insights: List[Dict[str, Any]] = []

    with db._DB_LOCK:
        conn = db._connect()
        try:
            # Check 1: Vehicle count vs density score Pearson correlation
            tds = conn.execute(
                "SELECT vehicle_count, density_score FROM traffic_density_samples WHERE timestamp >= ? AND timestamp <= ? LIMIT 400",
                (start_s, end_s),
            ).fetchall()
            if len(tds) >= 5:
                r = _pearson([float(x["vehicle_count"]) for x in tds], [float(x["density_score"]) for x in tds])
                if r is not None:
                    insights.append({
                        "id": "INS-TRAFFIC-DENSITY-CORR",
                        "title": "Vehicle Volume ↔ Density Score Relationship",
                        "modules": ["Edge AI", "Traffic Analytics"],
                        "evidenceQuality": "MODERATE" if len(tds) < 30 else "GOOD",
                        "observationPeriod": f"{start_s[:10]} to {end_s[:10]}",
                        "supportingData": f"Pearson r = {r} across {len(tds)} real density samples.",
                        "explanation": "Observed statistical association between detected vehicle counts and computed density score. Correlation does not prove causation.",
                        "suggestedAction": "Continue collecting multi-day samples across peak and off-peak hours to calibrate thresholds.",
                    })

            # Check 2: Camera error/offline impact on analytics completeness
            cams_total = conn.execute("SELECT COUNT(1) AS c FROM cameras").fetchone()["c"]
            cams_err = conn.execute("SELECT COUNT(1) AS c FROM cameras WHERE status IN ('ERROR','UNAUTHORIZED')").fetchone()["c"]
            if cams_err > 0:
                insights.append({
                    "id": "INS-CAM-COMPLETENESS",
                    "title": "Camera Availability Impacting Analytics Completeness",
                    "modules": ["CCTV", "Traffic Analytics"],
                    "evidenceQuality": "HIGH",
                    "observationPeriod": "Current state",
                    "supportingData": f"{cams_err}/{cams_total} camera(s) reporting ERROR or UNAUTHORIZED.",
                    "explanation": "Disconnected or failing cameras create blind spots in traffic volume and anomaly totals.",
                    "suggestedAction": "Resolve camera connectivity in Camera Management before comparing zone totals.",
                })

            # Check 3: Edge device CPU/RAM pressure vs maintenance alerts
            dhm = conn.execute(
                "SELECT AVG(cpu_percent) AS avg_cpu, MAX(cpu_percent) AS max_cpu, COUNT(1) AS c FROM device_health_metrics WHERE timestamp >= ? AND timestamp <= ?",
                (start_s, end_s),
            ).fetchone()
            if (dhm["c"] or 0) >= 5 and dhm["max_cpu"] is not None:
                if float(dhm["max_cpu"]) >= 85.0:
                    insights.append({
                        "id": "INS-EDGE-CPU-PRESSURE",
                        "title": "Elevated Edge Host CPU Utilization Observed",
                        "modules": ["Predictive Maintenance", "Edge AI"],
                        "evidenceQuality": "GOOD" if dhm["c"] >= 20 else "MODERATE",
                        "observationPeriod": f"{start_s[:10]} to {end_s[:10]}",
                        "supportingData": f"Avg CPU {dhm['avg_cpu']:.1f}%, peak CPU {dhm['max_cpu']:.1f}% across {dhm['c']} psutil samples.",
                        "explanation": "High host CPU spikes may correlate with increased AI inference latency. Correlation does not prove causation.",
                        "suggestedAction": "Monitor Edge AI frame rate limits (ATLAS_AI_MAX_FPS) during sustained high CPU windows.",
                    })

            # Check 4: Road blockages + active incidents
            blk = conn.execute(
                "SELECT COUNT(1) AS c FROM phase7_incidents WHERE created_at >= ? AND created_at <= ? AND UPPER(category) LIKE '%BLOCKAGE%' AND status NOT IN ('FALSE_POSITIVE','REJECTED')",
                (start_s, end_s),
            ).fetchone()["c"]
            if blk > 0:
                insights.append({
                    "id": "INS-BLOCKAGE-CONGESTION",
                    "title": "Road Blockages Recorded During Observation Window",
                    "modules": ["Incidents", "Traffic Management"],
                    "evidenceQuality": "MODERATE",
                    "observationPeriod": f"{start_s[:10]} to {end_s[:10]}",
                    "supportingData": f"{blk} blockage incident record(s) (non-rejected).",
                    "explanation": "Repeated blockages may be associated with elevated congestion in affected zones. Correlation does not prove causation.",
                    "suggestedAction": "Cross-check affected intersections in Traffic Analytics.",
                })
        finally:
            conn.close()

    return {
        "classification": "EXPLAINABLE_STATISTICAL_AND_RULE_INSIGHTS",
        "period": norm_period,
        "insights": insights,
        "disclaimer": "Correlation does not prove causation. Insights are generated only when supporting database records exist.",
    }


# ============================================================================
# 16. Unified Report Builder
# ============================================================================
def build_report(
    report_type: str,
    period: str = "7d",
    camera_id: Optional[str] = None,
    zone_id: Optional[str] = None,
    include_security: bool = False,
) -> Dict[str, Any]:
    rt = report_type.lower()
    if rt in ("traffic", "daily_traffic", "weekly_traffic", "monthly_traffic", "camera_performance"):
        data = get_traffic_analytics(period=period, camera_id=camera_id, zone_id=zone_id)
    elif rt == "intersection":
        data = get_intersection_analytics(period=period)
    elif rt == "incidents":
        data = get_incident_analytics(period=period)
    elif rt == "emergency":
        data = get_emergency_analytics(period=period)
    elif rt == "maintenance":
        data = get_maintenance_analytics(period=period)
    elif rt in ("models", "federated"):
        data = get_models_and_fl_analytics()
    elif rt == "security":
        if not include_security:
            raise PermissionError("Security report requires 'security_events.view' permission.")
        data = get_security_analytics(period=period)
    else:
        data = {
            "readiness": get_data_readiness(),
            "traffic": get_traffic_analytics(period=period, camera_id=camera_id, zone_id=zone_id),
            "intersections": get_intersection_analytics(period=period),
            "incidents": get_incident_analytics(period=period),
            "emergency": get_emergency_analytics(period=period),
            "maintenance": get_maintenance_analytics(period=period),
            "models": get_models_and_fl_analytics(),
            "insights": get_cross_module_insights(period=period),
            "security": get_security_analytics(period=period) if include_security else None,
        }
    return {
        "reportType": rt,
        "period": period,
        "cameraId": camera_id,
        "zoneId": zone_id,
        "generatedAt": _iso(_now_utc()),
        "dataSource": "ATLAS SQLite (Phases 2-11)",
        "data": data,
    }
