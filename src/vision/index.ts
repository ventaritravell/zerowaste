import { GeminiVision } from "./gemini";
import type { OrderReader, VisionProvider } from "./types";

export function getVisionProvider(): VisionProvider {
  const name = (process.env.VISION_PROVIDER || "gemini").toLowerCase();
  switch (name) {
    case "gemini":
    default:
      return new GeminiVision();
  }
}

/** Reads past orders (WhatsApp chat exports, Makro tickets, invoices). */
export function getOrderReader(): OrderReader {
  return new GeminiVision();
}
