import type { DecisionOption } from './types';

/**
 * The option a question recommends (T-0308): named by the asker's `recommended` field (the Dispatcher's
 * request_decision), or marked in its label the way agents write it ("Split (Recommended)", "분리 (추천)").
 * The mark leaves the label, the option goes first and carries `recommended`, so the card, its number keys, the
 * notification and the phone all read the same order. Pure; main applies it once, when the card is made.
 */

/** "(Recommended)", "[추천]", "(권장)" at either end of a label. */
const MARK = /^\s*[([]\s*(?:recommended|추천|권장)\s*[)\]]\s*|\s*[([]\s*(?:recommended|추천|권장)\s*[)\]]\s*$/i;

/** The label without its recommendation mark, and whether it had one. */
export function stripMark(label: string): { label: string; marked: boolean } {
  const out = label.replace(MARK, '').trim();
  return out && out !== label.trim() ? { label: out, marked: true } : { label, marked: false };
}

/**
 * The options with at most one recommended, first. `rec` is an option's label (its mark is ignored) or its 1-based
 * number; it wins over a mark in a label. A label whose mark would leave it equal to another option keeps its mark.
 * With nothing recommended the order and labels stay as they are.
 */
export function rankOptions(opts: DecisionOption[], rec?: string | number | null): DecisionOption[] {
  const plain = opts.map((o) => {
    const s = stripMark(o.label);
    const taken = s.marked && opts.some((x) => x !== o && (x.label.trim() === s.label || stripMark(x.label).label === s.label));
    return { o, label: taken ? o.label : s.label, marked: s.marked || !!o.recommended };
  });
  const at = pick(plain.map((p) => p.label), rec);
  const i = at >= 0 ? at : plain.findIndex((p) => p.marked);
  const out = plain.map((p, n) => {
    const { recommended: _drop, ...rest } = p.o;
    return n === i ? { ...rest, label: p.label, recommended: true } : { ...rest, label: p.marked ? p.label : p.o.label };
  });
  if (i > 0) out.unshift(...out.splice(i, 1));
  return out;
}

/** The index `rec` names among the labels, or -1. */
function pick(labels: string[], rec: string | number | null | undefined): number {
  if (rec == null || rec === '') return -1;
  const s = String(rec).trim();
  const want = stripMark(s).label.toLowerCase();
  const byLabel = labels.findIndex((l) => l.trim().toLowerCase() === want);
  if (byLabel >= 0) return byLabel;
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  return n >= 1 && n <= labels.length ? n - 1 : -1;
}

/** The label the asker wrote for the option a card shows as `label` (its mark back on), so its answer reads as it was asked. */
export function askedLabel(asked: string[], label: string): string {
  return asked.find((a) => a.trim() === label) ?? asked.find((a) => stripMark(a).label === label) ?? label;
}

/** The recommended option of a decision, if it has one. */
export const recommendedOf = (opts: DecisionOption[]) => opts.find((o) => o.recommended) ?? null;
