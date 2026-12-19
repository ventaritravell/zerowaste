"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export const WELCOME_SEEN_KEY = "zwk-welcome-seen";

const STEPS = [
  {
    picture: "/food/video-camera.png",
    eyebrow: "1 · The bin",
    title: "A camera watches your bin",
    body: "Hold each thing over the bin before you drop it. The camera names it and weighs it by eye: “Bananas · 1.6 kg”, so every kilo of food in the bin is counted.",
    tint: "bg-lime-soft",
  },
  {
    picture: "/food/banana.png",
    eyebrow: "2 · The pattern",
    title: "It learns what you over-buy",
    body: "Bananas binned every week? Oat milk gone by Thursday? Avocados left to spoil in an old box? You see it on Today, in kilos of food binned.",
    tint: "bg-[#fff6d6]",
  },
  {
    picture: "/food/delivery-truck.png",
    eyebrow: "3 · The fix",
    title: "Next week's order fixes itself",
    body: "Orders drafts next week's supplier order from what you really used. You check it and send it on Telegram. Less food in the bin, and less on the bill too.",
    tint: "bg-[#e3f1ff]",
  },
];

// Kept outside React: the dashboard re-renders every 5 s and may remount this component; the cards must stay put.
const live = { open: false, step: 0 };

/** First visit only: three cards that say what this app is. "How it works" (sidebar, top bar) opens them again. */
export function Welcome({ restaurant }: { restaurant: string }) {
  const [open, setOpenState] = useState(live.open);
  const [step, setStepState] = useState(live.step);
  const setOpen = (v: boolean) => {
    live.open = v;
    setOpenState(v);
  };
  const setStep = (v: number | ((s: number) => number)) =>
    setStepState((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      live.step = next;
      return next;
    });
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const show = () => {
      setStep(0);
      setOpen(true);
    };
    if (!localStorage.getItem(WELCOME_SEEN_KEY) && !live.open) show();
    window.addEventListener("zwk:welcome", show);
    return () => window.removeEventListener("zwk:welcome", show);
     
  }, []);

  const close = () => {
    localStorage.setItem(WELCOME_SEEN_KEY, "1");
    setOpen(false);
    window.dispatchEvent(new Event("zwk:welcome-closed"));
  };

  useEffect(() => {
    if (!open) return;
    nextRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setStep((s) => Math.min(STEPS.length - 1, s + 1));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close/setStep only touch stable state
  }, [open]);

  if (!open) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/60 p-4 backdrop-blur-sm motion-safe:animate-[fade-in_200ms_ease-out]">
      <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="w-full max-w-md overflow-hidden rounded-[2rem] bg-white shadow-2xl motion-safe:animate-[pop-in_320ms_cubic-bezier(0.2,0.9,0.3,1.2)]">
        <div className={`relative grid h-56 place-items-center ${s.tint}`}>
          <p className="absolute top-4 left-5 text-xs font-semibold text-ink-soft">Welcome to {restaurant}&apos;s zero-waste kitchen</p>
          <button type="button" onClick={close} className="absolute top-3 right-4 rounded-full px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-white/60">
            Skip
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={s.picture} src={s.picture} alt="" className="size-32 drop-shadow-xl motion-safe:animate-[pop-in_320ms_ease-out]" />
        </div>
        <div className="px-6 pt-5 pb-6">
          <p className="text-xs font-semibold text-basil">{s.eyebrow}</p>
          <h2 id="welcome-title" className="mt-1 font-display text-2xl leading-tight font-black">
            {s.title}
          </h2>
          <p className="mt-2 min-h-[4.5rem] text-sm text-ink-soft">{s.body}</p>
          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
              {STEPS.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Step ${i + 1}`}
                  onClick={() => setStep(i)}
                  className={`h-2 rounded-full transition-all ${i === step ? "w-6 bg-ink" : "w-2 bg-ink/20"}`}
                />
              ))}
            </div>
            {last ? (
              <Link ref={nextRef as never} href="/" onClick={close} className="rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white hover:bg-ink/90">
                See today →
              </Link>
            ) : (
              <button ref={nextRef} type="button" onClick={() => setStep(step + 1)} className="rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white hover:bg-ink/90">
                Next →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
