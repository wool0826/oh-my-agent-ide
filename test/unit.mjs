// The second half of `npm test`, after its files are built into dist/test: runs them with Node's own runner, the ones that
// took longest on this PC first (T-0896), so none of them is left alone at the end. Options go on to the runner
// (`npm test -- --test-name-pattern=…`). What each file took is written down by test/unitReporter.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goesFirst } from './e2e/goesFirst.mjs';
import { longestFirst } from './order.mjs';

// The e2e runs on this PC start nothing new until this is over: both at once pushed files here over their time limit.
goesFirst();

const TIMES = path.join(os.tmpdir(), 'oma-unit-times.json');
let text = '';
try { text = fs.readFileSync(TIMES, 'utf8'); } catch { /* the first run on this PC */ }
const files = fs.readdirSync('dist/test').filter((f) => f.endsWith('.test.mjs'));
const c = spawn(process.execPath, ['--test', '--test-reporter=./test/unitReporter.mjs', '--import', './test/setup.mjs', ...process.argv.slice(2), ...longestFirst(files, text).map((f) => `dist/test/${f}`)], { stdio: 'inherit', env: { ...process.env, OMA_UNIT_TIMES: TIMES } });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => c.kill());
c.on('close', (code) => process.exit(code ?? 1));
