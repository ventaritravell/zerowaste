// Copies the detector's runtime (onnxruntime-web WASM) into public/ort so the bin camera loads it
// from this site, not a CDN. Same-origin files are what let the page turn on many-core detection.
// Runs before dev and build; the files are large, so they stay out of git (see .gitignore).
import { copyFileSync, mkdirSync } from "node:fs";

const FILES = [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
];
mkdirSync("public/ort", { recursive: true });
for (const f of FILES) copyFileSync(`node_modules/onnxruntime-web/dist/${f}`, `public/ort/${f}`);
console.log(`copied ${FILES.length} detector files to public/ort`);
