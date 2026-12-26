// The layers open over the window, in one place: what Escape and Ctrl/Cmd+W close, and what Back and Forward meet. A new
// popup registers itself with addLayer in its own file, and a dialog opens with openDlg (ui/popup.ts): nothing is listed
// here. This file imports no feature, so any of them can call it while the modules load.
import type { NavDir } from '../../shared/history';
import { navLayers, openLayers, type Layer } from '../../shared/layers';

const layers: Layer[] = [];

export function addLayer(layer: Layer) {
  if (layers.some((l) => l.name === layer.name)) throw new Error(`layer registered twice: ${layer.name}`);
  layers.push(layer);
}

/** Closes the top layer, for Escape and Ctrl/Cmd+W. False when none is open. */
export function closeLayer(): boolean {
  const [top] = openLayers(layers);
  top?.close(true);
  return !!top;
}

/** A layer is open over the window (closeLayer would close one). */
export const layerShown = () => layers.some((l) => l.open());

/** Back or Forward meets the open layers first. False when one took the step, so the screen stays. */
export function navPast(dir: NavDir): boolean {
  const { hanging, cover, go } = navLayers(layers, dir);
  for (const l of hanging) l.close(false);
  cover?.close(true);
  return go;
}
