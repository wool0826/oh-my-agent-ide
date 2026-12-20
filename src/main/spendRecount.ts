// Reading the files the T-0532 recount needs (rules: shared/spendFix.ts): each Worker's log for the tasks it was on,
// and Claude Code's transcripts under the app's home for the tokens. Only reads; main/spendFix.ts writes the store.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Recount, folderWorker, taskMarks, transcriptTask, transcriptUsage, type TaskMark } from '../shared/spendFix';

export interface RecountDirs {
  /** Claude Code's projects folder (<config>/projects). */
  projects: string;
  /** The app's home as a project folder name prefix (claudeContext.ts projectSlug). */
  homeSlug: string;
  /** data/workers, with W-xx.jsonl per Worker. */
  workerLogs: string;
}

async function eachLine(file: string, fn: (line: string) => void) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  try { for await (const line of rl) fn(line); } finally { rl.close(); }
}

/** The marks of one Worker's log; none when it has no log. */
export async function marksOf(dir: string, worker: string): Promise<TaskMark[]> {
  const lines: Record<string, unknown>[] = [];
  const file = path.join(dir, `${worker}.jsonl`);
  if (!fs.existsSync(file)) return [];
  await eachLine(file, (l) => { try { lines.push(JSON.parse(l)); } catch { /* a line cut short */ } });
  return taskMarks(lines);
}

/** A project folder's transcripts: its sessions and their subagents' (<session>/subagents/*.jsonl). */
function transcripts(folder: string): string[] {
  const out: string[] = [];
  let names: fs.Dirent[];
  try { names = fs.readdirSync(folder, { withFileTypes: true }); } catch { return out; }
  for (const e of names) {
    if (e.isFile() && e.name.endsWith('.jsonl')) out.push(path.join(folder, e.name));
    else if (e.isDirectory()) {
      const sub = path.join(folder, e.name, 'subagents');
      try { for (const f of fs.readdirSync(sub)) if (f.endsWith('.jsonl')) out.push(path.join(sub, f)); } catch { /* no subagents */ }
    }
  }
  return out;
}

/**
 * The messages and marks of the given Workers, from every transcript of theirs under the app's home and their logs.
 * `files`: the transcripts read; none means there was nothing to recount from (or the folder could not be read).
 */
export async function recountTokens(workers: ReadonlySet<string>, dirs: RecountDirs): Promise<{ recount: Recount; files: number }> {
  const recount = new Recount();
  let folders: string[];
  try { folders = fs.readdirSync(dirs.projects); } catch { return { recount, files: 0 }; }
  const seen = new Set<string>();
  let files = 0;
  for (const folder of folders) {
    const w = folderWorker(folder, dirs.homeSlug);
    if (!w || !workers.has(w)) continue;
    if (!seen.has(w)) {
      seen.add(w);
      for (const m of await marksOf(dirs.workerLogs, w)) recount.mark(w, m);
    }
    for (const file of transcripts(path.join(dirs.projects, folder))) {
      files++;
      try {
        await eachLine(file, (line) => {
          const u = transcriptUsage(line);
          if (u) { recount.add(w, u); return; }
          const t = transcriptTask(line);
          if (t) recount.mark(w, t);
        });
      } catch { /* a transcript that cannot be read gives nothing */ }
    }
  }
  return { recount, files };
}
