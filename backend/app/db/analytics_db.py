"""Phase 12 Analytics SQLite Storage & Performance Index Module.

Creates only Phase 12 tables (`an_forecast_models`, `an_report_history`) and
non-destructive read indexes on existing Phases 3-10 tables so historical
aggregations remain fast without altering existing schemas.
"""
from __future__ import annotations

import json
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from . import database as base_db


def _iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def init_analytics_db() -> None:
    """Create Phase 12 tables and non-destructive performance indexes idempotently."""
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS an_forecast_models (
                    model_id TEXT PRIMARY KEY,
                    camera_id TEXT NOT NULL,
                    method TEXT NOT NULL,
                    horizon_minutes INTEGER NOT NULL,
                    train_samples INTEGER NOT NULL,
                    test_samples INTEGER NOT NULL,
                    mae REAL NULL,
                    rmse REAL NULL,
                    mape REAL NULL,
                    baseline_mae REAL NULL,
                    beats_baseline INTEGER NOT NULL DEFAULT 0,
                    data_from TEXT NULL,
                    data_to TEXT NULL,
                    params_json TEXT NOT NULL DEFAULT '{}',
                    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'ARCHIVED', 'ROLLED_BACK')),
                    trained_by TEXT NOT NULL DEFAULT 'system',
                    trained_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_an_fm_cam ON an_forecast_models(camera_id, horizon_minutes, trained_at DESC);

                CREATE TABLE IF NOT EXISTS an_report_history (
                    report_id TEXT PRIMARY KEY,
                    report_type TEXT NOT NULL,
                    period TEXT NOT NULL,
                    camera_id TEXT NULL,
                    zone_id TEXT NULL,
                    row_count INTEGER NOT NULL DEFAULT 0,
                    generated_by TEXT NOT NULL,
                    generated_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_an_rep_ts ON an_report_history(generated_at DESC);

                -- Non-destructive read indexes on existing source tables
                CREATE INDEX IF NOT EXISTS idx_vc_ts ON vehicle_crossings(timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_vc_cam_ts ON vehicle_crossings(camera_id, timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_tds_ts ON traffic_density_samples(timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_tds_cam_ts ON traffic_density_samples(camera_id, timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_sig_ts ON signal_event_history(timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_p7_ts ON phase7_incidents(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_dhm_dev_ts ON device_health_metrics(device_id, timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_sec_ts ON sec_events(timestamp DESC);
                """
            )
            conn.commit()
        finally:
            conn.close()


def save_forecast_model(record: Dict[str, Any]) -> Dict[str, Any]:
    mid = f"FM-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(2).upper()}"
    now = _iso()
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            # Archive previous active model for same camera+horizon
            conn.execute(
                "UPDATE an_forecast_models SET status = 'ARCHIVED' WHERE camera_id = ? AND horizon_minutes = ? AND status = 'ACTIVE'",
                (record["cameraId"], record["horizonMinutes"]),
            )
            conn.execute(
                """
                INSERT INTO an_forecast_models
                (model_id, camera_id, method, horizon_minutes, train_samples, test_samples,
                 mae, rmse, mape, baseline_mae, beats_baseline, data_from, data_to,
                 params_json, status, trained_by, trained_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
                """,
                (
                    mid,
                    record["cameraId"],
                    record["method"],
                    record["horizonMinutes"],
                    record["trainSamples"],
                    record["testSamples"],
                    record.get("mae"),
                    record.get("rmse"),
                    record.get("mape"),
                    record.get("baselineMae"),
                    1 if record.get("beatsBaseline") else 0,
                    record.get("dataFrom"),
                    record.get("dataTo"),
                    json.dumps(record.get("params", {})),
                    record.get("trainedBy", "system"),
                    now,
                ),
            )
            conn.commit()
            return {"modelId": mid, **record, "status": "ACTIVE", "trainedAt": now}
        finally:
            conn.close()


def list_forecast_models(camera_id: Optional[str] = None, limit: int = 40) -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            if camera_id and camera_id != "ALL":
                rows = conn.execute(
                    "SELECT * FROM an_forecast_models WHERE camera_id = ? ORDER BY trained_at DESC LIMIT ?",
                    (camera_id, max(1, min(limit, 100))),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM an_forecast_models ORDER BY trained_at DESC LIMIT ?",
                    (max(1, min(limit, 100)),),
                ).fetchall()
            return [
                {
                    "modelId": r["model_id"],
                    "cameraId": r["camera_id"],
                    "method": r["method"],
                    "horizonMinutes": r["horizon_minutes"],
                    "trainSamples": r["train_samples"],
                    "testSamples": r["test_samples"],
                    "mae": r["mae"],
                    "rmse": r["rmse"],
                    "mape": r["mape"],
                    "baselineMae": r["baseline_mae"],
                    "beatsBaseline": bool(r["beats_baseline"]),
                    "dataFrom": r["data_from"],
                    "dataTo": r["data_to"],
                    "params": json.loads(r["params_json"] or "{}"),
                    "status": r["status"],
                    "trainedBy": r["trained_by"],
                    "trainedAt": r["trained_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()


def rollback_forecast_model(model_id: str) -> Optional[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            row = conn.execute("SELECT * FROM an_forecast_models WHERE model_id = ?", (model_id,)).fetchone()
            if not row:
                return None
            conn.execute(
                "UPDATE an_forecast_models SET status = 'ROLLED_BACK' WHERE model_id = ?",
                (model_id,),
            )
            prev = conn.execute(
                """
                SELECT model_id FROM an_forecast_models
                WHERE camera_id = ? AND horizon_minutes = ? AND status = 'ARCHIVED'
                ORDER BY trained_at DESC LIMIT 1
                """,
                (row["camera_id"], row["horizon_minutes"]),
            ).fetchone()
            restored = None
            if prev:
                conn.execute("UPDATE an_forecast_models SET status = 'ACTIVE' WHERE model_id = ?", (prev["model_id"],))
                restored = prev["model_id"]
            conn.commit()
            return {"rolledBackModelId": model_id, "restoredModelId": restored}
        finally:
            conn.close()


def record_report_generation(report_type: str, period: str, camera_id: Optional[str], zone_id: Optional[str], row_count: int, actor: str) -> str:
    rid = f"REP-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{secrets.token_hex(2).upper()}"
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            conn.execute(
                """
                INSERT INTO an_report_history (report_id, report_type, period, camera_id, zone_id, row_count, generated_by, generated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (rid, report_type, period, camera_id, zone_id, row_count, actor, _iso()),
            )
            conn.commit()
            return rid
        finally:
            conn.close()


def list_report_history(limit: int = 30) -> List[Dict[str, Any]]:
    with base_db._DB_LOCK:
        conn = base_db._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM an_report_history ORDER BY generated_at DESC LIMIT ?",
                (max(1, min(limit, 100)),),
            ).fetchall()
            return [
                {
                    "reportId": r["report_id"],
                    "reportType": r["report_type"],
                    "period": r["period"],
                    "cameraId": r["camera_id"],
                    "zoneId": r["zone_id"],
                    "rowCount": r["row_count"],
                    "generatedBy": r["generated_by"],
                    "generatedAt": r["generated_at"],
                }
                for r in rows
            ]
        finally:
            conn.close()
