/// <reference lib="webworker" />
// Local Whisper dictation. Runs fully in this Web Worker on this computer.
// The model downloads once from Hugging Face and is cached by the WebView.

import { env, pipeline } from "@huggingface/transformers";

const scope = self as unknown as DedicatedWorkerGlobalScope;
type Request = { type: "load"; repo: string } | { type: "transcribe"; audio: Float32Array };

// Serve the ONNX runtime from the app bundle (public/ort, copied at build time)
// so dictation works offline after the first model download.
env.allowLocalModels = false;
const onnx = (env.backends as unknown as { onnx: { wasm: Record<string, unknown> } }).onnx;
onnx.wasm.wasmPaths = {
  wasm: new URL("/ort/ort-wasm-simd-threaded.jsep.wasm", scope.location.origin).href,
  mjs: new URL("/ort/ort-wasm-simd-threaded.jsep.mjs", scope.location.origin).href,
};

type Transcriber = (audio: Float32Array, options?: Record<string, unknown>) => Promise<{ text?: string }>;
let transcriber: Transcriber | null = null;
let loaded = "";

scope.onmessage = async (event: MessageEvent<Request>) => {
  const data = event.data;
  try {
    if (data.type === "load") {
      if (transcriber && loaded === data.repo) {
        scope.postMessage({ type: "ready", repo: data.repo });
        return;
      }
      transcriber = null;
      loaded = "";
      scope.postMessage({ type: "progress", repo: data.repo, percent: 0, file: "" });
      const pipe = await pipeline("automatic-speech-recognition", data.repo, {
        dtype: "q8",
        device: "wasm",
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === "progress" && typeof info.progress === "number") {
            scope.postMessage({
              type: "progress",
              repo: data.repo,
              percent: Math.max(0, Math.min(100, Math.round(info.progress))),
              file: info.file ?? "",
            });
          }
        },
      });
      transcriber = pipe as unknown as Transcriber;
      loaded = data.repo;
      scope.postMessage({ type: "ready", repo: data.repo });
    } else if (data.type === "transcribe") {
      if (!transcriber) throw new Error("Voice model is not loaded yet.");
      const output = await transcriber(data.audio, { task: "transcribe" });
      const text = (output?.text ?? "").replace(/\s+/g, " ").trim();
      scope.postMessage({ type: "result", text });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    scope.postMessage({ type: "error", message });
  }
};
