import type { RegionOfInterest } from '@/types';

export interface Size {
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  size: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * An image drawn with resizeMode "cover" in a container is scaled to fill it and cropped
 * equally on both sides. Returns the scale and the cropped offsets (in container pixels).
 */
function coverTransform(container: Size, image: Size) {
  const scale = Math.max(container.width / image.width, container.height / image.height);
  return {
    scale,
    offsetX: (image.width * scale - container.width) / 2,
    offsetY: (image.height * scale - container.height) / 2,
  };
}

/** Maps a square box drawn over a "cover" image to a normalized ROI of the full image. */
export function boxToRoi(box: Box, container: Size, image: Size): RegionOfInterest {
  const { scale, offsetX, offsetY } = coverTransform(container, image);
  const left = clamp01((box.x + offsetX) / scale / image.width);
  const top = clamp01((box.y + offsetY) / scale / image.height);
  const right = clamp01((box.x + box.size + offsetX) / scale / image.width);
  const bottom = clamp01((box.y + box.size + offsetY) / scale / image.height);
  return {
    x: left,
    y: top,
    width: Math.max(0.001, right - left),
    height: Math.max(0.001, bottom - top),
  };
}

/** Where a normalized ROI appears inside a container showing the image with resizeMode "contain". */
export function roiToContainBox(roi: RegionOfInterest, container: Size, image: Size) {
  const scale = Math.min(container.width / image.width, container.height / image.height);
  const drawnWidth = image.width * scale;
  const drawnHeight = image.height * scale;
  const offsetX = (container.width - drawnWidth) / 2;
  const offsetY = (container.height - drawnHeight) / 2;
  return {
    left: offsetX + roi.x * drawnWidth,
    top: offsetY + roi.y * drawnHeight,
    width: roi.width * drawnWidth,
    height: roi.height * drawnHeight,
  };
}

/** Centers a square box of `size` on a tap point, keeping it inside the container. */
export function centerBoxAt(pointX: number, pointY: number, size: number, container: Size): Box {
  return {
    x: Math.min(Math.max(0, pointX - size / 2), container.width - size),
    y: Math.min(Math.max(0, pointY - size / 2), container.height - size),
    size,
  };
}
