from __future__ import annotations

import os
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import cv2
import numpy as np

try:
    import onnxruntime as ort

    ORT_AVAILABLE = True
except Exception:
    ort = None  # type: ignore
    ORT_AVAILABLE = False

EMERGENCY_CATEGORIES: Tuple[str, ...] = (
    "ambulance",
    "fire_brigade",
    "police_vehicle",
    "other_emergency",
)

DEFAULT_EMERGENCY_MODEL = Path(__file__).resolve().parents[2] / "models" / "emergency_vehicle_yolov8.onnx"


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


class EmergencyVehicleDetector:
    """
    Honest, pluggable ONNX emergency-vehicle detector.
    - Phase 3's standard COCO yolov8n.onnx does NOT include ambulance, fire_brigade, or police classes.
    - NEVER classifies white vans or generic cars/trucks as ambulances!
    - Automatically activates when a custom-trained ONNX model is placed at
      backend/models/emergency_vehicle_yolov8.onnx (or ATLAS_EMERGENCY_MODEL_PATH).
    - Deduplicates alerts per (camera_id, track_id) so the same vehicle is not re-alerted every frame.
    """

    def __init__(self) -> None:
        env_p = os.getenv("ATLAS_EMERGENCY_MODEL_PATH", "").strip()
        self.model_path = Path(env_p) if env_p else DEFAULT_EMERGENCY_MODEL
        self.session: Any = None
        self.input_name: Optional[str] = None
        self.input_size: int = 640
        self.status: str = "CUSTOM_MODEL_NOT_INSTALLED"
        self.last_error: Optional[str] = None
        self.execution_provider: str = "NONE"
        self._lock = threading.Lock()
        self._alerted_keys: Set[str] = set()

    def try_load(self) -> bool:
        with self._lock:
            if self.session is not None:
                return True
            if not self.model_path.exists():
                self.status = "CUSTOM_MODEL_NOT_INSTALLED"
                self.last_error = (
                    f"No custom emergency-vehicle ONNX model found at {self.model_path.name}. "
                    "Phase 3 COCO yolov8n.onnx cannot distinguish ambulance, fire brigade, or police vehicles."
                )
                return False
            if not ORT_AVAILABLE:
                self.status = "ERROR"
                self.last_error = "onnxruntime is not installed."
                return False
            try:
                sess = ort.InferenceSession(str(self.model_path), providers=["CPUExecutionProvider"])
                inp = sess.get_inputs()[0]
                self.input_name = inp.name
                if len(inp.shape) == 4 and isinstance(inp.shape[2], int):
                    self.input_size = int(inp.shape[2])
                self.execution_provider = sess.get_providers()[0]
                self.session = sess
                self.status = "LOADED"
                self.last_error = None
                return True
            except Exception as exc:
                self.status = "ERROR"
                self.last_error = f"Failed to load custom emergency detector: {exc}"
                return False

    def detect_frame(
        self,
        frame_bgr: np.ndarray,
        camera_id: str,
        conf_threshold: float = 0.45,
    ) -> Tuple[List[Dict[str, Any]], float]:
        """Runs custom ONNX inference ONLY when a verified model is installed. Returns ([], 0) otherwise."""
        if not self.try_load() or self.session is None:
            return [], 0.0
        t0 = time.perf_counter()
        orig_h, orig_w = frame_bgr.shape[:2]
        padded, ratio, (dw, dh) = _letterbox(frame_bgr, (self.input_size, self.input_size))
        blob = np.expand_dims(
            np.transpose(cv2.cvtColor(padded, cv2.COLOR_BGR2RGB), (2, 0, 1)).astype(np.float32) / 255.0,
            axis=0,
        )
        out = self.session.run(None, {self.input_name: blob})[0]
        if out.ndim == 3:
            out = out[0]
        preds = out.T if out.shape[0] < out.shape[1] else out

        num_cls = max(0, preds.shape[1] - 4)
        cls_names = list(EMERGENCY_CATEGORIES)[:num_cls]
        results: List[Dict[str, Any]] = []
        if cls_names:
            cls_scores = preds[:, 4 : 4 + len(cls_names)]
            best_c = np.argmax(cls_scores, axis=1)
            best_s = cls_scores[np.arange(preds.shape[0]), best_c]
            mask = best_s >= float(conf_threshold)
            boxes = []
            scores = []
            labels = []
            for row, ci, sc in zip(preds[mask], best_c[mask], best_s[mask]):
                cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
                x1 = max(0, min(orig_w, int((cx - bw / 2.0 - dw) / ratio)))
                y1 = max(0, min(orig_h, int((cy - bh / 2.0 - dh) / ratio)))
                x2 = max(0, min(orig_w, int((cx + bw / 2.0 - dw) / ratio)))
                y2 = max(0, min(orig_h, int((cy + bh / 2.0 - dh) / ratio)))
                if x2 - x1 >= 8 and y2 - y1 >= 8:
                    boxes.append([x1, y1, x2 - x1, y2 - y1])
                    scores.append(float(sc))
                    labels.append(cls_names[int(ci)])
            if boxes:
                idxs = cv2.dnn.NMSBoxes(boxes, scores, float(conf_threshold), 0.45)
                if len(idxs) > 0:
                    for i in np.array(idxs).flatten().tolist():
                        x, y, w, h = boxes[i]
                        results.append({
                            "cameraId": camera_id,
                            "category": labels[i],
                            "confidence": round(scores[i], 4),
                            "bbox": [x, y, x + w, y + h],
                        })
        return results, round((time.perf_counter() - t0) * 1000.0, 2)

    def should_emit_alert(self, camera_id: str, track_id: Optional[int], category: str) -> bool:
        """Deduplicates repeated alerts for the same tracked anonymous vehicle."""
        if track_id is None:
            return True
        key = f"{camera_id}:{track_id}:{category}"
        with self._lock:
            if key in self._alerted_keys:
                return False
            self._alerted_keys.add(key)
            if len(self._alerted_keys) > 2000:
                self._alerted_keys.clear()
            return True

    def get_status(self) -> Dict[str, Any]:
        self.try_load()
        return {
            "modelFile": self.model_path.name,
            "modelInstalled": self.model_path.exists(),
            "loadStatus": self.status,
            "lastError": self.last_error,
            "executionProvider": self.execution_provider,
            "phase3BaseModel": "yolov8n.onnx (COCO 80-class: car, motorcycle, bus, truck, bicycle — NO emergency classes)",
            "supportedCategories": list(EMERGENCY_CATEGORIES),
            "whiteVanHeuristicUsed": False,
            "autoCorridorActivationAllowed": False,
            "note": (
                "Visual detections are always treated as POSSIBLE emergency vehicles (PENDING_VERIFICATION). "
                "Place custom-trained weights at backend/models/emergency_vehicle_yolov8.onnx to enable live AI classification."
            ),
        }


emergency_detector = EmergencyVehicleDetector()
