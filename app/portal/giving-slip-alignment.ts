export type Point = { x: number; y: number };
export type SlipCorners = [Point, Point, Point, Point];
export const slipSize = { width: 1076, height: 1648 };
type Line = { center: number; slope: number; score: number };

export class SlipAlignmentError extends Error {}

export function validSlipCorners(points: Point[]): points is SlipCorners {
  if (points.length !== 4 || points.some(({ x, y }) => !Number.isFinite(x + y) || x < 0 || y < 0 || x > 1 || y > 1)) return false;
  return points.every((a, i) => {
    const b = points[(i + 1) % 4];
    const c = points[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0.02;
  });
}

export async function openSlipPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2000 / Math.max(bitmap.height, bitmap.width));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser could not open the photo.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
  } finally {
    bitmap.close();
  }
}

type PhotoRaster = { width: number; height: number; data: Uint8ClampedArray };

function intersect(horizontal: Line, vertical: Line): Point {
  const a = horizontal.center - horizontal.slope / 2;
  const b = vertical.center - vertical.slope / 2;
  const x = (b + vertical.slope * a) / (1 - horizontal.slope * vertical.slope);
  return { x, y: a + horizontal.slope * x };
}

function outline(top: Line, bottom: Line, left: Line, right: Line) {
  const points = [intersect(top, left), intersect(top, right), intersect(bottom, right), intersect(bottom, left)];
  return validSlipCorners(points) ? points : null;
}

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

function regionEdge(extent: Float32Array, start: number, end: number, length: number): Line {
  // Fit the middle of each edge, where shadows and nearby objects are less likely
  // to distort the line than at the corners.
  const inset = Math.ceil((end - start) * .2);
  const samples: Point[] = [];
  for (let i = start + inset; i <= end - inset; i += 1) {
    if (Number.isFinite(extent[i])) samples.push({ x: i / (extent.length - 1), y: extent[i] / (length - 1) });
  }
  const half = Math.floor(samples.length / 2);
  const slope = median(samples.slice(0, half).map((point, i) =>
    (samples[i + half].y - point.y) / (samples[i + half].x - point.x),
  ));
  return { center: median(samples.map(({ x, y }) => y - slope * (x - .5))), slope, score: 0 };
}

function findPaperRegions({ width, height, data }: PhotoRaster, luminance: Uint8Array) {
  const chroma = luminance.map((_, i) => {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    return Math.max(r, g, b) - Math.min(r, g, b);
  });
  const queue = new Int32Array(luminance.length);
  const candidates: { points: SlipCorners; score: number }[] = [];
  for (const threshold of [150, 115, 180]) {
    const mask = luminance.map((light, i) => light >= threshold && chroma[i] <= 44 ? 1 : 0);
    for (let seed = 0; seed < mask.length; seed += 1) {
      if (!mask[seed]) continue;
      let end = 0;
      function visit(index: number) {
        if (!mask[index]) return;
        mask[index] = 0;
        queue[end++] = index;
      }
      visit(seed);
      let minX = width, maxX = 0, minY = height, maxY = 0;
      for (let cursor = 0; cursor < end; cursor += 1) {
        const index = queue[cursor];
        const x = index % width, y = Math.floor(index / width);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        if (x > 0) visit(index - 1);
        if (x < width - 1) visit(index + 1);
        if (y > 0) visit(index - width);
        if (y < height - 1) visit(index + width);
      }
      if (end < mask.length * .035 || minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1) continue;
      const regionWidth = maxX - minX + 1, regionHeight = maxY - minY + 1;
      const aspect = regionWidth / regionHeight;
      const fill = end / (regionWidth * regionHeight);
      if (aspect < .42 || aspect > .99 || fill < .55) continue;
      const top = new Float32Array(width).fill(Infinity);
      const bottom = new Float32Array(width).fill(-Infinity);
      const left = new Float32Array(height).fill(Infinity);
      const right = new Float32Array(height).fill(-Infinity);
      for (let i = 0; i < end; i += 1) {
        const x = queue[i] % width, y = Math.floor(queue[i] / width);
        top[x] = Math.min(top[x], y);
        bottom[x] = Math.max(bottom[x], y);
        left[y] = Math.min(left[y], x);
        right[y] = Math.max(right[y], x);
      }
      const points = outline(
        regionEdge(top, minX, maxX, height),
        regionEdge(bottom, minX, maxX, height),
        regionEdge(left, minY, maxY, width),
        regionEdge(right, minY, maxY, width),
      );
      if (points) candidates.push({ points, score: fill + .5 * Math.sqrt(end / mask.length) - Math.abs(aspect - slipSize.width / slipSize.height) });
    }
  }
  return candidates.sort((a, b) => b.score - a.score).map(({ points }) => points);
}

// Look for possible paper corners so the scanner can try straightening the slip.
export function detectSlipCornerCandidates(photo: HTMLCanvasElement): SlipCorners[] {
  const canvas = document.createElement("canvas");
  const scale = 360 / Math.max(photo.width, photo.height);
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return [];
  context.drawImage(photo, 0, 0, canvas.width, canvas.height);
  const raster = context.getImageData(0, 0, canvas.width, canvas.height);
  const luminance = new Uint8Array(raster.width * raster.height);
  for (let i = 0; i < luminance.length; i += 1) {
    luminance[i] = (raster.data[i * 4] + raster.data[i * 4 + 1] + raster.data[i * 4 + 2]) / 3;
  }
  const regions = findPaperRegions(raster, luminance);
  const distinct: SlipCorners[] = [];
  for (const region of regions) {
    if (!distinct.some((other) => region.every((point, i) =>
      Math.hypot(point.x - other[i].x, point.y - other[i].y) < .012))) {
      distinct.push(region);
    }
    if (distinct.length === 3) break;
  }
  const fullFrame = findFrameEdges(raster, luminance);
  if (fullFrame) distinct.push(fullFrame);
  return distinct;
}

function findFrameEdges({ width, height }: PhotoRaster, luminance: Uint8Array): SlipCorners | null {
  const sample = (x: number, y: number) => luminance[Math.round(y * (height - 1)) * width + Math.round(x * (width - 1))];
  const search = (horizontal: boolean, first: boolean) => {
    const axis = horizontal ? height : width;
    const sampleEdge = (along: number, across: number) => horizontal ? sample(along, across) : sample(across, along);
    let best: Line | undefined;
    const direction = first ? 1 : -1;
    for (let position = Math.ceil(axis * (first ? .025 : .57)); position < axis * (first ? .43 : .975); position += 2) {
      const center = position / axis;
      for (let slopeIndex = -12; slopeIndex <= 12; slopeIndex += 1) {
        const slope = slopeIndex * .02;
        let score = 0;
        let support = 0;
        for (let step = 0; step <= 28; step += 1) {
          const along = .18 + step * .64 / 28;
          const at = center + slope * (along - .5);
          const inner = at + direction * 5 / axis;
          if (at < 0 || at > 1 || inner < 0 || inner > 1) continue;
          const contrast = sampleEdge(along, inner) - sampleEdge(along, at);
          if (contrast < 21) continue;
          support += 1;
          score += Math.min(contrast, 75);
        }
        if (support >= 19 && (!best || score > best.score)) best = { center, slope, score };
      }
    }
    return best;
  };
  const top = search(true, true);
  const bottom = search(true, false);
  const left = search(false, true);
  const right = search(false, false);
  if (!top || !bottom || !left || !right) return null;
  return outline(top, bottom, left, right);
}

// Turn the four paper corners into a flat rectangle that is easier for the scanner to read.
export function straightenSlip(photo: HTMLCanvasElement, points: SlipCorners) {
  if (!validSlipCorners(points)) throw new Error("Mark the four paper corners in order, starting at the top left.");
  const canvas = document.createElement("canvas");
  canvas.width = slipSize.width;
  canvas.height = slipSize.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const source = photo.getContext("2d");
  if (!context || !source) throw new Error("This browser could not straighten the photo.");

  const [a, b, c, d] = points;
  const dx = a.x - b.x + c.x - d.x;
  const dy = a.y - b.y + c.y - d.y;
  const edgeX = b.x - c.x, edgeY = b.y - c.y;
  const edgeU = d.x - c.x, edgeV = d.y - c.y;
  const determinant = edgeX * edgeV - edgeY * edgeU;
  const g = (dx * edgeV - dy * edgeU) / determinant;
  const h = (edgeX * dy - edgeY * dx) / determinant;
  const pixelX = (b.x * (1 + g) - a.x) * (photo.width - 1);
  const pixelY = (d.x * (1 + h) - a.x) * (photo.width - 1);
  const pixelU = (b.y * (1 + g) - a.y) * (photo.height - 1);
  const pixelV = (d.y * (1 + h) - a.y) * (photo.height - 1);
  const offsetX = a.x * (photo.width - 1);
  const offsetY = a.y * (photo.height - 1);
  const input = source.getImageData(0, 0, photo.width, photo.height).data;
  const output = context.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y += 1) {
    const v = y / (canvas.height - 1);
    for (let x = 0; x < canvas.width; x += 1) {
      const u = x / (canvas.width - 1);
      const denominator = 1 + g * u + h * v;
      const sx = Math.max(0, Math.min(photo.width - 1, (pixelX * u + pixelY * v + offsetX) / denominator));
      const sy = Math.max(0, Math.min(photo.height - 1, (pixelU * u + pixelV * v + offsetY) / denominator));
      const ix = Math.floor(sx), iy = Math.floor(sy);
      const ax = sx - ix, ay = sy - iy;
      const top = (iy * photo.width + ix) * 4;
      const bottom = top + (iy + 1 < photo.height ? photo.width * 4 : 0);
      const right = ix + 1 < photo.width ? 4 : 0;
      const out = (y * canvas.width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        output.data[out + channel] =
          (input[top + channel] * (1 - ax) + input[top + right + channel] * ax) * (1 - ay) +
          (input[bottom + channel] * (1 - ax) + input[bottom + right + channel] * ax) * ay;
      }
      output.data[out + 3] = 255;
    }
  }
  context.putImageData(output, 0, 0);
  return { canvas, context };
}
