"use client";

import { useState } from "react";

/** Copies the offer message, for gardens reached by email or anything other than WhatsApp / Telegram. */
export function CopyMessage({ text, className = "" }: { text: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          setDone(false);
        }
      }}
      className={className}
    >
      <span aria-live="polite">{done ? "Copied ✓" : "Copy message"}</span>
    </button>
  );
}
