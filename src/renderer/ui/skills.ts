// Skills for a task (T-0315, shared/skills.ts): "/" at a word's start in the chat composer, or its skills-open action, lists
// the repositories' and the user's own skills; a pick becomes a chip over the text (with the preset's, ui/prompts.ts)
// and the list stays open with check marks, so several can be picked. The chips go with the message to the Dispatcher.
import { dropSkillSlash, filterSkills, toggleSkill, type SkillInfo } from '../../shared/skills';
import { presetOf } from '../../shared/prompts';
import { matchParts } from '../../shared/quickInput';
import type { Task } from '../../shared/types';
import { $, call, esc, S, sym, t, ui } from './core';
import { showCpop, type CpopList, type CpopRow } from './cpop';
import { drawComposerChips } from './mentions';

/** The skills main read last; null before the first read. */
let all: SkillInfo[] | null = null;
let readAt = 0;
let reading = false;
/** Set while a pick changes the text, so the "/" lists do not open again on it. */
let picking = false;
export const skillPicking = () => picking;

/** Where the skills-open action put its "/": a list from that "/" has the skills only. */
let buttonAt = -1;

const input = () => $<HTMLTextAreaElement>('#chat-input');

/** Reads the skills again when a list opens (at most every few seconds); `then` runs once they are in. */
export function readSkills(then: () => void) {
  if (reading || (all && Date.now() - readAt < 5000)) return;
  reading = true;
  void call<SkillInfo[]>('skills:list').then((v) => { all = Array.isArray(v) ? v : []; readAt = Date.now(); }).finally(() => { reading = false; then(); });
}

export const pickedSkills = () => ui.presetChat?.skills ?? [];

/** The rows for a query, under a heading per source ("Skills · source" among the prompts and commands), picked ones checked. */
export function skillRows(query: string, mixed = false): CpopRow[] {
  const picked = pickedSkills();
  const q = query ? `/${query}` : '';
  return filterSkills(all ?? [], query, (S?.repos ?? []).map((r) => r.name)).map((s) => {
    const src = s.source === 'personal' ? t('skill.personal') : s.repo ?? '';
    return {
      id: `s:${s.name}`,
      icon: 's-bolt',
      label: q ? matchParts(`/${s.name}`, q) : `/${s.name}`,
      meta: s.description,
      group: mixed ? t('skill.group', { src }) : src,
      check: picked.includes(s.name),
    };
  });
}

/** Whether the "/" at `start` is the one the skills-open action put in; with no "/" at the caret (null) it is forgotten. */
export function fromButton(start: number | null) {
  if (start === null) buttonAt = -1;
  return start !== null && start === buttonAt;
}

function setSkills(names: string[]) {
  const cur = ui.presetChat ?? { repo: '', model: '', planFirst: false };
  ui.presetChat = presetOf({ ...cur, skills: names });
  drawComposerChips('chat');
}

/** Changes the text without the "/" lists reading it as typed. */
function quietInput(el: HTMLTextAreaElement) {
  picking = true;
  try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { picking = false; }
}

/** The list after a pick: every skill with its check, no row chosen, so Enter sends and the arrows pick more. */
function pickedList(): CpopList {
  const rows = skillRows('');
  return {
    kind: 'skills',
    title: t('skill.button'),
    count: pickedSkills().length || undefined,
    rows,
    empty: t('skill.none'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵'], 'skill.toggle'], [['Esc'], 'close']],
    nav: 'list',
    none: true,
    keep: true,
    pick: (row) => {
      setSkills(toggleSkill(pickedSkills(), row.id.slice(2)));
      showCpop('chat', pickedList(), true);
    },
  };
}

/** A skill taken from a "/word" list: the "/word" leaves the text, the skill is picked (or unpicked), and the list stays. */
export function pickTyped(at: { start: number; query: string }, name: string) {
  const el = input();
  const next = dropSkillSlash(el.value, at);
  el.value = next.value;
  el.setSelectionRange(next.caret, next.caret);
  buttonAt = -1;
  quietInput(el);
  setSkills(toggleSkill(pickedSkills(), name));
  showCpop('chat', pickedList());
}

/** What "/" at a word's start lists when it is not at a line's start (or came from the skills-open action): the skills only. */
export function skillList(at: { start: number; query: string }): CpopList {
  return {
    kind: 'skills',
    title: t('skill.button'),
    rows: skillRows(at.query),
    empty: t('skill.none'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵', 'Tab'], 'skill.toggle'], [['Esc'], 'close']],
    nav: 'list',
    tab: true,
    pick: (row) => pickTyped(at, row.id.slice(2)),
  };
}

/** The skills-open action: a "/" at the caret (after a space when a word is there), which opens the skills list. */
export function openSkills() {
  const el = input();
  el.focus();
  const v = el.value;
  const a = el.selectionStart, b = el.selectionEnd;
  const pre = a > 0 && !/\s/.test(v[a - 1]) ? ' ' : '';
  el.value = v.slice(0, a) + pre + '/' + v.slice(b);
  buttonAt = a + pre.length;
  const caret = buttonAt + 1;
  el.setSelectionRange(caret, caret);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The × on a skill chip. */
export function dropSkill(name: string) {
  setSkills(pickedSkills().filter((n) => n !== name));
  input().focus();
}

/** A task's skills as small tags (a hand-out row, a Worker's row); the Dispatcher's own are dashed. */
export function skillTags(x: Pick<Task, 'skills' | 'skillsSuggested'> | null | undefined): string {
  if (!x?.skills?.length) return '';
  const sug = x.skillsSuggested ?? [];
  return `<span class="sktags">${x.skills.map((n) => `<span class="sktag${sug.includes(n) ? ' sug' : ''}"${sug.includes(n) ? ` data-tip="${esc(t('skill.suggested'))}"` : ''}>/${esc(n)}</span>`).join('')}</span>`;
}

/** A skill as a chip: its name, dashed when the Dispatcher added it by itself. */
export function skillChipHtml(name: string, suggested = false, inner = '') {
  const tip = suggested ? ` data-tip="${esc(t('skill.suggested'))}"` : '';
  return `<span class="fchip skchip${suggested ? ' sug' : ''}"${tip}>${sym('s-bolt')}<span class="fn">/${esc(name)}</span>${inner}</span>`;
}
