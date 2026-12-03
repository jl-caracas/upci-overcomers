import type { Word, Worker } from "tesseract.js";
import { recognizeHandwriting, type HandwritingCrop } from "./giving-trocr";
import { emptySlip, slipAmount, slipCents, slipDate, type GivingSlip, type SlipScan } from "./giving-slip";

// Coordinates inside the printed slip's boxes, measured on the supplied reference.
const reference = { width: 1076, height: 1648 };
const rows = [
  { key: "name", label: "NAME", x: 48, y: 491, box: [285, 460, 1001, 512] },
  { key: "date", label: "DATE", x: 48, y: 582, box: [285, 557, 1001, 609] },
  { key: "tithes", label: "TITHES", x: 147, y: 768, box: [485, 740, 1001, 792] },
  { key: "offering", label: "OFFERING", x: 148, y: 866, box: [485, 840, 1001, 892] },
  { key: "pledges", label: "PLEDGES", x: 155, y: 967, box: [485, 941, 1001, 993] },
  { key: "building", label: "BUILDING", x: 159, y: 1068, box: [485, 1041, 1001, 1093] },
  { key: "total", label: "TOTAL", x: 350, y: 1168, box: [578, 1141, 1001, 1193] },
] as const;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function axis(points: [number, number][], fallbackScale: number, minSpan: number) {
  const slopes = points.flatMap(([x, y], index) =>
    points.slice(index + 1)
      .filter(([next]) => Math.abs(next - x) >= minSpan)
      .map(([nextX, nextY]) => (nextY - y) / (nextX - x))
      .filter((scale) => scale > fallbackScale * 0.45 && scale < fallbackScale * 1.65),
  );
  const scale = slopes.length ? median(slopes) : fallbackScale;
  const offset = median(points.map(([before, after]) => after - before * scale));
  return (coordinate: number) => Math.round(coordinate * scale + offset);
}

function geometry(words: Word[], width: number, height: number) {
  const anchors = rows.flatMap((row) => {
    const word = words
      .filter((entry) => entry.text.toUpperCase().replace(/[^A-Z]/g, "") === row.label)
      .sort((a, b) => b.confidence - a.confidence)[0];
    return word ? [{ row, word }] : [];
  });
  if (anchors.length < 4) {
    throw new Error("Could not line up the giving slip. Try a straight photo with the whole slip visible.");
  }
  const x = axis(anchors.map(({ row, word }) => [row.x, word.bbox.x0]), width / reference.width, 75);
  const y = axis(anchors.map(({ row, word }) => [row.y, (word.bbox.y0 + word.bbox.y1) / 2]), height / reference.height, 120);

  return ([left, top, right, bottom]: readonly number[], label?: string) => {
    const anchor = anchors.find(({ row }) => row.label === label);
    const offset = anchor ? Math.round((anchor.word.bbox.y0 + anchor.word.bbox.y1) / 2 - y(anchor.row.y)) : 0;
    const rectangle = { left: x(left), top: y(top) + offset, width: x(right) - x(left), height: y(bottom) - y(top) };
    if (rectangle.left < 0 || rectangle.top < 0 || rectangle.width < 1 || rectangle.height < 1 ||
        rectangle.left + rectangle.width > width || rectangle.top + rectangle.height > height) {
      throw new Error("Part of the giving slip is outside the photo. Retake it with all the boxes visible.");
    }
    return rectangle;
  };
}

type ScanBox = { left: number; top: number; width: number; height: number };
type InkMode = "blue" | "blue-strong" | "contrast";

function inkCrop(context: CanvasRenderingContext2D, box: ScanBox, mode: InkMode, preserveTone = false) {
  const { width, height, data } = context.getImageData(box.left, box.top, box.width, box.height);
  let minX = width, minY = height, maxX = -1, maxY = -1, count = 0;
  const mask = new Uint8Array(width * height);
  const rowCounts = new Uint16Array(height);
  const columnCounts = new Uint16Array(width);

  for (let index = 0; index < mask.length; index += 1) {
    const pixel = index * 4;
    const red = data[pixel], green = data[pixel + 1], blue = data[pixel + 2];
    const threshold = mode === "blue-strong" ? 22 : 11;
    const isInk = mode === "contrast"
      ? red + green + blue < 425
      : blue - Math.min(red, green) > threshold && blue + red + green < 670 && blue > green + 6;
    if (!isInk) continue;
    mask[index] = 1;
    rowCounts[Math.floor(index / width)] += 1;
    columnCounts[index % width] += 1;
  }

  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const x = index % width, y = Math.floor(index / width);
    if (mode === "contrast" && (rowCounts[y] > width * 0.6 || columnCounts[x] > height * 0.85)) {
      mask[index] = 0;
      continue;
    }
    count += 1;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (count < Math.max(20, width * height * 0.0015) || maxY - minY < 5 || maxX - minX < 2) return null;

  const glyphWidth = maxX - minX + 1, glyphHeight = maxY - minY + 1;
  const crop = document.createElement("canvas");
  const scale = Math.min(3, Math.max(1, 85 / glyphHeight));
  const padding = 14;
  crop.width = Math.ceil(glyphWidth * scale) + 2 * padding;
  crop.height = Math.ceil(glyphHeight * scale) + 2 * padding;
  const output = crop.getContext("2d");
  if (!output) return null;
  output.fillStyle = "white";
  output.fillRect(0, 0, crop.width, crop.height);
  output.fillStyle = "black";
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (mask[y * width + x]) {
        if (preserveTone) {
          const pixel = (y * width + x) * 4;
          const shade = Math.round((data[pixel] + data[pixel + 1] + data[pixel + 2]) / 3);
          output.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
        }
        output.fillRect(Math.floor((x - minX) * scale) + padding, Math.floor((y - minY) * scale) + padding,
          Math.ceil(scale), Math.ceil(scale));
      }
    }
  }
  return crop;
}

function inkRatio(context: CanvasRenderingContext2D, box: { left: number; top: number; width: number; height: number }) {
  const pixels = context.getImageData(box.left, box.top, box.width, box.height).data;
  let dark = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index] + pixels[index + 1] + pixels[index + 2] < 405) dark += 1;
  }
  return dark / (pixels.length / 4);
}

async function prepareScan(file: File) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1800 / Math.max(bitmap.height, bitmap.width));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser could not open the scan.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
  } finally {
    bitmap.close();
  }
}

type PreparedScan = Awaited<ReturnType<typeof prepareScan>>;
type SlipRow = (typeof rows)[number];

function parseValue(row: SlipRow, value: string) {
  const text = value.trim().replace(/\s+/g, " ");
  if (row.key === "name") return /^\p{L}[\p{L}\p{M} .’'-]+$/u.test(text) ? text.slice(0, 120) : "";
  const compact = text.replace(/\s*([,./-])\s*/g, "$1");
  if (row.key === "date") return slipDate(compact);
  const amount = slipCents(compact.replace(/^PHP\s*/i, ""));
  return amount === null ? "" : slipAmount(amount);
}

function parseHandwrittenValue(row: SlipRow, text: string) {
  const exact = parseValue(row, text);
  if (exact || row.key === "name" || row.key === "date") return exact;
  // The model sometimes reads the decimal mark on a slip as a space or comma.
  const amount = text.trim().replace(/^(?:₱|PHP)\s*/i, "")
    .match(/^(\d{1,3}(?:[ ,]\d{3})+|\d{1,8})[ ,](\d{2})$/);
  return amount ? parseValue(row, `${amount[1].replaceAll(" ", "").replaceAll(",", "")}.${amount[2]}`) : "";
}

function setValue(draft: GivingSlip, key: SlipRow["key"], value: string) {
  if (key === "name" || key === "date" || key === "total") draft[key] = value;
  else draft.amounts[key] = value;
}

function readPaymentMethod(context: CanvasRenderingContext2D, rectangle: ReturnType<typeof geometry>) {
  const cash = inkRatio(context, rectangle([155, 1289, 207, 1332]));
  const gcash = inkRatio(context, rectangle([654, 1291, 705, 1336]));
  if (Math.min(cash, gcash) < 0.035 && Math.abs(cash - gcash) > 0.035) {
    return cash > gcash ? "cash" : "gcash";
  }
  return "";
}

async function readSlip(
  { canvas, context }: PreparedScan,
  signal: AbortSignal,
  worker: Worker,
  progress: (message: string) => void,
): Promise<SlipScan & { engine: string }> {
  const { PSM } = await import("tesseract.js");
  signal.throwIfAborted();
  progress("Locating the giving slip…");
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: "" });
  const { data: page } = await worker.recognize(canvas, {}, { blocks: true });
  const words = page.blocks?.flatMap((block) => block.paragraphs.flatMap((paragraph) =>
    paragraph.lines.flatMap((line) => line.words),
  )) ?? [];
  const rectangle = geometry(words, canvas.width, canvas.height);
  const draft: GivingSlip = { ...emptySlip, amounts: { ...emptySlip.amounts } };
  const review: SlipScan["review"] = [];

  const fields = rows.flatMap((row) => {
    const box = rectangle(row.box, row.label);
    const blue = inkCrop(context, box, "blue");
    const primary = blue ?? inkCrop(context, box, "contrast");
    return primary ? [{ row, box, primary, mode: blue ? "blue" as const : "contrast" as const }] : [];
  });
  const crops: HandwritingCrop[] = fields.flatMap(({ row, box, primary, mode }) => {
    const toned = inkCrop(context, box, mode, true) ?? primary;
    const image = toned.getContext("2d")?.getImageData(0, 0, toned.width, toned.height);
    return image ? [{ key: row.key, image }] : [];
  });
  let handwriting: Awaited<ReturnType<typeof recognizeHandwriting>> | undefined;
  if (crops.length) {
    try {
      handwriting = await recognizeHandwriting(crops, signal, progress);
    } catch {
      signal.throwIfAborted();
      progress("Using the on-device fallback…");
    }
  }

  let usedTrOCR = false;
  let usedFallback = false;
  for (const { row, box, primary, mode } of fields) {
    signal.throwIfAborted();
    const handwritten = handwriting?.get(row.key) ?? "";
    const candidate = parseHandwrittenValue(row, handwritten);

    progress(`Checking ${row.label.toLowerCase()}…`);
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
      tessedit_char_whitelist: row.key === "name" ? "" : row.key === "date" ? "0123456789./-" : "0123456789.,",
    });
    const first = await worker.recognize(primary);
    signal.throwIfAborted();
    const recognized = parseValue(row, first.data.text);
    if (candidate) {
      setValue(draft, row.key, candidate);
      usedTrOCR = true;
      if (!parseValue(row, handwritten) || recognized.toLowerCase() !== candidate.toLowerCase() ||
          first.data.confidence < 60) review.push(row.key);
      continue;
    }

    usedFallback = true;
    const tighterBlue = mode === "blue" ? inkCrop(context, box, "blue-strong") : null;
    const second = tighterBlue
      ? await worker.recognize(tighterBlue)
      : await worker.recognize(canvas, { rectangle: box });
    const other = parseValue(row, second.data.text);
    if (recognized && recognized.toLowerCase() === other.toLowerCase() &&
        Math.min(first.data.confidence, second.data.confidence) >= 60) {
      setValue(draft, row.key, recognized);
    } else {
      review.push(row.key);
    }
  }

  const writtenTotal = slipCents(draft.total);
  const allocationTotal = Object.values(draft.amounts).reduce((sum, amount) => sum + (slipCents(amount) ?? 0), 0);
  if (writtenTotal !== null && writtenTotal !== allocationTotal) {
    for (const { row: { key } } of fields) {
      if (key !== "name" && key !== "date" && !review.includes(key)) review.push(key);
    }
  }

  draft.method = readPaymentMethod(context, rectangle);
  const engine = usedTrOCR ? (usedFallback ? "TrOCR and Tesseract" : "TrOCR") : "Tesseract";
  return { draft, review, engine };
}

export async function scanGivingSlip(file: File, signal: AbortSignal, progress: (message: string) => void) {
  const prepared = await prepareScan(file);
  signal.throwIfAborted();
  const { createWorker, OEM } = await import("tesseract.js");
  signal.throwIfAborted();
  const assetPath = new URL("/giving-ocr/", window.location.origin);
  let worker: Worker | undefined;
  let cancel: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    cancel = () => reject(new DOMException("Scan cancelled", "AbortError"));
    signal.addEventListener("abort", cancel, { once: true });
  });
  const scan = async () => {
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: new URL("worker.min.js", assetPath).href,
      corePath: assetPath.href,
      langPath: assetPath.href,
      workerBlobURL: false,
      errorHandler: (error) => console.warn("Giving slip OCR worker error", error),
    });
    if (signal.aborted) {
      await worker.terminate();
      signal.throwIfAborted();
    }
    return readSlip(prepared, signal, worker, progress);
  };
  try {
    return await Promise.race([scan(), interrupted]);
  } finally {
    signal.removeEventListener("abort", cancel);
    await worker?.terminate();
  }
}
