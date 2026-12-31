import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error -- a plain script of the e2e runner, no types
import { AGAIN, againLines, hangReport, hungAtStart, startTwice } from './e2e/hungStart.mjs';
// @ts-expect-error -- a plain script of the e2e runner, no types
import compact from './reporter.mjs';

const page = { ready: 'loading', visible: 'hidden', age: 21_400, loaded: 0, named: 4, waits: ['file:///C:/x/dist/renderer/app.js'], ide: 'object', text: 'Status\n' };
const load = { cpu: 97, freeGb: 3.25, totalGb: 32 };
const hung = () => Object.assign(new Error('no window'), { hung: 'Page: loading\nPC: busy' });

test('e2e start: a page that is loading, loaded late or does not answer hung; a loaded page or an ended app did not', () => {
  assert.equal(hungAtStart({ ended: false, page }), true);
  assert.equal(hungAtStart({ ended: false, page: null }), true);
  assert.equal(hungAtStart({ ended: false, page: { ...page, ready: 'complete', loaded: 19_000 } }), true);
  assert.equal(hungAtStart({ ended: false, page: { ...page, ready: 'complete', loaded: 700 } }), false);
  assert.equal(hungAtStart({ ended: true, page: null }), false);
});

test('e2e start: the report says how far the page was, what it waited for and how busy the PC was', () => {
  const read = () => 'read here in 2 ms';
  assert.equal(hangReport({ page, slowest: 41, load, read }), [
    'Page: loading, hidden, 21.4 s old, ide=object',
    'Not loaded: app.js (read here in 2 ms)',
    'Slowest answer of the page: 41 ms',
    'PC: processors 97% busy, 3.3 of 32.0 GB memory free',
    'On the page: Status',
  ].join('\n'));
  assert.equal(hangReport({ page: null, slowest: null, load, read }), 'Page: no answer\nSlowest answer of the page: none came\nPC: processors 97% busy, 3.3 of 32.0 GB memory free');
  assert.match(hangReport({ page: { ...page, ready: 'complete', loaded: 19_000, waits: [] }, slowest: 1, load, read }), /^Page: complete after 19\.0 s, .*\nNot loaded: none of its 4 files/);
});

test('e2e start: a hung start is told and tried once more', async () => {
  const said: string[] = [];
  let n = 0;
  assert.equal(await startTwice(async () => { if (!n++) throw hung(); return 'app'; }, (l: string) => said.push(l)), 'app');
  assert.equal(n, 2);
  assert.ok(said.every((l) => l.startsWith(AGAIN)), said.join('\n'));
  assert.match(said.join('\n'), /hung at start[^]*Page: loading[^]*PC: busy[^]*second start worked/);
});

test('e2e start: a second hang fails, and any other error fails at once', async () => {
  let n = 0;
  await assert.rejects(startTwice(async () => { n++; throw Object.assign(hung(), { dir: 'd', home: 'h' }); }, () => {}),
    (e: Error & { dir?: string; home?: string }) => /second start; the first one hung\.\nno window/.test(e.stack ?? '') && e.dir === 'd' && e.home === 'h');
  assert.equal(n, 2);
  n = 0;
  await assert.rejects(startTwice(async () => { n++; throw new Error('boom'); }, () => {}), /^Error: boom$/);
  assert.equal(n, 1);
});

test('e2e start: the reporter shows a second start of a file that passed, and nothing else it printed', async () => {
  const out: string[] = [];
  const events = [{ type: 'test:stdout', data: { file: 'a.mjs', message: `noise\n${AGAIN} the app hung\n` } }, { type: 'test:pass', data: {} }];
  for await (const l of compact((async function* () { yield* events; })())) out.push(l);
  assert.equal(out[0], `${AGAIN} the app hung\n`);
  assert.ok(!out.join('').includes('noise'));
  assert.deepEqual(againLines(out.join('')), [`${AGAIN} the app hung`]);
});

test('e2e start: a second start of a file that failed is shown once, also when it is not in its last lines', async () => {
  for (const noise of [1, 100]) {
    const events = [{ type: 'test:stdout', data: { file: 'a.mjs', message: `${AGAIN} the app hung\n${'noise\n'.repeat(noise)}` } }, { type: 'test:fail', data: { file: 'a.mjs', name: 'x', details: {} } }];
    const out: string[] = [];
    for await (const l of compact((async function* () { yield* events; })())) out.push(l);
    assert.deepEqual(againLines(out.join('')), [`${AGAIN} the app hung`], `${noise} lines after it`);
  }
});
