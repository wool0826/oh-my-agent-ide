// The one recount of spend counted before T-0495 (T-0532, rules: shared/spendFix.ts). A minute after launch, when a
// task still has old spend not looked at, the state files are copied aside, the transcripts are read, and each such
// task gets its `spendFix` (and the recount, where the old count held a session's totals). Every task looked at keeps
// its mark, so the next launch has nothing to do; records of the fixed meter (`spendV`) are never touched.

import fs from 'node:fs';
import path from 'node:path';
import { claudeHome, projectSlug } from './claudeContext';
import { fakeMode } from './fake';
import { log } from './log';
import { paths } from './paths';
import { loadSettings } from './settings';
import { store } from './store';
import { recountTokens } from './spendRecount';
import { isOver } from '../shared/budget';
import { addSpend, formatUsd } from '../shared/spend';
import { fixSummary, fixedSpend, grownSince, needsFix } from '../shared/spendFix';
import type { Task } from '../shared/types';

const DELAY_MS = 60_000;
/** A task at work now is left for a later launch. */
const ACTIVE = new Set<Task['status']>(['running', 'waiting', 'paused']);

/** Copies state.json and tasks-done.jsonl, as just written, to data/spend-before-T-0532-<time>/; null when it fails. */
function backUp(): string | null {
  const p = paths();
  const dir = path.join(p.data, `spend-before-T-0532-${Date.now()}`);
  try {
    store.flush();
    fs.mkdirSync(dir, { recursive: true });
    for (const f of [p.state, p.tasksDone]) if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dir, path.basename(f)));
    return dir;
  } catch (e) {
    log.error('spend recount: no copy of the state could be kept, nothing changed', (e as Error).message);
    return null;
  }
}

let running = false;

/** `projects`: Claude Code's projects folder (e2e names its own). */
export async function fixOldSpend(projects = path.join(claudeHome(), 'projects')): Promise<void> {
  if (running || store.readOnly || !store.loaded) return;
  const todo = store.data.tasks.filter(needsFix);
  if (!todo.length) return;
  running = true;
  try {
    const then = new Map(todo.map((t) => [t.id, { ...t.spend! }]));
    const until = Date.now();
    const workers = new Set(todo.flatMap((t) => (t.workerId ? [t.workerId] : [])));
    const { recount, files } = await recountTokens(workers, { projects, homeSlug: projectSlug(paths().home), workerLogs: paths().workerLogs });
    // No transcript read at all (the folder could not be read): nothing is marked, the next launch tries again.
    if (!files) { log.info(`spend recount (T-0532): no transcripts found for ${todo.length} tasks; tried again next launch`); return; }
    const found = recount.byTask(until);
    const at = new Date().toISOString();
    const dflt = loadSettings().taskBudgetUsd;
    // Worked out in full first, then applied at once.
    const plan = todo.flatMap((t) => {
      // Gone, marked meanwhile, or at work now (looked at on a later launch, when its turns are over).
      if (!store.data.tasks.includes(t) || !needsFix(t) || ACTIVE.has(t.status)) return [];
      const before = then.get(t.id)!;
      const r = fixedSpend(before, found.get(t.id), at);
      // A turn charged while the transcripts were read is the fixed meter's: it stays on top of the recount.
      const grown = r.fix.how === 'fixed' ? grownSince(t.spend!, before) : null;
      const spend = r.fix.how === 'fixed' ? (grown ? addSpend(r.spend, grown) : r.spend) : t.spend!;
      return [{ t, before, spend, fix: r.fix }];
    });
    if (!plan.length) return;
    const copy = backUp();
    if (!copy) return;
    for (const x of plan) {
      x.t.spend = x.spend;
      x.t.spendFix = x.fix;
      // Over a budget only by the old count: the mark goes, so a real pass is told again.
      if (x.fix.how === 'fixed' && x.t.overBudget && !isOver(x.t, dflt)) delete x.t.overBudget;
    }
    store.changed();
    const s = fixSummary(plan.map((x) => ({ before: x.before, after: x.spend, how: x.fix.how })));
    log.info(`spend recount (T-0532): ${plan.length} tasks from ${files} transcripts, ${s.fixed} fixed, ${s.kept} kept, ${s.none} without one; ${formatUsd(s.before)} → ${formatUsd(s.after)}; copy in ${copy}`);
  } catch (e) {
    log.error('spend recount failed; no task was changed', (e as Error).message);
  } finally {
    running = false;
  }
}

/** Runs the recount once, a minute after launch, out of the way of the first turns. Not with fake agents (e2e). */
export function scheduleSpendFix() {
  if (fakeMode()) return;
  setTimeout(() => void fixOldSpend(), DELAY_MS).unref();
}
