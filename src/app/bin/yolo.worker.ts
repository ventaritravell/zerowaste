/**
 * Runs YOLO11n off the main thread so the camera video never stutters while the model works.
 * On start it times the graphics chip (WebGPU) against WebAssembly on every CPU core and keeps the
 * faster one: on many laptops the cores win, on phones usually the graphics chip.
 * In:  { type: "frame", bitmap: ImageBitmap }      (the bitmap is transferred and closed here)
 * Out: { type: "ready", backend } | { type: "error", message } | { type: "boxes", boxes, ms }
 */
import type { InferenceSession, Tensor } from "onnxruntime-web";
import { INPUT, decodeYolo, letterbox, nms, toChw } from "./yolo";

// Served by this site (scripts/copy-ort.mjs copies them from the installed package, so they always match).
const ORT_FILES = "/ort/";
const TRIAL_RUNS = 3;

type Ort = typeof import("onnxruntime-web");
const post = (msg: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(msg);

let ort: Ort | null = null;
let session: InferenceSession | null = null;
const canvas = new OffscreenCanvas(INPUT, INPUT);
const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

/** Median time of a few runs on a blank frame, after one warm-up run. */
async function timeRuns(s: InferenceSession): Promise<number> {
  const input = new ort!.Tensor("float32", new Float32Array(3 * INPUT * INPUT).fill(0.45), [1, 3, INPUT, INPUT]);
  const times: number[] = [];
  for (let i = 0; i <= TRIAL_RUNS; i++) {
    const t0 = performance.now();
    const r = await s.run({ [s.inputNames[0]]: input });
    const out = r[s.outputNames[0]] as Tensor;
    await out.getData();
    out.dispose();
    if (i > 0) times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

async function start() {
  const gpu = "gpu" in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
  ort = gpu ? await import("onnxruntime-web/webgpu") : await import("onnxruntime-web/wasm");
  ort.env.wasm.wasmPaths = ORT_FILES;
  // Threads need cross-origin isolation (the site sends the headers; Safari ignores them → one core).
  const cores = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  ort.env.wasm.numThreads = cores;
  const model = await fetch(new URL("/models/yolo11n.onnx", self.location.origin)).then((r) => {
    if (!r.ok) throw new Error(`model ${r.status}`);
    return r.arrayBuffer();
  });
  const opts = { graphOptimizationLevel: "all" as const };
  const cpu = await ort.InferenceSession.create(model, { ...opts, executionProviders: ["wasm"] });
  let backend = `wasm×${cores}`;
  session = cpu;
  if (gpu) {
    try {
      const gpuSession = await ort.InferenceSession.create(model, { ...opts, executionProviders: ["webgpu"] });
      const [gpuMs, cpuMs] = [await timeRuns(gpuSession), await timeRuns(cpu)];
      if (gpuMs < cpuMs) {
        session = gpuSession;
        backend = "webgpu";
        await cpu.release();
      } else await gpuSession.release();
      backend += ` (gpu ${Math.round(gpuMs)} ms vs cpu ${Math.round(cpuMs)} ms)`;
    } catch {
      // graphics chip refused the model: stay on the CPU
    }
  }
  post({ type: "ready", backend });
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
  const t1 = performance.now();
  const result = await session.run({ [session.inputNames[0]]: input });
  const out = result[session.outputNames[0]] as Tensor;
  const boxes = nms(decodeYolo((await out.getData()) as Float32Array, lb));
  out.dispose();
  const t2 = performance.now();
  post({ type: "boxes", boxes, ms: Math.round(t2 - t0), prepMs: Math.round(t1 - t0), runMs: Math.round(t2 - t1) });
}

self.onmessage = (e: MessageEvent<{ type: "frame"; bitmap: ImageBitmap }>) => {
  if (e.data?.type === "frame") detect(e.data.bitmap).catch((err) => post({ type: "error", message: String(err) }));
};

start().catch((err) => post({ type: "error", message: String(err) }));
