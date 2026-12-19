"use client";

import type { ReactNode } from "react";

/** Opens the "How it works" welcome cards from anywhere. */
export function HelpButton({ className, children, label }: { className: string; children: ReactNode; label?: string }) {
  return (
    <button type="button" aria-label={label} className={className} onClick={() => window.dispatchEvent(new Event("zwk:welcome"))}>
      {children}
    </button>
  );
}
