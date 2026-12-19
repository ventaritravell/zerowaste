import type { ReactNode } from "react";

/** A feature that's on its way: shown so people know it's planned, but nothing to press yet. */
export function ComingSoon({ title, text, icon, className = "" }: { title: string; text: string; icon?: ReactNode; className?: string }) {
  return (
    <section className={`flex items-center gap-3 rounded-[1.5rem] border border-dashed border-ink/20 bg-white/60 p-4 ${className}`}>
      {icon && (
        <span aria-hidden className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px]">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {title}
          <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold tracking-widest text-lime uppercase">Coming soon</span>
        </p>
        <p className="text-sm text-ink-soft">{text}</p>
      </div>
    </section>
  );
}
