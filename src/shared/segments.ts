import { escHtml as esc } from './markdown';

/**
 * The markup of a segmented control (design system, "Segmented control"): one choice of a few, as buttons in one group.
 * The group is one Tab stop, on its choice; the arrows move in it (ui/keys.ts).
 */

/** One segment. `html` is ready markup shown in place of `label`; `tip` is its tooltip and its name for a screen reader. */
export interface Seg {
  v: string;
  label?: string;
  html?: string;
  tip?: string;
  disabled?: boolean;
}

/** `attrs` (on every segment), `groupAttrs` (on the group) are ready attribute text that starts with a space. */
export interface SegGroup {
  /** What is chosen here, for a screen reader. */
  label: string;
  /** The chosen segment's `v`; null when nothing is chosen yet. */
  cur: string | null;
  opts: readonly Seg[];
  /** The `data-action` of a press. None: `attrs` says what a press does, or the control only shows the choice. */
  action?: string;
  attrs?: string;
  groupAttrs?: string;
  /** Classes beside `seg`: `seg-s`, `seg-ring`, … */
  cls?: string;
  /** Ready markup before the segments (a hidden input that holds the value). */
  before?: string;
}

/** The segment Tab stops on: the chosen one, else the first that can be pressed, so the group is always in reach. */
export function segStop(cur: string | null, opts: readonly Pick<Seg, 'v' | 'disabled'>[]): number {
  const at = opts.findIndex((o) => o.v === cur && !o.disabled);
  return at >= 0 ? at : opts.findIndex((o) => !o.disabled);
}

export function segHtml(g: SegGroup): string {
  const stop = segStop(g.cur, g.opts);
  const act = g.action ? ` data-action="${g.action}"` : '';
  const one = (o: Seg, i: number) => {
    const tip = o.tip ? ` aria-label="${esc(o.tip)}" data-tip="${esc(o.tip)}"` : '';
    return `<button type="button" role="radio"${act}${g.attrs ?? ''} data-v="${esc(o.v)}" aria-checked="${o.v === g.cur}" tabindex="${i === stop ? 0 : -1}"${tip}${o.disabled ? ' disabled' : ''}>${o.html ?? esc(o.label ?? '')}</button>`;
  };
  return `<span class="seg${g.cls ? ` ${g.cls}` : ''}" role="radiogroup" aria-label="${esc(g.label)}"${g.groupAttrs ?? ''}>${g.before ?? ''}${g.opts.map(one).join('')}</span>`;
}
