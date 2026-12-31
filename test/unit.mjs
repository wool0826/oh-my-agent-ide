// The second half of `npm test`, after its files are built into dist/test: runs them with Node's own runner, the ones that
// took longest on this PC first (T-0896), so none of them is left alone at the end. Called from here and not as
// `node --test`, which puts the files in order of their names. `npm test -- --test-name-pattern=<regex>` runs only those tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from 'node:test';
import { goesFirst } from './e2e/goesFirst.mjs';
import { longestFirst } from './order.mjs';

const PATTERN = '--test-name-pattern=';
const args = process.argv.slice(2);
const unknown = args.filter((a) => !a.startsWith(PATTERN));
if (unknown.length) {
  console.error(`Unknown option: ${unknown.join(', ')} (${PATTERN}<regex>)`);
  process.exit(2);
}

// The e2e runs on this PC start nothing new until this is over: both at once pushed files here over their time limit.
goesFirst(() => true, 'npm test');
const TIMES = process.env.OMA_UNIT_TIMES = path.join(os.tmpdir(), 'oma-unit-times.json');
let text = '';
try { text = fs.readFileSync(TIMES, 'utf8'); } catch { /* the first run on this PC */ }
const files = longestFirst(fs.readdirSync('dist/test').filter((f) => f.endsWith('.test.mjs')), text).map((f) => path.resolve('dist/test', f));
// After the paths above: it gives this process a temp folder of its own.
const { default: reporter } = await import('./unitReporter.mjs');
const events = run({ files, concurrency: true, execArgv: ['--import', './test/setup.mjs'], ...(args.length ? { testNamePatterns: args.map((a) => new RegExp(a.slice(PATTERN.length))) } : {}) });
events.on('test:fail', (e) => { if (e.todo === undefined || e.todo === false) process.exitCode = 1; });
for await (const said of reporter(events)) process.stdout.write(said);
