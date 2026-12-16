// Drawing a list again by key (T-0381): an item whose markup did not change keeps its element, so its hover, its open
// menu, its focus and its running motions (a running step's halo) go on; only what changed is drawn anew.

/** One item of a keyed list: its key and the markup it is drawn from. */
export interface Keyed { key: string; html: string }

/** Classes a list sets for one draw only, to play a motion once (a step just done, the steps' window rolled up). */
const ONE_SHOT = new Set(['just', 'adv']);

/**
 * The markup without its one-shot motion classes: the draw after a step was done no longer asks for its motion, and
 * that alone is no change, so the element stays and its motion plays out. Only class attributes are read: text is
 * escaped, so a quote never starts one.
 */
export function restingHtml(html: string): string {
  return html.replace(/class="([^"]*)"/g, (_, c: string) => `class="${c.split(' ').filter((x) => !ONE_SHOT.has(x)).join(' ')}"`);
}

/** The keys whose drawn element stays: drawn (with its resting markup) and wanted again with the same one. */
export function keptKeys(drawn: ReadonlyMap<string, string>, next: readonly Keyed[]): Set<string> {
  const keep = new Set<string>();
  for (const n of next) if (drawn.get(n.key) === restingHtml(n.html)) keep.add(n.key);
  return keep;
}
