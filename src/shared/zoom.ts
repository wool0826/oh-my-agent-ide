// Zoom and pan of an image in a box (T-0201): the opened screenshot. The image is drawn at `scale` times its own size,
// its top left corner at (x, y) in the box. The smallest scale fits it in the box (never above 100%), the largest is
// ZOOM_MAX; a side smaller than the box is centred, a larger one never leaves a gap at an edge.

export interface Size { w: number; h: number }
export interface ZoomView { scale: number; x: number; y: number }

export const ZOOM_MAX = 8;
/** One step of the buttons and the + / - keys. */
export const ZOOM_STEP = 1.25;

/** The scale that shows the whole image: smaller ones shrink to fit, a small one stays at 100%. */
export function fitScale(img: Size, box: Size): number {
  if (!(img.w > 0 && img.h > 0 && box.w > 0 && box.h > 0)) return 1;
  return Math.min(1, box.w / img.w, box.h / img.h);
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The scale kept between fit and ZOOM_MAX. */
export function clampScale(scale: number, fit: number): number {
  return Math.min(Math.max(fit, ZOOM_MAX), Math.max(fit, scale));
}

/** One axis: centred when it fits, else no gap at either edge. */
function axis(pos: number, len: number, room: number): number {
  if (len <= room) return (room - len) / 2;
  return Math.min(0, Math.max(room - len, pos));
}

/** The view with its scale and position kept inside the limits. */
export function clampView(v: ZoomView, img: Size, box: Size): ZoomView {
  const scale = clampScale(v.scale, fitScale(img, box));
  return { scale, x: axis(v.x, img.w * scale, box.w), y: axis(v.y, img.h * scale, box.h) };
}

/** The whole image, centred. */
export function fitView(img: Size, box: Size): ZoomView {
  return clampView({ scale: 0, x: 0, y: 0 }, img, box);
}

export function isFit(v: ZoomView, img: Size, box: Size): boolean {
  return near(v.scale, fitScale(img, box));
}

/** Zooms to `scale`, keeping the image point under (cx, cy) in the box where it is. */
export function zoomAt(v: ZoomView, scale: number, cx: number, cy: number, img: Size, box: Size): ZoomView {
  const s = clampScale(scale, fitScale(img, box));
  const k = s / v.scale;
  return clampView({ scale: s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, img, box);
}

/** A button or key step (+1 in, -1 out) around the box's centre. */
export function stepZoom(v: ZoomView, dir: 1 | -1, img: Size, box: Size): ZoomView {
  return zoomAt(v, v.scale * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP), box.w / 2, box.h / 2, img, box);
}

/** A wheel turn or a trackpad pinch (ctrl + wheel, small deltas) at the cursor. `deltaY` < 0 zooms in. */
export function wheelZoom(v: ZoomView, deltaY: number, pinch: boolean, cx: number, cy: number, img: Size, box: Size): ZoomView {
  const d = Math.max(-200, Math.min(200, deltaY));
  return zoomAt(v, v.scale * Math.exp(-d * (pinch ? 0.01 : 0.002)), cx, cy, img, box);
}

/** Double click: from fit to 100% (2x for an image already shown at 100%) at the cursor, and back to fit. */
export function toggleZoom(v: ZoomView, cx: number, cy: number, img: Size, box: Size): ZoomView {
  if (!isFit(v, img, box)) return fitView(img, box);
  const fit = fitScale(img, box);
  return zoomAt(v, fit < 1 - 1e-6 ? 1 : 2, cx, cy, img, box);
}

/** A drag by (dx, dy). */
export function panBy(v: ZoomView, dx: number, dy: number, img: Size, box: Size): ZoomView {
  return clampView({ scale: v.scale, x: v.x + dx, y: v.y + dy }, img, box);
}

/** "150%". */
export const zoomLabel = (scale: number) => `${Math.round(scale * 100)}%`;
