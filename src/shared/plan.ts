// The three-line summary at the top of a plan-first plan (WHAT / HOW / OUTPUT), shown on the plan card
// so the user can approve from it. Pure functions: the main process parses, the renderer only displays.

import type { PlanDoc, PlanSize, PlanStepDoc, PlanSummary } from './types';

/** Label words per line, longest first. Korean labels are accepted too, though Workers are told to write the English ones. */
const LABELS: Record<keyof Omit<PlanSummary, 'auto'>, string[]> = {
  what: ['what', '무엇을', '무엇'],
  how: ['how', '어떻게'],
  output: ['output', '결과물', '산출물', '결과'],
  risk: ['risk', '위험'],
};

/** Only this many non-empty lines from the top are searched, so a "How:" deep in the details is not taken. */
const HEAD_LINES = 20;
const MAX = 240;

/** Plan lines outside fenced code blocks, trimmed and non-empty. */
function proseLines(plan: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const raw of plan.split(/\r?\n/)) {
    const l = raw.trim();
    if (/^(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (!fence && l) out.push(l);
  }
  return out;
}

/** Markdown emphasis and links reduced to their text; `code` spans stay for the renderer. */
function plain(s: string) {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/^(\*\*|__)|(\*\*|__)$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(s: string, n = MAX) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

/** A line without its list marker, quote marker or heading hashes. */
function unmark(l: string) {
  return l.replace(/^(#{1,6}\s+|>\s*|[-*+•]\s+|\d+[.)]\s+)+/, '');
}

/** "WHAT: …", "**WHAT:** …", "- **What**: …", "무엇을: …" → [key, value]. The value may be empty (it is on the next line). */
function labelled(l: string): [keyof typeof LABELS, string] | null {
  const s = unmark(l).replace(/^(\*\*|__)/, '');
  for (const key of Object.keys(LABELS) as (keyof typeof LABELS)[]) {
    for (const word of LABELS[key]) {
      if (s.slice(0, word.length).toLowerCase() !== word) continue;
      const m = s.slice(word.length).match(/^\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.*)$/);
      if (m) return [key, m[1]];
    }
  }
  return null;
}

/** The labelled lines among the top lines of the plan, and the lines they took (label lines and values below them). */
function labels(lines: string[]) {
  const found: Partial<Record<keyof typeof LABELS, string>> = {};
  const taken = new Set<number>();
  const head = lines.slice(0, HEAD_LINES);
  head.forEach((l, i) => {
    const hit = labelled(l);
    if (!hit) return;
    taken.add(i);
    if (found[hit[0]] !== undefined) return;
    // The sentence may sit on the line below its label.
    let v = plain(hit[1]);
    if (!v && head[i + 1] && !labelled(head[i + 1])) { v = plain(unmark(head[i + 1])); taken.add(i + 1); }
    if (v) found[hit[0]] = clip(v);
  });
  return { found, taken };
}

/** The WHAT / HOW / OUTPUT lines near the top of the plan, or null unless all three are there. */
export function planSummary(plan: string): PlanSummary | null {
  const { found } = labels(proseLines(plan));
  if (!found.what || !found.how || !found.output) return null;
  return { what: found.what, how: found.how, output: found.output, ...(found.risk ? { risk: found.risk } : {}) };
}

const HOW_HEAD = /approach|how|step|implement|change|design|method|방법|접근|구현|변경|설계|단계/i;
const OUT_HEAD = /output|result|deliver|outcome|verif|test|결과|산출|검증|테스트/i;

/** The first sentence of a line. */
function sentence(l: string) {
  const s = plain(unmark(l));
  const m = s.match(/^(.+?[.!?。])(\s|$)/);
  return clip(m ? m[1] : s, 160);
}

/** A title that says only that this is a plan. */
const GENERIC_TITLE = /^((implementation|work|the)\s+)?(plan|계획|구현 계획|작업 계획)$/i;

/**
 * A summary pulled from the plan itself, for a Worker that left out the three lines even when asked.
 * Whichever of the lines it did write are kept. For the rest: the title heading (or first sentence) as what,
 * the first sentence under an approach-like heading as how, and the first under a result- or verification-like
 * heading as output. Marked auto; null for an empty plan.
 */
export function planFallback(plan: string): PlanSummary | null {
  const all = proseLines(plan);
  const { found, taken } = labels(all);
  const lines = all.filter((_, i) => !taken.has(i));
  const sections: { head: string; body: string[] }[] = [{ head: '', body: [] }];
  for (const l of lines) {
    if (/^#{1,6}\s/.test(l)) sections.push({ head: plain(unmark(l)), body: [] });
    else sections[sections.length - 1].body.push(l);
  }
  const used = new Set<string>();
  const take = (s: string | undefined) => { if (s) used.add(s); return s ?? ''; };
  const firstUnder = (re: RegExp) => sections.find((x) => re.test(x.head) && x.body.length && !used.has(x.body[0]))?.body[0];
  const nextUnused = () => lines.find((l) => !/^#{1,6}\s/.test(l) && !used.has(l));

  const title = sections.find((x) => x.head)?.head.replace(/^(plan|계획)\s*[:：-]\s*/i, '');
  const what = found.what ?? (title && !GENERIC_TITLE.test(title) ? clip(title, 160) : sentence(take(nextUnused())));
  const how = found.how ?? sentence(take(firstUnder(HOW_HEAD) ?? nextUnused()));
  const output = found.output ?? sentence(take(firstUnder(OUT_HEAD) ?? nextUnused()));
  return what || how || output ? { what, how, output, ...(found.risk ? { risk: found.risk } : {}), auto: true } : null;
}

/** One step of a plan as the card lists it: its name and, when the plan gives one, a short note. */
export interface PlanStep {
  title: string;
  note: string;
}

/** A heading over the part of a plan that lists its steps. */
const STEP_HEAD = /\b(steps?|approach|implementation|changes?|phases?|prs?|tasks?|work|milestones?|order)\b|단계|구현|변경|작업|순서|방법|진행/i;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const BOLD_LEAD = /^(\*\*|__)(.+?)\1\s*[:：.\-—–]?\s*(.*)$/;
const MAX_STEPS = 20;

/** "**Name** — note", "Name: note" or "Name — note" as a step; a plain line is a step without a note. */
function stepOf(text: string): PlanStep {
  const bold = text.match(BOLD_LEAD);
  if (bold && bold[2].trim()) return { title: clip(plain(bold[2]), 120), note: clip(plain(bold[3]), 160) };
  const s = plain(text);
  const m = s.match(/^(.{2,60}?)(?:\s*[:：]\s+|\s+[—–]\s+)(.+)$/);
  return m ? { title: clip(m[1], 120), note: clip(m[2], 160) } : { title: clip(s, 120), note: '' };
}

interface Line { indent: number; text: string }

/** Plan lines outside code blocks with their indent, and the headings among them with their level. */
function outline(plan: string) {
  const lines: Line[] = [];
  let fence = false;
  for (const raw of plan.split(/\r?\n/)) {
    const text = raw.trim();
    if (/^(```|~~~)/.test(text)) { fence = !fence; continue; }
    if (!fence && text) lines.push({ indent: raw.length - raw.trimStart().length, text });
  }
  const heads = lines.flatMap((l, i) => { const m = l.text.match(/^(#{1,6})\s+(.*)$/); return m ? [{ i, level: m[1].length, title: plain(m[2]) }] : []; });
  return { lines, heads };
}

/** The steps in lines [from, to): the ordered list at its outermost indent, else the lines led by a bold name. */
function stepsIn(lines: Line[], from: number, to: number): PlanStep[] {
  const part = lines.slice(from, to).filter((l) => !/^#{1,6}\s/.test(l.text));
  const ordered = part.filter((l) => ORDERED.test(l.text));
  if (ordered.length >= 2) {
    const top = Math.min(...ordered.map((l) => l.indent));
    return ordered.filter((l) => l.indent === top).map((l) => stepOf(l.text.match(ORDERED)![1]));
  }
  const out: PlanStep[] = [];
  part.forEach((l, i) => {
    if (l.indent > 1 || !BOLD_LEAD.test(l.text) || labelled(l.text)) return;
    const step = stepOf(l.text);
    // The line below a bare bold name is its note.
    const next = part[i + 1];
    if (!step.note && next && !BOLD_LEAD.test(next.text)) step.note = clip(plain(unmark(next.text)), 160);
    out.push(step);
  });
  return out.length >= 2 ? out : [];
}

/**
 * The steps a plan card lists. From the plan: under the first steps-like heading (not a top-level title on the first line), its
 * sub-headings, else its ordered list, else its bold-led lines; with no such heading, the plan's first ordered list.
 * Otherwise the steps the Worker declared for the task; none when there are neither.
 */
export function planSteps(plan: string, declared: readonly string[] = []): PlanStep[] {
  const { lines, heads } = outline(plan);
  const found = (() => {
    for (const [k, h] of heads.entries()) {
      // The plan's title names the whole plan, not its steps; it may sit under the summary lines.
      if ((k === 0 && h.level === 1) || !STEP_HEAD.test(h.title)) continue;
      const end = heads.slice(k + 1).find((x) => x.level <= h.level)?.i ?? lines.length;
      const subs = heads.filter((x) => x.i > h.i && x.i < end && x.level === h.level + 1);
      if (subs.length >= 2) {
        return subs.map((x) => {
          const below = lines[x.i + 1];
          const note = below && !/^#{1,6}\s/.test(below.text) ? clip(plain(unmark(below.text)), 160) : '';
          return { ...stepOf(lines[x.i].text.replace(/^#{1,6}\s+/, '').replace(/^\d+[.)]\s+/, '')), ...(note ? { note } : {}) };
        });
      }
      const steps = stepsIn(lines, h.i + 1, end);
      if (steps.length) return steps;
    }
    // No steps heading: the first ordered list of two or more items, outside the labelled lines at the top.
    const { taken } = labels(lines.map((l) => l.text));
    const start = lines.findIndex((l, i) => !taken.has(i) && ORDERED.test(l.text));
    if (start < 0 || heads.some((h, k) => !(k === 0 && h.level === 1) && STEP_HEAD.test(h.title))) return [];
    const end = heads.find((h) => h.i > start)?.i ?? lines.length;
    return stepsIn(lines, start, end);
  })();
  if (found.length) return found.slice(0, MAX_STEPS);
  return declared.map((title) => ({ title: clip(plain(title), 120), note: '' })).filter((s) => s.title).slice(0, MAX_STEPS);
}

/** The section headings of the structured form (planDoc), English first; Korean is read too. */
const DOC_HEAD = {
  steps: /^(steps?|단계)$/i,
  verify: /^(verification|verify|checks?|검증)$/i,
  outOfScope: /^(out of scope|not in scope|non-?goals?|범위 밖)$/i,
  questions: /^(open questions?|questions?|열린 질문|질문)$/i,
};
/** The fields of a step, by label. */
const STEP_FIELD: [keyof Omit<PlanStepDoc, 'title' | 'size'> | 'size', RegExp][] = [
  ['files', /^(files?|파일)$/i],
  ['change', /^(changes?|변경)$/i],
  ['why', /^(why|reason|이유)$/i],
  ['test', /^(tests?|테스트)$/i],
  ['size', /^(size|규모)$/i],
];
/** A list item that says there is nothing ("RISK: none" is no risk, T-0547). */
const NONE = /^(none|none known|n\/a|nothing|no risks?|-|—|없음|없다|없습니다|위험 없음|해당 없음)\.?$/i;
export const saysNone = (s: string) => NONE.test(s.trim());
/** "4. Open questions (if any):" → "Open questions", for matching DOC_HEAD. */
const docHead = (title: string) => title.replace(/^\d+\s*[.)]\s*/, '').replace(/[:：]$/, '').replace(/\s*\([^)]*\)$/, '').trim();
const FIELD_MAX = 400;

/** "**Files:** a, b" → ['Files', 'a, b'], for a label of one or two words. */
function fieldOf(text: string): [string, string] | null {
  const m = unmark(text).match(/^(?:\*\*|__)?([A-Za-z가-힣][A-Za-z가-힣 ]{0,14}?)(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*(.*)$/);
  return m ? [m[1].trim(), m[2]] : null;
}

/** "a.ts, `b/c.ts` (new); d.ts" → its paths, each once. */
function filesOf(s: string): string[] {
  const out = planItems(s).flatMap((x) => x.split(/\s+(?=`)/)).map((x) => x.replace(/`/g, '').replace(/\s*\([^)]*\)\s*$/, '').trim());
  return [...new Set(out.filter((x) => x && !NONE.test(x)))];
}

/** "+120 -30", "+120 / −30 lines", "~80 added": the lines added and removed; null without a number. */
export function planSize(s: string): PlanSize | null {
  const num = (m: RegExpMatchArray | null) => (m ? Number(m[1].replace(/,/g, '')) : 0);
  const add = s.match(/\+\s*(\d[\d,]*)/);
  // Without a "+", only a sign that starts a word removes lines: "3-5 files" is a range.
  const del = s.match(add ? /[-−–]\s*(\d[\d,]*)/ : /(?:^|\s)[-−–]\s*(\d[\d,]*)/);
  if (add || del) return { add: num(add), del: num(del) };
  const bare = s.match(/^~?\s*(\d[\d,]*)/);
  return bare ? { add: num(bare), del: 0 } : null;
}

/**
 * A plan in the structured form (workerText.ts planFormatRule): under `## Steps`, a `### N. title` per step with its
 * Files / Change / Why / Test / Size lines; then `## Verification`, `## Out of scope` and `## Open questions` lists.
 * Null when the plan has no steps section or none of its steps has a field: it is shown from its text (planSteps).
 */
export function planDoc(plan: string): PlanDoc | null {
  const { lines, heads } = outline(plan);
  const at = heads.findIndex((h) => DOC_HEAD.steps.test(docHead(h.title)));
  if (at < 0) return null;
  const top = heads[at];
  const end = (k: number) => heads.slice(k + 1).find((x) => x.level <= heads[k].level)?.i ?? lines.length;
  const stepsEnd = end(at);
  const steps: PlanStepDoc[] = [];
  heads.forEach((h, k) => {
    if (h.i <= top.i || h.i >= stepsEnd || h.level !== top.level + 1) return;
    const title = plain(h.title.replace(/^(step\s*)?\d+\s*[.):]\s*/i, ''));
    const step: PlanStepDoc = { title: clip(title, 120), files: [], change: '', why: '', test: '', size: null };
    const stop = Math.min(heads[k + 1]?.i ?? lines.length, stepsEnd);
    let last: keyof Omit<PlanStepDoc, 'title' | 'size'> | null = null;
    const addFiles = (s: string) => { step.files = [...new Set([...step.files, ...filesOf(s)])]; };
    for (const l of lines.slice(h.i + 1, stop)) {
      const f = fieldOf(l.text);
      const key = f && STEP_FIELD.find(([, re]) => re.test(f[0]))?.[0];
      if (f && key) {
        const v = plain(f[1]);
        last = null;
        if (key === 'files') { addFiles(f[1]); last = 'files'; }
        else if (key === 'size') step.size = planSize(v);
        else if (!NONE.test(v)) { step[key] = clip(v, FIELD_MAX); last = key; }
      } else if (last === 'files') {
        // Files listed one per line below their label.
        addFiles(unmark(l.text));
      } else if (last) {
        // A field that runs on over the lines below its label.
        step[last] = clip(`${step[last]} ${plain(unmark(l.text))}`.trim(), FIELD_MAX);
      }
    }
    if (step.title) steps.push(step);
  });
  if (!steps.some((s) => s.files.length || s.change || s.why || s.test)) return null;
  const list = (re: RegExp) => {
    // Outside the steps, so a step named "Checks" is not taken for the list.
    const k = heads.findIndex((h) => (h.i < top.i || h.i >= stepsEnd) && re.test(docHead(h.title)));
    if (k < 0) return [];
    const body = lines.slice(heads[k].i + 1, end(k)).filter((l) => !/^#{1,6}\s/.test(l.text));
    const indent = Math.min(...body.map((l) => l.indent));
    return body.filter((l) => l.indent === indent).map((l) => clip(plain(unmark(l.text)), 240)).filter((s) => s && !NONE.test(s));
  };
  const sized = steps.filter((s) => s.size);
  return {
    steps: steps.slice(0, MAX_STEPS),
    verify: list(DOC_HEAD.verify),
    outOfScope: list(DOC_HEAD.outOfScope),
    questions: list(DOC_HEAD.questions),
    files: [...new Set(steps.flatMap((s) => s.files))],
    size: sized.length ? sized.reduce((a, s) => ({ add: a.add + s.size!.add, del: a.del + s.size!.del }), { add: 0, del: 0 }) : null,
  };
}

/**
 * A RISK or OUTPUT line as its items, split at ";" and, with commas on (OUTPUT), at "、" or a comma before a space;
 * never inside brackets or `code`. "·" joins words ("마이크·macOS"), so it never splits; a risk is often one clause
 * with commas in it, so a RISK line splits at ";" only.
 */
export function planItems(line: string | undefined, commas = true): string[] {
  const out: string[] = [];
  let depth = 0;
  let code = false;
  let cur = '';
  const s = line ?? '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '`') code = !code;
    else if (!code && '([{（'.includes(ch)) depth++;
    else if (!code && ')]}）'.includes(ch)) depth = Math.max(0, depth - 1);
    // A comma splits only before a space, so "1,000" stays whole.
    const cut = ';；'.includes(ch) || (commas && ('、，'.includes(ch) || (ch === ',' && (i + 1 === s.length || /\s/.test(s[i + 1])))));
    if (!code && !depth && cut) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  // "none" lists nothing.
  return out.map((s) => s.trim()).filter((s) => s && !NONE.test(s));
}
