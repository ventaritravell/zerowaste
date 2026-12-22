"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * Hides the menu bar while the bin camera fills the screen, so the camera is the whole page. It slides
 * back as soon as the page is scrolled down past the camera. Pages without a camera always show it.
 */
export function HideOverCamera({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const cam = document.querySelector("[data-camera-screen]");
    if (!cam) return;
    const io = new IntersectionObserver(([e]) => setHidden(e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] });
    io.observe(cam);
    return () => io.disconnect();
  }, []);
  return (
    <div
      inert={hidden}
      className={`transition-[translate,opacity] duration-300 motion-reduce:transition-none ${hidden ? "pointer-events-none translate-y-24 opacity-0" : ""}`}
    >
      {children}
    </div>
  );
}
