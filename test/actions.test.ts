import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handOver, type Handler } from '../src/shared/actions';

type H = Handler<string, string>;
const DIR = path.join(process.cwd(), 'src', 'renderer', 'actions');
const MODULES = fs.readdirSync(DIR).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -'.ts'.length)).sort();
const source = (name: string) => fs.readFileSync(path.join(DIR, `${name}.ts`), 'utf8');

test('actions: the first handler that does not pass an action on takes it', async () => {
  const seen: string[] = [];
  const passes: H = async (a, _el, _e, pass) => { seen.push(`passes:${a}`); pass(); };
  const takes: H = async (a, el, e) => { seen.push(`takes:${a}:${el}:${e}`); };
  const never: H = async () => { seen.push('never'); };
  const work = handOver([passes, takes, never], 'open', 'el', 'ev');
  // Asked in the call itself, not a step later: the event is still being handled.
  assert.deepEqual(seen, ['passes:open', 'takes:open:el:ev']);
  assert.ok(work instanceof Promise);
  await work;
  assert.deepEqual(seen, ['passes:open', 'takes:open:el:ev']);
});

test('actions: the work given back is the handler\'s own, with what it awaits', async () => {
  let done = false;
  const slow: H = async () => { await Promise.resolve(); done = true; };
  const work = handOver([slow], 'x', '', '');
  assert.equal(done, false);
  await work;
  assert.equal(done, true);
});

test('actions: an action no handler knows gives null', () => {
  const passes: H = async (_a, _el, _e, pass) => pass();
  assert.equal(handOver([passes, passes], 'x', '', ''), null);
  assert.equal(handOver([], 'x', '', ''), null);
});

test('actions: a handler that passes after its first await has taken the action', async () => {
  const seen: string[] = [];
  const late: H = async (_a, _el, _e, pass) => { await Promise.resolve(); pass(); };
  const next: H = async () => { seen.push('next'); };
  await handOver([late, next], 'x', '', '');
  assert.deepEqual(seen, []);
});

test('actions: every view module passes on what it does not know, before any await', () => {
  assert.ok(MODULES.length >= 13, 'the view modules are read');
  for (const name of MODULES) {
    const src = source(name);
    assert.match(src, new RegExp(`export async function ${name}Act\\(a: string, el: HTMLElement, e: Event, pass: \\(\\) => void\\)`), name);
    assert.equal(src.split('default: pass();').length - 1, 1, `${name}: one default that passes`);
    // Nothing is awaited before the switch: a handler that awaits first has taken the action (handOver).
    const head = src.split(`export async function ${name}Act(`)[1].split('switch (a) {')[0];
    assert.ok(!head.includes('await'), `${name}: no await before the switch`);
  }
});

test('actions: an action has one owner among the view modules', () => {
  const owner = new Map<string, string>();
  for (const name of MODULES) {
    // The handler's own cases: at the switch's indent (a switch inside a case is deeper).
    const body = source(name).split(`export async function ${name}Act(`)[1] ?? '';
    for (const line of body.matchAll(/^ {4}((?:case '[^']+':\s*)+)/gm)) {
      // Every label of the line: `case 'a': case 'b': …` shares one body.
      for (const m of line[1].matchAll(/case '([^']+)':/g)) {
        assert.equal(owner.get(m[1]), undefined, `${m[1]}: in ${owner.get(m[1])} and ${name}`);
        owner.set(m[1], name);
      }
    }
  }
  assert.ok(owner.size > 300, `the cases are read (${owner.size})`);
});

test('actions: the window asks every view module', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'src', 'renderer', 'app.ts'), 'utf8');
  const list = /setHandlers\(\[([^\]]+)\]\)/.exec(app)?.[1].split(',').map((s) => s.trim()).sort();
  assert.deepEqual(list, MODULES.map((n) => `${n}Act`).sort());
});
