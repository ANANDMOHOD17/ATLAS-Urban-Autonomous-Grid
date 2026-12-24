from __future__ import annotations

import atexit
import os
import socket
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..ai.edge_pipeline import EDGE_DEVICE_ID, edge_pipeline
from ..db import database as db
from ..federated.coordinator import fl_coordinator
from ..privacy.shield import privacy_shield
from ..services.video_capture import capture_manager

try:
    import psutil  # type: ignore

    PSUTIL_AVAILABLE = True
except Exception:
    psutil = None  # type: ignore
    PSUTIL_AVAILABLE = False


def _measure_local_loopback_ms() -> Optional[float]:
    t0 = time.perf_counter()
    try:
        with socket.create_connection(("127.0.0.1", int(os.getenv("ATLAS_PORT", "8000"))), timeout=0.4):
            return round((time.perf_counter() - t0) * 1000.0, 2)
    except Exception:
        return None


def _parse_iso_age_sec(iso_ts: Optional[str]) -> Optional[float]:
    if not iso_ts:
        return None
    try:
        dt = datetime.fromisoformat(iso_ts.replace("Z", "+00:00"))
        return max(0.0, (datetime.now(timezone.utc) - dt).total_seconds())
    except Exception:
        return None


def collect_host_metrics() -> Dict[str, Any]:
    """Collects ACTUAL system metrics via psutil. Unsupported sensors return None ('Not Available')."""
    if not PSUTIL_AVAILABLE or psutil is None:
        return {
            "deviceId": EDGE_DEVICE_ID,
            "psutilAvailable": False,
            "cpuPercent": None,
            "ramPercent": None,
            "ramUsedMb": None,
            "ramTotalMb": None,
            "diskPercent": None,
            "diskFreeGb": None,
            "diskTotalGb": None,
            "cpuTempC": None,
            "gpuUtil": None,
            "gpuMemPercent": None,
            "uptimeSec": None,
            "networkLatencyMs": _measure_local_loopback_ms(),
        }

    cpu_pct = round(float(psutil.cpu_percent(interval=None)), 1)
    vm = psutil.virtual_memory()
    disk_root = str(Path.cwd().anchor or Path.cwd())
    du = psutil.disk_usage(disk_root)
    uptime_s = round(max(0.0, time.time() - float(psutil.boot_time())), 1)

    cpu_temp: Optional[float] = None
    if hasattr(psutil, "sensors_temperatures"):
        try:
            temps = psutil.sensors_temperatures()
            if temps:
                first_group = next(iter(temps.values()))
                if first_group:
                    cpu_temp = round(float(first_group[0].current), 1)
        except Exception:
            cpu_temp = None

    return {
        "deviceId": EDGE_DEVICE_ID,
        "psutilAvailable": True,
        "cpuPercent": cpu_pct,
        "ramPercent": round(float(vm.percent), 1),
        "ramUsedMb": round(vm.used / (1024 * 1024), 1),
        "ramTotalMb": round(vm.total / (1024 * 1024), 1),
        "diskPercent": round(float(du.percent), 1),
        "diskFreeGb": round(du.free / (1024**3), 2),
        "diskTotalGb": round(du.total / (1024**3), 2),
        "cpuTempC": cpu_temp,  # Honestly None on Windows without WMI/LibreHardwareMonitor
        "gpuUtil": None,       # Honestly None (CPUExecutionProvider only)
        "gpuMemPercent": None,
        "uptimeSec": uptime_s,
        "networkLatencyMs": _measure_local_loopback_ms(),
    }


def evaluate_camera_health() -> List[Dict[str, Any]]:
    """
    Classifies real camera health (Healthy / Warning / Critical / Offline).
    NEVER reports a camera Healthy just because its DB record exists!
    """
    rows = db.list_cameras()
    live_map = capture_manager.get_all_snapshots()
    out: List[Dict[str, Any]] = []
    for r in rows:
        cid = r["id"]
        if r["camera_type"] == "demo_camera":
            out.append({
                "cameraId": cid,
                "name": r["camera_name"],
                "type": r["camera_type"],
                "zoneId": r["zone_id"],
                "health": "Offline",
                "reason": "Demo 3D Sim reference (not a physical CCTV stream).",
                "fps": 0.0,
                "frameAgeSec": None,
                "lastConnectedAt": r["last_connected_at"],
            })
            continue
        snap = live_map.get(cid)
        if not snap or snap["status"] == "OFFLINE":
            out.append({
                "cameraId": cid,
                "name": r["camera_name"],
                "type": r["camera_type"],
                "zoneId": r["zone_id"],
                "health": "Offline",
                "reason": r.get("last_error") or "Camera stream is disconnected.",
                "fps": 0.0,
                "frameAgeSec": None,
                "lastConnectedAt": r["last_connected_at"],
            })
        elif snap["status"] in ("ERROR", "UNAUTHORIZED"):
            out.append({
                "cameraId": cid,
                "name": r["camera_name"],
                "type": r["camera_type"],
                "zoneId": r["zone_id"],
                "health": "Critical",
                "reason": snap.get("lastError") or f"Stream in {snap['status']} state.",
                "fps": snap.get("fps", 0.0),
                "frameAgeSec": snap.get("lastFrameAgeSeconds"),
                "lastConnectedAt": r["last_connected_at"],
            })
        elif snap.get("lastFrameAgeSeconds") is not None and snap["lastFrameAgeSeconds"] > 4.0:
            out.append({
                "cameraId": cid,
                "name": r["camera_name"],
                "type": r["camera_type"],
                "zoneId": r["zone_id"],
                "health": "Warning",
                "reason": f"Frame delivery delayed ({snap['lastFrameAgeSeconds']}s since last frame).",
                "fps": snap.get("fps", 0.0),
                "frameAgeSec": snap.get("lastFrameAgeSeconds"),
                "lastConnectedAt": r["last_connected_at"],
            })
        else:
            out.append({
                "cameraId": cid,
                "name": r["camera_name"],
                "type": r["camera_type"],
                "zoneId": r["zone_id"],
                "health": "Healthy",
                "reason": "Stream active and delivering frames.",
                "fps": snap.get("fps", 0.0),
                "frameAgeSec": snap.get("lastFrameAgeSeconds"),
                "lastConnectedAt": r["last_connected_at"],
            })
    return out


def assess_device_risk(
    host: Dict[str, Any],
    ai_status: Dict[str, Any],
    privacy_status: Dict[str, Any],
    fl_status: Dict[str, Any],
    cam_health: List[Dict[str, Any]],
    history: List[Dict[str, Any]],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Transparent HEURISTIC RULE-BASED Risk Assessment (NOT a trained ML failure predictor).
    Never invents failure probabilities or predicted failure dates!
    """
    warnings: List[str] = []
    recs: List[Dict[str, Any]] = []
    score = 0

    cpu = host.get("cpuPercent")
    ram = host.get("ramPercent")
    disk = host.get("diskPercent")
    disk_free = host.get("diskFreeGb")
    ai_lat = float(ai_status.get("avgInferenceLatencyMs") or 0.0)

    if cpu is not None and cpu >= float(cfg["cpuWarn"]):
        score += 2
        warnings.append(f"High CPU utilization: {cpu}% (threshold {cfg['cpuWarn']}%)")
        recs.append({"priority": "HIGH", "issue": "Sustained CPU Load", "action": "Lower Edge AI target FPS cap or pause idle camera workers.", "deviceId": EDGE_DEVICE_ID})

    if ram is not None and ram >= float(cfg["ramCrit"]):
        score += 3
        warnings.append(f"Critical RAM utilization: {ram}% (threshold {cfg['ramCrit']}%)")
        recs.append({"priority": "CRITICAL", "issue": "Memory Exhaustion Risk", "action": "Close background processes and inspect active video buffers for leaks.", "deviceId": EDGE_DEVICE_ID})
    elif ram is not None and ram >= float(cfg["ramWarn"]):
        score += 2
        warnings.append(f"Elevated RAM utilization: {ram}% (threshold {cfg['ramWarn']}%)")
        recs.append({"priority": "HIGH", "issue": "High Memory Usage", "action": "Monitor backend RSS and limit concurrent streams.", "deviceId": EDGE_DEVICE_ID})

    if disk is not None and disk >= float(cfg["diskWarn"]):
        score += 2
        warnings.append(f"Disk approaching capacity: {disk}% used ({disk_free} GB free)")
        recs.append({"priority": "HIGH", "issue": "Low Storage Capacity", "action": "Run Phase 3 7-day analytics retention cleanup and remove stale logs.", "deviceId": EDGE_DEVICE_ID})

    if ai_lat >= float(cfg["latencyWarnMs"]):
        score += 1
        warnings.append(f"Elevated AI inference latency: {ai_lat} ms (threshold {cfg['latencyWarnMs']} ms)")
        recs.append({"priority": "MEDIUM", "issue": "Slow Inference Latency", "action": "Verify CPU contention or deploy GPU/OpenVINO/TensorRT edge node.", "deviceId": EDGE_DEVICE_ID})

    # Historical rising RAM trend check (real collected samples only!)
    if len(history) >= 6:
        ram_vals = [h["ramPercent"] for h in history[-6:] if h.get("ramPercent") is not None]
        if len(ram_vals) >= 6 and (ram_vals[-1] - ram_vals[0]) >= 5.0:
            score += 1
            warnings.append(f"Rising RAM trend: +{ram_vals[-1] - ram_vals[0]:.1f}% across last 6 samples")

    # Privacy Shield / Camera errors
    if not privacy_status.get("privacyShieldActive"):
        score += 2
        warnings.append("Privacy Shield reported inactive/error state")
        recs.append({"priority": "CRITICAL", "issue": "Privacy Shield Degraded", "action": "Inspect YuNet/YOLOv8 plate model load status in Privacy Shield tab.", "deviceId": EDGE_DEVICE_ID})

    crit_cams = [c for c in cam_health if c["health"] == "Critical"]
    if crit_cams:
        score += 2
        warnings.append(f"{len(crit_cams)} camera(s) reporting Critical stream health")
        recs.append({"priority": "HIGH", "issue": "Camera Stream Failure", "action": "Investigate network connectivity, RTSP credentials, or camera hardware.", "deviceId": crit_cams[0]["cameraId"]})

    # FL model version drift check
    deployed = fl_status["summary"]["deployedVersion"]
    drifted = [c["id"] for c in fl_status["clients"] if c["active"] and c["currentModelVersion"] != deployed]
    if drifted:
        score += 1
        warnings.append(f"FL model version drift on {len(drifted)} client(s): {', '.join(drifted[:4])}")
        recs.append({"priority": "MEDIUM", "issue": "Model Version Drift", "action": "Re-deploy approved global model version via Phase 8 FL Lab.", "deviceId": drifted[0]})

    level = "CRITICAL" if score >= 5 else "HIGH" if score >= 3 else "MEDIUM" if score >= 1 else "LOW"
    return {
        "deviceId": EDGE_DEVICE_ID,
        "deviceName": "Local ATLAS Edge Host",
        "method": "heuristic-rule-based",
        "methodDisclosure": "Rule-based heuristic risk estimate (NOT a trained ML failure model; no invented failure dates).",
        "riskLevel": level,
        "riskScore": score,
        "warningSigns": warnings,
        "recommendations": recs,
        "supportingMetrics": {
            "cpuPercent": cpu,
            "ramPercent": ram,
            "diskPercent": disk,
            "diskFreeGb": disk_free,
            "cpuTempC": host.get("cpuTempC"),
            "gpuUtil": host.get("gpuUtil"),
            "aiAvgLatencyMs": ai_lat,
        },
        "assessedAt": db.utc_now_iso(),
    }


class PredictiveMaintenanceMonitor:
    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._cooldowns: Dict[str, float] = {}
        self._lock = threading.Lock()
        self._latest_snapshot: Optional[Dict[str, Any]] = None
        atexit.register(self.stop)

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._loop,
            name="atlas-phase9-maintenance-monitor",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while True:
            try:
                self.collect_once()
            except Exception:
                pass
            cfg = db.get_maintenance_config()
            interval = max(10.0, min(120.0, float(cfg.get("intervalSec", 15.0))))
            if self._stop_event.wait(interval):
                break

    def _emit_alert_debounced(self, dedup_key: str, device_id: str, severity: str, category: str, title: str, detail: str, action: str, cooldown_sec: float) -> Optional[Dict[str, Any]]:
        now = time.time()
        with self._lock:
            last = self._cooldowns.get(dedup_key, 0.0)
            if now - last < cooldown_sec:
                return None
            self._cooldowns[dedup_key] = now
        alert = db.insert_maintenance_alert({
            "dedupKey": dedup_key,
            "deviceId": device_id,
            "severity": severity,
            "category": category,
            "title": title,
            "detail": detail,
            "recommendedAction": action,
        })
        db.insert_maintenance_audit("ALERT_CREATED", "health-monitor", "system", f"[{severity}] {title}: {detail}", device_id)
        return alert

    def collect_once(self) -> Dict[str, Any]:
        cfg = db.get_maintenance_config()
        host = collect_host_metrics()
        ai_st = edge_pipeline.get_edge_device_status()
        priv_st = privacy_shield.get_overall_status()
        fl_st = fl_coordinator.get_overview()
        cam_health = evaluate_camera_health()

        # Persist actual host telemetry snapshot
        db.insert_device_metric({
            **host,
            "aiFps": ai_st.get("processingFps"),
            "aiLatencyMs": ai_st.get("avgInferenceLatencyMs"),
            "activeStreams": ai_st.get("activeWorkerCount", 0),
        })
        db.upsert_device_heartbeat(
            EDGE_DEVICE_ID,
            status="ONLINE",
            model_version=fl_st["summary"]["deployedVersion"],
            notes="Local ATLAS Edge Host auto-heartbeat",
        )

        history = db.list_device_metrics(EDGE_DEVICE_ID, limit=60)
        risk = assess_device_risk(host, ai_st, priv_st, fl_st, cam_health, history, cfg)

        cd = float(cfg.get("cooldownSec", 120.0))
        if host.get("ramPercent") is not None and host["ramPercent"] >= float(cfg["ramCrit"]):
            self._emit_alert_debounced(f"ram-crit:{EDGE_DEVICE_ID}", EDGE_DEVICE_ID, "CRITICAL", "MEMORY", "Critical RAM Usage", f"Host RAM at {host['ramPercent']}%", "Close unused desktop apps / limit concurrent camera workers.", cd)
        elif host.get("ramPercent") is not None and host["ramPercent"] >= float(cfg["ramWarn"]):
            self._emit_alert_debounced(f"ram-warn:{EDGE_DEVICE_ID}", EDGE_DEVICE_ID, "HIGH", "MEMORY", "High RAM Usage", f"Host RAM at {host['ramPercent']}%", "Monitor memory trend and cap stream resolution.", cd)
        if host.get("cpuPercent") is not None and host["cpuPercent"] >= float(cfg["cpuWarn"]):
            self._emit_alert_debounced(f"cpu-warn:{EDGE_DEVICE_ID}", EDGE_DEVICE_ID, "HIGH", "CPU", "High CPU Usage", f"Host CPU at {host['cpuPercent']}%", "Lower target FPS on Edge AI workers.", cd)
        if host.get("diskPercent") is not None and host["diskPercent"] >= float(cfg["diskWarn"]):
            self._emit_alert_debounced(f"disk-warn:{EDGE_DEVICE_ID}", EDGE_DEVICE_ID, "HIGH", "STORAGE", "Disk Approaching Capacity", f"Disk {host['diskPercent']}% used ({host['diskFreeGb']} GB free).", "Run retention cleanup on old analytics.", cd)

        # Check stale heartbeats from external devices
        hb_timeout = float(cfg.get("heartbeatTimeoutSec", 60.0))
        stale_devices = []
        for hb in db.list_device_heartbeats():
            age = _parse_iso_age_sec(hb["lastHeartbeatAt"])
            if age is not None and age > hb_timeout:
                stale_devices.append({**hb, "ageSec": round(age, 1), "status": "OFFLINE"})
                self._emit_alert_debounced(f"hb-off:{hb['deviceId']}", hb["deviceId"], "CRITICAL", "CONNECTIVITY", "Device Heartbeat Timeout", f"No heartbeat for {int(age)}s.", "Check device power and network link.", cd)

        snapshot = {
            "host": host,
            "risk": risk,
            "cameraHealth": cam_health,
            "aiHealth": {
                "modelStatus": ai_st["model"]["loadStatus"],
                "modelName": ai_st["model"]["modelName"],
                "processingFps": ai_st["processingFps"],
                "avgLatencyMs": ai_st["avgInferenceLatencyMs"],
                "activeWorkers": ai_st["activeWorkerCount"],
            },
            "flHealth": {
                "deployedVersion": fl_st["summary"]["deployedVersion"],
                "totalClients": fl_st["summary"]["totalClients"],
                "activeClients": fl_st["summary"]["activeClients"],
                "offlineClients": fl_st["summary"]["offlineClients"],
                "versionDriftClients": [
                    c["id"] for c in fl_st["clients"] if c["active"] and c["currentModelVersion"] != fl_st["summary"]["deployedVersion"]
                ],
            },
            "heartbeats": db.list_device_heartbeats(),
            "staleDevices": stale_devices,
            "history": history,
            "alerts": db.list_maintenance_alerts(limit=80),
            "config": cfg,
            "audit": db.list_maintenance_audit(limit=50),
            "timestamp": db.utc_now_iso(),
        }
        with self._lock:
            self._latest_snapshot = snapshot
        return snapshot

    def get_overview(self) -> Dict[str, Any]:
        with self._lock:
            snap = self._latest_snapshot
        if snap is None:
            return self.collect_once()
        # Refresh dynamic alert/heartbeat lists cleanly without re-writing a DB metric row
        snap = dict(snap)
        snap["alerts"] = db.list_maintenance_alerts(limit=80)
        snap["audit"] = db.list_maintenance_audit(limit=50)
        snap["heartbeats"] = db.list_device_heartbeats()
        snap["config"] = db.get_maintenance_config()
        return snap


maintenance_monitor = PredictiveMaintenanceMonitor()
