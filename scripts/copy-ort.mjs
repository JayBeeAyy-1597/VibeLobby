// Copy the ONNX Runtime WebAssembly files into public/ort so the local voice
// worker loads them from the app bundle and works offline.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@huggingface", "transformers", "dist");
const to = join(root, "public", "ort");
const files = ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"];

mkdirSync(to, { recursive: true });
for (const file of files) {
  const source = join(from, file);
  const target = join(to, file);
  if (!existsSync(source)) {
    console.error(`Missing ${source}. Run npm install first.`);
    process.exit(1);
  }
  copyFileSync(source, target);
}
console.log(`Copied ${files.length} ONNX runtime files to public/ort`);
