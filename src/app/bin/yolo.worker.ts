/**
 * Runs YOLO11n off the main thread so the camera video never stutters while the model works.
 * WebGPU (phone/laptop graphics chip) when the browser has it, otherwise WebAssembly on the CPU.
 * In:  { type: "frame", bitmap: ImageBitmap }      (the bitmap is transferred and closed here)
 * Out: { type: "ready", backend } | { type: "error", message } | { type: "boxes", boxes, ms }
 */
import type { InferenceSession, Tensor } from "onnxruntime-web";
import { INPUT, decodeYolo, letterbox, nms, toChw } from "./yolo";

// Pinned to the installed onnxruntime-web so the downloaded WASM matches the JS.
const ORT_CDN = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";

type Ort = typeof import("onnxruntime-web");
const post = (msg: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(msg);

let ort: Ort | null = null;
let session: InferenceSession | null = null;
const canvas = new OffscreenCanvas(INPUT, INPUT);
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

async function start() {
  const gpu = "gpu" in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
  ort = gpu ? await import("onnxruntime-web/webgpu") : await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = ORT_CDN;
  ort.env.wasm.numThreads = 1; // threads need cross-origin isolation, which the site doesn't have
  const model = await fetch(new URL("/models/yolo11n.onnx", self.location.origin)).then((r) => {
    if (!r.ok) throw new Error(`model ${r.status}`);
    return r.arrayBuffer();
  });
  const providers = gpu ? ["webgpu", "wasm"] : ["wasm"];
  session = await ort.InferenceSession.create(model, { executionProviders: providers, graphOptimizationLevel: "all" });
  post({ type: "ready", backend: gpu ? "webgpu" : "wasm" });
}

async function detect(bitmap: ImageBitmap) {
  if (!ort || !session) return bitmap.close();
  const t0 = performance.now();
  const lb = letterbox(bitmap.width, bitmap.height);
  ctx.fillStyle = "rgb(114,114,114)"; // YOLO's own letterbox grey
  ctx.fillRect(0, 0, INPUT, INPUT);
  ctx.drawImage(bitmap, lb.padX, lb.padY, lb.w, lb.h);
  bitmap.close();
  const pixels = ctx.getImageData(0, 0, INPUT, INPUT).data;
  const input = new ort.Tensor("float32", toChw(pixels, INPUT * INPUT), [1, 3, INPUT, INPUT]);
  const result = await session.run({ [session.inputNames[0]]: input });
  const out = result[session.outputNames[0]] as Tensor;
  const boxes = nms(decodeYolo((await out.getData()) as Float32Array, lb));
  out.dispose();
  post({ type: "boxes", boxes, ms: Math.round(performance.now() - t0) });
}

self.onmessage = (e: MessageEvent<{ type: "frame"; bitmap: ImageBitmap }>) => {
  if (e.data?.type === "frame") detect(e.data.bitmap).catch((err) => post({ type: "error", message: String(err) }));
};

start().catch((err) => post({ type: "error", message: String(err) }));
