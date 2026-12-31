// A launch whose window hangs at start (T-0857): which failed starts are that and are tried once more, and what is said
// of one. The harness starts the app; test/e2eHungStart.test.ts covers the rules.
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

/** Starts each line about a launch started again. The reporter and the runner show it for a file that passed, too. */
export const AGAIN = 'ℹ start again:';
export const againLines = (text) => text.split('\n').filter((l) => l.startsWith(AGAIN));

/**
 * What the page says of itself, for a start that gave up (the body of a function): how far it is, and the files it
 * names that have not loaded. A page from disk has no resource timings, so the elements tell: a stylesheet has its sheet
 * once it is there, and a page is past `loading` once its scripts have run.
 */
export const PAGE_STATE = `
  const named = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')];
  return { ready: document.readyState, visible: document.visibilityState, age: Math.round(performance.now()), loaded: Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd ?? 0), named: named.length, waits: named.filter((e) => (e.src ? document.readyState === 'loading' : !e.sheet)).map((e) => e.src || e.href), ide: typeof window.ide, text: document.body?.innerText.slice(0, 300) ?? '' };`;

/** A page that took this long to load hung, though it was loaded in the end (a start takes about a second). */
const LATE_MS = 10_000;
/**
 * Whether a start that gave up hung: the app runs, and its page is still loading, loaded late or does not answer. A
 * page that loaded in time and drew no window is the app's own fault (an error in its script), and an app that ended is
 * too: those fail at once.
 */
export const hungAtStart = ({ ended, page }) => !ended && (!page || page.ready !== 'complete' || !page.loaded || page.loaded > LATE_MS);

/** How busy the PC is: the processors over half a second, and the memory left. */
export async function pcLoad(ms = 500) {
  const sum = () => os.cpus().reduce((a, { times: t }) => ({ idle: a.idle + t.idle, all: a.all + t.idle + t.user + t.sys + t.irq + t.nice }), { idle: 0, all: 0 });
  const a = sum();
  // eslint-disable-next-line no-restricted-syntax -- the time the processors are measured over, not a wait for the app
  await new Promise((r) => setTimeout(r, ms));
  const b = sum();
  return { cpu: Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.all - a.all))), freeGb: os.freemem() / 2 ** 30, totalGb: os.totalmem() / 2 ** 30 };
}

/** How long this process takes to read a file the page waits for: a slow disk or a scanner would hold it here as well. */
export function readTime(url) {
  const from = performance.now();
  try { fs.readFileSync(fileURLToPath(url)); } catch (e) { return `not read here either (${e.code ?? e.message})`; }
  return `read here in ${Math.round(performance.now() - from)} ms`;
}

/**
 * What a start that gave up was waiting for, in lines. `page` is null when it did not answer; `slowest` is the longest
 * the page took to answer during the wait (long: the app's main thread stood still, not only the page).
 */
export function hangReport({ page, slowest, load, read = readTime }) {
  const name = (u) => u.split('/').pop();
  return [
    page ? `Page: ${page.ready}${page.loaded ? ` after ${(page.loaded / 1000).toFixed(1)} s` : ''}, ${page.visible}, ${(page.age / 1000).toFixed(1)} s old, ide=${page.ide}` : 'Page: no answer',
    ...(page ? [`Not loaded: ${page.waits.length ? page.waits.map((u) => `${name(u)} (${read(u)})`).join(', ') : `none of its ${page.named} files`}`] : []),
    `Slowest answer of the page: ${slowest === null ? 'none came' : `${slowest} ms`}`,
    `PC: processors ${load.cpu}% busy, ${load.freeGb.toFixed(1)} of ${load.totalGb.toFixed(1)} GB memory free`,
    ...(page?.text ? [`On the page: ${page.text.replace(/\s+/g, ' ').trim()}`] : []),
  ].join('\n');
}

/**
 * Starts with `start` (told which start it is, 1 or 2), and once more when that hung (its error has `hung`); any other
 * error stays as it is. `say` gets the lines about it.
 */
export async function startTwice(start, say) {
  let first;
  try { return await start(1); } catch (e) {
    if (!e.hung) throw e;
    first = e;
  }
  for (const l of [`the app hung at start (${new Date().toISOString()}) and is started once more`, ...first.hung.split('\n')]) say(`${AGAIN} ${l}`);
  try {
    const app = await start(2);
    say(`${AGAIN} the second start worked`);
    return app;
  } catch (e) {
    // A new error, as the stack that is kept with a failed flow has the message the error was made with.
    throw Object.assign(new Error(`This was the second start; the first one hung.\n${e.message}`), { dir: e.dir, home: e.home });
  }
}
