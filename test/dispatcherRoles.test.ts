import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const AGENTS = path.join(process.cwd(), 'src', 'main', 'agents');
const read = (...p: string[]) => fs.readFileSync(path.join(AGENTS, ...p), 'utf8');
const ROLES = fs.readdirSync(path.join(AGENTS, 'dispatcher')).filter((f) => f.endsWith('.ts'));
const BOARD = fs.readdirSync(path.join(AGENTS, 'board')).filter((f) => f.endsWith('.ts'));

test('dispatcher roles: a role file or a board file takes dispatcher.ts for its type only', () => {
  assert.ok(ROLES.length >= 7 && BOARD.length >= 9, 'the files are read');
  for (const [dir, files] of [['dispatcher', ROLES], ['board', BOARD]] as const) {
    for (const f of files) {
      const lines = read(dir, f).split('\n').filter((l) => l.includes("from '../dispatcher'"));
      // A value from it would be an import cycle: dispatcher.ts imports the role files and, through them, the board.
      for (const l of lines) assert.ok(l.startsWith('import type '), `${dir}/${f}: ${l.trim()}`);
    }
  }
});

test('dispatcher roles: every function that takes the Dispatcher first has its method on the class', () => {
  const cls = read('dispatcher.ts');
  let n = 0;
  for (const f of ['cards.ts', 'news.ts', 'session.ts', 'turns.ts']) {
    for (const m of read('dispatcher', f).matchAll(/^export (?:async )?function (\w+)\(disp: Dispatcher/gm)) {
      n++;
      assert.ok(new RegExp(`^  ${m[1]}\\(.*\\b\\w+\\.${m[1]}\\(this[,)]`, 'm').test(cls), `${f}: ${m[1]}`);
    }
  }
  assert.equal(n, 27);
});
