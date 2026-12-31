// How an e2e file is cut into parts that take about as long as each other (T-0896): the runner (run.mjs) makes the cut
// from how long each flow took on this PC before, and flow() in the harness runs the flows of its own part. No process
// or file system here; test/e2eParts.test.ts covers it.

/**
 * How many average flows a part aims at: about 20 s on a quiet 16-thread PC. Shorter ones cost more starts of Node and of
 * the app than they gain, longer ones leave slots empty at the end. Not a time: all of them are longer on a busy PC, which would then cut the files smaller and smaller.
 */
export const PART_FLOWS = 5;
/** The average time of a flow on record; it stands for one with no time of its own. */
export function meanTime(times) {
  const all = Object.values(times).flatMap((t) => Object.values(t));
  return all.length ? all.reduce((n, ms) => n + ms, 0) / all.length : 1;
}

/**
 * The cut of one file: `of` says which part each flow on record is in, `ms` what each part should take. `times` is
 * flow name → ms from earlier runs, `count` how many flows the file's text shows, `mean` the average flow of all files. A flow the record does not know (a
 * new or renamed one, the first run on a PC) still runs, in the part inPart() gives it.
 */
export function cut(times, count, mean) {
  const known = Object.entries(times).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const fresh = Math.max(0, count - known.length);
  const all = known.reduce((n, [, ms]) => n + ms, 0) + fresh * mean;
  const parts = Math.max(1, Math.min(known.length + fresh, Math.ceil(all / (PART_FLOWS * mean))));
  const ms = Array.from({ length: parts }, (_, i) => mean * (Math.floor(fresh / parts) + (i < fresh % parts ? 1 : 0)));
  const of = {};
  for (const [name, took] of known) {
    const i = ms.indexOf(Math.min(...ms));
    of[name] = i;
    ms[i] += took;
  }
  return { parts, of, ms };
}

/**
 * Whether a flow belongs to part `i` of a cut: asked once for each flow as the file is loaded, in its order. Every part
 * answers from the same cut and the same order, so each flow is in exactly one of them, known or not.
 */
export function inPart({ parts, of }, i) {
  let fresh = 0;
  return (name) => (Object.hasOwn(of, name) ? of[name] : fresh++ % parts) === i;
}

/** The parts of all files in the order they start: the longest file first, the parts of a file one after the other. */
export function partOrder(files) {
  const long = (x) => x.cut.ms.reduce((n, ms) => n + ms, 0);
  return [...files].sort((a, b) => long(b) - long(a) || a.f.localeCompare(b.f)).flatMap((x) => x.cut.ms.map((_, i) => ({ f: x.f, i, of: x.cut.parts })));
}

/**
 * Which part of the list starts next, by its place there: the first whose file has fewer than FILE_PARTS running (`running`:
 * file name to number). A file's flows need the same things: twelve parts of the merge queue's, which start git and gh
 * hundreds of times, held each other up until one ran out of time (T-0897). When no other file is left, a file gets up to
 * FILE_PARTS_ALONE, which it had before; -1: the next one waits for a part to end.
 */
export const FILE_PARTS = 4;
export const FILE_PARTS_ALONE = 8;
export function nextPart(order, running) {
  const under = (max) => order.findIndex((p) => (running[p.f] ?? 0) < max);
  const at = under(FILE_PARTS);
  return at >= 0 ? at : under(FILE_PARTS_ALONE);
}

/** The times on record (`{ file: { flow: ms } }`), or none when the record is missing or broken. */
export function readTimes(text) {
  let rec;
  try { rec = JSON.parse(text); } catch { return {}; }
  const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!plain(rec)) return {};
  return Object.fromEntries(Object.entries(rec).filter(([, t]) => plain(t)).map(([f, t]) => [f, Object.fromEntries(Object.entries(t).filter(([, ms]) => ms > 0 && Number.isFinite(ms)))]));
}

/** The lines flow() writes at its end, one for each flow it ran. */
export const readFlows = (text) => text.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
