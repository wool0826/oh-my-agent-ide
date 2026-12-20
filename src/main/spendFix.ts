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
import { store } from './store';
import { recountTokens } from './spendRecount';
import { addSpend, formatUsd, type Spend } from '../shared/spend';
import { fixSummary, fixedSpend, grownSince, needsFix } from '../shared/spendFix';
import type { SpendFix } from '../shared/types';

const DELAY_MS = 60_000;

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
    const copy = backUp();
    if (!copy) return;
    const then = new Map(todo.map((t) => [t.id, { ...t.spend! }]));
    const workers = new Set(todo.flatMap((t) => (t.workerId ? [t.workerId] : [])));
    const { recount, files } = await recountTokens(workers, { projects, homeSlug: projectSlug(paths().home), workerLogs: paths().workerLogs });
    const at = new Date().toISOString();
    const rows: { before: Spend; after: Spend; how: SpendFix['how'] }[] = [];
    for (const t of todo) {
      const before = then.get(t.id)!;
      // Gone, or marked meanwhile.
      if (!store.data.tasks.includes(t) || !needsFix(t)) continue;
      const r = fixedSpend(before, recount.byTask.get(t.id), at);
      // A turn charged while the transcripts were read is the fixed meter's: it stays on top of the recount.
      const grown = r.fix.how === 'fixed' ? grownSince(t.spend!, before) : null;
      if (r.fix.how === 'fixed') t.spend = grown ? addSpend(r.spend, grown) : r.spend;
      t.spendFix = r.fix;
      rows.push({ before, after: t.spend!, how: r.fix.how });
    }
    store.changed();
    const s = fixSummary(rows);
    log.info(`spend recount (T-0532): ${rows.length} tasks from ${files} transcripts, ${s.fixed} fixed, ${s.kept} kept, ${s.none} without one; ${formatUsd(s.before)} → ${formatUsd(s.after)}; copy in ${copy}`);
  } catch (e) {
    log.error('spend recount failed, nothing changed', (e as Error).message);
  } finally {
    running = false;
  }
}

/** Runs the recount once, a minute after launch, out of the way of the first turns. Not with fake agents (e2e). */
export function scheduleSpendFix() {
  if (fakeMode()) return;
  setTimeout(() => void fixOldSpend(), DELAY_MS).unref();
}
