import { env, pipeline, RawImage } from "./transformers.min.js";

const model = "Xenova/trocr-small-handwritten";
const revision = "02bea33ca09a70e2e2d91140a7e6e1a729606a5b";

env.allowLocalModels = false;
env.useBrowserCache = typeof caches !== "undefined";
env.useWasmCache = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = {
  mjs: new URL("./ort-wasm-simd-threaded.mjs", import.meta.url).href,
  wasm: new URL("./ort-wasm-simd-threaded.wasm", import.meta.url).href,
};

let reader;
let running = false;
self.onmessage = async ({ data: { crops } }) => {
  if (running) return;
  running = true;
  try {
    reader ??= await pipeline("image-to-text", model, {
      revision,
      dtype: "q8",
      device: "wasm",
      progress_callback: (event) => {
        if (event.status === "download" || event.status === "progress" || event.status === "done") {
          self.postMessage({ type: "download", file: event.file, progress: event.status === "done" ? 100 : event.progress });
        }
      },
    });
    const results = [];
    for (const { key, pixels, width, height } of crops) {
      self.postMessage({ type: "reading", key });
      const image = new RawImage(pixels, width, height, 4);
      const [{ generated_text: text }] = await reader(image, {
        max_new_tokens: key === "name" ? 24 : 12,
        num_beams: 1,
      });
      results.push({ key, text });
    }
    self.postMessage({ type: "result", results });
  } catch {
    self.postMessage({ type: "error" });
  } finally {
    running = false;
  }
};
