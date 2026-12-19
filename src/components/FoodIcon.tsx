import { foodIcon, foodPicture } from "@/domain/foodIcon";

/** A 3D food picture sized by \`size\` (px); falls back to the emoji. Decorative: the name is always shown next to it. */
export function FoodIcon({ name, category, size = 40, className = "" }: { name: string; category?: string | null; size?: number; className?: string }) {
  const src = foodPicture(name, category);
  if (!src)
    return (
      <span aria-hidden className={`inline-grid place-items-center leading-none ${className}`} style={{ width: size, height: size, fontSize: size * 0.8 }}>
        {foodIcon(name, category)}
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element -- tiny static PNGs, no need for the image optimiser
  return <img src={src} alt="" aria-hidden width={size} height={size} loading="lazy" className={`select-none ${className}`} style={{ width: size, height: size }} />;
}
