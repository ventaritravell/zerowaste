/**
 * YOLO11n (Ultralytics, AGPL-3.0) helpers for the live bin-camera boxes: the model takes a 640×640
 * letterboxed RGB image and returns [84, 8400]: per candidate cx, cy, w, h then 80 COCO class scores.
 * YOLO only finds *where* things are; Gemini names them (its 80 classes hold just 10 foods).
 */

export const INPUT = 640;

export const COCO = [
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
  "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow",
  "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
  "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle",
  "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange",
  "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch", "potted plant", "bed",
  "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard", "cell phone", "microwave", "oven",
  "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors", "teddy bear", "hair drier", "toothbrush",
];

/** Never the food being thrown away; everything else gets a box and Gemini decides what it is. */
const NOT_FOOD = new Set([
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light", "fire hydrant",
  "stop sign", "parking meter", "bench", "cat", "dog", "horse", "tie", "chair", "couch", "bed", "dining table", "toilet",
  "tv", "laptop", "mouse", "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator",
  "book", "clock", "hair drier", "toothbrush",
].map((n) => COCO.indexOf(n)));

export type Letterbox = { scale: number; padX: number; padY: number; w: number; h: number };
/** A box in the source frame's pixels. label is YOLO's own guess: never shown, Gemini names things. */
export type YoloBox = { x: number; y: number; w: number; h: number; score: number; label: string };

export function letterbox(srcW: number, srcH: number, size = INPUT): Letterbox {
  const scale = Math.min(size / srcW, size / srcH);
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return { scale, padX: Math.floor((size - w) / 2), padY: Math.floor((size - h) / 2), w, h };
}

/** RGBA pixels → planar RGB in 0–1, the model's input layout. */
export function toChw(rgba: Uint8ClampedArray, pixels: number): Float32Array {
  const out = new Float32Array(3 * pixels);
  for (let i = 0; i < pixels; i++) {
    out[i] = rgba[i * 4] / 255;
    out[pixels + i] = rgba[i * 4 + 1] / 255;
    out[2 * pixels + i] = rgba[i * 4 + 2] / 255;
  }
  return out;
}

export function decodeYolo(data: Float32Array, lb: Letterbox, scoreThreshold = 0.2, candidates = 8400): YoloBox[] {
  const classes = data.length / candidates - 4;
  const out: YoloBox[] = [];
  for (let i = 0; i < candidates; i++) {
    let best = -1;
    let score = scoreThreshold;
    for (let c = 0; c < classes; c++) {
      const s = data[(4 + c) * candidates + i];
      if (s > score) {
        score = s;
        best = c;
      }
    }
    if (best < 0 || NOT_FOOD.has(best)) continue;
    const w = data[2 * candidates + i] / lb.scale;
    const h = data[3 * candidates + i] / lb.scale;
    const cx = (data[i] - lb.padX) / lb.scale;
    const cy = (data[candidates + i] - lb.padY) / lb.scale;
    out.push({ x: cx - w / 2, y: cy - h / 2, w, h, score, label: COCO[best] });
  }
  return out;
}

function iou(a: YoloBox, b: YoloBox) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

/** Class-agnostic: one box per object even when YOLO can't decide between "apple" and "orange". */
export function nms(boxes: YoloBox[], iouThreshold = 0.45, max = 8): YoloBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: YoloBox[] = [];
  for (const b of sorted) {
    if (kept.length >= max) break;
    if (kept.every((k) => iou(k, b) < iouThreshold)) kept.push(b);
  }
  return kept;
}
