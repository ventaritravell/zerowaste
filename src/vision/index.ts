import { GeminiVision } from "./gemini";
import type { VisionProvider } from "./types";

export function getVisionProvider(): VisionProvider {
  const name = (process.env.VISION_PROVIDER || "gemini").toLowerCase();
  switch (name) {
    case "gemini":
    default:
      return new GeminiVision();
  }
}
