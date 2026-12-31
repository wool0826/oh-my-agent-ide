// The field in a "!" run's card that what the user types goes to while it runs (T-0870). Which keys go to the run and
// when it asks is shared/shellInput.ts; main/shell.ts passes them on.
import { imeKey } from '../../shared/ime';
import { runKeyOf } from '../../shared/shellInput';
import type { ShellRun } from '../../shared/types';
import { $, esc, S, t, toast, tryCall } from './core';
import { layerShown } from './close';

/** The runs whose menu the arrow keys moved in since the last line sent: Space ticks a choice there. */
const picking = new Set<string>();
/** The question each run was last seen with, and the run whose field had the focus. */
const asked = new Map<string, string>();
let typingIn = '';

export function runInputHtml(id: string, r: ShellRun) {
  if (!r.running || !r.input) return '';
  // Half a password stays masked when the run prints something meanwhile and no longer reads as asking for one.
  const was = fieldOf(id);
  const secret = r.asks === 'secret' || (was?.type === 'password' && !!was.value);
  const label = t(secret ? 'shell.inputSecret' : 'shell.input');
  // Kept as it is while the card is drawn again: its key is the run's.
  return `<div class="sh-answer"><input class="inp" type="${secret ? 'password' : 'text'}" data-keep="run-in-${esc(id)}" data-run-in="${esc(id)}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${label}" aria-label="${esc(t(secret ? 'shell.inputSecretAria' : 'shell.inputAria', { cmd: r.cmd.split('\n')[0] }))}"></div>`;
}

const fieldOf = (id: string) => document.querySelector<HTMLInputElement>(`#chat-thread [data-run-in="${CSS.escape(id)}"]`);

/** Keys in a run's field: Enter sends the line, the rest as shared/shellInput.ts runKeyOf says; Escape goes back to the composer. */
export function runInputKeys(e: KeyboardEvent) {
  const f = e.target;
  if (!(f instanceof HTMLInputElement) || !f.dataset.runIn || imeKey(e)) return;
  const id = f.dataset.runIn;
  if (e.key === 'Escape' && !layerShown()) { e.preventDefault(); e.stopPropagation(); $('#chat-input').focus(); return; }
  const k = runKeyOf(e, { empty: !f.value, selection: f.selectionStart !== f.selectionEnd, picking: picking.has(id) });
  if (!k) return;
  e.preventDefault();
  e.stopPropagation();
  if (k === 'send') {
    if (e.repeat) return;
    const text = f.value;
    f.value = '';
    picking.delete(id);
    void send(id, { text, secret: f.type === 'password' });
    return;
  }
  if (k === 'interrupt') f.value = '';
  if (k !== 'space' && k !== 'interrupt' && k !== 'eof') picking.add(id);
  void send(id, { key: k });
}

async function send(id: string, what: { text?: string; key?: string; secret?: boolean }) {
  const r = await tryCall('shell:input', id, what);
  if (!r.ok) toast(r.error, true);
}

/**
 * After the thread is drawn: a run that begins to ask gets the focus, when its field is in sight and the user is not
 * typing anywhere else. When the field with the focus is gone, the composer has it again.
 */
export function followAsks(th: HTMLElement) {
  const on = document.activeElement as HTMLElement | null;
  const nowhere = !on || on === document.body;
  // The thread gives the focus of a removed control to its message (keepThreadFocus), never to a field.
  if (typingIn && !fieldOf(typingIn)) { typingIn = ''; if (nowhere || (th.contains(on) && !on.matches('input, textarea'))) $('#chat-input').focus(); }
  const box = $<HTMLTextAreaElement>('#chat-input');
  const free = nowhere || (on === box && !box.value);
  for (const c of S?.chat ?? []) {
    const r = c.shell;
    if (!r?.running || !r.input) { asked.delete(c.id); picking.delete(c.id); continue; }
    const now = r.asks ? `${r.lines}:${r.asks}` : '';
    const was = asked.get(c.id) ?? '';
    asked.set(c.id, now);
    if (!now || now === was || !free || layerShown()) continue;
    const f = fieldOf(c.id);
    const a = f?.getBoundingClientRect();
    const b = th.getBoundingClientRect();
    if (f && a!.height && a!.top >= b.top && a!.bottom <= b.bottom + 1) f.focus({ preventScroll: true });
  }
  typingIn = (document.activeElement as HTMLElement | null)?.dataset?.runIn ?? '';
}
