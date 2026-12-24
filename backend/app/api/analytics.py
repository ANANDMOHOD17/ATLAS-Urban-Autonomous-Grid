"""Phase 12 Advanced Analytics, AI Insights & Predictive Traffic Intelligence Router."""
from __future__ import annotations

import csv
import io
import json
from typing import Any, Dict, Literal, Optional, Set

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from ..analytics import engine as ae
from ..db import analytics_db as adb
from ..db import database as db
from ..security.auth import get_current_user, require_permission

analytics_router = APIRouter(prefix="/api/analytics", tags=["Phase 12 Advanced Analytics & Forecasting"])


def _perms(user: Dict[str, Any]) -> Set[str]:
    return set(db.get_effective_permissions(str(user.get("role", "viewer"))))


def _audit(req: Request, user: Dict[str, Any], action: str, resource: str, res_id: str, detail: str) -> None:
    db.append_audit_chain(
        actor=str(user.get("sub", "unknown")),
        role=str(user.get("role", "unknown")),
        action=action,
        resource=resource,
        resource_id=res_id,
        result="SUCCESS",
        request_id=getattr(req.state, "request_id", ""),
        source_ip=req.client.host if req.client else "",
        detail=detail,
    )


def _csv_safe(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


class ForecastTrainRequest(BaseModel):
    cameraId: str = Field(default="ALL", max_length=40)
    horizonMinutes: Literal[15, 30, 60] = 30
    method: Literal["SMA", "EXP_SMOOTHING", "NAIVE"] = "EXP_SMOOTHING"
    persistModel: bool = True


class ReportGenerateRequest(BaseModel):
    reportType: Literal[
        "overall", "daily_traffic", "weekly_traffic", "monthly_traffic",
        "camera_performance", "intersection", "incidents", "emergency",
        "maintenance", "models", "federated", "security",
    ] = "overall"
    period: Literal["24h", "7d", "30d", "90d", "custom"] = "7d"
    cameraId: Optional[str] = Field(default=None, max_length=40)
    zoneId: Optional[str] = Field(default=None, max_length=24)


@analytics_router.get("/readiness")
def readiness(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return ae.get_data_readiness()


@analytics_router.get("/traffic")
def traffic(
    period: str = Query(default="7d"),
    dateFrom: Optional[str] = Query(default=None),
    dateTo: Optional[str] = Query(default=None),
    cameraId: Optional[str] = Query(default=None),
    zoneId: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(require_permission("traffic.view")),
) -> Dict[str, Any]:
    return ae.get_traffic_analytics(period=period, date_from=dateFrom, date_to=dateTo, camera_id=cameraId, zone_id=zoneId)


@analytics_router.get("/peaks")
def peaks(
    period: str = Query(default="30d"),
    zoneId: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(require_permission("traffic.view")),
) -> Dict[str, Any]:
    return ae.get_peak_patterns(period=period, zone_id=zoneId)


@analytics_router.get("/forecast")
def forecast(
    cameraId: str = Query(default="ALL"),
    horizonMinutes: int = Query(default=30),
    method: str = Query(default="EXP_SMOOTHING"),
    user: Dict[str, Any] = Depends(require_permission("traffic.view")),
) -> Dict[str, Any]:
    return ae.run_traffic_forecast(camera_id=cameraId, horizon_minutes=horizonMinutes, method=method, persist_model=False)


@analytics_router.post("/forecast/train")
def train_forecast(
    body: ForecastTrainRequest,
    request: Request,
    user: Dict[str, Any] = Depends(require_permission("ai_models.train")),
) -> Dict[str, Any]:
    res = ae.run_traffic_forecast(
        camera_id=body.cameraId,
        horizon_minutes=body.horizonMinutes,
        method=body.method,
        persist_model=body.persistModel,
        trained_by=str(user.get("sub", "unknown")),
    )
    if res["status"] == "OK":
        _audit(
            request, user, "analytics.forecast.train", "an_forecast_models",
            str((res.get("modelVersion") or {}).get("modelId", body.cameraId)),
            f"method={body.method}, horizon={body.horizonMinutes}m, mae={(res.get('evaluation') or {}).get('mae')}.",
        )
    return res


@analytics_router.get("/forecast/models")
def forecast_models(
    cameraId: str = Query(default="ALL"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return {"models": adb.list_forecast_models(camera_id=cameraId)}


@analytics_router.post("/forecast/models/{model_id}/rollback")
def rollback_model(
    model_id: str,
    request: Request,
    user: Dict[str, Any] = Depends(require_permission("ai_models.deploy")),
) -> Dict[str, Any]:
    res = adb.rollback_forecast_model(model_id)
    if not res:
        raise HTTPException(status_code=404, detail=f"Forecast model '{model_id}' not found.")
    _audit(request, user, "analytics.forecast.rollback", "an_forecast_models", model_id, f"Restored={res.get('restoredModelId')}.")
    return res


@analytics_router.get("/congestion-risk")
def congestion_risk(
    cameraId: Optional[str] = Query(default=None),
    zoneId: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(require_permission("traffic.view")),
) -> Dict[str, Any]:
    return ae.get_congestion_risk(camera_id=cameraId, zone_id=zoneId)


@analytics_router.get("/intersections")
def intersections(
    period: str = Query(default="7d"),
    user: Dict[str, Any] = Depends(require_permission("traffic.view")),
) -> Dict[str, Any]:
    return ae.get_intersection_analytics(period=period)


@analytics_router.get("/incidents")
def incidents(
    period: str = Query(default="30d"),
    user: Dict[str, Any] = Depends(require_permission("incidents.view")),
) -> Dict[str, Any]:
    return ae.get_incident_analytics(period=period)


@analytics_router.get("/emergency")
def emergency(
    period: str = Query(default="30d"),
    user: Dict[str, Any] = Depends(require_permission("incidents.view")),
) -> Dict[str, Any]:
    return ae.get_emergency_analytics(period=period)


@analytics_router.get("/maintenance")
def maintenance(
    period: str = Query(default="7d"),
    user: Dict[str, Any] = Depends(require_permission("maintenance.view")),
) -> Dict[str, Any]:
    return ae.get_maintenance_analytics(period=period)


@analytics_router.get("/models")
def models_and_fl(user: Dict[str, Any] = Depends(require_permission("ai_models.view"))) -> Dict[str, Any]:
    return ae.get_models_and_fl_analytics()


@analytics_router.get("/security")
def security(
    period: str = Query(default="30d"),
    user: Dict[str, Any] = Depends(require_permission("security_events.view")),
) -> Dict[str, Any]:
    return ae.get_security_analytics(period=period)


@analytics_router.get("/insights")
def insights(
    period: str = Query(default="30d"),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    return ae.get_cross_module_insights(period=period)


@analytics_router.post("/reports/generate")
def generate_report(
    body: ReportGenerateRequest,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Dict[str, Any]:
    perms = _perms(user)
    include_sec = "security_events.view" in perms
    if body.reportType == "security" and not include_sec:
        raise HTTPException(status_code=403, detail="Security analytics report requires 'security_events.view' permission.")
    try:
        rep = ae.build_report(
            body.reportType,
            period=body.period,
            camera_id=body.cameraId,
            zone_id=body.zoneId,
            include_security=include_sec,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    rid = adb.record_report_generation(body.reportType, body.period, body.cameraId, body.zoneId, 1, str(user.get("sub", "unknown")))
    rep["reportId"] = rid
    _audit(request, user, "analytics.report.generate", "an_report_history", rid, f"type={body.reportType}, period={body.period}.")
    return rep


@analytics_router.get("/reports/history")
def report_history(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    return {"history": adb.list_report_history()}


@analytics_router.get("/reports/export.csv")
def export_analytics_csv(
    request: Request,
    reportType: str = Query(default="overall"),
    period: str = Query(default="7d"),
    cameraId: Optional[str] = Query(default=None),
    zoneId: Optional[str] = Query(default=None),
    user: Dict[str, Any] = Depends(get_current_user),
) -> Response:
    perms = _perms(user)
    include_sec = "security_events.view" in perms
    if reportType.lower() == "security" and not include_sec:
        raise HTTPException(status_code=403, detail="Security analytics report requires 'security_events.view' permission.")
    rep = ae.build_report(reportType, period=period, camera_id=cameraId, zone_id=zoneId, include_security=include_sec)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["section", "metric", "value"])
    w.writerow(["meta", "reportType", _csv_safe(rep["reportType"])])
    w.writerow(["meta", "period", _csv_safe(rep["period"])])
    w.writerow(["meta", "generatedAt", _csv_safe(rep["generatedAt"])])
    w.writerow(["meta", "dataSource", _csv_safe(rep["dataSource"])])

    def _flatten(prefix: str, obj: Any) -> None:
        if isinstance(obj, dict):
            for k, v in obj.items():
                if isinstance(v, (dict, list)):
                    _flatten(f"{prefix}.{k}" if prefix else k, v)
                else:
                    w.writerow([_csv_safe(prefix or "root"), _csv_safe(k), _csv_safe(v)])
        elif isinstance(obj, list):
            w.writerow([_csv_safe(prefix), "count", len(obj)])
            for idx, item in enumerate(obj[:50]):
                if isinstance(item, dict):
                    w.writerow([_csv_safe(f"{prefix}[{idx}]"), "record", _csv_safe(json.dumps(item))])
                else:
                    w.writerow([_csv_safe(f"{prefix}[{idx}]"), "value", _csv_safe(item)])

    _flatten("", rep["data"])
    _audit(request, user, "analytics.report.export_csv", "an_report_history", reportType, f"period={period}")
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=atlas_analytics_{reportType}.csv", "Cache-Control": "no-store"},
    )
