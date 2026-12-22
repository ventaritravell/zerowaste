"use client";

import { useEffect, useRef, useState } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { fmtKg } from "@/domain/format";
import { sendCamera, type LinkState, type LoggedNote } from "../phoneLink";

const STATE_TEXT: Record<LinkState, string> = {
  waiting: "Looking for the PC… keep the bin page open there",
  connecting: "Connecting to the PC…",
  live: "Live on the PC",
  lost: "Lost the PC. Reconnecting…",
};

/** The phone end: full-screen camera, sent to the PC. Nothing to tap once it's running. */
export function PhoneCamera({ code }: { code: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<LinkState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ note: LoggedNote; at: number } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) return;
    let link: { close(): void } | null = null;
    let stream: MediaStream | null = null;
    let gone = false;
    // a phone screen that turns off stops the camera: keep it on while this page is open
    let lock: { release(): Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } };
    const keepAwake = () => nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    const onVisible = () => document.visibilityState === "visible" && keepAwake();
    document.addEventListener("visibilitychange", onVisible);
    void keepAwake();

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This page needs the secure https link, in Chrome or Safari, to use the camera.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        const name = (e as DOMException)?.name;
        setError(
          name === "NotAllowedError"
            ? "The camera is blocked. Allow it for this site in the browser's settings, then tap Try again."
            : "The camera didn't start. Close other apps using it, then tap Try again.",
        );
        return;
      }
      if (gone) return stream.getTracks().forEach((t) => t.stop());
      setError(null);
      if (videoRef.current) videoRef.current.srcObject = stream;
      link = sendCamera(code, stream, { state: setState, note: (note) => setLast({ note, at: Date.now() }) });
    })();

    return () => {
      gone = true;
      link?.close();
      stream?.getTracks().forEach((t) => t.stop());
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
    };
  }, [code, tries]);

  // the "logged" banner stays a few seconds
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setLast((l) => (l === last ? null : l)), 5000);
    return () => clearTimeout(t);
  }, [last]);

  if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) {
    return (
      <main className="grid h-dvh place-items-center bg-ink p-8 text-center text-white">
        <div>
          <p className="font-display text-2xl font-extrabold">Scan the code on the PC</p>
          <p className="mt-2 text-sm text-white/70">On the PC, open the bin camera and tap Use phone as camera. Then scan its QR code with this phone.</p>
        </div>
      </main>
    );
  }

  const live = state === "live";
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />

      <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/70 to-transparent px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8">
        <span aria-hidden className={`size-3 shrink-0 rounded-full ${live ? "animate-pulse bg-tomato" : "bg-white/50"}`} />
        <p role="status" className="font-robot text-sm tracking-wide">
          {error ? "Camera off" : state ? STATE_TEXT[state] : "Starting the camera…"}
        </p>
      </div>

      {last && (
        <div role="status" className="print-in absolute inset-x-4 bottom-[max(1.5rem,env(safe-area-inset-bottom))] rounded-[1.5rem] bg-white/95 p-4 text-ink shadow-xl">
          <p className="font-robot text-xs tracking-widest text-ink-soft uppercase">Logged on the PC</p>
          <ul className="mt-1 space-y-1">
            {last.note.items.map((it, i) => (
              <li key={i} className="flex items-center gap-3">
                <FoodIcon name={it.label} size={28} />
                <span className="font-display text-xl font-extrabold">{it.label}</span>
                <span className="ml-auto text-sm text-ink-soft tabular-nums">
                  {fmtKg(it.kg)}
                  {it.spoiled ? " · spoiled" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 grid place-items-center bg-black/70 p-8 text-center">
          <div className="max-w-sm">
            <p className="font-display text-2xl font-extrabold">Camera is off</p>
            <p className="mt-2 text-sm text-white/75">{error}</p>
            <button onClick={() => setTries((t) => t + 1)} className="mt-5 rounded-full bg-lime px-6 py-3 font-display text-lg font-black">
              Try again
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
