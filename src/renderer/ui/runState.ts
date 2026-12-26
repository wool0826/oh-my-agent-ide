// How a run of a line shows on its header, for the "!" runs in the chat and the terminal's line mode: its state, its
// time, which goes on by itself while it runs, and its stop button.
import { shellClock, shellTook } from '../../shared/shell';
import { esc, spinner, sym, t } from './core';

interface Run { cmd: string; running: boolean; stopped?: boolean; code: number | null; startedAt: string; ms: number }

const clock = (startedAt: string) => shellClock(Date.now() - Date.parse(startedAt));

/** How a run ended: its exit code. */
export const exitPill = (code: number | null) => `<span class="pill" data-tone="${code === 0 ? 'success' : 'danger'}">${t('shell.exit', { n: code ?? '?' })}</span>`;

/** The state, the time and, while it runs, the stop button. `action` is the button's, on the run `id`. */
export function runStateHtml(r: Run, action: string, id: string, cls = ''): string {
  const pill = r.running ? `<span class="pill" data-tone="accent">${spinner()}${t('shell.running')}</span>`
    : r.stopped ? `<span class="pill">${t('shell.stopped')}</span>` : exitPill(r.code);
  const time = r.running ? `<time data-start="${esc(r.startedAt)}">${clock(r.startedAt)}</time>` : `<time>${shellTook(r.ms)}</time>`;
  const stop = r.running ? `<button type="button" class="btn btn-icon btn-sm${cls && ` ${cls}`}" data-action="${action}" data-id="${esc(id)}" aria-label="${esc(t('shell.stopAria', { cmd: r.cmd }))}" data-tip="${esc(t('shell.stop'))}">${sym('s-stop16')}</button>` : '';
  return `${pill}${time}${stop}`;
}

/** The time on running lines goes on by itself, without drawing the thread again. */
setInterval(() => {
  for (const el of document.querySelectorAll<HTMLElement>(':is(#chat-thread .sh-run.live, #tm-thread .tm-run.live) time[data-start]')) el.textContent = clock(el.dataset.start!);
}, 1000);
