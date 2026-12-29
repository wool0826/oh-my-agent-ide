// The example screen of Settings › UI values (T-0760): the app's own page (index.html), stylesheet and drawing code with
// sample data, in a frame of the window. It hears nothing but the editor (ui/uiExample.ts), through `window.example`:
// the bridge below, first, gives it no main process, storage, focus or presses, and no action handler is registered.
import './example/bridge';
import './ui/sprite';
import { paletteCss, type Look, type ThemeDef } from '../shared/themes';
import { cleanUiValues, draftWidths, drawn, numberOf, type UiDraft, type UiScreen } from '../shared/uiValues';
import type { AppState } from '../shared/types';
import { sampleState } from './example/sample';
import { setPalette } from './palette';
import { $, ide, S, setS, ui } from './ui/core';
import { renderAll, setView } from './ui/draw';
import { initResize, setPanelWidths } from './ui/resize';
import { glideAll } from './ui/segments';
import { applyFont, closeSettings, openSettings } from './ui/settings';
import { applyPanels } from './ui/sidebar';
import { installStrips } from './ui/strip';
import { systemDark } from './ui/themes';
import { initTraySize } from './ui/tray';
import { applyValues } from './ui/values';

/** What the example is drawn with: the values of one side, and the look and its theme. */
export interface ExampleLook { draft: UiDraft; look: Look; theme: ThemeDef; family: string }
export interface ExampleRect { x: number; y: number; w: number; h: number }
/** What the editor calls. `room`: the width a bubble may take in the chat, 0 when the chat is not on screen. */
export interface Example {
  start(language: AppState['settings']['language'], heard: (room: number) => void): void;
  draw(l: ExampleLook): void;
  show(s: UiScreen): void;
  /** Rings the elements for a moment, brought into sight; where the first one stands. */
  mark(selector: string): ExampleRect | null;
}
declare global { interface Window { example?: Example } }

const SCROLLERS = '.thread, .side-scroll, .spanes, .ins-body, .dtray-box, .lst';
const ANCHORS = '.bub, .attach, .hand, .sgrp, .li, .dec';
const MARK_MS = 1600;
let last: ExampleLook | null = null, screen: UiScreen = 'chat', marked = '', timer: number | undefined;
let heard: (room: number) => void = () => {};
const layer = document.createElement('div');
layer.className = 'uv-marks';

/* ---------- The reader's place ---------- */

interface Held { s: HTMLElement; anchor?: Element; at: number; top: number }
/** Where the reader was before the values changed, so before → after → before ends where it began; a scroll drops it. */
let kept: Held[] | null = null;
const placed = new WeakMap<Element, number>();
const topIn = (e: Element, s: Element) => e.getBoundingClientRect().top - s.getBoundingClientRect().top;

/** What stands in the upper middle of each scrolled area stays there while the sizes around it change. */
const hold = (): Held[] => [...document.querySelectorAll<HTMLElement>(SCROLLERS)].filter((s) => s.scrollHeight > s.clientHeight + 1).map((s) => {
  const box = s.getBoundingClientRect(), y = box.top + box.height * 0.3;
  const anchor = s.scrollTop ? [...s.querySelectorAll(ANCHORS)].find((e) => e.getBoundingClientRect().bottom > y) : undefined;
  return { s, anchor, at: anchor ? topIn(anchor, s) : 0, top: s.scrollTop };
});
function putBack(l: Held[]) {
  for (const { s, anchor, at, top } of l) {
    s.scrollTop = top;
    if (anchor?.isConnected) s.scrollTop += topIn(anchor, s) - at;
    placed.set(s, s.scrollTop);
  }
}

/* ---------- Marks ---------- */

/** The part of a scrolled area that is seen: the decision tray lies over the end of the chat. */
function seen(s: Element) {
  const b = s.getBoundingClientRect(), tray = s.id === 'chat-thread' ? $('#chat-tray').getBoundingClientRect() : null;
  return { top: b.top, bottom: tray?.height ? Math.min(b.bottom, tray.top) : b.bottom };
}
function drawMarks() {
  layer.textContent = '';
  if (!marked) return;
  for (const e of document.querySelectorAll(marked)) {
    const r = e.getBoundingClientRect(), s = e.parentElement?.closest(SCROLLERS);
    const box = s ? seen(s) : { top: 0, bottom: innerHeight };
    const top = Math.max(r.top - 3, box.top), bottom = Math.min(r.bottom + 3, box.bottom);
    if (!r.width || bottom - top < 8) continue;
    const i = document.createElement('i');
    i.style.cssText = `left:${r.left - 3}px;top:${top}px;width:${r.width + 6}px;height:${bottom - top}px`;
    layer.append(i);
  }
}
function mark(selector: string): ExampleRect | null {
  marked = selector;
  clearTimeout(timer);
  const e = selector ? [...document.querySelectorAll(selector)].find((x) => x.getClientRects().length) : undefined;
  if (e) {
    const s = e.parentElement?.closest<HTMLElement>(SCROLLERS), r = e.getBoundingClientRect();
    if (s) {
      const box = seen(s);
      if (r.top < box.top || r.bottom > box.bottom) { s.scrollTop += r.top - box.top - 40; kept = null; }
    }
    timer = window.setTimeout(() => { marked = ''; drawMarks(); }, MARK_MS);
  }
  drawMarks();
  const r = e?.getBoundingClientRect();
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}

/* ---------- Drawing ---------- */

function measure() {
  if (screen !== 'chat') return heard(0);
  const th = $('#chat-thread'), c = getComputedStyle(th);
  heard(Math.round(th.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)));
}
/** After anything that drew: no control in the example is a Tab stop. */
function settle() {
  glideAll(false);
  document.querySelectorAll<HTMLElement>('a, button, input, textarea, [tabindex]').forEach((e) => { e.tabIndex = -1; });
  measure();
  drawMarks();
}
function paint() {
  if (!last) return;
  const { draft, look, theme, family } = last, numbers = cleanUiValues(draft.numbers);
  document.documentElement.dataset.theme = look;
  setPalette(paletteCss(drawn(theme, draft.colors[look])), theme.id);
  if (S) S.settings.uiValues = numbers;
  applyValues(numbers);
  applyFont(family, numberOf(draft, 'font'));
  setPanelWidths(draftWidths(draft));
}

window.example = {
  start(language, hears) {
    heard = hears;
    document.documentElement.classList.add('uv-example');
    document.body.classList.add(`platform-${ide.platform}`);
    document.body.append(layer);
    setS(sampleState(language, ide.platform));
    applyPanels();
    initResize();
    initTraySize();
    installStrips();
    setView('chat');
    $('#chat-thread').scrollTop = 0;
    settle();
    document.addEventListener('scroll', (e) => {
      const s = e.target as Element;
      if (s.scrollTop !== placed.get(s)) kept = null;
      drawMarks();
    }, true);
    window.addEventListener('resize', () => { kept = null; settle(); });
    // The app's own listener (ui/themes.ts), registered before this one, has just put on the theme of the sample.
    systemDark.addEventListener('change', paint);
  },
  draw(l) {
    last = l;
    kept ??= hold();
    paint();
    glideAll(false);
    putBack(kept);
    settle();
  },
  show(s) {
    screen = s;
    kept = null;
    if (s === 'settings') openSettings('display'); else if (ui.settingsShown) closeSettings();
    if (s === 'worker') ui.wSel = 'W-02'; // its details beside the list
    if (s !== 'settings') { setView(s); renderAll(true); }
    paint();
    settle();
  },
  mark,
};
