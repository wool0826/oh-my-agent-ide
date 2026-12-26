// What lies over the window: popups, menus, dialogs, Settings. Which one is on top, and what Escape, Ctrl/Cmd+W, Back and
// Forward do with them. Each layer registers itself from its own file (ui/close.ts addLayer).
import type { NavDir } from './history';

/**
 * The kinds of layer, the lowest first:
 * - bar: a bar in the screen (the find bar);
 * - sheet: Settings; ask: what asks or opens inside it;
 * - float: a popover that shows while pointed at (the usage popover);
 * - dialog: the dialog;
 * - popup: a popover on its button or its field;
 * - menu: a menu, a list or a picker, which any of the others can open;
 * - palette: the command palette, over everything.
 */
const KINDS = ['bar', 'sheet', 'ask', 'float', 'dialog', 'popup', 'menu', 'palette'] as const;
export type LayerKind = typeof KINDS[number];

/** Kinds that cover the screen: Back closes one before it moves the screen, and Forward waits until it is gone. */
const COVERS: ReadonlySet<LayerKind> = new Set(['sheet', 'ask', 'dialog', 'palette']);
/** Kinds that hang on something of the screen: Back and Forward close them and go on. A bar stays with its screen. */
const HANGS: ReadonlySet<LayerKind> = new Set(['float', 'popup', 'menu']);

export interface Layer {
  /** Its own name; two layers never share one. */
  name: string;
  kind: LayerKind;
  open: () => boolean;
  /** `refocus`: the keys closed it, so the focus goes back to what opened it. */
  close: (refocus: boolean) => void;
}

/** The open layers, the top one first. Two of a kind go by name, so the order never hangs on which file loads first. */
export function openLayers(layers: readonly Layer[]): Layer[] {
  return layers.filter((l) => l.open()).sort((a, b) => KINDS.indexOf(b.kind) - KINDS.indexOf(a.kind) || (a.name < b.name ? -1 : 1));
}

/** What Back or Forward closes, and whether the screen then moves (`go`). */
export function navLayers(layers: readonly Layer[], dir: NavDir): { hanging: Layer[]; cover: Layer | null; go: boolean } {
  const open = openLayers(layers);
  const cover = open.find((l) => COVERS.has(l.kind)) ?? null;
  return { hanging: open.filter((l) => HANGS.has(l.kind)), cover: dir === 'back' ? cover : null, go: !cover };
}
