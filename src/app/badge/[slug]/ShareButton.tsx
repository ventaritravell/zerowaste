"use client";

import { useState } from "react";

/** Opens the phone's share sheet; on a computer it copies the link instead. */
export function ShareButton({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
      } catch {
        /* closed the share sheet */
      }
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button type="button" onClick={share} className="w-full rounded-full bg-white py-3.5 text-base font-bold text-ink hover:bg-white/90" aria-live="polite">
      {copied ? "Link copied" : "Share"}
    </button>
  );
}
