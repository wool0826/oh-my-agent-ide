import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(process.cwd(), 'src', 'renderer');
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const sources = (sub: string) => fs.readdirSync(path.join(DIR, sub)).filter((f) => f.endsWith('.ts')).map((f) => path.join(sub, f));

test('renderer load: the entry stays an ES module, so the build keeps the modules in one scope (T-0587)', () => {
  // package.json says "type": "commonjs": with no export, esbuild reads app.ts as CommonJS and wraps every module of
  // the window in a lazy initialiser, which changes the order they run in.
  assert.match(read('app.ts'), /^export \{\};$/m);
});

test('renderer load: nothing but core reads the platform while the modules load (T-0587)', () => {
  // The modules import each other in cycles, so one can run before core.ts has set `isMac`: a top-level read of it
  // would then be undefined, and wrong on macOS only. Read it inside a function.
  const early: string[] = [];
  for (const f of [...sources('ui'), ...sources('actions')]) {
    if (path.basename(f) === 'core.ts') continue;
    read(f).split(/\r?\n/).forEach((line, i) => {
      if (/^(export )?(const|let|var) \w+(: [^=]+)? = (?!.*=>)(?!.*\bfunction\b).*\bisMac\b/.test(line)) early.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(early, []);
});
