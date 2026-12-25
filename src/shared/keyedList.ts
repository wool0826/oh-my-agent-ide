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

/* ---------- patching drawn markup into the elements already shown (T-0395) ---------- */

/** What tells two sibling nodes apart: the tag (#text, #comment for those) and the key the markup gives it, if any. */
export interface NodeSig { tag: string; key: string | null }

/**
 * The key a drawn element gives itself among its siblings: data-key, a thread message's data-msg, its id, or the item
 * and action it is for (data-id, data-action). A text field is also told apart by whose text it holds (data-keep,
 * data-id): what is typed stays in a drawn field, so one element for two items showed, and saved, the first one's text
 * as the second's (T-0628).
 */
export function nodeKey(tag: string, attr: (name: string) => string | null): string | null {
  const item = attr('data-id');
  const own = (attr('data-key') ?? attr('data-msg') ?? attr('id')) || (item === null ? null : `${item}|${attr('data-action') ?? ''}`);
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return own;
  const keep = attr('data-keep');
  return keep === null && item === null ? own : `${own ?? ''}\u0000${keep ?? ''}\u0000${item ?? ''}`;
}

/**
 * For each wanted node, the index of the shown node it is drawn into, or -1 for a new one. A keyed node takes the
 * shown node with the same tag and key; the others take the shown nodes of their tag without a key, in order.
 * A key given twice on one side is a key only for its first node; the others match by tag.
 */
export function matchChildren(shown: readonly NodeSig[], want: readonly NodeSig[]): number[] {
  const firstKeys = (list: readonly NodeSig[]) => {
    const seen = new Set<string>();
    return list.map((s) => {
      if (s.key === null) return null;
      const k = `${s.tag}\u0000${s.key}`;
      if (seen.has(k)) return null;
      seen.add(k);
      return k;
    });
  };
  const keyed = new Map<string, number>();
  // Each tag's unkeyed nodes in order, and how many were taken: a queue read by its index, as shift() is linear and
  // a long text's thousands of spans made the match quadratic (T-0558).
  const free = new Map<string, { at: number[]; next: number }>();
  firstKeys(shown).forEach((k, i) => {
    if (k !== null) { keyed.set(k, i); return; }
    const q = free.get(shown[i].tag);
    if (q) q.at.push(i); else free.set(shown[i].tag, { at: [i], next: 0 });
  });
  const take = (tag: string) => {
    const q = free.get(tag);
    return q && q.next < q.at.length ? q.at[q.next++] : -1;
  };
  return firstKeys(want).map((k, i) => (k !== null ? keyed.get(k) ?? -1 : take(want[i].tag)));
}

/**
 * Positions in `at` (a shown index per wanted node, -1 for a new one) that can stay where they are: the longest run
 * already in order. Every other node is moved, and a move restarts its motions, so as few as can be are.
 */
export function stayingIndexes(at: readonly number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = new Array(at.length).fill(-1);
  at.forEach((v, i) => {
    if (v < 0) return;
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (at[tails[m]] < v) lo = m + 1; else hi = m; }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  });
  const stay = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) stay.add(i);
  return stay;
}

/** Classes the app puts on drawn elements by itself (the tabs' sliding pill, a showing scrollbar, a view's entrance). */
export const LIVE_CLASSES: ReadonlySet<string> = new Set(['glide-on', 'glide-ready', 'glide-move', 'sb-on', 'sb-off', 'swap', 'entering']);
/** Attributes the app or the user puts on drawn elements by themselves (the pill's place, a tooltip, an opened details). */
export const LIVE_ATTRS: ReadonlySet<string> = new Set(['data-glide', 'style', 'aria-describedby', 'open']);

/** What to change on a shown element so it shows the new markup. */
export interface AttrChange { set: [string, string][]; remove: string[]; add: string[]; drop: string[] }

/**
 * The changes that make a shown element show its new markup. `base` is the markup it was last drawn from (null when it
 * was not drawn by a patch). After the user did something (`acted`), or without a base, everything goes back to the
 * markup, as a whole new draw did, except what the app or the user put on it by itself (LIVE_*). Otherwise what the
 * markup did not change stays as it is now, so a handler's mark lasts until the markup says otherwise.
 * Attributes go in `set`/`remove`, class names in `add`/`drop`.
 */
export function attrChanges(base: Readonly<Record<string, string>> | null, next: Readonly<Record<string, string>>, live: Readonly<Record<string, string>>, acted: boolean): AttrChange {
  const whole = acted || !base;
  const out: AttrChange = { set: [], remove: [], add: [], drop: [] };
  for (const name of new Set([...Object.keys(next), ...Object.keys(live)])) {
    if (name === 'class') continue;
    const n = next[name], l = live[name], b = base?.[name];
    if (n !== undefined) { if (l !== n && (whole || b !== n)) out.set.push([name, n]); }
    else if (l !== undefined && (b !== undefined || (whole && !LIVE_ATTRS.has(name)))) out.remove.push(name);
  }
  const words = (s: string | undefined) => new Set((s ?? '').split(/\s+/).filter(Boolean));
  const n = words(next.class), l = words(live.class), b = words(base?.class);
  for (const c of n) if (!l.has(c) && (whole || !b.has(c))) out.add.push(c);
  for (const c of l) if (!n.has(c) && (b.has(c) || (whole && !LIVE_CLASSES.has(c)))) out.drop.push(c);
  return out;
}

/** One-shot motion classes (see restingHtml): taking one off waits for its motion to end. */
export const isOneShot = (c: string) => ONE_SHOT.has(c);
