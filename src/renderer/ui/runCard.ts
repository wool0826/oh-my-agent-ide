// The card the tooltip shows over a running task in the left sidebar (shared/runCard.ts says what is in it).
import type { RunCard } from '../../shared/runCard';
import { agoHtml, esc, sym } from './core';

export function runCardHtml(c: RunCard) {
  const shown = Math.min(c.at + 1, c.total);
  const err = c.err ? ' err' : '';
  // What it does now sits under the step it belongs to; with no step open it is a line of its own.
  const now = c.now ? `<code class="rc-now${err}">${esc(c.now)}</code>` : '';
  const open = c.steps.some((s) => s.state === 'cur');
  const pips = c.total ? `<div class="rc-p"><span class="rc-pips${err}">${c.steps.map((s) => `<i class="${s.state === 'done' ? 'd' : s.state === 'cur' ? 'c' : ''}"></i>`).join('')}</span><span>${shown}/${c.total}</span></div>` : '';
  const steps = c.total ? `<ol class="rc-steps${err}">${c.steps.map((s) => `<li class="${s.state}"><span>${esc(s.title)}</span>${s.state === 'cur' ? now : ''}</li>`).join('')}</ol>` : '';
  const chips = [
    c.branch ? `<span class="rc-chip">${sym('s-branch')}<span>${esc(c.branch)}</span></span>` : '',
    c.pr ? `<span class="rc-chip pr">${sym('s-pr')}<span>${esc(c.pr)}</span></span>` : '',
  ].join('');
  return `<div class="rc-h${err}"><i class="rc-dot"></i><b>${esc(c.task)}</b><span>${esc(c.worker)}</span>${agoHtml(c.since, 'ago', 'time')}</div>`
    + `<div class="rc-t">${esc(c.title)}</div>${pips}${steps}${c.total && open ? '' : now}${chips ? `<div class="rc-f">${chips}</div>` : ''}`;
}
