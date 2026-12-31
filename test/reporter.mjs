// node --test reporter for `npm test` and `npm run e2e` (T-0531): failures in full and one summary line, nothing for
// a test that passed. The spec reporter printed a line per test (about 330K characters for the unit tests), which an
// agent reads again on every later step. What a failing file printed is kept, its last lines, to debug it with; of any
// file, that an app hung at start and was started again (T-0857).
// `--test-reporter=spec` still gives the full listing.
import path from 'node:path';
import { againLines } from './e2e/hungStart.mjs';
import { clearOldTemp, ownTemp } from './ownTemp.mjs';

// Here because every run has this reporter, and it is loaded before the first test file starts: the files' temp folder
// goes when this process ends, also when one of them was killed (T-0788).
clearOldTemp();
ownTemp();

const OUTPUT_LINES = 40;
const MESSAGE_LINES = 80;
const STACK_LINES = 6;

const rel = (f) => (f ? path.relative(process.cwd(), f).replace(/\\/g, '/') : '');

function errorText(err) {
  // The runner wraps a test's error in a "test failed" error; the cause is the test's own.
  const e = err?.code === 'ERR_TEST_FAILURE' && err.cause ? err.cause : err;
  if (!e) return '';
  if (typeof e !== 'object') return String(e);
  // The whole message (an assertion's diff), then the test's own frames: Node's internals tell nothing.
  const all = `${e.name ?? 'Error'}${e.code ? ` [${e.code}]` : ''}: ${String(e.message ?? '')}`.split('\n');
  const message = all.length > MESSAGE_LINES ? [...all.slice(0, MESSAGE_LINES), `… ${all.length - MESSAGE_LINES} more lines`] : all;
  const frames = (typeof e.stack === 'string' ? e.stack.split('\n') : [])
    .filter((l) => /^\s+at /.test(l) && !/\(node:|at node:|<anonymous>\)$|node_modules/.test(l)).slice(0, STACK_LINES);
  const head = [...message, ...frames].join('\n');
  // An assertion's stack starts with its message, diff included; add expected and actual when the message has neither.
  const more = 'expected' in e && 'actual' in e && !/[Ee]xpected/.test(String(e.message))
    ? `\n  expected: ${JSON.stringify(e.expected)}\n  actual:   ${JSON.stringify(e.actual)}` : '';
  return head + more;
}

const indent = (s) => s.split('\n').map((l) => `    ${l}`).join('\n');

export default async function* compact(source) {
  const output = new Map(); // file → its printed lines, the last OUTPUT_LINES of them
  const failed = new Set(); // files with a failure
  const again = new Map(); // file → its lines about an app started again
  const summary = {};
  let fails = 0;
  for await (const ev of source) {
    const d = ev.data ?? {};
    // Output events name the file as given on the command line, failures by its absolute path.
    const file = d.file ? path.resolve(d.file) : '';
    if (ev.type === 'test:stdout' || ev.type === 'test:stderr') {
      const lines = output.get(file) ?? [];
      lines.push(...String(d.message).replace(/\n$/, '').split('\n'));
      output.set(file, lines.slice(-OUTPUT_LINES));
      const said = againLines(String(d.message));
      if (said.length) again.set(file, [...(again.get(file) ?? []), ...said]);
    } else if (ev.type === 'test:fail') {
      // A suite or file that failed only because its tests did is not told again; a hook or body that threw is.
      const err = d.details?.error;
      if (err?.failureType === 'subtestsFailed') continue;
      fails += 1;
      failed.add(file);
      const where = d.file ? ` (${rel(d.file)}${d.line ? `:${d.line}` : ''})` : '';
      yield `✖ ${d.name}${where}\n${indent(errorText(err))}\n`;
    } else if (ev.type === 'test:diagnostic' && d.nesting === 0) {
      const m = /^(tests|pass|fail|cancelled|skipped|todo|duration_ms) (\S+)$/.exec(d.message);
      if (m) summary[m[1]] = m[2];
      else if (!/^suites /.test(d.message)) yield `ℹ ${d.message}\n`;
    }
  }
  for (const f of failed) {
    const lines = output.get(f);
    if (lines?.length) yield `--- last output of ${rel(f)} ---\n${lines.join('\n')}\n`;
  }
  for (const [f, lines] of again) {
    // Not again what the last output of a failed file showed just now.
    const more = failed.has(f) ? lines.filter((l) => !output.get(f).includes(l)) : lines;
    if (more.length) yield `${more.join('\n')}\n`;
  }
  const n = (k) => summary[k] ?? '0';
  const extra = ['cancelled', 'skipped', 'todo'].filter((k) => n(k) !== '0').map((k) => `${n(k)} ${k}`);
  const secs = summary.duration_ms ? ` in ${(Number(summary.duration_ms) / 1000).toFixed(1)}s` : '';
  yield `${fails || n('fail') !== '0' || n('cancelled') !== '0' ? '✖' : '✔'} ${n('pass')}/${n('tests')} passed, ${Math.max(fails, Number(n('fail')))} failed${extra.length ? `, ${extra.join(', ')}` : ''}${secs}\n`;
}
