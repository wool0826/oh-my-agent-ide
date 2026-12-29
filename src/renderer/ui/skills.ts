// Skills for a task (T-0315, shared/skills.ts): "/" at a word's start in a composer, or the chat's skills-open action, lists
// the repositories' and the user's own skills; a pick becomes a chip over the text (ui/slash.ts)
// and the list stays open with check marks, so several can be picked. The chips go with the message: to the Dispatcher
// from the chat, to the Worker from its composer (T-0550).
import { dropSkillSlash, filterSkills, toggleSkill, type SkillInfo } from '../../shared/skills';
import { presetOf } from '../../shared/preset';
import { matchParts } from '../../shared/quickInput';
import type { MessagePreset, Task } from '../../shared/types';
import { $, call, esc, S, sym, t, ui } from './core';
import { showCpop, type CpopList, type CpopRow } from './cpop';
import type { Box } from './chat';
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

const input = (box: Box) => $<HTMLTextAreaElement>(box === 'chat' ? '#chat-input' : '#ws-input');

/** Reads the skills again when a list opens (at most every few seconds); `then` runs once they are in. */
export function readSkills(then: () => void) {
  if (reading || (all && Date.now() - readAt < 5000)) return;
  reading = true;
  void call<SkillInfo[]>('skills:list').then((v) => { all = Array.isArray(v) ? v : []; readAt = Date.now(); }).finally(() => { reading = false; then(); });
}

/** The preset over a composer: the chat's, or the selected Worker's. */
export const presetOfBox = (box: Box): MessagePreset | null => (box === 'chat' ? ui.presetChat : ui.wSel ? ui.presetWs.get(ui.wSel) ?? null : null);

export const pickedSkills = (box: Box = 'chat') => presetOfBox(box)?.skills ?? [];

/** The skills for a query, the closest first. */
export const skillsFor = (query: string): SkillInfo[] => filterSkills(all ?? [], query, (S?.repos ?? []).map((r) => r.name));

/** A skill's row, under its source's heading ("Skills · source" among the commands), checked when picked. */
export function skillRow(s: SkillInfo, query: string, mixed = false, box: Box = 'chat'): CpopRow {
  const src = s.source === 'personal' ? t('skill.personal') : s.repo ?? '';
  return {
    // Two sources may have a skill of one name: the row chosen is kept by its id.
    id: `s:${s.source}/${s.repo ?? ''}/${s.name}`,
    icon: 's-bolt',
    label: query ? matchParts(`/${s.name}`, `/${query}`) : `/${s.name}`,
    meta: s.description,
    group: mixed ? t('skill.group', { src }) : src,
    check: pickedSkills(box).includes(s.name),
  };
}

const skillRows = (query: string, box: Box) => skillsFor(query).map((s) => skillRow(s, query, false, box));

/** The skill a row is for; null for another row. */
export const rowSkill = (id: string) => (id.startsWith('s:') ? id.slice(id.lastIndexOf('/') + 1) : null);

/** Whether the "/" at `start` is the one the skills-open action put in; with no "/" at the caret (null) it is forgotten. */
export function fromButton(start: number | null) {
  if (start === null) buttonAt = -1;
  return start !== null && start === buttonAt;
}

function setSkills(box: Box, names: string[]) {
  const p = presetOf(names);
  if (box === 'chat') ui.presetChat = p;
  else if (ui.wSel) { if (p) ui.presetWs.set(ui.wSel, p); else ui.presetWs.delete(ui.wSel); }
  drawComposerChips(box);
}

/** Changes the text without the "/" lists reading it as typed. */
function quietInput(el: HTMLTextAreaElement) {
  picking = true;
  try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { picking = false; }
}

/** The list after a pick: every skill with its check, no row chosen, so Enter sends and the arrows pick more. */
function pickedList(box: Box): CpopList {
  const rows = skillRows('', box);
  return {
    kind: 'skills',
    title: t('skill.button'),
    count: pickedSkills(box).length || undefined,
    rows,
    empty: t('skill.none'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵'], 'skill.toggle'], [['Esc'], 'close']],
    nav: 'list',
    none: true,
    keep: true,
    pick: (row) => {
      setSkills(box, toggleSkill(pickedSkills(box), rowSkill(row.id)!));
      showCpop(box, pickedList(box), true);
    },
  };
}

/** A skill taken from a "/word" list: the "/word" leaves the text, the skill is picked (or unpicked), and the list stays. */
export function pickTyped(at: { start: number; query: string }, name: string, box: Box = 'chat') {
  const el = input(box);
  const next = dropSkillSlash(el.value, at);
  el.value = next.value;
  el.setSelectionRange(next.caret, next.caret);
  buttonAt = -1;
  quietInput(el);
  setSkills(box, toggleSkill(pickedSkills(box), name));
  showCpop(box, pickedList(box));
}

/** What "/" at a word's start lists when it is not at a line's start (or came from the skills-open action): the skills only. */
export function skillList(at: { start: number; query: string }, box: Box = 'chat'): CpopList {
  return {
    kind: 'skills',
    title: t('skill.button'),
    rows: skillRows(at.query, box),
    empty: t('skill.none'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵', 'Tab'], 'skill.toggle'], [['Esc'], 'close']],
    nav: 'list',
    tab: true,
    pick: (row) => pickTyped(at, rowSkill(row.id)!, box),
  };
}

/** The skills-open action: a "/" at the caret (after a space when a word is there), which opens the skills list. */
export function openSkills() {
  const el = input('chat');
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
export function dropSkill(name: string, box: Box = 'chat') {
  setSkills(box, pickedSkills(box).filter((n) => n !== name));
  input(box).focus();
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
