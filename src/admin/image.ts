import { BLACK, WHITE, blend, hex, luma, nameOf, type RGB } from '../color';

/** Sharp on large and high-density screens. Pictures are never enlarged. */
const MAX_SIDE = 2400;
/** Sheets are opened larger, because each half is cropped out of them. */
export const SHEET_SIDE = 4096;

function canvasOf(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
}
const pixels = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height);

export async function load(source: Blob | string, max = MAX_SIDE): Promise<HTMLCanvasElement> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error('This picture could not be opened. Use a PNG, JPG or WebP file. iPhone HEIC photos need to be saved as JPG first.');
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
  return crop(img, { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }, max);
}

export const copy = (c: HTMLCanvasElement) => crop(c, { x: 0, y: 0, w: c.width, h: c.height }, Infinity);

export type Box = { x: number; y: number; w: number; h: number };

/** Copies part of a picture, made smaller when needed. */
export function crop(source: HTMLCanvasElement | HTMLImageElement, box: Box, max = MAX_SIDE) {
  const k = Math.min(1, max / Math.max(box.w, box.h));
  const { canvas, ctx } = canvasOf(box.w * k, box.h * k);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function hasTransparency(c: HTMLCanvasElement) {
  const { data } = pixels(c);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 20) clear++;
  return clear / (data.length / 4) > 0.02;
}

type Backdrop = { at: (i: number) => RGB; far: (i: number) => number };

/**
 * Learns what the empty background looks like at every point, including a studio fade from dark to light.
 * Fits a smooth surface through the given pixels. Pixels that disagree, such as clothes that touch the
 * edge of the picture, lose their say with every round.
 */
function learn(d: Uint8ClampedArray, w: number, h: number, samples: number[]): Backdrop {
  const terms = (i: number) => {
    const x = ((i % w) / w) * 2 - 1, y = (Math.floor(i / w) / h) * 2 - 1;
    return [1, x, y, x * x, x * y, y * y];
  };
  const step = Math.max(1, Math.floor(samples.length / 1600));
  const picked = samples.filter((_, k) => k % step === 0).map((i) => ({ i, t: terms(i), weight: 1 }));
  let fit = [0, 1, 2].map(() => [0, 0, 0, 0, 0, 0]);
  const at = (i: number) => {
    const t = terms(i);
    return fit.map((c) => t.reduce((sum, v, k) => sum + v * c[k], 0)) as RGB;
  };
  const far = (i: number) => {
    const [r, g, b] = at(i);
    return Math.hypot(d[i * 4] - r, d[i * 4 + 1] - g, d[i * 4 + 2] - b);
  };
  for (let round = 0; round < 24 && picked.length; round++) {
    const m = Array.from({ length: 6 }, () => new Array<number>(9).fill(0));
    for (const { i, t, weight } of picked) {
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 6; c++) m[r][c] += weight * t[r] * t[c];
        for (let c = 0; c < 3; c++) m[r][6 + c] += weight * t[r] * d[i * 4 + c];
      }
    }
    for (let p = 0; p < 6; p++) {
      m[p][p] += 1e-6 * picked.length;
      for (let r = 0; r < 6; r++) {
        if (r === p) continue;
        const k = m[r][p] / m[p][p];
        for (let c = p; c < 9; c++) m[r][c] -= k * m[p][c];
      }
    }
    fit = [6, 7, 8].map((c) => m.map((row, r) => row[c] / row[r]));
    for (const p of picked) p.weight = 1 / (far(p.i) + 2) ** 1.5;
  }
  return { at, far };
}

/** The solid pixels along the top and sides. The bottom is left out: clothes are often cut off there. */
function edges(d: Uint8ClampedArray, w: number, h: number) {
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x);
  for (let y = 1; y < h; y++) border.push(y * w, y * w + w - 1);
  return { border, solid: border.filter((i) => d[i * 4 + 3] > 200) };
}

/** Only as strong as the background is uneven, so a white shirt on a white wall survives. */
export function suggestStrength(source: HTMLCanvasElement) {
  const { data } = pixels(source), { solid } = edges(data, source.width, source.height);
  if (!solid.length) return 0;
  const { far } = learn(data, source.width, source.height, solid);
  const noise = solid.map(far).sort((a, b) => a - b)[solid.length >> 1];
  return Math.round(Math.min(Math.max(noise * 2 + 2, 3), 40));
}

const around = (i: number, w: number, n: number, visit: (i: number) => void) => {
  const x = i % w;
  if (x > 0) visit(i - 1);
  if (x < w - 1) visit(i + 1);
  if (i >= w) visit(i - w);
  if (i < n - w) visit(i + w);
};

/** Finds the background. Returns 1 for every pixel that belongs to it. */
function findBackground(d: Uint8ClampedArray, w: number, h: number, strength: number) {
  const n = w * h, limit = 6 + strength * 0.9, queue = new Int32Array(n);
  const { border, solid } = edges(d, w, h);
  let gone = new Uint8Array(n);
  let back = learn(d, w, h, solid);

  function flood(seeds: number[], far: (i: number) => number) {
    let head = 0, tail = 0;
    const add = (i: number, from: number) => {
      if (gone[i]) return;
      if (d[i * 4 + 3] > 20) {
        const off = far(i);
        // Allow a slow drift in tone beyond the limit, but no visible edge.
        if (off > limit) {
          if (from < 0 || off > limit * 1.5) return;
          if (Math.hypot(d[i * 4] - d[from * 4], d[i * 4 + 1] - d[from * 4 + 1], d[i * 4 + 2] - d[from * 4 + 2]) >= 3) return;
        }
      }
      gone[i] = 1;
      queue[tail++] = i;
    };
    seeds.forEach((i) => add(i, -1));
    while (head < tail) {
      const i = queue[head++];
      around(i, w, n, (next) => add(next, i));
    }
    return tail;
  }
  flood(border, back.far);
  // Learn again from everything found so far. The edge alone says little about the middle.
  for (let round = 0; round < 2; round++) {
    const found: number[] = [];
    for (let i = 0; i < n; i += 7) if (gone[i] && d[i * 4 + 3] > 200) found.push(i);
    if (found.length < 200) break;
    back = learn(d, w, h, found);
    gone = new Uint8Array(n);
    flood(border, back.far);
  }
  return { gone };
}

type Part = { size: number; x0: number; y0: number; x1: number; y1: number };
/** Groups what is left into connected parts. Part 0 is unused. */
function findParts(d: Uint8ClampedArray, w: number, h: number, gone: Uint8Array) {
  const n = w * h, label = new Int32Array(n), queue = new Int32Array(n);
  const parts: Part[] = [{ size: 0, x0: 0, y0: 0, x1: 0, y1: 0 }];
  for (let start = 0; start < n; start++) {
    if (gone[start] || label[start] || d[start * 4 + 3] <= 20) continue;
    const id = parts.length, part = { size: 0, x0: w, y0: h, x1: 0, y1: 0 };
    let head = 0, tail = 0;
    const add = (i: number) => {
      if (gone[i] || label[i] || d[i * 4 + 3] <= 20) return;
      label[i] = id;
      queue[tail++] = i;
    };
    add(start);
    while (head < tail) {
      const i = queue[head++], x = i % w, y = (i - x) / w;
      if (x < part.x0) part.x0 = x;
      if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y;
      if (y > part.y1) part.y1 = y;
      around(i, w, n, add);
    }
    part.size = tail;
    parts.push(part);
  }
  return { label, parts };
}

export type Cut = { canvas: HTMLCanvasElement; empty: boolean };
const SIDE = 1024;

/** Removes the background. The server finds the clothes; if it cannot, they are found by colour instead. */
export async function cutOut(source: HTMLCanvasElement, find: (pixels: Blob) => Promise<Uint8Array>): Promise<Cut & { byColor: boolean }> {
  const w = source.width, h = source.height;
  const mask = new ImageData(SIDE, SIDE);
  let byColor = false;
  try {
    const { ctx } = canvasOf(SIDE, SIDE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, SIDE, SIDE);
    const { data } = ctx.getImageData(0, 0, SIDE, SIDE), rgb = new Uint8Array(SIDE * SIDE * 3);
    for (let i = 0; i < SIDE * SIDE; i++) rgb.set(data.subarray(i * 4, i * 4 + 3), i * 3);
    const found = await find(new Blob([rgb]));
    for (let i = 0; i < found.length; i++) mask.data[i * 4 + 3] = found[i];
  } catch (e) {
    if ((e as { status?: number }).status === 401) throw e;
    byColor = true;
    const small = canvasOf(SIDE, SIDE);
    small.ctx.drawImage(source, 0, 0, SIDE, SIDE);
    const d = small.ctx.getImageData(0, 0, SIDE, SIDE).data;
    const { gone } = findBackground(d, SIDE, SIDE, suggestStrength(small.canvas));
    const { label, parts } = findParts(d, SIDE, SIDE, gone);
    const largest = Math.max(...parts.map((p) => p.size));
    for (let i = 0; i < gone.length; i++) if (!gone[i] && parts[label[i]].size > largest * 0.02) mask.data[i * 4 + 3] = 255;
  }
  const from = canvasOf(SIDE, SIDE), full = canvasOf(w, h);
  from.ctx.putImageData(mask, 0, 0);
  full.ctx.imageSmoothingQuality = 'high';
  full.ctx.drawImage(from.canvas, 0, 0, w, h);
  return { ...applyMask(source, full.ctx.getImageData(0, 0, w, h).data), byColor };
}

/** Turns the rough mask into clean edges, with the old background's colour taken out of them. */
function applyMask(source: HTMLCanvasElement, mask: Uint8ClampedArray): Cut {
  const w = source.width, h = source.height, n = w * h;
  const image = pixels(source), d = image.data;
  // One step of the mask covers this many pixels of the picture.
  const grain = Math.max(1, Math.max(w, h) / SIDE);

  // Distance to real background. The model is sometimes unsure about dark straps inside the clothes;
  // anything half-seen that is not next to real background is cloth.
  const far = new Float32Array(n);
  for (let i = 0; i < n; i++) far[i] = mask[i * 4 + 3] < 26 ? 0 : 1e6;
  for (let i = 0; i < n; i++) {
    const x = i % w;
    if (x > 0) far[i] = Math.min(far[i], far[i - 1] + 1);
    if (i >= w) far[i] = Math.min(far[i], far[i - w] + 1);
  }
  for (let i = n - 1; i >= 0; i--) {
    const x = i % w;
    if (x < w - 1) far[i] = Math.min(far[i], far[i + 1] + 1);
    if (i < n - w) far[i] = Math.min(far[i], far[i + w] + 1);
  }
  const band = 5 * grain, reach = Math.ceil(4 * grain);
  const alpha = new Float32Array(n);
  let kept = 0;
  for (let i = 0; i < n; i++) {
    const m = mask[i * 4 + 3] / 255;
    const t = Math.min(Math.max((m - 0.35) / 0.45, 0), 1);
    alpha[i] = far[i] > band ? 1 : t * t * (3 - 2 * t);
    if (alpha[i] > 0.5) kept++;
  }
  const colors = new Uint8ClampedArray(d);
  for (let i = 0; i < n; i++) {
    const solid = d[i * 4 + 3] / 255;
    if (alpha[i] > 0 && far[i] <= band) {
      // Take the colour from solid cloth further in, straight away from the background.
      const x = i % w, y = (i - x) / w;
      const gx = far[i + (x < w - 1 ? 1 : 0)] - far[i - (x > 0 ? 1 : 0)], gy = far[i + (i < n - w ? w : 0)] - far[i - (i >= w ? w : 0)];
      const length = Math.hypot(gx, gy);
      if (length && far[i] < 3 * grain) {
        const ix = Math.min(Math.max(Math.round(x + (gx / length) * reach), 0), w - 1), iy = Math.min(Math.max(Math.round(y + (gy / length) * reach), 0), h - 1);
        const inner = iy * w + ix, share = 1 - far[i] / (3 * grain);
        if (alpha[inner] > 0.9) for (let c = 0; c < 3; c++) colors[i * 4 + c] = d[i * 4 + c] + (d[inner * 4 + c] - d[i * 4 + c]) * share;
      }
    }
    colors[i * 4 + 3] = alpha[i] * solid * 255;
  }
  const { canvas, ctx } = canvasOf(w, h);
  ctx.putImageData(new ImageData(colors, w, h), 0, 0);
  return { canvas, empty: kept < n * 0.005 };
}

/**
 * Looks for two figures side by side in one picture, such as a sheet with the front and the back.
 * Returns their boxes from left to right, or null when the picture shows something else.
 */
export function findPair(sheet: HTMLCanvasElement): [Box, Box] | null {
  const whole = crop(sheet, { x: 0, y: 0, w: sheet.width, h: sheet.height }, 640);
  const w = whole.width, k = sheet.width / w;
  const look = (c: HTMLCanvasElement) => {
    const d = pixels(c).data;
    // Stronger than a real cut-out: patches of background left between the figures would join them.
    return { d, ...findBackground(d, w, c.height, Math.max(suggestStrength(c) * 1.8, 8)) };
  };

  // Rows filled almost edge to edge belong to a strip of detail pictures, not to a figure.
  const all = look(whole).gone;
  let top = 0, end = 0;
  for (let y = 0, start = 0; y <= whole.height; y++) {
    let count = 0;
    for (let x = 0; x < w && y < whole.height; x++) if (!all[y * w + x]) count++;
    if (y < whole.height && count <= w * 0.87) continue;
    if (y - start > end - top) [top, end] = [start, y];
    start = y + 1;
  }
  if (end - top < whole.height * 0.3) return null;

  // Look again without the strip, as it hides the real background.
  const h = end - top;
  const { d, gone } = look(crop(whole, { x: 0, y: top, w, h }));
  const big = findParts(d, w, h, gone).parts.sort((a, b) => b.size - a.size).slice(0, 2).sort((a, b) => a.x0 - b.x0);
  const [a, b] = big;
  if (!b || Math.min(a.size, b.size) < Math.max(a.size, b.size) * 0.45) return null;
  if (Math.min(a.y1 - a.y0, b.y1 - b.y0) < h * 0.4 || a.x1 > b.x0 + w * 0.03) return null;
  const middle = (a.x1 + b.x0) / 2;
  return [a, b].map((p, side) => {
    const pad = w * 0.012;
    const x0 = Math.max(p.x0 - pad, side ? middle : 0), x1 = Math.min(p.x1 + 1 + pad, side ? w : middle);
    const y0 = Math.max(p.y0 - pad, 0);
    // A figure that runs into the strip below is cut there, just above its border.
    const y1 = p.y1 >= h - 1 - h * 0.02 && end < whole.height ? h - 2 : Math.min(p.y1 + 1 + pad, h);
    return { x: x0 * k, y: (top + y0) * k, w: (x1 - x0) * k, h: (y1 - y0) * k };
  }) as [Box, Box];
}

/**
 * Removes empty space around the garment, so every piece is shown at a matching size.
 * `keepHeight` leaves the top and bottom alone, for a front and back that share one scale.
 */
export function trim(source: HTMLCanvasElement, keepHeight = false) {
  const { data } = pixels(source);
  const w = source.width, h = source.height;
  let left = w, right = -1, top = h, bottom = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 24) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return source;
  const pad = Math.round(h * 0.01);
  const y0 = keepHeight ? 0 : top - pad;
  // A photo that is cut off at the bottom edge must keep touching it.
  const y1 = keepHeight || bottom >= h - 3 ? h : bottom + 1 + pad;
  const { canvas, ctx } = canvasOf(right - left + 1 + pad * 2, y1 - y0);
  ctx.drawImage(source, pad - left, -y0);
  return canvas;
}

/** Where a cropped side sat, so a front and back from one picture keep the same scale and height. */
export type Frame = { top: number; height: number };
export function reframe(source: HTMLCanvasElement, { top, height }: Frame) {
  const { canvas, ctx } = canvasOf(source.width, height);
  ctx.drawImage(source, 0, Math.round(top));
  return canvas;
}

/** Cuts the chosen sides out of a sheet. */
export function splitSheet(sheet: HTMLCanvasElement, boxes: Partial<Record<'front' | 'back', Box>>) {
  const list = Object.entries(boxes) as ['front' | 'back', Box][];
  const top = Math.min(...list.map(([, b]) => b.y));
  const ends = list.map(([, b]) => b.y + b.h);
  // Two sides that end almost level are cut level.
  const low = Math.max(...ends), high = Math.min(...ends);
  const bottom = low - high < (low - top) * 0.04 ? high : low;
  const k = Math.min(1, MAX_SIDE / (bottom - top));
  return list.map(([side, b]) => {
    const box = { ...b, h: Math.min(b.y + b.h, bottom) - b.y };
    return { side, source: crop(sheet, box, k * Math.max(box.w, box.h)), frame: { top: (b.y - top) * k, height: (bottom - top) * k } };
  });
}

export async function toBlob(c: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/webp', 0.9));
  if (!blob) throw new Error('This picture is too large for the browser to save.');
  return blob;
}

/** The most typical colour of the cloth: the average of the middle half by brightness. */
export function mainColor(c: HTMLCanvasElement): RGB {
  const { data } = pixels(c);
  const bins = new Float64Array(256 * 4);
  let total = 0;
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] < 200) continue;
    const l = Math.round(luma([data[i], data[i + 1], data[i + 2]]) * 255) * 4;
    for (let k = 0; k < 3; k++) bins[l + k] += data[i + k];
    bins[l + 3]++;
    total++;
  }
  const sum: RGB = [0, 0, 0];
  let seen = 0, used = 0;
  for (let b = 0; b < 256; b++) {
    const count = bins[b * 4 + 3];
    if (seen + count > total * 0.25 && seen < total * 0.75) {
      for (let k = 0; k < 3; k++) sum[k] += bins[b * 4 + k];
      used += count;
    }
    seen += count;
  }
  return sum.map((v) => v / (used || 1)) as RGB;
}

/** A backdrop that belongs to the garment's colour but still lets it stand out. */
export function suggestWall(c: RGB) {
  const l = luma(c);
  if (l < 0.16) return hex(blend(c, [98, 101, 110], 0.42));
  return hex(l > 0.6 ? blend(c, WHITE, 0.3) : blend(c, BLACK, 0.2));
}
export const suggestName = (c: RGB) => nameOf(c);
