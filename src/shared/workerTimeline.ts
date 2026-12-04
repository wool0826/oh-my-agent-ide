// A Worker's conversation as a timeline (T-0258, option W1): cut into turns, each started by a request (the
// Dispatcher's or the user's) and holding everything up to the next one, its lines and tool bursts as rows on a rail.
// Pure: ui/workers.ts draws it.
import type { ToolTurn } from './toolActivity';

/** One line of the conversation, as the timeline reads it. */
export interface TlLine { from: string; ts: string; text: string }

/** A row on the rail: a line of the conversation (its index), or a turn of tool calls (ToolTurn.turn). */
export type TlRow = { k: 'line'; i: number } | { k: 'tools'; turn: ToolTurn };

export interface TlTurn {
  /** Stays the same while the conversation grows or loads older pages: the time of its first row. */
  key: string;
  /** The index of the request that started it; null for the rows before the first request loaded. */
  req: number | null;
  at: string;
  rows: TlRow[];
  /** Tool calls in its bursts, and how many of them failed. */
  tools: number;
  failed: number;
}

/** A line that starts a turn: what the Dispatcher or the user asked. */
export const isRequest = (l: TlLine) => l.from === 'dispatcher' || l.from === 'user';

/**
 * The turns of `lines` with the tool bursts placed where `places` says (turnPlaces: by the index of the line they
 * stand before). A burst before a request belongs to the turn it ran in, the one before.
 */
export function timelineTurns(lines: TlLine[], places: Map<number, ToolTurn[]>): TlTurn[] {
  const out: TlTurn[] = [];
  const open = (at: string, req: number | null) => {
    const u: TlTurn = { key: at, req, at, rows: [], tools: 0, failed: 0 };
    out.push(u);
    return u;
  };
  let cur: TlTurn | null = null;
  const bursts = (i: number) => {
    for (const tr of places.get(i) ?? []) {
      cur ??= open(tr.at, null);
      cur.rows.push({ k: 'tools', turn: tr });
      cur.tools += tr.calls.length;
      cur.failed += tr.failed;
    }
  };
  lines.forEach((l, i) => {
    bursts(i);
    if (isRequest(l)) cur = open(l.ts, i);
    cur ??= open(l.ts, null);
    cur.rows.push({ k: 'line', i });
  });
  bursts(lines.length);
  return out;
}

/** The dot a row puts on the rail. */
export type TlDot = 'me' | 'say' | 'ok' | 'ev' | 'tool' | 'err' | 'run' | 'ask';

/** A line's dot: requests and the Worker's words filled, a report or a step done green, other events hollow. */
export function lineDot(l: TlLine): TlDot {
  if (isRequest(l)) return 'me';
  if (l.from === 'worker') return /^\s*RESULT:/i.test(l.text) ? 'ok' : 'say';
  return l.from === 'auto' ? 'ok' : 'ev';
}

/** A burst's dot: a small square, red when a call failed, the accent while one still runs. */
export const toolsDot = (tr: ToolTurn): TlDot => (tr.end === null ? 'run' : tr.failed ? 'err' : 'tool');

/** Which rows show their time: the first of a turn, then each whose minute is not the one shown last. */
export function railTimes(ats: string[]): boolean[] {
  let shown = NaN;
  return ats.map((at) => {
    const m = Math.floor(Date.parse(at) / 60_000);
    if (m === shown) return false;
    shown = m;
    return true;
  });
}

/**
 * Whether a turn is open: as the user left it, else the last turn and one with lines not seen yet. Each turn's head
 * folds it. The last turn stays open while the Worker waits on a decision, as its row is there.
 */
export const turnOpen = (last: boolean, unread: boolean, chosen?: boolean, asking = false) => (last && asking) || (chosen ?? (last || unread));
