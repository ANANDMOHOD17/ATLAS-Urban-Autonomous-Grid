from __future__ import annotations

import os
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

import cv2
import numpy as np

from ..db import database as db

try:
    import onnxruntime as ort

    ORT_AVAILABLE = True
except Exception:
    ort = None  # type: ignore
    ORT_AVAILABLE = False

try:
    import psutil  # type: ignore

    PSUTIL_AVAILABLE = True
except Exception:
    psutil = None  # type: ignore
    PSUTIL_AVAILABLE = False

MODELS_DIR = Path(__file__).resolve().parents[2] / "models"
DEFAULT_FACE_MODEL = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
DEFAULT_PLATE_MODEL = MODELS_DIR / "license_plate_yolov8.onnx"

FACE_MODEL_META = {
    "name": "YuNet Face Detector (face_detection_yunet_2023mar.onnx)",
    "version": "2023mar",
    "source": "OpenCV Zoo (opencv/face_detection_yunet)",
    "license": "MIT",
    "purpose": "Face bounding-box detection ONLY (no recognition, no embeddings, no identity DB).",
}
PLATE_MODEL_META = {
    "name": "YOLOv8 License Plate Detector (license_plate_yolov8.onnx)",
    "version": "v1.0-yolov8-single-class",
    "source": "Hugging Face (ml-debi/yolov8-license-plate-detection)",
    "license": "AGPL-3.0 / Community Open Weights (verify before commercial use)",
    "purpose": "License plate region detection ONLY (no OCR, no text extraction, no owner lookup).",
}


def _letterbox(
    image: np.ndarray,
    new_shape: Tuple[int, int] = (640, 640),
    color: Tuple[int, int, int] = (114, 114, 114),
) -> Tuple[np.ndarray, float, Tuple[float, float]]:
    h, w = image.shape[:2]
    r = min(new_shape[0] / h, new_shape[1] / w)
    new_unpad = (int(round(w * r)), int(round(h * r)))
    dw = (new_shape[1] - new_unpad[0]) / 2.0
    dh = (new_shape[0] - new_unpad[1]) / 2.0
    if (w, h) != new_unpad:
        image = cv2.resize(image, new_unpad, interpolation=cv2.INTER_LINEAR)
    top, bottom = int(round(dh - 0.1)), int(round(dh + 0.1))
    left, right = int(round(dw - 0.1)), int(round(dw + 0.1))
    padded = cv2.copyMakeBorder(image, top, bottom, left, right, cv2.BORDER_CONSTANT, value=color)
    return padded, r, (dw, dh)


def _anonymize_region(
    frame: np.ndarray,
    x1: int,
    y1: int,
    x2: int,
    y2: int,
    method: str = "both",
    strength: int = 3,
    pad_ratio: float = 0.14,
) -> bool:
    """Applies irreversible blur/pixelation to a padded region in-place. Returns True if modified."""
    h, w = frame.shape[:2]
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)
    px = int(bw * pad_ratio)
    py = int(bh * pad_ratio)
    cx1 = max(0, x1 - px)
    cy1 = max(0, y1 - py)
    cx2 = min(w, x2 + px)
    cy2 = min(h, y2 + py)
    if cx2 - cx1 < 2 or cy2 - cy1 < 2:
        return False

    roi = frame[cy1:cy2, cx1:cx2]
    rh, rw = roi.shape[:2]
    lvl = max(1, min(5, int(strength)))

    if method in ("pixelate", "both"):
        # Downscale harshly so characters/features cannot be recovered
        blocks = max(3, min(14, 16 - lvl * 2))
        sw = max(2, min(rw, blocks))
        sh = max(2, min(rh, max(2, int(blocks * (rh / max(1, rw))))))
        small = cv2.resize(roi, (sw, sh), interpolation=cv2.INTER_LINEAR)
        roi = cv2.resize(small, (rw, rh), interpolation=cv2.INTER_NEAREST)

    if method in ("blur", "both"):
        k = 11 + lvl * 12  # 23..71 (always odd!)
        if k % 2 == 0:
            k += 1
        k_w = max(3, min(k, rw if rw % 2 == 1 else max(3, rw - 1)))
        k_h = max(3, min(k, rh if rh % 2 == 1 else max(3, rh - 1)))
        roi = cv2.GaussianBlur(roi, (k_w, k_h), 0)
        if lvl >= 3:
            roi = cv2.GaussianBlur(roi, (k_w, k_h), 0)

    frame[cy1:cy2, cx1:cx2] = roi
    return True


def make_failsafe_frame(width: int = 640, height: int = 360, reason: str = "Privacy verification unavailable") -> np.ndarray:
    """
    Fail-safe replacement frame ensuring raw identifiable video is NEVER exposed
    when a privacy detector fails or throws an error.
    """
    w = max(320, min(1280, int(width or 640)))
    h = max(180, min(720, int(height or 360)))
    img = np.zeros((h, w, 3), dtype=np.uint8)
    img[:] = (18, 12, 14)  # Very dark protective slate
    cv2.rectangle(img, (16, 16), (w - 16, h - 16), (60, 70, 220), 2)
    cv2.putText(img, "PRIVACY SHIELD FAIL-SAFE ACTIVE", (32, h // 2 - 18), cv2.FONT_HERSHEY_SIMPLEX, 0.72, (90, 110, 255), 2, cv2.LINE_AA)
    cv2.putText(img, "VIDEO WITHHELD TO PROTECT IDENTITIES", (32, h // 2 + 12), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (220, 228, 240), 1, cv2.LINE_AA)
    safe_reason = (reason or "Processing error")[:72]
    cv2.putText(img, f"Reason: {safe_reason}", (32, h // 2 + 40), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (160, 175, 195), 1, cv2.LINE_AA)
    return img


@dataclass
class CameraPrivacyStats:
    camera_id: str
    status: str = "OFFLINE"  # ACTIVE | WARNING | ERROR | OFFLINE
    frames_processed: int = 0
    faces_anonymized: int = 0
    plates_anonymized: int = 0
    failures: int = 0
    failsafe_frames: int = 0
    last_face_latency_ms: float = 0.0
    last_plate_latency_ms: float = 0.0
    last_total_latency_ms: float = 0.0
    avg_total_latency_ms: float = 0.0
    latency_history: Deque[float] = field(default_factory=lambda: deque(maxlen=40))
    last_error: Optional[str] = None
    last_success_at: Optional[str] = None
    last_audit_ts: float = 0.0
    pending_faces: int = 0
    pending_plates: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "cameraId": self.camera_id,
            "status": self.status,
            "framesProcessed": self.frames_processed,
            "facesAnonymized": self.faces_anonymized,
            "platesAnonymized": self.plates_anonymized,
            "failures": self.failures,
            "failsafeFrames": self.failsafe_frames,
            "lastFaceLatencyMs": round(self.last_face_latency_ms, 2),
            "lastPlateLatencyMs": round(self.last_plate_latency_ms, 2),
            "lastTotalLatencyMs": round(self.last_total_latency_ms, 2),
            "avgTotalLatencyMs": round(self.avg_total_latency_ms, 2),
            "lastError": self.last_error,
            "lastSuccessAt": self.last_success_at,
        }


class PrivacyShieldEngine:
    """
    Singleton local edge Privacy Shield engine.
    - Detects human faces (YuNet) & vehicle license plates (YOLOv8 single-class ONNX).
    - Applies strong irreversible blur/pixelation BEFORE any downstream display/analytics/export.
    - Strictly fail-safe: model/runtime error -> black/warning fail-safe frame (NEVER raw pixels!).
    - Zero recognition, zero embeddings, zero OCR, zero cloud calls, zero raw frame storage.
    """

    def __init__(self) -> None:
        self.face_model_path = Path(os.getenv("ATLAS_FACE_MODEL_PATH", str(DEFAULT_FACE_MODEL)))
        self.plate_model_path = Path(os.getenv("ATLAS_PLATE_MODEL_PATH", str(DEFAULT_PLATE_MODEL)))
        self._face_detector: Any = None
        self._face_input_size: Tuple[int, int] = (0, 0)
        self.face_status: str = "UNLOADED"
        self.face_error: Optional[str] = None

        self._plate_session: Any = None
        self._plate_input_name: Optional[str] = None
        self._plate_input_size: int = 640
        self.plate_status: str = "UNLOADED"
        self.plate_error: Optional[str] = None
        self.plate_provider: str = "NONE"

        self._load_lock = threading.Lock()
        self._face_lock = threading.Lock()
        self._plate_lock = threading.Lock()
        self._stats_lock = threading.RLock()
        self._camera_stats: Dict[str, CameraPrivacyStats] = {}
        self._force_simulate_failure: bool = False  # Test-only flag toggled strictly via Admin diagnostic

    def load_models(self) -> Dict[str, bool]:
        with self._load_lock:
            # 1. YuNet Face Detector (OpenCV Zoo, MIT)
            if self._face_detector is None:
                if not self.face_model_path.exists():
                    self.face_status = "MISSING"
                    self.face_error = f"YuNet face model missing at {self.face_model_path.name}."
                else:
                    try:
                        # Pass raw bytes buffer so Windows Unicode paths (e.g. en-dash '–') never break C++ ONNXImporter
                        model_bytes = np.frombuffer(self.face_model_path.read_bytes(), dtype=np.uint8)
                        self._face_detector = cv2.FaceDetectorYN.create(
                            "onnx", model_bytes, np.empty(0, dtype=np.uint8), (320, 320), 0.55, 0.3, 5000
                        )
                        self._face_input_size = (320, 320)
                        self.face_status = "LOADED"
                        self.face_error = None
                    except Exception as exc:
                        self._face_detector = None
                        self.face_status = "ERROR"
                        self.face_error = f"Failed to load YuNet face detector: {exc}"

            # 2. YOLOv8 License Plate Detector (ONNX Runtime)
            if self._plate_session is None:
                if not ORT_AVAILABLE:
                    self.plate_status = "ERROR"
                    self.plate_error = "onnxruntime is not installed."
                elif not self.plate_model_path.exists():
                    self.plate_status = "MISSING"
                    self.plate_error = f"Plate model missing at {self.plate_model_path.name}."
                else:
                    try:
                        avail = ort.get_available_providers()
                        preferred = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in avail]
                        if not preferred:
                            preferred = ["CPUExecutionProvider"]
                        so = ort.SessionOptions()
                        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                        so.intra_op_num_threads = max(1, min(4, (os.cpu_count() or 2) // 2))
                        sess = ort.InferenceSession(str(self.plate_model_path), sess_options=so, providers=preferred)
                        inp = sess.get_inputs()[0]
                        self._plate_input_name = inp.name
                        if len(inp.shape) == 4 and isinstance(inp.shape[2], int):
                            self._plate_input_size = int(inp.shape[2])
                        provs = sess.get_providers()
                        self.plate_provider = provs[0] if provs else "CPUExecutionProvider"
                        self._plate_session = sess
                        self.plate_status = "LOADED"
                        self.plate_error = None
                    except Exception as exc:
                        self._plate_session = None
                        self.plate_status = "ERROR"
                        self.plate_error = f"Failed to load YOLOv8 plate detector: {exc}"

        return {"face": self.face_status == "LOADED", "plate": self.plate_status == "LOADED"}

    def _detect_faces(self, frame: np.ndarray, conf_thresh: float) -> Tuple[List[Tuple[int, int, int, int]], float]:
        if self._face_detector is None:
            raise RuntimeError(self.face_error or "Face detector not loaded.")
        h, w = frame.shape[:2]
        t0 = time.perf_counter()
        # Run YuNet cleanly at native width capped to 960px for fast laptop CPU speed
        scale = 1.0
        work = frame
        if w > 960:
            scale = 960.0 / float(w)
            work = cv2.resize(frame, (960, max(1, int(h * scale))), interpolation=cv2.INTER_LINEAR)
        wh, ww = work.shape[:2]

        boxes: List[Tuple[int, int, int, int]] = []
        with self._face_lock:
            if self._face_input_size != (ww, wh):
                self._face_detector.setInputSize((ww, wh))
                self._face_input_size = (ww, wh)
            self._face_detector.setScoreThreshold(float(conf_thresh))
            _, faces = self._face_detector.detect(work)

        if faces is not None and len(faces) > 0:
            inv = 1.0 / scale
            for f in faces:
                fx, fy, fw, fh = float(f[0]) * inv, float(f[1]) * inv, float(f[2]) * inv, float(f[3]) * inv
                score = float(f[14]) if len(f) > 14 else 1.0
                if score >= conf_thresh and fw >= 8 and fh >= 8:
                    boxes.append((int(fx), int(fy), int(fx + fw), int(fy + fh)))
        return boxes, (time.perf_counter() - t0) * 1000.0

    def _detect_plates(self, frame: np.ndarray, conf_thresh: float) -> Tuple[List[Tuple[int, int, int, int]], float]:
        if self._plate_session is None:
            raise RuntimeError(self.plate_error or "License plate detector not loaded.")
        orig_h, orig_w = frame.shape[:2]
        t0 = time.perf_counter()
        img_padded, ratio, (dw, dh) = _letterbox(frame, (self._plate_input_size, self._plate_input_size))
        img_rgb = cv2.cvtColor(img_padded, cv2.COLOR_BGR2RGB)
        blob = np.transpose(img_rgb, (2, 0, 1)).astype(np.float32) / 255.0
        blob = np.expand_dims(blob, axis=0)

        with self._plate_lock:
            out = self._plate_session.run(None, {self._plate_input_name: blob})[0]

        if out.ndim == 3:
            out = out[0]
        preds = out.T if out.shape[0] < out.shape[1] else out  # (8400, 5)

        confs = preds[:, 4]
        mask = confs >= float(conf_thresh)
        kept = preds[mask]
        kept_conf = confs[mask]

        xywh_list: List[List[int]] = []
        xyxy_list: List[Tuple[int, int, int, int]] = []
        scores_list: List[float] = []
        for row, sc in zip(kept, kept_conf):
            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            x1 = max(0, min(orig_w, int((cx - bw / 2.0 - dw) / ratio)))
            y1 = max(0, min(orig_h, int((cy - bh / 2.0 - dh) / ratio)))
            x2 = max(0, min(orig_w, int((cx + bw / 2.0 - dw) / ratio)))
            y2 = max(0, min(orig_h, int((cy + bh / 2.0 - dh) / ratio)))
            if x2 - x1 >= 6 and y2 - y1 >= 4:
                xywh_list.append([x1, y1, x2 - x1, y2 - y1])
                xyxy_list.append((x1, y1, x2, y2))
                scores_list.append(float(sc))

        boxes: List[Tuple[int, int, int, int]] = []
        if xywh_list:
            idxs = cv2.dnn.NMSBoxes(xywh_list, scores_list, float(conf_thresh), 0.45)
            if len(idxs) > 0:
                for i in np.array(idxs).flatten().tolist():
                    boxes.append(xyxy_list[i])

        return boxes, (time.perf_counter() - t0) * 1000.0

    def _get_stats(self, camera_id: str) -> CameraPrivacyStats:
        with self._stats_lock:
            st = self._camera_stats.get(camera_id)
            if st is None:
                st = CameraPrivacyStats(camera_id=camera_id)
                self._camera_stats[camera_id] = st
            return st

    def mark_camera_offline(self, camera_id: str) -> None:
        with self._stats_lock:
            st = self._camera_stats.get(camera_id)
            if st:
                st.status = "OFFLINE"

    def protect_frame(
        self,
        frame: np.ndarray,
        camera_id: str = "GLOBAL",
        config_override: Optional[Dict[str, Any]] = None,
    ) -> Tuple[np.ndarray, Dict[str, Any]]:
        """
        Detects & anonymizes faces + license plates in-place BEFORE returning frame.
        On ANY model/processing error with fail-safe enabled, returns a dark protective
        fail-safe frame — NEVER the unblurred original frame!
        """
        if frame is None or getattr(frame, "size", 0) == 0:
            st = self._get_stats(camera_id)
            with self._stats_lock:
                st.status = "ERROR"
                st.failures += 1
                st.failsafe_frames += 1
                st.last_error = "Invalid or empty video frame."
            return make_failsafe_frame(reason="Invalid video frame"), {
                "privacyShieldActive": False,
                "status": "ERROR",
                "failSafeTriggered": True,
                "facesAnonymized": 0,
                "platesAnonymized": 0,
                "totalLatencyMs": 0.0,
            }

        cfg = config_override or db.get_privacy_config(camera_id)
        face_enabled = bool(cfg.get("faceEnabled", True))
        plate_enabled = bool(cfg.get("plateEnabled", True))
        method = str(cfg.get("method", "both"))
        strength = int(cfg.get("blurStrength", 3))
        face_conf = float(cfg.get("faceConfThreshold", 0.55))
        plate_conf = float(cfg.get("plateConfThreshold", 0.25))
        fail_safe = bool(cfg.get("failSafeEnabled", True))

        h, w = frame.shape[:2]
        st = self._get_stats(camera_id)

        # Ensure models are loaded if protection is enabled
        if face_enabled or plate_enabled:
            self.load_models()

        t_total_start = time.perf_counter()
        faces_count = 0
        plates_count = 0
        face_ms = 0.0
        plate_ms = 0.0
        err_msg: Optional[str] = None

        try:
            if self._force_simulate_failure:
                raise RuntimeError("Simulated Privacy Shield failure diagnostic active.")

            if face_enabled and self.face_status != "LOADED":
                raise RuntimeError(self.face_error or f"Face detector unavailable ({self.face_status}).")
            if plate_enabled and self.plate_status != "LOADED":
                raise RuntimeError(self.plate_error or f"Plate detector unavailable ({self.plate_status}).")

            protected = frame.copy()

            if face_enabled:
                face_boxes, face_ms = self._detect_faces(protected, face_conf)
                for bx1, by1, bx2, by2 in face_boxes:
                    if _anonymize_region(protected, bx1, by1, bx2, by2, method=method, strength=strength, pad_ratio=0.18):
                        faces_count += 1

            if plate_enabled:
                plate_boxes, plate_ms = self._detect_plates(protected, plate_conf)
                for bx1, by1, bx2, by2 in plate_boxes:
                    if _anonymize_region(protected, bx1, by1, bx2, by2, method=method, strength=strength, pad_ratio=0.15):
                        plates_count += 1

            total_ms = (time.perf_counter() - t_total_start) * 1000.0
            now = time.time()
            now_iso = db.utc_now_iso()
            st_code = "ACTIVE" if (face_enabled and plate_enabled) else "WARNING"

            with self._stats_lock:
                st.status = st_code
                st.frames_processed += 1
                st.faces_anonymized += faces_count
                st.plates_anonymized += plates_count
                st.pending_faces += faces_count
                st.pending_plates += plates_count
                st.last_face_latency_ms = face_ms
                st.last_plate_latency_ms = plate_ms
                st.last_total_latency_ms = total_ms
                st.latency_history.append(total_ms)
                st.avg_total_latency_ms = sum(st.latency_history) / len(st.latency_history)
                st.last_error = None
                st.last_success_at = now_iso

                should_log = (
                    (st.pending_faces > 0 or st.pending_plates > 0)
                    and (now - st.last_audit_ts >= 5.0)
                )
                logged_f = st.pending_faces
                logged_p = st.pending_plates
                if should_log:
                    st.last_audit_ts = now
                    st.pending_faces = 0
                    st.pending_plates = 0

            if should_log:
                db.insert_privacy_audit_event(
                    camera_id=camera_id,
                    event_type="ANONYMIZED",
                    faces_anonymized=logged_f,
                    plates_anonymized=logged_p,
                    status=st_code,
                    error_detail=None,
                    model_version=f"yunet-{FACE_MODEL_META['version']}+plate-{PLATE_MODEL_META['version']}",
                    actor="privacy-shield",
                    role="system",
                )

            return protected, {
                "privacyShieldActive": face_enabled or plate_enabled,
                "status": st_code,
                "failSafeTriggered": False,
                "facesAnonymized": faces_count,
                "platesAnonymized": plates_count,
                "faceLatencyMs": round(face_ms, 2),
                "plateLatencyMs": round(plate_ms, 2),
                "totalLatencyMs": round(total_ms, 2),
                "faceEnabled": face_enabled,
                "plateEnabled": plate_enabled,
                "method": method,
            }
        except Exception as exc:
            err_msg = str(exc)
            now = time.time()
            with self._stats_lock:
                st.status = "ERROR"
                st.failures += 1
                st.last_error = err_msg
                if fail_safe:
                    st.failsafe_frames += 1
                should_log = now - st.last_audit_ts >= 4.0
                if should_log:
                    st.last_audit_ts = now

            if should_log:
                db.insert_privacy_audit_event(
                    camera_id=camera_id,
                    event_type="FAILSAFE_TRIGGERED" if fail_safe else "MODEL_ERROR",
                    faces_anonymized=0,
                    plates_anonymized=0,
                    status="ERROR",
                    error_detail=err_msg,
                    model_version=f"yunet-{FACE_MODEL_META['version']}+plate-{PLATE_MODEL_META['version']}",
                    actor="privacy-shield",
                    role="system",
                )

            # STRICT FAIL-SAFE: Never return unblurred raw frame when privacy fails!
            safe_out = make_failsafe_frame(w, h, reason=err_msg)
            return safe_out, {
                "privacyShieldActive": False,
                "status": "ERROR",
                "failSafeTriggered": True,
                "lastError": err_msg,
                "facesAnonymized": 0,
                "platesAnonymized": 0,
                "totalLatencyMs": round((time.perf_counter() - t_total_start) * 1000.0, 2),
            }

    def get_overall_status(self) -> Dict[str, Any]:
        with self._stats_lock:
            cam_list = [s.to_dict() for s in self._camera_stats.values()]

        active_cams = [c for c in cam_list if c["status"] in ("ACTIVE", "WARNING")]
        err_cams = [c for c in cam_list if c["status"] == "ERROR"]
        total_faces = sum(c["facesAnonymized"] for c in cam_list)
        total_plates = sum(c["platesAnonymized"] for c in cam_list)
        total_failures = sum(c["failures"] for c in cam_list)
        total_failsafe = sum(c["failsafeFrames"] for c in cam_list)
        avg_lat = (
            round(sum(c["avgTotalLatencyMs"] for c in active_cams) / len(active_cams), 2)
            if active_cams
            else 0.0
        )
        last_ok = max((c["lastSuccessAt"] for c in cam_list if c["lastSuccessAt"]), default=None)

        if self.face_status in ("ERROR", "MISSING") or self.plate_status in ("ERROR", "MISSING") or err_cams:
            overall = "ERROR"
        elif any(c["status"] == "WARNING" for c in cam_list):
            overall = "WARNING"
        elif active_cams:
            overall = "ACTIVE"
        elif self.face_status == "LOADED" and self.plate_status == "LOADED":
            overall = "ACTIVE"
        else:
            overall = "OFFLINE"

        cpu_pct = None
        ram_pct = None
        if PSUTIL_AVAILABLE and psutil is not None:
            try:
                cpu_pct = round(float(psutil.cpu_percent(interval=None)), 1)
                ram_pct = round(float(psutil.virtual_memory().percent), 1)
            except Exception:
                pass

        return {
            "overallStatus": overall,
            "privacyShieldActive": self.face_status == "LOADED" and self.plate_status == "LOADED" and not self._force_simulate_failure,
            "protectedCameraCount": len(active_cams),
            "errorCameraCount": len(err_cams),
            "totalFacesAnonymized": total_faces,
            "totalPlatesAnonymized": total_plates,
            "totalFailures": total_failures,
            "totalFailsafeFrames": total_failsafe,
            "avgLatencyMs": avg_lat,
            "lastSuccessAt": last_ok,
            "simulatedFailureActive": self._force_simulate_failure,
            "models": {
                "face": {
                    **FACE_MODEL_META,
                    "loadStatus": self.face_status,
                    "lastError": self.face_error,
                    "sizeKb": round(self.face_model_path.stat().st_size / 1024, 1) if self.face_model_path.exists() else None,
                    "executionProvider": "OpenCV FaceDetectorYN (CPU)",
                    "gpuAccelerated": False,
                },
                "plate": {
                    **PLATE_MODEL_META,
                    "loadStatus": self.plate_status,
                    "lastError": self.plate_error,
                    "sizeMb": round(self.plate_model_path.stat().st_size / (1024 * 1024), 2) if self.plate_model_path.exists() else None,
                    "executionProvider": self.plate_provider,
                    "gpuAccelerated": self.plate_provider in ("CUDAExecutionProvider", "TensorrtExecutionProvider"),
                },
            },
            "system": {
                "cpuPercent": cpu_pct,
                "ramPercent": ram_pct,
                "gpuAvailable": False,
                "localEdgeProcessing": True,
                "rawVideoStored": False,
                "faceRecognitionEnabled": False,
                "plateOcrEnabled": False,
            },
            "cameras": cam_list,
            "disclaimer": (
                "No object detector is 100% accurate. Small, distant, heavily occluded, or motion-blurred "
                "faces and number plates can occasionally be missed."
            ),
            "timestamp": db.utc_now_iso(),
        }


privacy_shield = PrivacyShieldEngine()
