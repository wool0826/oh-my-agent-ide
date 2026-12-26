// The reporter of `npm test`: test/reporter.mjs, and a test file that does not end is named and ended (test/hang.mjs).
// A module of its own because the e2e files use the same reporter and take longer. A reporter runs in the `node --test`
// process, which has the handles of the test files' processes; `--import` modules do not.
import compact from './reporter.mjs';
import { watchFiles } from './hang.mjs';

const hung = watchFiles();

export default async function* unit(source) {
  yield* compact(source);
  // Said when it happened; again at the end, where a cut-off output still shows it.
  for (const line of hung) yield `${line}\n`;
}
