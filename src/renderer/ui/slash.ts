// The chat composer's "/" list (decision 275, T-0331, shared/slash.ts): "/" at the start of a line lists the
// Dispatcher's commands and the skills (ui/skills.ts); a skill picked becomes a chip over the composer's text, sent
// with its next message as its preset (shared/preset.ts).
import { filterCommands, replaceSlash, slashAt, type BuiltinCommand } from '../../shared/slash';
import { presetEmpty } from '../../shared/preset';
import type { MessagePreset } from '../../shared/types';
import { $, call, esc, t, ui } from './core';
import { closeCpop, cpopOpen, showCpop, type CpopList, type CpopRow } from './cpop';
import type { Box } from './chat';
import { renderConfirmDialog } from './workers';
import { chipsBefore, drawComposerChips } from './mentions';
import { skillSlashAt } from '../../shared/skills';
import { dropSkill, fromButton, pickTyped, readSkills, skillChipHtml, skillList, skillPicking, skillRows } from './skills';

const input = () => $<HTMLTextAreaElement>('#chat-input');

// The "/" list.

const COMMAND_ICON: Record<BuiltinCommand, string> = { compact: 'e-compact', new: 's-chat' };
const COMMAND_LABEL = { compact: 'slash.compact', new: 'slash.new' } as const;

/** What the chat composer's "/" at the start of a line lists: the matching commands, then the skills. */
function slashList(at: { start: number; query: string }): CpopList {
  const rows: CpopRow[] = [
    ...filterCommands(at.query).map((c) => ({ id: `c:${c}`, icon: COMMAND_ICON[c], label: t(COMMAND_LABEL[c]), meta: `/${c}`, mono: true, group: t('slash.commands') })),
    ...skillRows(at.query, true),
  ];
  return {
    kind: 'slash',
    rows,
    empty: t('slash.none'),
    hints: [[['↑', '↓'], 'cpop.move'], [['↵'], 'cpop.insert'], [['Esc'], 'close']],
    nav: 'list',
    none: !!at.query && !rows.length,
    pick: (row) => void pickSlash(at, row),
  };
}

/** Set while a pick changes the text, so what it leaves does not open the list again. */
let picking = false;

async function pickSlash(at: { start: number; query: string }, row: CpopRow) {
  if (row.id.startsWith('s:')) { pickTyped(at, row.id.slice(2)); return; }
  const el = input();
  const next = replaceSlash(el.value, at, '');
  el.value = next.value;
  el.setSelectionRange(next.caret, next.caret);
  picking = true;
  try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { picking = false; }
  if (row.id === 'c:compact') { await call('dispatcher:compact'); return; }
  if (row.id === 'c:new') {
    // As from the context meter's menu: the Dispatcher's context is gone for good, so it asks first.
    ui.confirmAsk = { title: t('ctx.clearTitle'), body: `<p>${esc(t('ctx.clearBody'))}</p>`, ok: t('ctx.clear'), action: 'ctx-clear', id: '' };
    renderConfirmDialog();
  }
}

/**
 * The chat's text changed: "/" at the start of the caret's line opens the list; "/" at a word's start elsewhere (or
 * the one the skills-open action put in) lists the skills, when one matches. Anything else closes it. A Worker's composer
 * has no "/" list.
 */
export function slashTyped(box: Box) {
  if (box !== 'chat' || picking || skillPicking()) return;
  const el = input();
  const ok = !ui.shell && el.selectionStart === el.selectionEnd;
  const sk = ok ? skillSlashAt(el.value, el.selectionStart) : null;
  const button = fromButton(sk?.start ?? null);
  const at = ok && !button ? slashAt(el.value, el.selectionStart) : null;
  // The skills are read again when a list opens; it is drawn again once they are in.
  const opening = !cpopOpen('chat');
  if (at) showCpop('chat', slashList(at));
  else if (sk && (button || skillRows(sk.query).length)) showCpop('chat', skillList(sk));
  else if (cpopOpen('chat', 'slash') || cpopOpen('chat', 'skills')) closeCpop('chat');
  if ((at || sk) && opening) readSkills(() => { if (document.activeElement === el) slashTyped('chat'); });
}

// The preset chips over the chat composer.

export function setPreset(p: MessagePreset | null) {
  ui.presetChat = presetEmpty(p) ? null : p;
  drawComposerChips('chat');
}

/** The preset the next chat message goes with. */
export const chatPreset = () => (presetEmpty(ui.presetChat) ? null : ui.presetChat);

chipsBefore(presetChipsHtml);

/** The preset's chips over the chat composer's text, with their ×; the "@" ones follow (ui/mentions.ts). */
function presetChipsHtml(): string {
  return (ui.presetChat?.skills ?? []).map((name) => {
    const x = esc(t('preset.remove', { name: `/${name}` }));
    return skillChipHtml(name, false, `<button type="button" data-action="preset-x" data-k="skill" data-v="${esc(name)}" aria-label="${x}" data-tip="${x}"><svg aria-hidden="true"><use href="#s-x"/></svg></button>`);
  }).join('');
}

/** The × on a chip: that skill (`v`) no longer goes with the message. */
export function dropPreset(v: string) {
  dropSkill(v);
}
