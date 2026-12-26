// What is typed in a field that a redraw may take off the screen (a tab, an item or a bot was switched), kept until it
// is saved, sent or cancelled (T-0644). A field opts in with data-draft="<key>"; its own text is its default value.
import { Kept } from '../../shared/drafts';

type Field = HTMLInputElement | HTMLTextAreaElement;

/** `base`: the text the field was drawn with; a field that still holds it has nothing typed. */
const kept = new Kept<{ text: string; base: string }>((d) => d.text === d.base);

const fieldsOf = (root: ParentNode) => [...root.querySelectorAll<Field>('[data-draft]')];

/** Before `root` is drawn again: what its fields hold. */
export function stashFields(root: ParentNode) {
  for (const el of fieldsOf(root)) kept.put(el.dataset.draft!, { text: el.value, base: el.defaultValue });
}

/** After it: each field holds what is kept for it, else its own text (a patched field may still show another's). */
export function restoreFields(root: ParentNode) {
  for (const el of fieldsOf(root)) {
    const v = kept.peek(el.dataset.draft!)?.text ?? el.defaultValue;
    if (el.value !== v) el.value = v;
  }
}

/**
 * Saved, sent or cancelled: nothing is kept for `key` and its field shows its own text again. With `sent` (what went),
 * text written after the send stays. Returns whether nothing is left, so the form can close.
 */
export function dropDraft(key: string, sent?: string): boolean {
  const el = document.querySelector<Field>(`[data-draft="${CSS.escape(key)}"]`);
  // On screen the field has the newest text; what is kept is from the last redraw.
  const text = el ? el.value : kept.peek(key)?.text;
  if (sent !== undefined && text !== undefined && text.trim() !== sent.trim()) return false;
  kept.drop(key);
  if (el) el.value = el.defaultValue;
  return true;
}
