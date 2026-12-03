import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const output = fileURLToPath(new URL("../public/giving-ocr/", import.meta.url));
const engine = dirname(require.resolve("tesseract.js/package.json"));
const core = dirname(createRequire(require.resolve("tesseract.js")).resolve("tesseract.js-core/package.json"));
const english = dirname(require.resolve("@tesseract.js-data/eng/package.json"));
const transformersEntry = require.resolve("@huggingface/transformers");
const transformers = dirname(transformersEntry);
const onnx = dirname(createRequire(transformersEntry).resolve("onnxruntime-web"));

const assets = [
  [engine, "dist/worker.min.js", "worker.min.js"],
  [engine, "dist/worker.min.js.LICENSE.txt", "worker.min.js.LICENSE.txt"],
  [engine, "LICENSE.md", "Tesseract.js-LICENSE.md"],
  [core, "LICENSE", "Tesseract-core-LICENSE"],
  [english, "4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
  ...["lstm", "simd-lstm", "relaxedsimd-lstm"].map((variant) => {
    const file = `tesseract-core-${variant}.wasm.js`;
    return [core, file, file];
  }),
];

await mkdir(output, { recursive: true });
await Promise.all(assets.map(([directory, source, name]) =>
  copyFile(join(directory, source), join(output, name)),
));

const handwriting = join(output, "trocr");
await mkdir(handwriting, { recursive: true });
await Promise.all([
  copyFile(fileURLToPath(new URL("./giving-trocr-worker.mjs", import.meta.url)), join(handwriting, "worker.mjs")),
  copyFile(join(transformers, "transformers.min.js"), join(handwriting, "transformers.min.js")),
  copyFile(join(transformers, "..", "LICENSE"), join(handwriting, "Transformers-LICENSE")),
  ...["mjs", "wasm"].map((extension) => {
    const name = `ort-wasm-simd-threaded.${extension}`;
    return copyFile(join(onnx, name), join(handwriting, name));
  }),
]);
