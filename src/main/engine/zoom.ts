/** Crops part of a screenshot up close and optionally overlays an image-coordinate grid. */
import { ScreenGeometry } from '../../shared/types';
import { Picture } from '../play/board';

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CloseUp {
  picture: Picture;
  /** The clamped region in the standard `image` coordinate space. */
  box: CropBox;
  /** Distance between grid lines in `image` pixels (0 when `grid` is false). */
  step: number;
  grid: boolean;
}

const MIN_CROP = 40;
const MAX_OUT = 1120;
const TARGET_OUT = 960;
const MAX_SCALE = 2.5;
const GRID_STEPS = [20, 25, 50, 100, 200, 250];

/** 5x7 pixel glyphs for digits 0-9, one 5-bit row per line. */
const DIGITS: Record<string, number[]> = {
  '0': [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
  '1': [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  '2': [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  '3': [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
  '4': [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  '5': [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  '6': [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  '7': [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  '8': [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  '9': [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
};

/** Clamps a requested crop box to the image bounds, keeping at least MIN_CROP where possible. */
export function clampCropBox(raw: CropBox, imageWidth: number, imageHeight: number): CropBox {
  const iw = Math.max(1, Math.round(imageWidth));
  const ih = Math.max(1, Math.round(imageHeight));
  const w = Math.max(Math.min(MIN_CROP, iw), Math.min(iw, Math.round(Number.isFinite(raw.width) ? raw.width : iw / 3)));
  const h = Math.max(Math.min(MIN_CROP, ih), Math.min(ih, Math.round(Number.isFinite(raw.height) ? raw.height : ih / 3)));
  const x = Math.max(0, Math.min(iw - w, Math.round(Number.isFinite(raw.x) ? raw.x : 0)));
  const y = Math.max(0, Math.min(ih - h, Math.round(Number.isFinite(raw.y) ? raw.y : 0)));
  return { x, y, width: w, height: h };
}

/** Picks a round spacing in image pixels that yields roughly 5 to 9 lines along the longer axis. */
export function pickGridStep(width: number, height: number): number {
  const span = Math.max(width, height);
  return GRID_STEPS.find((s) => span / s <= 9) ?? GRID_STEPS[GRID_STEPS.length - 1];
}

/** Blends a greyscale value (byte-order agnostic for both RGBA and BGRA) onto one pixel. */
function blendGray(pixels: Uint8Array, width: number, height: number, x: number, y: number, gray: number, alpha: number): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const i = (y * width + x) * 4;
  const inv = 1 - alpha;
  pixels[i] = Math.round(pixels[i] * inv + gray * alpha);
  pixels[i + 1] = Math.round(pixels[i + 1] * inv + gray * alpha);
  pixels[i + 2] = Math.round(pixels[i + 2] * inv + gray * alpha);
  pixels[i + 3] = 255;
}

function fillRect(pixels: Uint8Array, width: number, height: number, x0: number, y0: number, w: number, h: number, gray: number, alpha: number): void {
  const xStart = Math.max(0, Math.floor(x0));
  const yStart = Math.max(0, Math.floor(y0));
  const xEnd = Math.min(width, Math.ceil(x0 + w));
  const yEnd = Math.min(height, Math.ceil(y0 + h));
  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) blendGray(pixels, width, height, x, y, gray, alpha);
  }
}

function drawLabel(pixels: Uint8Array, width: number, height: number, text: string, x: number, y: number, scale = 2): void {
  const glyphW = 5 * scale;
  const glyphH = 7 * scale;
  const gap = scale;
  const padX = 4;
  const padY = 3;
  const boxW = text.length * glyphW + Math.max(0, text.length - 1) * gap + padX * 2;
  const boxH = glyphH + padY * 2;
  const bx = Math.max(1, Math.min(width - boxW - 1, Math.round(x)));
  const by = Math.max(1, Math.min(height - boxH - 1, Math.round(y)));
  fillRect(pixels, width, height, bx, by, boxW, boxH, 16, 0.82);
  let cursor = bx + padX;
  for (const ch of text) {
    const rows = DIGITS[ch];
    if (rows) {
      for (let ry = 0; ry < 7; ry++) {
        const bits = rows[ry];
        for (let rx = 0; rx < 5; rx++) {
          if ((bits >> (4 - rx)) & 1) {
            fillRect(pixels, width, height, cursor + rx * scale, by + padY + ry * scale, scale, scale, 255, 1);
          }
        }
      }
    }
    cursor += glyphW + gap;
  }
}

function sampleBilinear(src: Picture, fx: number, fy: number, out: Uint8Array, outOffset: number): void {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(fy)));
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const dx = Math.max(0, Math.min(1, fx - x0));
  const dy = Math.max(0, Math.min(1, fy - y0));
  const w00 = (1 - dx) * (1 - dy);
  const w10 = dx * (1 - dy);
  const w01 = (1 - dx) * dy;
  const w11 = dx * dy;
  const i00 = (y0 * src.width + x0) * 4;
  const i10 = (y0 * src.width + x1) * 4;
  const i01 = (y1 * src.width + x0) * 4;
  const i11 = (y1 * src.width + x1) * 4;
  for (let c = 0; c < 3; c++) {
    out[outOffset + c] = Math.round(
      src.pixels[i00 + c] * w00 +
      src.pixels[i10 + c] * w10 +
      src.pixels[i01 + c] * w01 +
      src.pixels[i11 + c] * w11,
    );
  }
  out[outOffset + 3] = 255;
}

/**
 * Crops `rawBox` (in `geometry.imageWidth x imageHeight` space) out of `source` (which may be
 * higher resolution than `geometry`, e.g. native Retina), scales it up for readability, and
 * optionally draws coordinate lines labeled in the original `image` space.
 */
export function makeCloseUp(
  source: Picture,
  geometry: Pick<ScreenGeometry, 'imageWidth' | 'imageHeight'>,
  rawBox: CropBox,
  options: { grid?: boolean; targetWidth?: number } = {},
): CloseUp {
  const box = clampCropBox(rawBox, geometry.imageWidth, geometry.imageHeight);
  const sx = source.width / Math.max(1, geometry.imageWidth);
  const sy = source.height / Math.max(1, geometry.imageHeight);
  const srcX = box.x * sx;
  const srcY = box.y * sy;
  const srcW = Math.max(1, box.width * sx);
  const srcH = Math.max(1, box.height * sy);

  const desired = Math.min(MAX_OUT, Math.max(320, options.targetWidth ?? TARGET_OUT));
  const scale = Math.min(MAX_SCALE, desired / Math.max(srcW, srcH));
  const outW = Math.max(1, Math.min(MAX_OUT, Math.round(srcW * scale)));
  const outH = Math.max(1, Math.min(MAX_OUT, Math.round(srcH * scale)));
  const out = new Uint8Array(outW * outH * 4);

  for (let y = 0; y < outH; y++) {
    const fy = srcY + ((y + 0.5) * srcH) / outH - 0.5;
    for (let x = 0; x < outW; x++) {
      const fx = srcX + ((x + 0.5) * srcW) / outW - 0.5;
      sampleBilinear(source, fx, fy, out, (y * outW + x) * 4);
    }
  }

  const grid = options.grid !== false;
  const step = grid ? pickGridStep(box.width, box.height) : 0;
  if (grid && step > 0) {
    const fontScale = outW >= 500 && outH >= 320 ? 2 : 1;
    const marginX = 48 * (fontScale === 2 ? 1 : 0.6);
    const marginY = 24 * (fontScale === 2 ? 1 : 0.6);
    const firstX = Math.ceil(box.x / step) * step;
    for (let gx = firstX; gx < box.x + box.width; gx += step) {
      const px = Math.round(((gx - box.x) * outW) / box.width);
      if (px <= 1 || px >= outW - 2) continue;
      for (let y = 0; y < outH; y++) {
        blendGray(out, outW, outH, px, y, 255, 0.42);
        blendGray(out, outW, outH, px + 1, y, 0, 0.32);
      }
      if (px > marginX && px < outW - marginX) {
        const label = String(gx);
        const half = (label.length * 6 * fontScale + 8) / 2;
        drawLabel(out, outW, outH, label, px - half, 4, fontScale);
        if (outH >= 260) drawLabel(out, outW, outH, label, px - half, outH - (7 * fontScale + 10), fontScale);
      }
    }
    const firstY = Math.ceil(box.y / step) * step;
    for (let gy = firstY; gy < box.y + box.height; gy += step) {
      const py = Math.round(((gy - box.y) * outH) / box.height);
      if (py <= 1 || py >= outH - 2) continue;
      for (let x = 0; x < outW; x++) {
        blendGray(out, outW, outH, x, py, 255, 0.42);
        blendGray(out, outW, outH, x, py + 1, 0, 0.32);
      }
      if (py > marginY && py < outH - marginY) {
        const label = String(gy);
        const halfH = (7 * fontScale + 6) / 2;
        drawLabel(out, outW, outH, label, 4, py - halfH, fontScale);
        if (outW >= 360) {
          const boxW = label.length * 6 * fontScale + 8;
          drawLabel(out, outW, outH, label, outW - boxW - 4, py - halfH, fontScale);
        }
      }
    }
  }

  return { picture: { pixels: out, width: outW, height: outH }, box, step, grid };
}
