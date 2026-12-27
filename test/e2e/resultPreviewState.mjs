// A stored state for the flows of a result card's files (T-0689, resultPreview.e2e.mjs): several hundred messages with
// a result card every few of them, each with an HTML file, a text file and one that is gone. All made up.
import os from 'node:os';
import path from 'node:path';

const LONG = 'Moves the figure beside the clock and keeps the rest of the bar as it is today. ';

/** `cards` result cards with `between` messages after each. The files are under `out` in the home folder. */
export function filesState(home, cards = 40, between = 9) {
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const out = (n) => path.join(home, 'out', n);
  const id = (i) => `T-${String(i + 1).padStart(4, '0')}`;
  const tasks = Array.from({ length: cards }, (_, i) => ({ id: id(i), title: `Page ${i}`, prompt: 'Do it.', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', steps: [], branch: null, prUrl: null, prState: null, summary: 'Done.', files: [out(`p${i}.html`), out(`p${i}.yaml`), out(`gone${i}.md`)], createdAt: at(900), startedAt: at(900), updatedAt: at(500), finishedAt: at(500), reviewSyncedAt: null, seenComments: [], ciNotifiedSha: null }));
  const chat = tasks.flatMap((t, i) => [
    { id: `r${i}`, ts: at(800 - i), kind: 'result', text: 'Done.', ref: t.id },
    ...Array.from({ length: between }, (_, j) => ({ id: `m${i}-${j}`, ts: at(800 - i), kind: j % 3 ? 'dispatcher' : 'user', text: j % 3 ? `Answer ${i}-${j}. ${LONG.repeat(j % 3)}` : `Question ${i}-${j}: what about the bar?` })),
  ]);
  return {
    version: 1, counters: { task: cards, worker: 1 }, tasks, chat,
    workers: [{ id: 'W-01', title: 'Pages', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: tasks.map((t) => t.id), createdAt: at(900), lastActiveAt: at(5), knowledge: '' }],
  };
}

/** The files those cards name, for the harness's `files`. */
export const cardFiles = (cards = 40) => Object.fromEntries(Array.from({ length: cards }, (_, i) => [
  [`out/p${i}.html`, `<!doctype html><body style="margin:0;background:rgb(0,${40 + i * 4},90)"><h1>Page ${i}</h1>`],
  [`out/p${i}.yaml`, `name: p${i}\nsteps:\n  - one\n  - two\n`],
]).flat());
