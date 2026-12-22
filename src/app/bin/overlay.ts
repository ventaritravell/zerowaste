/** Pure helpers for the live detection overlay drawn over the bin camera. */

export type CoverTransform = { scale: number; dx: number; dy: number };

/** How a video of vw×vh is scaled and offset when shown with `object-fit: cover` (or contain) in a cw×ch box. */
export function coverTransform(vw: number, vh: number, cw: number, ch: number, fit: "cover" | "contain" = "cover"): CoverTransform {
  const scale = fit === "cover" ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh);
  return { scale, dx: (cw - vw * scale) / 2, dy: (ch - vh * scale) / 2 };
}

/**
 * Where to cut a close-up of a food out of the camera's full-size frame: a square around its box with
 * room to spare (a hand or the bin rim in view helps), never smaller than a fifth of the frame's height,
 * inside the frame. In the camera's pixels. A moving food (v in frame per ms, as the Follower keeps it)
 * runs ahead of its box: the square reaches LEAD_MS ahead and grows to hold both where it was and
 * where it is going.
 */
const LEAD_MS = 150;
export function closeUpRect(b: { x: number; y: number; w: number; h: number }, vw: number, vh: number, v = { vx: 0, vy: 0 }) {
  const dx = v.vx * LEAD_MS * vw;
  const dy = v.vy * LEAD_MS * vh;
  const base = Math.max(b.w * vw, b.h * vh, 0.2 * vh) * 1.6;
  const side = Math.round(Math.min(Math.min(vw, vh), base + Math.max(Math.abs(dx), Math.abs(dy))));
  const cx = (b.x + b.w / 2) * vw + dx / 2;
  const cy = (b.y + b.h / 2) * vh + dy / 2;
  const x = Math.round(Math.min(vw - side, Math.max(0, cx - side / 2)));
  const y = Math.round(Math.min(vh - side, Math.max(0, cy - side / 2)));
  return { x, y, w: side, h: side };
}

export function toScreenBox(
  b: { originX: number; originY: number; width: number; height: number },
  t: CoverTransform,
) {
  return { x: b.originX * t.scale + t.dx, y: b.originY * t.scale + t.dy, w: b.width * t.scale, h: b.height * t.scale };
}

/** The food classes the in-browser model (COCO) can see. Anything else — hands, people, phones — gets no box. */
const FOODS: Record<string, string> = {
  banana: "Banana",
  apple: "Apple",
  orange: "Orange",
  broccoli: "Broccoli",
  carrot: "Carrot",
  sandwich: "Sandwich",
  "hot dog": "Hot dog",
  pizza: "Pizza",
  donut: "Donut",
  cake: "Cake",
};
export const FOOD_CATEGORIES = Object.keys(FOODS);

export function foodLabel(category: string): string | null {
  return FOODS[category] ?? null;
}

export const SURE = 0.6;
export function boxColor(score: number): string {
  return score >= SURE ? "#8f97ff" : "#ff5a3c";
}

export function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}
