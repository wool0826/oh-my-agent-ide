// Each Worker's tool calls for the work pane's Activity (T-0254, shared/toolActivity.ts): kept in memory, saved next to
// its log as data/workers/<id>.tools.json, and pushed to the window as they start and end.
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { addTool, endOpen, endTool, type ToolCall } from '../shared/toolActivity';
import { paths } from './paths';
import { debounce, nowIso, readJson, writeJsonAtomic } from './util';

/** How often at most the window is told a Worker's calls changed: a burst of calls is one push. */
const PUSH_MS = 120;

class ToolLog extends EventEmitter {
  private lists = new Map<string, ToolCall[]>();
  /** Workers whose next call starts a new turn. */
  private fresh = new Set<string>();
  private dirty = new Set<string>();
  private pushing = new Set<string>();
  private pushAt: NodeJS.Timeout | null = null;
  private n = 0;
  private save = debounce(() => this.flush(), 500);

  private file(id: string) {
    return path.join(paths().workerLogs, `${id}.tools.json`);
  }

  list(id: string): ToolCall[] {
    let l = this.lists.get(id);
    if (!l) {
      const read = readJson<unknown>(this.file(id), []);
      // A call still open in the file belonged to a session that is gone.
      l = Array.isArray(read) ? (read as ToolCall[]).map((c) => (c.end ? c : { ...c, end: c.at })) : [];
      this.lists.set(id, l);
    }
    return l;
  }

  /** The Worker's session went busy: its next call is the first of a new turn. */
  turnStarts(id: string) {
    this.fresh.add(id);
  }

  start(id: string, call: { id?: string; name: string; summary: string }) {
    const l = this.list(id), last = l[l.length - 1]?.turn ?? 0;
    const turn = this.fresh.delete(id) || !last ? last + 1 : last;
    this.set(id, addTool(l, { id: call.id || `t${Date.now().toString(36)}-${++this.n}`, at: nowIso(), name: call.name, summary: call.summary, turn }));
  }

  end(id: string, callId: string, err: string | null) {
    const l = this.list(id), next = endTool(l, callId, nowIso(), err);
    if (next !== l) this.set(id, next);
  }

  /** The session left its turn (idle, stopped, failed): a call that got no result ends now. */
  endOpen(id: string, err: string | null) {
    const l = this.lists.get(id);
    if (!l) return;
    const next = endOpen(l, nowIso(), err);
    if (next !== l) this.set(id, next);
  }

  private set(id: string, l: ToolCall[]) {
    this.lists.set(id, l);
    this.dirty.add(id);
    this.save();
    this.pushing.add(id);
    this.pushAt ??= setTimeout(() => {
      this.pushAt = null;
      for (const p of this.pushing) this.emit('changed', p, this.lists.get(p) ?? []);
      this.pushing.clear();
    }, PUSH_MS);
  }

  /** Writes what changed now; also on quit. */
  flush() {
    for (const id of this.dirty) {
      const l = this.lists.get(id);
      if (l) writeJsonAtomic(this.file(id), l);
    }
    this.dirty.clear();
  }
}

export const toolLog = new ToolLog();
