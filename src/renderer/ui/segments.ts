// Segmented controls: the one a form reads through its hidden input, and the glass pill of every one. Their markup is
// shared/segments.ts (segHtml); the arrows in them are ui/keys.ts.
import { segHtml } from '../../shared/segments';
import type { Opt } from './controls';
import { esc } from './core';
import { fitAll } from './fit';
import { stripAll } from './strip';

/** Segmented control backed by a hidden input, so the form reads it like any field. */
export function segc(id: string, value: string, opts: Opt[], label: string, extra = '', cls = '', groupAttrs = '') {
  const cur = opts.some((o) => o.value === value) ? value : opts[0].value;
  return segHtml({ label, cur, opts: opts.map((o) => ({ v: o.value, label: o.label })), attrs: ` data-segc="${id}"`, cls, groupAttrs, before: `<input type="hidden" id="${id}" value="${esc(cur)}" ${extra}>` });
}

export function pickSeg(btn: HTMLButtonElement) {
  const inp = document.getElementById(btn.dataset.segc!) as HTMLInputElement | null;
  if (!inp || inp.value === btn.dataset.v) return;
  inp.value = btn.dataset.v!;
  syncSegs(btn.parentElement!);
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Make each segmented control show its hidden input's value (after restoring kept values). */
export function syncSegs(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>('[data-segc]').forEach((b) => {
    const on = (document.getElementById(b.dataset.segc!) as HTMLInputElement | null)?.value === b.dataset.v;
    b.setAttribute('aria-checked', String(on));
    // The group is one Tab stop, on its choice; the arrows reach the others.
    b.tabIndex = on ? 0 : -1;
  });
}

/**
 * Liquid Glass segmented controls: one glass pill (the control's ::before) sits under the chosen
 * segment. A changed choice slides and stretches it there; a new, re-shown or resized control places it
 * without motion.
 */
export function glideAll(animate: boolean) {
  fitAll();
  stripAll();
  document.querySelectorAll<HTMLElement>('.seg').forEach((c) => glide(c, animate));
}

/**
 * Run glideAll once in the next frame for every request made before it. Separate frame callbacks ran in
 * the order they were queued, so whichever came first decided whether a switch slid. A placement without
 * motion (new text size) wins over a slide asked for in the same frame.
 */
export let glideNext: boolean | null = null;

export function glideSoon(animate: boolean) {
  if (glideNext !== null) { glideNext &&= animate; return; }
  glideNext = animate;
  requestAnimationFrame(() => {
    const a = glideNext!;
    glideNext = null;
    glideAll(a);
  });
}

/**
 * Where each control's pill last was, by the control's name. A panel drawn again makes its controls anew (the right
 * sidebar's tabs, "Daily / When a PR merges"), and a new control has no pill to slide from: it starts from here.
 */
const lastPill = new Map<string, number[]>();
const pillName = (c: HTMLElement) => c.id || c.querySelector<HTMLElement>(':scope > input[type="hidden"]')?.id
  || `${c.closest('[id]')?.id ?? ''}/${c.getAttribute('aria-label') ?? ''}`;

export function glide(c: HTMLElement, animate: boolean) {
  const on = c.querySelector<HTMLElement>(':scope > button:is([aria-pressed="true"], [aria-checked="true"], [aria-selected="true"])');
  if (!on || !c.offsetParent) {
    // Only a control that still shows a pill: rewriting the class of a hidden one is itself a mutation,
    // which woke the observer every frame and kept a requestAnimationFrame loop running.
    if (c.dataset.glide !== undefined || c.classList.contains('glide-on')) {
      c.classList.remove('glide-on', 'glide-ready', 'glide-move');
      delete c.dataset.glide;
    }
    return;
  }
  const box = [on.offsetLeft, on.offsetTop, on.offsetWidth, on.offsetHeight];
  const key = box.join(',');
  if (c.dataset.glide === key) return;
  const name = pillName(c);
  let from = c.dataset.glide?.split(',').map(Number);
  if (!from && animate) {
    // Drawn anew with another choice than the one before it had: put the pill where that one was, then let it travel.
    const was = lastPill.get(name);
    if (was && was.join(',') !== key) {
      c.classList.remove('glide-ready', 'glide-move');
      c.style.setProperty('--gx', `${was[0]}px`);
      c.style.setProperty('--gy', `${was[1]}px`);
      c.style.setProperty('--gw', `${was[2]}px`);
      c.style.setProperty('--gh', `${was[3]}px`);
      c.classList.add('glide-on');
      void c.offsetWidth;
      c.classList.add('glide-ready');
      from = was;
    }
  }
  lastPill.set(name, box);
  const slide = animate && !!from && c.classList.contains('glide-ready');
  c.dataset.glide = key;
  if (!slide) c.classList.remove('glide-ready', 'glide-move');
  c.style.setProperty('--gx', `${box[0]}px`);
  c.style.setProperty('--gy', `${box[1]}px`);
  c.style.setProperty('--gw', `${box[2]}px`);
  c.style.setProperty('--gh', `${box[3]}px`);
  c.classList.add('glide-on');
  if (!slide) {
    void c.offsetWidth; // place it first, then turn transitions on
    c.classList.add('glide-ready');
  } else if (from && (Math.abs(from[0] - box[0]) > 1 || Math.abs(from[1] - box[1]) > 1)) {
    c.classList.remove('glide-move');
    void c.offsetWidth; // restart the stretch
    c.classList.add('glide-move');
  }
}
