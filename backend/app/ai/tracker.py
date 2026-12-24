from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

import cv2
import numpy as np


def _iou(box_a: List[float], box_b: List[float]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0.0, ix2 - ix1)
    ih = max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _bbox_center(bbox: List[float]) -> Tuple[float, float]:
    return ((bbox[0] + bbox[2]) * 0.5, (bbox[1] + bbox[3]) * 0.5)


def _side_of_line(
    px: float,
    py: float,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
) -> float:
    return (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1)


def _segments_intersect(
    ax: float,
    ay: float,
    bx: float,
    by: float,
    cx: float,
    cy: float,
    dx: float,
    dy: float,
) -> bool:
    def ccw(p1x: float, p1y: float, p2x: float, p2y: float, p3x: float, p3y: float) -> bool:
        return (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x)

    return ccw(ax, ay, cx, cy, dx, dy) != ccw(bx, by, cx, cy, dx, dy) and ccw(ax, ay, bx, by, cx, cy) != ccw(
        ax, ay, bx, by, dx, dy
    )


def point_in_roi(px: float, py: float, width: int, height: int, roi_polygon: Optional[List[List[float]]]) -> bool:
    if not roi_polygon or len(roi_polygon) < 3:
        return True
    pts = np.array([[p[0] * width, p[1] * height] for p in roi_polygon], dtype=np.float32)
    return cv2.pointPolygonTest(pts, (float(px), float(py)), False) >= 0


@dataclass
class TrackState:
    track_id: int
    vehicle_class: str
    confidence: float
    bbox: List[float]
    vx: float = 0.0
    vy: float = 0.0
    age: int = 1
    hits: int = 1
    lost: int = 0
    history: Deque[Tuple[float, float]] = field(default_factory=lambda: deque(maxlen=20))
    last_side: Optional[float] = None
    counted: bool = False

    def predict_bbox(self) -> List[float]:
        # Constant-velocity prediction helps handle brief occlusion across frames
        dx = self.vx * 0.6
        dy = self.vy * 0.6
        return [self.bbox[0] + dx, self.bbox[1] + dy, self.bbox[2] + dx, self.bbox[3] + dy]

    def update(self, det: Dict[str, Any]) -> None:
        old_cx, old_cy = _bbox_center(self.bbox)
        new_bbox = det["bbox"]
        new_cx, new_cy = _bbox_center(new_bbox)
        # Smooth velocity estimate
        self.vx = 0.5 * self.vx + 0.5 * (new_cx - old_cx)
        self.vy = 0.5 * self.vy + 0.5 * (new_cy - old_cy)
        self.bbox = new_bbox
        self.confidence = float(det["confidence"])
        # Keep the higher-confidence class label once established
        if self.hits < 3 or det["confidence"] >= self.confidence:
            self.vehicle_class = det["class"]
        self.hits += 1
        self.age += 1
        self.lost = 0
        self.history.append((new_cx, new_cy))


class ByteTrackLite:
    """
    Two-stage ByteTrack-inspired multi-object tracker using constant-velocity IoU association.
    - Stage 1 associates HIGH-confidence detections to active tracks.
    - Stage 2 associates remaining LOW-confidence detections to recover occluded vehicles.
    - Tracks line crossings with strict duplicate-prevention (each track_id counted at most ONCE).
    """

    ALGORITHM_NAME = "ByteTrack-Lite (2-stage IoU + velocity prediction)"

    def __init__(
        self,
        high_thresh: float = 0.35,
        low_thresh: float = 0.15,
        iou_thresh: float = 0.25,
        max_lost: int = 24,
        min_hits_to_count: int = 2,
    ) -> None:
        self.high_thresh = high_thresh
        self.low_thresh = low_thresh
        self.iou_thresh = iou_thresh
        self.max_lost = max_lost
        self.min_hits_to_count = min_hits_to_count
        self._next_id = 1
        self.tracks: List[TrackState] = []
        self.counted_ids: Set[int] = set()

    def reset(self) -> None:
        self._next_id = 1
        self.tracks.clear()
        self.counted_ids.clear()

    def _associate(
        self,
        track_indices: List[int],
        det_indices: List[int],
        detections: List[Dict[str, Any]],
        iou_cutoff: float,
    ) -> Tuple[List[Tuple[int, int]], List[int], List[int]]:
        if not track_indices or not det_indices:
            return [], list(track_indices), list(det_indices)

        candidates: List[Tuple[float, int, int]] = []
        for ti in track_indices:
            pred_box = self.tracks[ti].predict_bbox()
            for di in det_indices:
                score = _iou(pred_box, detections[di]["bbox"])
                if score >= iou_cutoff:
                    candidates.append((score, ti, di))

        candidates.sort(key=lambda x: x[0], reverse=True)
        matched_t: Set[int] = set()
        matched_d: Set[int] = set()
        matches: List[Tuple[int, int]] = []

        for _, ti, di in candidates:
            if ti not in matched_t and di not in matched_d:
                matched_t.add(ti)
                matched_d.add(di)
                matches.append((ti, di))

        unmatched_t = [ti for ti in track_indices if ti not in matched_t]
        unmatched_d = [di for di in det_indices if di not in matched_d]
        return matches, unmatched_t, unmatched_d

    def update(
        self,
        detections: List[Dict[str, Any]],
        frame_w: int,
        frame_h: int,
        counting_line: Dict[str, Any],
        roi_polygon: Optional[List[List[float]]] = None,
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """
        Updates tracks with latest YOLO detections.
        Returns (active_tracked_objects, new_crossing_events).
        """
        # Filter detections inside optional ROI polygon
        roi_dets = []
        for d in detections:
            cx, cy = _bbox_center(d["bbox"])
            if point_in_roi(cx, cy, frame_w, frame_h, roi_polygon):
                roi_dets.append(d)

        high_idxs = [i for i, d in enumerate(roi_dets) if d["confidence"] >= self.high_thresh]
        low_idxs = [i for i, d in enumerate(roi_dets) if self.low_thresh <= d["confidence"] < self.high_thresh]

        all_track_idxs = list(range(len(self.tracks)))
        # Stage 1: match high-confidence detections
        matches1, unm_tracks1, unm_high = self._associate(all_track_idxs, high_idxs, roi_dets, self.iou_thresh)
        # Stage 2: recover occluded tracks using low-confidence detections
        matches2, unm_tracks2, _ = self._associate(unm_tracks1, low_idxs, roi_dets, max(0.18, self.iou_thresh - 0.05))

        for ti, di in matches1 + matches2:
            self.tracks[ti].update(roi_dets[di])

        for ti in unm_tracks2:
            t = self.tracks[ti]
            t.lost += 1
            t.age += 1
            # Move predicted box gently so occlusion recovery stays aligned
            t.bbox = t.predict_bbox()

        # Spawn new tracks only from unmatched HIGH-confidence detections
        for di in unm_high:
            det = roi_dets[di]
            cx, cy = _bbox_center(det["bbox"])
            nt = TrackState(
                track_id=self._next_id,
                vehicle_class=det["class"],
                confidence=float(det["confidence"]),
                bbox=det["bbox"],
            )
            nt.history.append((cx, cy))
            self.tracks.append(nt)
            self._next_id += 1

        # Remove stale tracks
        self.tracks = [t for t in self.tracks if t.lost <= self.max_lost]

        # Check virtual counting line crossings
        lx1 = float(counting_line.get("x1", 0.05)) * frame_w
        ly1 = float(counting_line.get("y1", 0.6)) * frame_h
        lx2 = float(counting_line.get("x2", 0.95)) * frame_w
        ly2 = float(counting_line.get("y2", 0.6)) * frame_h
        in_dir = str(counting_line.get("inDirection", "down")).lower()

        crossings: List[Dict[str, Any]] = []
        active_out: List[Dict[str, Any]] = []

        for t in self.tracks:
            cx, cy = _bbox_center(t.bbox)
            curr_side = _side_of_line(cx, cy, lx1, ly1, lx2, ly2)

            if t.lost == 0 and t.hits >= self.min_hits_to_count and not t.counted and t.track_id not in self.counted_ids:
                if len(t.history) >= 2 and t.last_side is not None:
                    prev_cx, prev_cy = t.history[-2]
                    crossed = False
                    if (t.last_side > 0 and curr_side < 0) or (t.last_side < 0 and curr_side > 0):
                        if _segments_intersect(prev_cx, prev_cy, cx, cy, lx1, ly1, lx2, ly2):
                            crossed = True
                        elif abs(curr_side - t.last_side) > 0:
                            # Fallback if track moved cleanly across infinite line within line span
                            min_lx, max_lx = min(lx1, lx2) - 24, max(lx1, lx2) + 24
                            min_ly, max_ly = min(ly1, ly2) - 24, max(ly1, ly2) + 24
                            if min_lx <= cx <= max_lx and min_ly <= cy <= max_ly:
                                crossed = True
                    if crossed:
                        dx = cx - prev_cx
                        dy = cy - prev_cy
                        direction = self._resolve_direction(dx, dy, in_dir)
                        t.counted = True
                        self.counted_ids.add(t.track_id)
                        crossings.append(
                            {
                                "trackId": t.track_id,
                                "class": t.vehicle_class,
                                "confidence": round(t.confidence, 4),
                                "direction": direction,
                            }
                        )

            if abs(curr_side) > 1e-3:
                t.last_side = curr_side

            if t.lost == 0:
                active_out.append(
                    {
                        "trackId": t.track_id,
                        "class": t.vehicle_class,
                        "confidence": round(t.confidence, 4),
                        "bbox": [round(v, 1) for v in t.bbox],
                        "counted": t.counted,
                        "trail": [[round(px, 1), round(py, 1)] for px, py in list(t.history)[-8:]],
                    }
                )

        return active_out, crossings

    @staticmethod
    def _resolve_direction(dx: float, dy: float, in_dir: str) -> str:
        if in_dir == "down":
            return "IN" if dy >= 0 else "OUT"
        if in_dir == "up":
            return "IN" if dy < 0 else "OUT"
        if in_dir == "right":
            return "IN" if dx >= 0 else "OUT"
        if in_dir == "left":
            return "IN" if dx < 0 else "OUT"
        return "IN" if dy >= 0 else "OUT"
