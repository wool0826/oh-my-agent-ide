// A loop's start card (T-0687), in place of a decision card's body: its steps, repository and limits, and Start. What is
// changed on it is kept in main, so the card is the same in the tray, on Today and after a restart.
import { ROUNDS_MAX, USD_MAX, blockText, startCardBlock, untilText, type StartEdit } from '../../shared/loopStart';
import type { Decision } from '../../shared/types';
import { closePop, openPop, pop, stepField, stepNum } from './controls';
import { call, ddTrigger, esc, ic, S, sym, t, tryCall, toast } from './core';

export function loopStartHtml(d: Decision, p: { cls: string; id: string; card: string; head: string; hold: string; btn: (val: string, text: string, cls?: string, attrs?: string) => string; words: string }): string {
  const s = d.loopStart!;
  const [yes, no] = d.options;
  const block = startCardBlock(s, S!.loops ?? [], Date.now());
  const why = block ? blockText(t, block) : '';
  // The Dispatcher's change of the card (rev) wins over what was typed before it.
  const key = (k: string) => `${p.id}-${s.rev ?? 0}-${k}`;
  const attrs = (k: keyof StartEdit) => ` data-loop-card="${esc(d.id)}" data-k="${k}" data-keep="${esc(key(k))}"`;
  const steps = `${s.steps.map((x) => `<span class="achip">${esc(x)}</span>${sym('s-arrow')}`).join('')}<span class="achip ev">${t('loop.start.again')}</span>`;
  const repo = ddTrigger(`${ic('repo', 'box')}<span>${esc(s.repo)}</span>`, t('loop.start.repo'), { attrs: ` data-action="loop-repo" data-id="${esc(d.id)}" data-focus="${esc(key('repo'))}"` });
  const num = (k: 'rounds' | 'usd', max: number) => stepField(key(k), s.limits[k] ?? 0, 0, max, t(`loop.start.${k}`), { unit: `loop.start.${k}`, zero: 'loop.start.none', unitOn: true, attrs: attrs(k) });
  const until = `<label class="lp-until" data-tip="${esc(t('loop.start.until'))}">${sym('e-clock')}<input class="inp time${s.bad ? ' bad' : ''}" id="${esc(key('until'))}" value="${esc(untilText(s, Date.now()))}" placeholder="--:--" autocomplete="off" spellcheck="false" aria-label="${esc(t('loop.start.until'))}"${s.bad ? ' aria-invalid="true"' : ''}${attrs('until')}></label>`;
  // The option marked while the user writes has its ring, as on any question (T-0682).
  const opt = (o: { label: string }, cls = '', attrs = '') => p.btn(o.label, esc(o.label), `${cls}${d.pick === o.label ? ' picked' : ''}`, `${attrs}${d.pick ? ` aria-pressed="${d.pick === o.label}"` : ''}`);
  return `<div class="dec brief lp-start${p.cls}" id="${p.id}"${p.card}>
    ${p.head}
    <div class="qrow"><div class="q clamp">${esc(d.title)}</div></div>
    <dl class="kv lp-kv"><dt>${t('loop.start.steps')}</dt><dd class="lp-steps">${steps}</dd><dt>${t('loop.start.repo')}</dt><dd>${repo}</dd><dt>${t('loop.start.limits')}</dt><dd class="lp-lim">${num('rounds', ROUNDS_MAX)}${until}${num('usd', USD_MAX)}</dd></dl>
    ${p.hold}
    <div class="btns stack">${opt(yes!, ' btn-primary', why ? ` aria-disabled="true" data-tip="${esc(why)}"` : '')}${opt(no!)}</div>
    ${p.words}
  </div>`;
}

/** What a number field stands for: whole rounds, no more than its most; anything that is no number is no limit. */
function amount(el: HTMLInputElement) {
  const n = Math.min(Number(el.dataset.max), Math.max(0, stepNum(el)));
  return el.dataset.k === 'rounds' ? Math.floor(n) : Math.round(n * 100) / 100;
}

/** A limit typed or stepped: sent at once, and shown in the card's other place (Today) too. */
export function loopFieldTyped(el: HTMLInputElement) {
  const { loopCard: id, k } = el.dataset;
  document.querySelectorAll<HTMLInputElement>(`[data-loop-card="${CSS.escape(id!)}"][data-k="${k}"]`).forEach((x) => { if (x !== el) x.value = el.value; });
  void call('loop:card', id, { [k!]: k === 'until' ? el.value : amount(el) });
}

/** On leaving a number field it reads what was kept of it. */
export function loopFieldLeft(el: HTMLInputElement) {
  if (el.dataset.k !== 'until') el.value = amount(el) ? String(amount(el)) : el.dataset.never!;
}

export function pickLoopRepo(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const { id } = btn.dataset;
  const now = S!.decisions.find((d) => d.id === id)?.loopStart?.repo ?? '';
  openPop(btn, S!.repos.map((r) => ({ value: r.name, label: r.name })), now, (repo) => {
    void tryCall('loop:card', id, { repo }).then((r) => { if (!r.ok) toast(r.error, true); });
  });
}
