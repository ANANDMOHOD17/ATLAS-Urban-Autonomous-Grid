from __future__ import annotations

import os
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

try:
    import onnxruntime as ort

    ORT_AVAILABLE = True
except Exception:
    ort = None  # type: ignore
    ORT_AVAILABLE = False

# Standard COCO 80-class indices for vehicle detection
VEHICLE_CLASS_MAP: Dict[int, str] = {
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}
SUPPORTED_VEHICLE_CLASSES: Tuple[str, ...] = ("car", "motorcycle", "bus", "truck", "bicycle")

DEFAULT_MODEL_PATH = Path(__file__).resolve().parents[2] / "models" / "yolov8n.onnx"


def _resolve_model_path() -> Path:
    env_p = os.getenv("ATLAS_YOLO_MODEL_PATH", "").strip()
    if env_p:
        p = Path(env_p)
        return p if p.is_absolute() else Path(__file__).resolve().parents[2] / p
    return DEFAULT_MODEL_PATH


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


class YoloVehicleDetector:
    """
    Lightweight local YOLOv8n ONNX vehicle detector (CPU-friendly for laptops, Jetson, or RPi).
    Zero cloud upload: all frames stay strictly in local RAM.
    """

    def __init__(self, model_path: Optional[Path] = None) -> None:
        self.model_path = model_path or _resolve_model_path()
        self.model_name = self.model_path.name
        self.input_size = 640
        self.input_name: Optional[str] = None
        self.session: Any = None
        self.load_status: str = "UNLOADED"  # LOADED | MISSING | ERROR | UNLOADED
        self.last_error: Optional[str] = None
        self.execution_provider: str = "NONE"
        self.available_providers: List[str] = []
        self.gpu_accelerated: bool = False
        self._lock = threading.Lock()
        self._inference_lock = threading.Lock()

    def load(self) -> bool:
        with self._lock:
            if self.session is not None and self.load_status == "LOADED":
                return True
            if not ORT_AVAILABLE:
                self.load_status = "ERROR"
                self.last_error = "onnxruntime is not installed on this backend."
                return False
            if not self.model_path.exists():
                self.load_status = "MISSING"
                self.last_error = f"YOLO model file not found at {self.model_path}."
                return False

            try:
                avail = ort.get_available_providers()
                self.available_providers = list(avail)
                # Prefer CUDA only if truly present in onnxruntime build; otherwise CPU.
                preferred = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in avail]
                if not preferred:
                    preferred = ["CPUExecutionProvider"]

                so = ort.SessionOptions()
                so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                so.intra_op_num_threads = max(1, min(6, (os.cpu_count() or 2) // 2))

                session = ort.InferenceSession(str(self.model_path), sess_options=so, providers=preferred)
                inp = session.get_inputs()[0]
                self.input_name = inp.name
                if len(inp.shape) == 4 and isinstance(inp.shape[2], int):
                    self.input_size = int(inp.shape[2])

                active_providers = session.get_providers()
                self.execution_provider = active_providers[0] if active_providers else "CPUExecutionProvider"
                self.gpu_accelerated = self.execution_provider in ("CUDAExecutionProvider", "TensorrtExecutionProvider")
                self.session = session
                self.load_status = "LOADED"
                self.last_error = None
                return True
            except Exception as exc:
                self.session = None
                self.load_status = "ERROR"
                self.last_error = f"Failed to load YOLO ONNX model: {exc}"
                return False

    def get_status(self) -> Dict[str, Any]:
        return {
            "modelName": self.model_name,
            "modelPathExists": self.model_path.exists(),
            "modelSizeMb": round(self.model_path.stat().st_size / (1024 * 1024), 2) if self.model_path.exists() else None,
            "loadStatus": self.load_status,
            "lastError": self.last_error,
            "inputSize": self.input_size,
            "executionProvider": self.execution_provider,
            "availableProviders": self.available_providers,
            "gpuAccelerated": self.gpu_accelerated,
            "supportedClasses": list(SUPPORTED_VEHICLE_CLASSES),
            "runtime": f"onnxruntime {getattr(ort, '__version__', 'N/A')}" if ORT_AVAILABLE else "unavailable",
        }

    def detect(
        self,
        frame_bgr: np.ndarray,
        conf_threshold: float = 0.25,
        iou_threshold: float = 0.45,
        enabled_classes: Optional[List[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], float]:
        """
        Runs genuine YOLOv8 ONNX inference on a single BGR frame.
        Returns (detections_list, inference_latency_ms).
        """
        if self.session is None and not self.load():
            raise RuntimeError(self.last_error or "YOLO model is not loaded.")

        if frame_bgr is None or frame_bgr.size == 0:
            return [], 0.0

        allowed_set = set(enabled_classes) if enabled_classes is not None else set(SUPPORTED_VEHICLE_CLASSES)
        orig_h, orig_w = frame_bgr.shape[:2]

        t0 = time.perf_counter()
        img_padded, ratio, (dw, dh) = _letterbox(frame_bgr, (self.input_size, self.input_size))
        img_rgb = cv2.cvtColor(img_padded, cv2.COLOR_BGR2RGB)
        blob = np.transpose(img_rgb, (2, 0, 1)).astype(np.float32) / 255.0
        blob = np.expand_dims(blob, axis=0)

        with self._inference_lock:
            outputs = self.session.run(None, {self.input_name: blob})

        raw = outputs[0]
        if raw.ndim == 3:
            raw = raw[0]
        # YOLOv8 shape is (84, 8400) -> transpose to (8400, 84)
        if raw.shape[0] < raw.shape[1] and raw.shape[0] >= 5:
            preds = raw.T
        else:
            preds = raw

        boxes_xywh: List[List[int]] = []
        boxes_xyxy: List[List[float]] = []
        scores: List[float] = []
        class_names: List[str] = []

        # Vectorized class filtering strictly over COCO vehicle IDs
        cls_ids = list(VEHICLE_CLASS_MAP.keys())
        vehicle_scores = preds[:, [4 + cid for cid in cls_ids]]
        best_local_idx = np.argmax(vehicle_scores, axis=1)
        best_conf = vehicle_scores[np.arange(preds.shape[0]), best_local_idx]
        keep_mask = best_conf >= float(conf_threshold)

        kept_preds = preds[keep_mask]
        kept_local = best_local_idx[keep_mask]
        kept_conf = best_conf[keep_mask]

        for row, local_i, conf in zip(kept_preds, kept_local, kept_conf):
            cid = cls_ids[int(local_i)]
            cname = VEHICLE_CLASS_MAP[cid]
            if cname not in allowed_set:
                continue

            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            x1 = max(0.0, min(float(orig_w), (cx - bw / 2.0 - dw) / ratio))
            y1 = max(0.0, min(float(orig_h), (cy - bh / 2.0 - dh) / ratio))
            x2 = max(0.0, min(float(orig_w), (cx + bw / 2.0 - dw) / ratio))
            y2 = max(0.0, min(float(orig_h), (cy + bh / 2.0 - dh) / ratio))
            w = x2 - x1
            h = y2 - y1
            if w < 6 or h < 6:
                continue

            boxes_xywh.append([int(x1), int(y1), int(w), int(h)])
            boxes_xyxy.append([x1, y1, x2, y2])
            scores.append(float(conf))
            class_names.append(cname)

        detections: List[Dict[str, Any]] = []
        if boxes_xywh:
            idxs = cv2.dnn.NMSBoxes(boxes_xywh, scores, float(conf_threshold), float(iou_threshold))
            if len(idxs) > 0:
                flat_idxs = np.array(idxs).flatten().tolist()
                for i in flat_idxs:
                    x1, y1, x2, y2 = boxes_xyxy[i]
                    detections.append(
                        {
                            "class": class_names[i],
                            "confidence": round(scores[i], 4),
                            "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                        }
                    )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return detections, latency_ms


yolo_detector = YoloVehicleDetector()
