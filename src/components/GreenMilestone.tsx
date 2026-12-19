"use client";

import { useEffect, useRef, useState } from "react";
import { WELCOME_SEEN_KEY } from "./Welcome";

const DELAY_MS = 35_000;
const SEEN_KEY = "zwk-green-milestone-seen";

// Kept outside React so the 5 s dashboard refresh can't restart the countdown or close the popup.
const live = { open: false, dueAt: 0 };

/**
 * 35 seconds into the dashboard: the shop's waste tracking may now count toward a green-restaurant
 * certification. Worded as "may qualify": only the Green Restaurant Association can certify a restaurant,
 * and the money programs listed are US ones. Shown once per browser tab session, 35 s after the welcome cards close.
 */
export function GreenMilestone({ restaurant, reduction }: { restaurant: string; reduction: number | null }) {
  const [open, setOpenState] = useState(live.open);
  const setOpen = (v: boolean) => {
    live.open = v;
    setOpenState(v);
  };
  const closeRef = useRef<HTMLButtonElement>(null);

  // the 35 s start once the welcome cards are out of the way, so the two never stack
  useEffect(() => {
    if (live.open || sessionStorage.getItem(SEEN_KEY)) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      clearTimeout(t);
      if (!live.dueAt) live.dueAt = Date.now() + DELAY_MS;
      t = setTimeout(() => setOpen(true), Math.max(0, live.dueAt - Date.now()));
    };
    if (localStorage.getItem(WELCOME_SEEN_KEY)) start();
    window.addEventListener("zwk:welcome-closed", start);
    return () => {
      clearTimeout(t);
      window.removeEventListener("zwk:welcome-closed", start);
    };
     
  }, []);

  useEffect(() => {
    if (!open) return;
    sessionStorage.setItem(SEEN_KEY, "1");
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
     
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-sm motion-safe:animate-[fade-in_200ms_ease-out]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="green-title"
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-[2rem] bg-white shadow-2xl motion-safe:animate-[pop-in_320ms_cubic-bezier(0.2,0.9,0.3,1.2)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center gap-5 rounded-t-[2rem] bg-ink px-6 pt-8 pb-7 text-center text-white sm:flex-row sm:text-left">
          {/* our own seal, not the association's logo */}
          <div aria-hidden className="relative grid size-28 shrink-0 place-items-center rounded-full bg-lime">
            <div className="grid size-[5.6rem] place-items-center rounded-full border-2 border-dashed border-ink/40 bg-ink text-5xl">🌱</div>
            <span className="absolute -bottom-2 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-black tracking-widest text-ink uppercase">
              milestone
            </span>
          </div>
          <div>
            <p className="text-sm font-semibold text-scan">Green restaurant milestone</p>
            <h2 id="green-title" className="mt-1 font-display text-2xl leading-tight font-black sm:text-3xl">
              {restaurant} may now qualify for Certified Green Restaurant®
            </h2>
            <p className="mt-2 text-sm text-white/70">
              You log every throw{reduction !== null && reduction > 0 ? ` and cut your waste rate ${reduction}% since week 1` : ""}. Waste tracking and
              waste reduction earn points toward the Green Restaurant Association&apos;s certification.
            </p>
          </div>
        </div>

        <div className="px-6 py-6">
          <h3 className="font-display text-lg font-extrabold">What it can unlock</h3>
          <ul className="mt-3 space-y-3 text-sm">
            <li className="flex gap-3 rounded-2xl bg-row p-3.5">
              <span aria-hidden className="text-2xl">🏅</span>
              <span>
                <span className="block font-semibold">Certification and a public listing</span>
                <span className="text-ink-soft">Points and up to 4-star status for waste tracking, composting and zero-waste work: a verified badge for marketing and catering bids.</span>
              </span>
            </li>
            <li className="flex gap-3 rounded-2xl bg-row p-3.5">
              <span aria-hidden className="text-2xl">🧾</span>
              <span>
                <span className="block font-semibold">Tax deductions for donating surplus food</span>
                <span className="text-ink-soft">
                  In the US, food given to a 501(c)(3) food bank can earn an enhanced federal deduction (IRC §170(e)(3)), and several states add credits. You need a
                  written receipt from the charity and a record of what the food cost you.
                </span>
              </span>
            </li>
            <li className="flex gap-3 rounded-2xl bg-row p-3.5">
              <span aria-hidden className="text-2xl">🌍</span>
              <span>
                <span className="block font-semibold">Grants and rebates</span>
                <span className="text-ink-soft">Food-waste pilot grants (such as ReFED&apos;s), and city rebates on compost bins and hauling where organic waste rules apply.</span>
              </span>
            </li>
          </ul>
          <p className="mt-4 text-xs text-ink-soft">
            These programs are run by others, mostly in the US. This app doesn&apos;t certify you: the Green Restaurant Association decides. Check what applies where you are.
          </p>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="rounded-full border border-ink/20 px-5 py-3 text-sm font-semibold hover:bg-row">
              Later
            </button>
            <a
              href="https://www.dinegreen.com/certification-standards"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-ink px-5 py-3 text-center text-sm font-semibold text-white hover:bg-ink/90"
            >
              See the certification standards ↗
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
