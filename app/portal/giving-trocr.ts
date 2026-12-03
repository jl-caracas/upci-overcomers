import type { SlipField } from "./giving-slip";

type FieldKey = Exclude<SlipField, "method">;
export type HandwritingCrop = { key: FieldKey; image: ImageData };
type Recognition = { key: FieldKey; text: string };
type WorkerUpdate =
  | { type: "download"; file: string; progress?: number }
  | { type: "reading"; key: FieldKey }
  | { type: "result"; results: Recognition[] }
  | { type: "error" };

let worker: Worker | undefined;

export function disposeTrOCR() {
  worker?.terminate();
  worker = undefined;
}

export async function recognizeHandwriting(
  crops: HandwritingCrop[],
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  signal.throwIfAborted();
  worker ??= new Worker("/giving-ocr/trocr/worker.mjs", { type: "module", name: "giving-slip-trocr" });
  const current = worker;
  progress("Loading handwritten OCR…");

  try {
    return await new Promise<Map<FieldKey, string>>((resolve, reject) => {
      const cleanup = () => {
        window.clearTimeout(timeout);
        signal.removeEventListener("abort", abort);
        current.removeEventListener("message", receive);
        current.removeEventListener("error", fail);
        current.removeEventListener("messageerror", fail);
      };
      const abort = () => { cleanup(); reject(signal.reason); };
      const fail = () => { cleanup(); reject(new Error("Handwritten OCR could not start or finish.")); };
      const receive = ({ data }: MessageEvent<WorkerUpdate>) => {
        if (data.type === "download") {
          const name = data.file.split("/").pop() ?? "";
          const part = name.startsWith("encoder") ? "encoder" : name.startsWith("decoder") ? "decoder" : "model files";
          const percent = typeof data.progress === "number" ? ` · ${Math.round(data.progress)}%` : "";
          progress(`Loading TrOCR ${part}${percent}…`);
        } else if (data.type === "reading") {
          progress(`Reading handwritten ${data.key}…`);
        } else if (data.type === "result") {
          cleanup();
          resolve(new Map(data.results.map(({ key, text }) => [key, text])));
        } else {
          fail();
        }
      };
      const timeout = window.setTimeout(fail, 120_000);
      signal.addEventListener("abort", abort, { once: true });
      current.addEventListener("message", receive);
      current.addEventListener("error", fail);
      current.addEventListener("messageerror", fail);
      const fields = crops.map(({ key, image: { data, width, height } }) => ({ key, pixels: data, width, height }));
      try {
        current.postMessage({ crops: fields }, fields.map(({ pixels }) => pixels.buffer));
      } catch {
        fail();
      }
    });
  } catch (error) {
    if (worker === current) disposeTrOCR();
    throw error;
  }
}
