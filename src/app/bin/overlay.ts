/** Pure helpers for the live detection overlay drawn over the bin camera. */

export type CoverTransform = { scale: number; dx: number; dy: number };

/** How a video of vw×vh is scaled and offset when shown with `object-fit: cover` (or contain) in a cw×ch box. */
export function coverTransform(vw: number, vh: number, cw: number, ch: number, fit: "cover" | "contain" = "cover"): CoverTransform {
  const scale = fit === "cover" ? Math.max(cw / vw, ch / vh) : Math.min(cw / vw, ch / vh);
  return { scale, dx: (cw - vw * scale) / 2, dy: (ch - vh * scale) / 2 };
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
