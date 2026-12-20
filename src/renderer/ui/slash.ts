// The composers' "/" list (decision 275, T-0331, shared/slash.ts): "/" at the start of a line lists the
// Dispatcher's commands (the chat only) and the skills (ui/skills.ts); a skill picked becomes a chip over the composer's
// text, sent with its next message as its preset (shared/preset.ts). The Worker composer lists the skills (T-0550).
import { filterCommands, replaceSlash, slashAt, type BuiltinCommand } from '../../shared/slash';
import { presetEmpty } from '../../shared/preset';
import type { MessagePreset } from '../../shared/types';
import { $, call, closeBtn, esc, t, ui } from './core';
import { closeCpop, cpopOpen, showCpop, type CpopList, type CpopRow } from './cpop';
import type { Box } from './chat';
import { renderConfirmDialog } from './workers';
import { chipsBefore, drawComposerChips } from './mentions';
import { skillSlashAt } from '../../shared/skills';
import { dropSkill, fromButton, pickTyped, presetOfBox, readSkills, skillChipHtml, skillList, skillPicking, skillRows } from './skills';

const input = (box: Box = 'chat') => $<HTMLTextAreaElement>(box === 'chat' ? '#chat-input' : '#ws-input');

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
 * A composer's text changed: "/" at the start of the caret's line opens the list; "/" at a word's start elsewhere (or
 * the one the skills-open action put in) lists the skills, when one matches. Anything else closes it. The Worker
 * composer has no Dispatcher commands, so its "/" lists the skills only, wherever it is typed.
 */
export function slashTyped(box: Box) {
  if (picking || skillPicking()) return;
  const el = input(box);
  const ok = (box !== 'chat' || !ui.shell) && el.selectionStart === el.selectionEnd;
  const sk = ok ? skillSlashAt(el.value, el.selectionStart) : null;
  const button = box === 'chat' && fromButton(sk?.start ?? null);
  const at = box === 'chat' && ok && !button ? slashAt(el.value, el.selectionStart) : null;
  // The skills are read again when a list opens; it is drawn again once they are in.
  const opening = !cpopOpen(box);
  if (at) showCpop(box, slashList(at));
  else if (sk && (button || skillRows(sk.query, false, box).length)) showCpop(box, skillList(sk, box));
  else if (cpopOpen(box, 'slash') || cpopOpen(box, 'skills')) closeCpop(box);
  if ((at || sk) && opening) readSkills(() => { if (document.activeElement === el) slashTyped(box); });
}

// The preset chips over the chat composer.

export function setPreset(p: MessagePreset | null) {
  ui.presetChat = presetEmpty(p) ? null : p;
  drawComposerChips('chat');
}

/** The preset the next chat message goes with. */
export const chatPreset = () => (presetEmpty(ui.presetChat) ? null : ui.presetChat);

/** The preset the next message from the Worker composer goes with, for the Worker it is sent to. */
export const wsPreset = (wid: string | null) => {
  const p = wid ? ui.presetWs.get(wid) ?? null : null;
  return presetEmpty(p) ? null : p;
};

/** The Worker's message went: its chips went with it. */
export function wsPresetSent(wid: string) {
  ui.presetWs.delete(wid);
  if (ui.wSel === wid) drawComposerChips('ws');
}

chipsBefore(presetChipsHtml);

/** The preset's chips over a composer's text, with their ×; the "@" ones follow (ui/mentions.ts). */
function presetChipsHtml(box: Box): string {
  return (presetOfBox(box)?.skills ?? []).map((name) => {
    const x = t('preset.remove', { name: `/${name}` });
    return skillChipHtml(name, false, closeBtn('preset-x', x, { place: 'field', attrs: ` data-k="skill" data-v="${esc(name)}" data-box="${box}"` }));
  }).join('');
}

/** The × on a chip: that skill (`v`) no longer goes with the message. */
export function dropPreset(v: string, box: Box = 'chat') {
  dropSkill(v, box);
}
