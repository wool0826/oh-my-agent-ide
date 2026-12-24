// Drawing a panel again by patching the elements it shows (T-0395, generalizes the board's keyed cards of T-0381).
// A panel's draw still makes its whole markup; this puts it in by changing only what differs. An element whose markup
// did not change is left alone, so its hover, focus, open tooltip, text selection, loaded image and running motions
// (a spinner, a halo, a pulse) go on; one whose attributes or text changed keeps its element and gets the change;
// only a new or removed one is added or taken out. The rules are in shared/keyedList.ts.

import { attrChanges, isOneShot, matchChildren, restingHtml, stayingIndexes, type NodeSig } from '../../shared/keyedList';

/** The resting markup each patched element was last drawn from: the same again means nothing to do. */
const drawnHtml = new WeakMap<Element, string>();
/** Its attributes as that markup gave them, to tell the draw's from what the app or the user set since. */
const drawnAttrs = new WeakMap<Element, Record<string, string>>();

const attrsOf = (el: Element) => {
  const r: Record<string, string> = {};
  for (const a of el.attributes) r[a.name] = a.value;
  return r;
};

/** The key a drawn element gives itself among its siblings: data-key, a thread message's data-msg, its id, or the item and action it is for. */
function keyOf(el: Element): string | null {
  const k = el.getAttribute('data-key') ?? el.getAttribute('data-msg') ?? el.id;
  if (k) return k;
  const id = el.getAttribute('data-id');
  return id === null ? null : `${id}|${el.getAttribute('data-action') ?? ''}`;
}

const sig = (n: ChildNode): NodeSig => (n instanceof Element ? { tag: n.tagName, key: keyOf(n) } : { tag: n.nodeName, key: null });

/** Remembers the markup new elements were drawn from, so the next patch can leave them alone. */
export function noteDrawn(nodes: Iterable<Node>) {
  for (const n of nodes) {
    if (!(n instanceof Element)) continue;
    drawnHtml.set(n, restingHtml(n.outerHTML));
    drawnAttrs.set(n, attrsOf(n));
    noteDrawn(n.children);
  }
}

export function nodesOf(html: string): ChildNode[] {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return [...tpl.content.childNodes];
}

/**
 * Patches `root`'s content to `html`. `acted`: the user did something since the last draw, so what handlers changed by
 * hand goes back to the markup too (decision 140, F7 of T-0384).
 */
export function patchHtml(root: Element, html: string, acted: boolean) {
  const want = nodesOf(html);
  const nodes = patchNodes(drawnChildren(root), want, acted);
  const keep = new Set<Node>(nodes);
  for (const n of drawnChildren(root)) if (!keep.has(n)) n.remove();
  placeNodes(root, nodes, ownedAnchor(root));
}

/**
 * An element the app puts into a drawn part by itself and manages there (a thread's "jump to latest" button) says so
 * with data-own: a patch neither draws into it nor takes it out, and puts what it draws before it.
 */
const owned = (n: Node) => n instanceof Element && n.hasAttribute('data-own');
/** The children a patch draws: all but the owned ones. */
export const drawnChildren = (parent: Node): ChildNode[] => [...parent.childNodes].filter((n) => !owned(n));
/** Where a patch's nodes end: before the first owned child, or at the end. */
export const ownedAnchor = (parent: Node): ChildNode | null => [...parent.childNodes].find(owned) ?? null;

/**
 * The nodes that show `want`: a shown node drawn into where one matches (shared/keyedList.ts matchChildren), the
 * wanted node itself where none does. The caller puts them in place (placeNodes) and takes out the shown ones left over.
 */
export function patchNodes(shown: ChildNode[], want: ChildNode[], acted: boolean): ChildNode[] {
  const at = matchChildren(shown.map(sig), want.map(sig));
  return want.map((n, i) => {
    const j = at[i];
    if (j < 0) { noteDrawn([n]); return n; }
    patchNode(shown[j], n, acted);
    return shown[j];
  });
}

/** Puts `nodes` in `parent` in this order before `before`, moving as few as can be (a move restarts its motions). */
export function placeNodes(parent: Node, nodes: ChildNode[], before: ChildNode | null) {
  const index = new Map<Node, number>();
  [...parent.childNodes].forEach((n, i) => index.set(n, i));
  const stay = stayingIndexes(nodes.map((n) => (n.parentNode === parent ? index.get(n) ?? -1 : -1)));
  let next = before;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (!stay.has(i)) parent.insertBefore(n, next);
    next = n;
  }
}

/** Patches one element itself (its attributes and content) to the element `html` makes, when it is one of the same tag. */
export function patchElement(live: Element, html: string, acted = false): boolean {
  const [n] = nodesOf(html.trim());
  if (!(n instanceof Element) || n.tagName !== live.tagName) return false;
  patchNode(live, n, acted);
  return true;
}

function patchNode(live: ChildNode, want: ChildNode, acted: boolean) {
  if (!(live instanceof Element) || !(want instanceof Element)) {
    if (live.nodeValue !== want.nodeValue) live.nodeValue = want.nodeValue;
    return;
  }
  const html = restingHtml(want.outerHTML);
  if (!acted && drawnHtml.get(live) === html) return;
  const base = drawnAttrs.get(live) ?? null;
  const next = attrsOf(want);
  const ch = attrChanges(base, next, attrsOf(live), acted);
  for (const name of ch.remove) live.removeAttribute(name);
  for (const [name, v] of ch.set) live.setAttribute(name, v);
  if (ch.add.length) live.classList.add(...ch.add);
  for (const c of ch.drop) dropClass(live, c);
  // A one-shot motion asked for again plays again.
  // Only over a known last draw: an element never drawn by a patch already shows its motion's start.
  if (base) for (const c of want.classList) if (isOneShot(c) && !(base.class ?? '').split(' ').includes(c) && !ch.add.includes(c)) replay(live, c);
  formState(live, ch.set, ch.remove);
  drawnHtml.set(live, html);
  drawnAttrs.set(live, next);
  // What is typed into a kept field stays (keepInputs puts it back); one the draw fills gets the new text.
  if (live instanceof HTMLTextAreaElement) {
    if (!live.hasAttribute('data-keep') && live.value !== (want as HTMLTextAreaElement).value) live.value = (want as HTMLTextAreaElement).value;
    return;
  }
  // An element drawn empty that the app fills itself (data-fill, T-0558: a file in the viewer) keeps its content.
  if (live.hasAttribute('data-fill')) return;
  const kids = patchNodes([...live.childNodes], [...want.childNodes], acted);
  const keep = new Set<Node>(kids);
  for (const n of [...live.childNodes]) if (!keep.has(n)) n.remove();
  placeNodes(live, kids, null);
}

/** A checkbox's tick and a field's value follow their attributes only until changed: the draw's change is set on them too. */
function formState(el: Element, set: [string, string][], removed: string[]) {
  if (!(el instanceof HTMLInputElement)) return;
  if (set.some(([n]) => n === 'checked') || removed.includes('checked')) el.checked = el.hasAttribute('checked');
  if (!el.hasAttribute('data-keep') && (set.some(([n]) => n === 'value') || removed.includes('value'))) el.value = el.getAttribute('value') ?? '';
}

/** Takes a class off; a one-shot motion's class waits for its motion to end, so the motion plays out. */
function dropClass(el: Element, c: string) {
  const running = isOneShot(c) ? el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running') : [];
  if (!running.length) { el.classList.remove(c); return; }
  // When every motion it started is over, ended or cancelled (an element hidden on the way), unless a draw asked for it again.
  void Promise.allSettled(running.map((a) => a.finished)).then(() => {
    if (drawnAttrs.get(el)?.class?.split(' ').includes(c) !== true) el.classList.remove(c);
  });
}

function replay(el: Element, c: string) {
  el.classList.remove(c);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(c);
}
