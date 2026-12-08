import type { Word, Worker } from "tesseract.js";
import { recognizeHandwriting, type HandwritingCrop } from "./giving-trocr";
import { detectSlipCornerCandidates, openSlipPhoto, SlipAlignmentError, slipSize, straightenSlip, type SlipCorners } from "./giving-slip-alignment";
import { emptySlip, slipAmount, slipCents, slipDate, type GivingSlip, type SlipScan } from "./giving-slip";

// Coordinates inside the printed slip's boxes, measured on the supplied reference.
const rows = [
  { key: "name", label: "NAME", x: 48, y: 491, box: [285, 460, 1001, 512] },
  { key: "date", label: "DATE", x: 48, y: 582, box: [285, 557, 1001, 609] },
  { key: "tithes", label: "TITHES", x: 147, y: 768, box: [485, 740, 1001, 792] },
  { key: "offering", label: "OFFERING", x: 148, y: 866, box: [485, 840, 1001, 892] },
  { key: "pledges", label: "PLEDGES", x: 155, y: 967, box: [485, 941, 1001, 993] },
  { key: "building", label: "BUILDING", x: 159, y: 1068, box: [485, 1041, 1001, 1093] },
  { key: "total", label: "TOTAL", x: 350, y: 1168, box: [578, 1141, 1001, 1193] },
] as const;
const currentRows = [
  { key: "name", label: "NAME", box: [280, 449, 1002, 520] },
  { key: "date", label: "DATE", box: [281, 543, 1006, 617] },
  { key: "tithes", label: "TITHES", box: [479, 723, 1011, 796] },
  { key: "offering", label: "OFFERING", box: [482, 822, 1012, 894] },
  { key: "pledges", label: "PLEDGES", box: [482, 923, 1014, 994] },
  { key: "others", label: "OTHERS", box: [485, 1019, 1014, 1091] },
  { key: "total", label: "TOTAL", box: [573, 1156, 1010, 1226] },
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
    throw new SlipAlignmentError("Could not locate the writing boxes.");
  }
  const x = axis(anchors.map(({ row, word }) => [row.x, word.bbox.x0]), width / slipSize.width, 75);
  const y = axis(anchors.map(({ row, word }) => [row.y, (word.bbox.y0 + word.bbox.y1) / 2]), height / slipSize.height, 120);

  return ([left, top, right, bottom]: readonly number[], label?: string) => {
    const anchor = anchors.find(({ row }) => row.label === label);
    const offset = anchor ? Math.round((anchor.word.bbox.y0 + anchor.word.bbox.y1) / 2 - y(anchor.row.y)) : 0;
    const rectangle = { left: x(left), top: y(top) + offset, width: x(right) - x(left), height: y(bottom) - y(top) };
    if (rectangle.left < 0 || rectangle.top < 0 || rectangle.width < 1 || rectangle.height < 1 ||
        rectangle.left + rectangle.width > width || rectangle.top + rectangle.height > height) {
      throw new SlipAlignmentError("Some writing boxes could not be located inside the paper.");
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
  const rowThresholds = mode === "contrast" ? Array.from({ length: height }, (_, y) => {
    const samples = [];
    for (let x = 0; x < width; x += 8) {
      const pixel = (y * width + x) * 4;
      samples.push(data[pixel] + data[pixel + 1] + data[pixel + 2]);
    }
    return Math.min(610, median(samples) - 75);
  }) : [];

  for (let index = 0; index < mask.length; index += 1) {
    const pixel = index * 4;
    const red = data[pixel], green = data[pixel + 1], blue = data[pixel + 2];
    const threshold = mode === "blue-strong" ? 22 : 11;
    const isInk = mode === "contrast"
      ? red + green + blue < rowThresholds[Math.floor(index / width)]
      : blue - Math.min(red, green) > threshold && blue + red + green < 670 && blue > green + 6;
    if (!isInk) continue;
    mask[index] = 1;
    rowCounts[Math.floor(index / width)] += 1;
    columnCounts[index % width] += 1;
  }

  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue;
    const x = index % width, y = Math.floor(index / width);
    const nearHorizontalEdge = y < height * .15 || y > height * .85;
    const nearVerticalEdge = x < 6 || x > width - 7;
    if (mode === "contrast" &&
        (rowCounts[y] > width * (nearHorizontalEdge ? .3 : .6) ||
          (nearVerticalEdge && columnCounts[x] > height * .45))) {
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
  const samples = [];
  for (let index = 0; index < pixels.length; index += 16) {
    samples.push(pixels[index] + pixels[index + 1] + pixels[index + 2]);
  }
  samples.sort((a, b) => a - b);
  const threshold = Math.min(590, samples[Math.floor(samples.length * .75)] - 90);
  let dark = 0;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index] + pixels[index + 1] + pixels[index + 2] < threshold) dark += 1;
  }
  return dark / (pixels.length / 4);
}

type PreparedScan = Awaited<ReturnType<typeof openSlipPhoto>>;
type SlipRow = (typeof rows | typeof currentRows)[number];

function snappedBox(context: CanvasRenderingContext2D, [left, top, right, bottom]: readonly number[]) {
  const radius = 24;
  const x = left + 18;
  const stripWidth = right - left - 36;
  const stripTop = top - radius - 5;
  const { data } = context.getImageData(x, stripTop, stripWidth, bottom - top + 2 * radius + 11);
  function edge(expected: number, inner: number) {
    let best = -1;
    let bestScore = 0;
    for (let y = expected - radius; y <= expected + radius; y += 1) {
      let matches = 0;
      for (let column = 0; column < stripWidth; column += 4) {
        const p = ((y - stripTop) * stripWidth + column) * 4;
        const q = p + inner * 5 * stripWidth * 4;
        if (data[q] + data[q + 1] + data[q + 2] - data[p] - data[p + 1] - data[p + 2] >= 68) matches += 1;
      }
      if (matches * 4 / stripWidth < .55) continue;
      const score = matches - Math.abs(y - expected) / 3;
      if (score > bestScore) {
        bestScore = score;
        best = y;
      }
    }
    return best;
  }
  const upper = edge(top, 1);
  const lower = edge(bottom, -1);
  if (upper < 0 || lower < 0 || lower - upper < 40 || lower - upper > 105) return null;
  return { left: left + 13, top: upper + 10, width: right - left - 24, height: lower - upper - 17 };
}

function currentLayout(context: CanvasRenderingContext2D) {
  const fields = currentRows.map((row) => ({ row, box: snappedBox(context, row.box) }));
  if (fields.filter(({ box }) => box).length < 5 || !fields.at(-1)?.box) return null;
  return fields.map(({ row, box }) => ({
    row,
    box: box ?? { left: row.box[0] + 13, top: row.box[1] + 10, width: row.box[2] - row.box[0] - 24, height: row.box[3] - row.box[1] - 17 },
  }));
}

function parseValue(row: SlipRow, value: string) {
  const text = value.trim().replace(/\s+/g, " ");
  if (row.key === "name") return /^\p{L}[\p{L}\p{M} .’'-]+$/u.test(text) ? text.slice(0, 120) : "";
  if (row.key === "date") return slipDate(text) || slipDate(text.replace(/\s*([./-])\s*/g, "$1"));
  const compact = text.replace(/\s*([,./-])\s*/g, "$1");
  const amount = slipCents(compact.replace(/^PHP\s*/i, ""));
  return amount === null ? "" : slipAmount(amount);
}

function parseHandwrittenValue(row: SlipRow, text: string) {
  const exact = parseValue(row, text);
  if (exact || row.key === "name" || row.key === "date") return exact;
  const withoutPrefix = text.trim().replace(/^[#(]\s*(?=\d)/, "");
  if (withoutPrefix !== text.trim()) {
    const stripped = parseValue(row, withoutPrefix);
    if (stripped) return stripped;
  }
  const numeric = text.trim().replace(/^(?:₱|PHP)\s*/i, "");
  if (/^[\dOo]+[.,]?$/.test(numeric) && /\d/.test(numeric)) {
    return parseValue(row, numeric.replace(/[Oo]/g, "0").replace(/[.,]$/, ""));
  }
  // The model sometimes reads the decimal mark on a slip as a space or comma.
  const amount = numeric.match(/^(\d{1,3}(?:[ ,]\d{3})+|\d{1,8})[ ,](\d{2})$/);
  return amount ? parseValue(row, `${amount[1].replaceAll(" ", "").replaceAll(",", "")}.${amount[2]}`) : "";
}

function setValue(draft: GivingSlip, key: SlipRow["key"], value: string) {
  if (key === "name" || key === "date" || key === "total") draft[key] = value;
  else draft.amounts[key] = value;
}

function readPaymentMethod(context: CanvasRenderingContext2D, cashBox: ScanBox, gcashBox: ScanBox, aligned: boolean) {
  const cash = inkRatio(context, cashBox);
  const gcash = inkRatio(context, gcashBox);
  if (Math.min(cash, gcash) < (aligned ? .08 : .035) && Math.abs(cash - gcash) > .035) {
    return cash > gcash ? "cash" : "gcash";
  }
  return "";
}

// Read the boxes on the slip and combine handwriting results with the printed layout.
async function readSlip(
  original: PreparedScan,
  signal: AbortSignal,
  worker: Worker,
  progress: (message: string) => void,
  manualCorners?: SlipCorners,
): Promise<SlipScan & { engine: string }> {
  const { PSM } = await import("tesseract.js");
  progress("Aligning the giving slip…");
  let prepared = original;
  let detected: ReturnType<typeof currentLayout> = null;
  for (const corners of manualCorners ? [manualCorners] : detectSlipCornerCandidates(original.canvas)) {
    signal.throwIfAborted();
    const aligned = straightenSlip(original.canvas, corners);
    detected = currentLayout(aligned.context);
    if (detected || manualCorners) {
      prepared = aligned;
      break;
    }
  }
  const { canvas, context } = prepared;

  // Printed text identifies the legacy Building row. The current layout uses Others.
  progress("Locating the writing boxes…");
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: "" });
  const { data: page } = await worker.recognize(canvas, {}, { blocks: true });
  const words = page.blocks?.flatMap((block) => block.paragraphs.flatMap((paragraph) =>
    paragraph.lines.flatMap((line) => line.words),
  )) ?? [];
  const legacy = words.some(({ text }) => /^BUILDING$/i.test(text.replace(/[^A-Z]/gi, ""))) &&
    !words.some(({ text }) => /^OTHERS?$/i.test(text.replace(/[^A-Z]/gi, "")));
  const extraField = legacy ? "building" : "others";
  const rectangle = detected ? null : geometry(words, canvas.width, canvas.height);
  const boxes = rectangle ? rows.map((row) => ({ row, box: rectangle(row.box, row.label) })) : detected ?? [];
  const draft: GivingSlip = { ...emptySlip, amounts: { ...emptySlip.amounts } };
  const review: SlipScan["review"] = [];

  const fields = boxes.flatMap(({ row, box }) => {
    const blue = inkCrop(context, box, "blue");
    const primary = blue ?? inkCrop(context, box, "contrast");
    const field = row.key === "building" || row.key === "others" ? { ...row, key: extraField } as SlipRow : row;
    return primary ? [{ row: field, box, primary, mode: blue ? "blue" as const : "contrast" as const }] : [];
  });
  if (!fields.length) throw new SlipAlignmentError("No handwriting could be read in the writing boxes.");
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
  const alternatives = new Map<keyof GivingSlip["amounts"], string>();
  for (const { row, box, primary, mode } of fields) {
    signal.throwIfAborted();
    const handwritten = handwriting?.get(row.key) ?? "";
    const candidate = parseHandwrittenValue(row, handwritten);
    const amountField = row.key !== "name" && row.key !== "date";

    progress(`Checking ${row.label.toLowerCase()}…`);
    await worker.setParameters({
      tessedit_pageseg_mode: amountField ? PSM.SINGLE_WORD : PSM.SINGLE_LINE,
      tessedit_char_whitelist: row.key === "name" ? "" : row.key === "date" ? "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .,/\u002d" : "0123456789.,",
    });
    const first = await worker.recognize(primary);
    signal.throwIfAborted();
    const recognized = parseValue(row, first.data.text);
    if (candidate) {
      setValue(draft, row.key, candidate);
      usedTrOCR = true;
      if (!parseValue(row, handwritten) || recognized.toLowerCase() !== candidate.toLowerCase() ||
          first.data.confidence < 60) review.push(row.key);
      if (row.key !== "name" && row.key !== "date" && row.key !== "total" &&
          recognized && recognized !== candidate) {
        alternatives.set(row.key, recognized);
      }
      continue;
    }

    usedFallback = true;
    const tighterBlue = mode === "blue" ? inkCrop(context, box, "blue-strong") : null;
    if (amountField) await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    const fallbackCrop = tighterBlue ?? (amountField ? inkCrop(context, box, "contrast", true) : null);
    const second = fallbackCrop
      ? await worker.recognize(fallbackCrop)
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
    // Prefer a single competing OCR reading if it reconciles the handwritten total.
    // Keep the field flagged even when the arithmetic agrees.
    const matching = [...alternatives].filter(([key, value]) =>
      allocationTotal - (slipCents(draft.amounts[key]) ?? 0) + (slipCents(value) ?? 0) === writtenTotal,
    );
    if (matching.length === 1) {
      const [key, value] = matching[0];
      draft.amounts[key] = value;
      usedFallback = true;
    }
    for (const { row: { key } } of fields) {
      if (key !== "name" && key !== "date" && !review.includes(key)) review.push(key);
    }
  }

  draft.method = rectangle
    ? readPaymentMethod(context, rectangle([155, 1289, 207, 1332]), rectangle([654, 1291, 705, 1336]), false)
    // Sample the interiors to leave room for small variations in the paper outline.
    : readPaymentMethod(context, { left: 182, top: 1275, width: 43, height: 44 }, { left: 666, top: 1280, width: 38, height: 40 }, true);
  if (!draft.method) review.push("method");
  const engine = usedTrOCR ? (usedFallback ? "TrOCR and Tesseract" : "TrOCR") : "Tesseract";
  return { draft, review, engine, extraField };
}

// Run the scan in the browser and return suggested form values for a person to review.
export async function scanGivingSlip(file: File, signal: AbortSignal, progress: (message: string) => void, corners?: SlipCorners) {
  const prepared = await openSlipPhoto(file);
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
    return readSlip(prepared, signal, worker, progress, corners);
  };
  try {
    return await Promise.race([scan(), interrupted]);
  } finally {
    signal.removeEventListener("abort", cancel);
    await worker?.terminate();
  }
}
