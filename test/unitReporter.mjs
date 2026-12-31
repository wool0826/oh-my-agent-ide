// The reporter of `npm test`: test/reporter.mjs, and a test file that does not end is named and ended (test/hang.mjs).
// A module of its own because the e2e files use the same reporter and take longer. A reporter runs in the `node --test`
// process, which has the handles of the test files' processes; `--import` modules do not.
import fs from 'node:fs';
import compact from './reporter.mjs';
import { watchFiles } from './hang.mjs';

const times = {};
const hung = watchFiles((file, ms) => { times[file] = ms; });

export default async function* unit(source) {
  yield* compact(source);
  // Said when it happened; again at the end, where a cut-off output still shows it.
  for (const line of hung) yield `${line}\n`;
  // For the order of the next run (test/unit.mjs); without it that goes by name.
  if (process.env.OMA_UNIT_TIMES) try { fs.writeFileSync(process.env.OMA_UNIT_TIMES, JSON.stringify(times)); } catch { /* the next run writes it */ }
}
