"use client";

import { useRef } from "react";
import { DeliveryForm } from "./DeliveryForm";

type Item = { id: number; name: string; unit: string };

/** The page's main action: opens the "Record a delivery" form in a pop-up. */
export function RecordDeliveryButton({ catalog }: { catalog: Item[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className="flex items-center gap-2 rounded-2xl bg-lime px-5 py-3 font-display text-base font-bold text-white shadow-sm hover:brightness-110"
      >
        <span aria-hidden className="text-xl leading-none">
          +
        </span>
        Record a delivery
      </button>
      <dialog
        ref={ref}
        aria-label="Record a delivery"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[1.75rem] bg-transparent p-0 backdrop:bg-ink/50 backdrop:backdrop-blur-sm"
      >
        <div className="relative">
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="absolute top-4 right-4 z-10 grid size-8 place-items-center rounded-full bg-row text-ink-soft hover:text-ink"
          >
            ✕
          </button>
          <DeliveryForm catalog={catalog} />
        </div>
      </dialog>
    </>
  );
}
