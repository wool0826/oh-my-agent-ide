// The order of the unit test files (test/unit.mjs, T-0896); test/unitOrder.test.ts covers it.

/** The files, the longest first by the record of the last run (`{ file: ms }`); one not on it goes first, as it may be long. */
export function longestFirst(files, text) {
  let rec = {};
  try { rec = JSON.parse(text) ?? {}; } catch { /* missing or broken: by name */ }
  const ms = (f) => (Object.hasOwn(rec, f) && Number.isFinite(rec[f]) ? rec[f] : Infinity);
  return [...files].sort((a, b) => (ms(a) === ms(b) ? a.localeCompare(b) : ms(b) - ms(a)));
}
