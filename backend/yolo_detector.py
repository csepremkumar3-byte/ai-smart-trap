"""
Ultralytics YOLO11m ONNX Pink Bollworm Detector (CPU via ONNX Runtime).

Verified model metadata from best.onnx:
- Input  : 'images' float32 [1, 3, 640, 640] (RGB normalized 0..1, letterboxed)
- Output : 'output0' float32 [1, 11, 8400] (4 bbox coords + 7 classes, nms=False)
- Classes: {0: 'NT1', 1: 'NT2', 2: 'NT3', 3: 'NT4', 4: 'NT5', 5: 'NT6', 6: 'pink boll worm'}
- Target : Class ID 6 ('pink boll worm') is counted for PBW & ETL!
"""

import os
import logging
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:
    import onnxruntime as ort
except ImportError:
    ort = None

logger = logging.getLogger("yolo_detector")

CLASS_NAMES: Dict[int, str] = {
    0: "NT1",
    1: "NT2",
    2: "NT3",
    3: "NT4",
    4: "NT5",
    5: "NT6",
    6: "pink boll worm",
}
PBW_CLASS_ID = 6
INPUT_SIZE = 640

DEFAULT_MODEL_PATH = os.getenv(
    "YOLO_MODEL_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "best.onnx"),
)
DEFAULT_CONF = float(os.getenv("YOLO_CONF_THRESHOLD", "0.40"))
DEFAULT_IOU = float(os.getenv("YOLO_IOU_THRESHOLD", "0.45"))


def _letterbox(img: Image.Image, target_size: int = INPUT_SIZE) -> Tuple[np.ndarray, float, float, float]:
    """Resize with aspect ratio preserved and pad with (114, 114, 114) matching Ultralytics."""
    orig_w, orig_h = img.size
    scale = min(target_size / orig_w, target_size / orig_h)
    new_w = int(round(orig_w * scale))
    new_h = int(round(orig_h * scale))

    resized = img.resize((new_w, new_h), Image.BILINEAR)
    canvas = Image.new("RGB", (target_size, target_size), (114, 114, 114))
    pad_x = (target_size - new_w) // 2
    pad_y = (target_size - new_h) // 2
    canvas.paste(resized, (pad_x, pad_y))

    arr = np.asarray(canvas, dtype=np.float32) / 255.0
    # HWC -> CHW -> NCHW
    arr = np.transpose(arr, (2, 0, 1))[None, ...]
    return np.ascontiguousarray(arr), scale, float(pad_x), float(pad_y)


def _nms(boxes: np.ndarray, scores: np.ndarray, iou_threshold: float) -> List[int]:
    """Pure-NumPy Non-Maximum Suppression on [N, 4] xyxy boxes."""
    if len(boxes) == 0:
        return []
    x1 = boxes[:, 0]
    y1 = boxes[:, 1]
    x2 = boxes[:, 2]
    y2 = boxes[:, 3]
    areas = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    order = scores.argsort()[::-1]

    keep: List[int] = []
    while order.size > 0:
        i = int(order[0])
        keep.append(i)
        if order.size == 1:
            break
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])

        inter_w = np.maximum(0.0, xx2 - xx1)
        inter_h = np.maximum(0.0, yy2 - yy1)
        inter = inter_w * inter_h
        union = areas[i] + areas[order[1:]] - inter + 1e-6
        iou = inter / union
        remaining = np.where(iou <= iou_threshold)[0]
        order = order[remaining + 1]
    return keep


class PinkBollwormDetector:
    """Thread-safe lazy singleton for YOLO11m ONNX CPU inference."""

    def __init__(self, model_path: str = DEFAULT_MODEL_PATH):
        self.model_path = model_path
        self._session: Optional[Any] = None
        self._input_name: str = "images"
        self._output_name: str = "output0"
        self._load_error: Optional[str] = None

    def _ensure_loaded(self) -> bool:
        if self._session is not None:
            return True
        if ort is None:
            self._load_error = "onnxruntime is not installed"
            return False
        if not os.path.exists(self.model_path):
            self._load_error = f"Model file not found: {self.model_path}"
            return False
        try:
            sess_opts = ort.SessionOptions()
            sess_opts.intra_op_num_threads = int(os.getenv("ORT_THREADS", "2"))
            sess_opts.inter_op_num_threads = 1
            sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            self._session = ort.InferenceSession(
                self.model_path,
                sess_options=sess_opts,
                providers=["CPUExecutionProvider"],
            )
            self._input_name = self._session.get_inputs()[0].name
            self._output_name = self._session.get_outputs()[0].name
            self._load_error = None
            return True
        except Exception as e:
            self._load_error = str(e)
            logger.exception("Failed to load YOLO ONNX model: %s", e)
            return False

    def status(self) -> Dict[str, Any]:
        loaded = self._ensure_loaded()
        return {
            "available": loaded,
            "model_path": self.model_path,
            "input_size": INPUT_SIZE,
            "conf_threshold": DEFAULT_CONF,
            "iou_threshold": DEFAULT_IOU,
            "pbw_class_id": PBW_CLASS_ID,
            "classes": CLASS_NAMES,
            "error": self._load_error,
        }

    def detect(
        self,
        image_path: str,
        annotated_output_path: Optional[str] = None,
        conf_threshold: float = DEFAULT_CONF,
        iou_threshold: float = DEFAULT_IOU,
    ) -> Dict[str, Any]:
        """Run YOLO11m inference on an image and optionally write an annotated JPEG."""
        if not self._ensure_loaded():
            return {
                "ok": False,
                "pbw_count": 0,
                "non_target_count": 0,
                "detections": [],
                "annotated_path": None,
                "error": self._load_error,
            }

        img = Image.open(image_path).convert("RGB")
        orig_w, orig_h = img.size
        inp, scale, pad_x, pad_y = _letterbox(img, INPUT_SIZE)

        outputs = self._session.run([self._output_name], {self._input_name: inp})
        raw = outputs[0]
        # Expected shape [1, 11, 8400] -> squeeze to [11, 8400] -> transpose to [8400, 11]
        if raw.ndim == 3:
            raw = raw[0]
        if raw.shape[0] == (4 + len(CLASS_NAMES)):
            preds = raw.T
        else:
            preds = raw

        boxes_xywh = preds[:, :4]
        class_scores = preds[:, 4:]
        class_ids = np.argmax(class_scores, axis=1)
        confidences = class_scores[np.arange(len(class_scores)), class_ids]

        mask = confidences >= conf_threshold
        boxes_xywh = boxes_xywh[mask]
        class_ids = class_ids[mask]
        confidences = confidences[mask]

        detections: List[Dict[str, Any]] = []
        if len(boxes_xywh) > 0:
            # Convert cx, cy, w, h -> x1, y1, x2, y2 in 640x640 letterbox coords
            x1 = boxes_xywh[:, 0] - boxes_xywh[:, 2] / 2.0
            y1 = boxes_xywh[:, 1] - boxes_xywh[:, 3] / 2.0
            x2 = boxes_xywh[:, 0] + boxes_xywh[:, 2] / 2.0
            y2 = boxes_xywh[:, 1] + boxes_xywh[:, 3] / 2.0
            boxes_xyxy = np.stack([x1, y1, x2, y2], axis=1)

            # Class-aware NMS
            for cls_id in np.unique(class_ids):
                cls_indices = np.where(class_ids == cls_id)[0]
                kept_local = _nms(boxes_xyxy[cls_indices], confidences[cls_indices], iou_threshold)
                for idx_local in kept_local:
                    idx = cls_indices[idx_local]
                    bx1 = float(np.clip((boxes_xyxy[idx, 0] - pad_x) / scale, 0, orig_w))
                    by1 = float(np.clip((boxes_xyxy[idx, 1] - pad_y) / scale, 0, orig_h))
                    bx2 = float(np.clip((boxes_xyxy[idx, 2] - pad_x) / scale, 0, orig_w))
                    by2 = float(np.clip((boxes_xyxy[idx, 3] - pad_y) / scale, 0, orig_h))
                    cid = int(class_ids[idx])
                    detections.append({
                        "class_id": cid,
                        "label": CLASS_NAMES.get(cid, f"class_{cid}"),
                        "is_pbw": cid == PBW_CLASS_ID,
                        "confidence": round(float(confidences[idx]), 4),
                        "bbox": [round(bx1, 1), round(by1, 1), round(bx2, 1), round(by2, 1)],
                    })

        # Sort PBW detections first, highest confidence first
        detections.sort(key=lambda d: (not d["is_pbw"], -d["confidence"]))
        pbw_count = sum(1 for d in detections if d["is_pbw"])
        non_target_count = sum(1 for d in detections if not d["is_pbw"])

        saved_annotated = None
        if annotated_output_path:
            self._draw_annotations(img, detections, pbw_count, non_target_count, annotated_output_path)
            saved_annotated = annotated_output_path

        return {
            "ok": True,
            "pbw_count": pbw_count,
            "non_target_count": non_target_count,
            "detections": detections,
            "annotated_path": saved_annotated,
            "error": None,
        }

    @staticmethod
    def _draw_annotations(
        img: Image.Image,
        detections: List[Dict[str, Any]],
        pbw_count: int,
        non_target_count: int,
        output_path: str,
    ) -> None:
        annotated = img.copy()
        draw = ImageDraw.Draw(annotated)
        font = ImageFont.load_default()
        pbw_line_w = max(3, int(round(min(img.size) / 280)))
        nt_line_w = max(2, int(round(min(img.size) / 480)))

        # Draw Non-Target (Blue, thinner) first so Pink Bollworm (Red, thicker) always sits on top
        for det in reversed(detections):
            x1, y1, x2, y2 = det["bbox"]
            is_pbw = det["is_pbw"]
            color = (220, 38, 38) if is_pbw else (37, 99, 235)  # Red for PBW, Blue for Non-Target
            line_w = pbw_line_w if is_pbw else nt_line_w
            tag = f"PBW {int(det['confidence'] * 100)}%" if is_pbw else f"{det['label']} {int(det['confidence'] * 100)}%"

            draw.rectangle([x1, y1, x2, y2], outline=color, width=line_w)
            text_y = max(0, y1 - 16)
            text_w = max(58, len(tag) * 7 + 8)
            draw.rectangle([x1, text_y, x1 + text_w, text_y + 15], fill=color)
            draw.text((x1 + 4, text_y + 2), tag, fill=(255, 255, 255), font=font)

        # Clean top-left summary pill
        banner = f"PBW (Red): {pbw_count} | Non-Target (Blue): {non_target_count}"
        banner_w = len(banner) * 7 + 20
        draw.rectangle([12, 12, 12 + banner_w, 38], fill=(20, 83, 52))
        draw.text((22, 19), banner, fill=(255, 255, 255), font=font)

        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        annotated.save(output_path, format="JPEG", quality=88)


detector = PinkBollwormDetector()
