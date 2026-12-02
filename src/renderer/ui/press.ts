// The last press of the mouse and the selection it found, for shared/linkClick.ts to tell a click from a drag
// that selected words.
import type { Press, SelectionMark } from '../../shared/linkClick';

const ids = new WeakMap<Node, number>();
let count = 0;
const idOf = (n: Node | null) => {
  if (!n) return 0;
  let id = ids.get(n);
  if (!id) ids.set(n, id = ++count);
  return id;
};

/** What is selected now: its words, and where it starts and ends. */
export function selectionMark(): SelectionMark {
  const s = getSelection();
  if (!s || s.isCollapsed) return { text: '', at: '' };
  return { text: String(s), at: `${idOf(s.anchorNode)}:${s.anchorOffset}-${idOf(s.focusNode)}:${s.focusOffset}` };
}

let press: Press | null = null;

/** The last press of the main button; null before the first one. */
export const lastPress = () => press;

export function watchPresses() {
  document.addEventListener('mousedown', (e) => {
    if (e.button === 0) press = { ...selectionMark(), x: e.clientX, y: e.clientY };
  }, true);
  // A press on words starts a new selection: whatever it leaves selected is this press's own, even the same words
  // as before. A press where nothing can be selected starts none and leaves the old selection as it was.
  document.addEventListener('selectstart', () => {
    if (press) press = { ...press, text: '', at: '' };
  }, true);
}
