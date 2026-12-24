import { BoundingBox, OSPlatform, ScreenGeometry } from '../../shared/types';

export interface DisplayInfo {
  /** Electron's device-independent bounds. */
  bounds: BoundingBox;
  scaleFactor: number;
  /** Windows only: the same rectangle in physical pixels, from `screen.dipToScreenRect`. */
  physicalBounds?: BoundingBox;
}

/** Wide enough to read text, small enough to upload and tokenise quickly. */
const MAX_WIDTH = 1600;

/**
 * Describes a display in the space its input driver uses: points on macOS, physical pixels elsewhere.
 * Multiplying the origin by the scale is wrong on Windows with mixed scaling, hence `physicalBounds`.
 */
export function computeCaptureGeometry(display: DisplayInfo, platform: OSPlatform, maxWidth = MAX_WIDTH): ScreenGeometry {
  const scale = display.scaleFactor || 1;
  const area =
    platform === 'darwin'
      ? display.bounds
      : (display.physicalBounds ?? {
          x: Math.round(display.bounds.x * scale),
          y: Math.round(display.bounds.y * scale),
          width: Math.round(display.bounds.width * scale),
          height: Math.round(display.bounds.height * scale),
        });
  const ratio = Math.min(1, maxWidth / area.width);
  return {
    screenWidth: area.width,
    screenHeight: area.height,
    imageWidth: Math.round(area.width * ratio),
    imageHeight: Math.round(area.height * ratio),
    scaleFactor: platform === 'darwin' ? 1 : scale,
    originX: area.x,
    originY: area.y,
  };
}
