import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { joinSections, MATCH_CHARS, matchHits, patternTimedOut, READ_LINE_CHARS, READ_MAX_ITEMS, READ_MAX_LINES, readAsks, readSection, searchLines, textOf, type ReadAsk } from '../src/shared/multiRead';
import { inside, readFilesIn } from '../src/main/agents/readFiles';
import { searchApart } from '../src/main/agents/patternSearch';
import { workerCodexTools } from '../src/main/agents/workerTools';

const text = Array.from({ length: 1000 }, (_, i) => `line ${i + 1}${i % 100 === 41 ? ' TODO fix' : ''}`).join('\n') + '\n';

test('multiRead: the input is checked, and a limit past the cap is held to it', () => {
  assert.match((readAsks({}) as { error: string }).error, /needs reads/);
  assert.match((readAsks({ reads: Array(READ_MAX_ITEMS + 1).fill({ path: 'a' }) }) as { error: string }).error, /at most 12/);
  assert.match((readAsks({ reads: [{ path: ' ' }] }) as { error: string }).error, /reads\[0\] needs a path/);
  assert.match((readAsks({ reads: [{ path: 'a', offset: 0 }] }) as { error: string }).error, /offset/);
  assert.match((readAsks({ reads: [{ path: 'a', pattern: '(' }] }) as { error: string }).error, /not a valid regular expression/);
  assert.deepEqual(readAsks({ reads: [{ path: ' a.ts ', limit: 5000 }, { path: 'b', pattern: 'x', context: 99, ignore_case: true }] }), {
    asks: [{ path: 'a.ts', limit: READ_MAX_LINES, limitCut: true },{ path: 'b', pattern: 'x', context: 10, ignoreCase: true }],
  });
});

test('multiRead: a range comes numbered, and a read with no limit stops at the cap and says where to go on', () => {
  assert.equal(readSection('a.ts', text, { path: 'a.ts', offset: 10, limit: 2 }), '==> a.ts (lines 10-11 of 1000)\n10\tline 10\n11\tline 11');
  const all = readSection('a.ts', text, { path: 'a.ts' }).split('\n');
  assert.equal(all[0], `==> a.ts (lines 1-${READ_MAX_LINES} of 1000)`);
  assert.equal(all.length, READ_MAX_LINES + 2);
  assert.equal(all.at(-1), `… ${1000 - READ_MAX_LINES} more lines; read on with offset ${READ_MAX_LINES + 1}`);
  // A limit cut to the cap says where to read on too; one within it does not.
  const capped = readSection('a.ts', text, { ...(readAsks({ reads: [{ path: 'a.ts', limit: 5000 }] }) as { asks: ReadAsk[] }).asks[0] }).split('\n');
  assert.equal(capped.at(-1), `… ${1000 - READ_MAX_LINES} more lines; read on with offset ${READ_MAX_LINES + 1}`);
  assert.equal(readSection('a.ts', text, { path: 'a.ts', limit: 3 }).split('\n').length, 4);
  assert.equal(readSection('a.ts', text, { path: 'a.ts', offset: 2000 }), '==> a.ts: has 1000 lines, none from 2000');
  assert.equal(readSection('e.ts', '', { path: 'e.ts' }), '==> e.ts: empty file');
  // CRLF files read the same; a very long line is cut.
  const long = readSection('m.js', `a\r\n${'x'.repeat(READ_LINE_CHARS + 50)}\r\n`, { path: 'm.js' });
  assert.equal(long, `==> m.js (lines 1-2 of 2)\n1\ta\n2\t${'x'.repeat(READ_LINE_CHARS)} … (${READ_LINE_CHARS + 50} chars)`);
});

test('multiRead: a pattern shows the matching lines with their context, joined where they meet', () => {
  assert.equal(readSection('a.ts', text, { path: 'a.ts', pattern: 'todo', ignoreCase: true, context: 1, offset: 1, limit: 250 }), [
    '==> a.ts: 3 matches for /todo/ in lines 1-250 (1000 lines)',
    '41\tline 41', '42\tline 42 TODO fix', '43\tline 43', '--', '141\tline 141', '142\tline 142 TODO fix', '143\tline 143', '--', '241\tline 241', '242\tline 242 TODO fix', '243\tline 243',
  ].join('\n'));
  assert.equal(readSection('a.ts', 'a\nb x\nc x\nd', { path: 'a.ts', pattern: 'x', context: 1 }), '==> a.ts: 2 matches for /x/ (4 lines)\n1\ta\n2\tb x\n3\tc x\n4\td');
  assert.equal(readSection('a.ts', text, { path: 'a.ts', pattern: 'nothing' }), '==> a.ts: no match for /nothing/ (1000 lines)');
  // Too many matches: the shown lines stay within the cap, and the rest is named.
  const many = readSection('a.ts', text, { path: 'a.ts', pattern: 'line', context: 0 }).split('\n');
  assert.equal(many.length, READ_MAX_LINES + 2);
  assert.equal(many.at(-1), `… ${1000 - READ_MAX_LINES} more matches after line ${READ_MAX_LINES}; read on with offset ${READ_MAX_LINES + 1}`);
});

test('multiRead: UTF-16 files read as text by their byte-order mark, a UTF-8 one loses its mark, zero bytes mean binary', () => {
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('한 a\r\nb\r\n', 'utf16le')]);
  assert.equal(textOf(le), '한 a\r\nb\r\n');
  assert.equal(textOf(Buffer.from([0xfe, 0xff, 0x00, 0x78])), 'x');
  assert.equal(textOf(Buffer.from([0xef, 0xbb, 0xbf, 0x61])), 'a');
  assert.equal(textOf(Buffer.from([1, 0, 2])), null);
  assert.equal(textOf(Buffer.from('plain')), 'plain');
});

test('multiRead: a pattern item searches the start of each line in its range, and takes hits found elsewhere', () => {
  const ask = { path: 'a.ts', pattern: 'x', offset: 2, limit: 2 };
  assert.deepEqual(searchLines('a\nbx\ncx\ndx\n', ask), ['bx', 'cx']);
  assert.equal(searchLines(`${'y'.repeat(MATCH_CHARS)}x\n`, { path: 'm.js', pattern: 'x' })![0].length, MATCH_CHARS);
  assert.equal(searchLines('a\n', { path: 'a.ts' }), null);
  assert.equal(searchLines('', { path: 'a.ts', pattern: 'x' }), null);
  assert.equal(searchLines('a\n', { path: 'a.ts', pattern: 'x', offset: 5 }), null);
  assert.deepEqual(matchHits(['a', 'bX', 'cx'], 'x', true), [1, 2]);
  // Hits count from the range's first line, as matchHits gives them for searchLines' lines.
  assert.equal(readSection('a.ts', 'a\nbx\ncx\ndx\n', ask, [1]), '==> a.ts: 1 match for /x/ in lines 2-3 (4 lines)\n2\tbx\n3\tcx');
  assert.equal(patternTimedOut('a.ts', { path: 'a.ts', pattern: '(x+x+)+y' }, 300), '==> a.ts: the search for /(x+x+)+y/ was stopped after 0.3 s; use a simpler pattern (nested repeats such as (a+)+ backtrack without end)');
});

test('multiRead: a runaway pattern is stopped off the main thread, which stays free meanwhile', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-read-'));
  fs.writeFileSync(path.join(root, 'x.txt'), `ok\n${'x'.repeat(40)}\n`);
  const read = readFilesIn([root], 300);
  let ticks = 0;
  const tick = setInterval(() => ticks++, 20);
  const started = Date.now();
  const answer = await read({ reads: [{ path: 'x.txt', pattern: '(x+x+)+y' }] });
  clearInterval(tick);
  assert.equal(answer, patternTimedOut('x.txt', { path: 'x.txt', pattern: '(x+x+)+y' }, 300));
  // About 300 ms: stopped at its limit, with the main thread's timers running all along.
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
  assert.ok(ticks >= 5, `${ticks} timer ticks while the search ran`);
  // Normal patterns answer as before; more searches than threads at once wait their turn.
  assert.equal(await readFilesIn([root])({ reads: [{ path: 'x.txt', pattern: '^o', context: 0 }] }), '==> x.txt: 1 match for /^o/ (2 lines)\n1\tok');
  const many = await Promise.all(Array.from({ length: 10 }, (_, i) => searchApart(['a', `b${i}`], `b${i}`, false)));
  assert.deepEqual(many, Array(10).fill([1]));
  fs.rmSync(root, { recursive: true, force: true });
});

test('multiRead: the answer stays within its budget; a cut item says where to read on, later ones are named', () => {
  const s = (name: string, n: number) => ({ name, text: [`==> ${name}`, ...Array.from({ length: n }, (_, i) => `${i + 1}\t${'y'.repeat(20)}`)].join('\n') });
  assert.equal(joinSections([s('a', 1), s('b', 1)], 1000), `==> a\n1\t${'y'.repeat(20)}\n\n==> b\n1\t${'y'.repeat(20)}`);
  const cut = joinSections([s('a', 2), s('b', 100), s('c', 1)], 200);
  const parts = cut.split('\n\n');
  assert.equal(parts.length, 3);
  assert.match(parts[1], /^==> b\n1\t/);
  assert.match(parts[1], /^==> b\n1\t\w+\n2\t\w+\n… cut at 200 characters; read on with offset 3$/);
  assert.equal(parts[2], '==> c: left out (the answer reached 200 characters); read it in another call');
  assert.ok(cut.length - parts[2].length <= 200);
  // Where not even the header fits, the item is named rather than cut into a piece of its name.
  assert.equal(joinSections([s('a', 1), s('bbbb', 5)], 60).split('\n\n')[1], '==> bbbb: left out (the answer reached 60 characters); read it in another call');
});

test('multiRead: read_files reads inside the Worker\'s folders only, each item answering for itself', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-read-'));
  const work = path.join(root, 'work');
  const out = path.join(root, 'out');
  fs.mkdirSync(path.join(work, 'src'), { recursive: true });
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(work, 'src', 'a.ts'), 'one\ntwo\nthree\n');
  fs.writeFileSync(path.join(out, 'r.md'), '# Report\n');
  fs.writeFileSync(path.join(root, 'secret.txt'), 'no');
  fs.writeFileSync(path.join(work, 'b.bin'), Buffer.from([1, 0, 2]));
  const read = readFilesIn([work, out]);
  const answer = await read({ reads: [
    { path: 'src/a.ts', offset: 2, limit: 1 },
    { path: path.join(out, 'r.md') },
    { path: '../secret.txt' },
    { path: 'missing.ts' },
    { path: 'src' },
    { path: 'b.bin' },
  ] });
  assert.equal(answer, [
    '==> src/a.ts (lines 2-2 of 3)\n2\ttwo',
    `==> ${path.join(out, 'r.md')} (lines 1-1 of 1)\n1\t# Report`,
    '==> ../secret.txt: outside your working folder and output folder; use Read for it',
    '==> missing.ts: no such file',
    '==> src: a folder, not a file',
    '==> b.bin: a binary file',
  ].join('\n\n'));
  assert.match(await read({ reads: [] }), /needs reads/);
  // A sibling folder that starts the same, and a junction inside the worktree that points out of it, are outside.
  fs.mkdirSync(path.join(root, 'work-x'));
  fs.writeFileSync(path.join(root, 'work-x', 'n.txt'), 'no');
  fs.symlinkSync(root, path.join(work, 'up'), 'junction');
  assert.equal(await read({ reads: [{ path: path.join(root, 'work-x', 'n.txt') }, { path: 'up/secret.txt' }] }), [
    `==> ${path.join(root, 'work-x', 'n.txt')}: outside your working folder and output folder; use Read for it`,
    '==> up/secret.txt: outside your working folder and output folder; use Read for it',
  ].join('\n\n'));
  assert.ok(inside(path.join(work, 'src', 'a.ts'), work) && inside(work, work));
  assert.ok(!inside(`${work}-x`, work) && !inside(path.join(work, '..', 'secret.txt'), work));
  // A Codex Worker has the same tool.
  const tools = workerCodexTools(null, () => '', () => 'ok', () => null, undefined, null, undefined, read);
  assert.equal(await tools.find((t) => t.name === 'read_files')!.run({ reads: [{ path: 'src/a.ts', pattern: 'thr', context: 1 }] } as never), '==> src/a.ts: 1 match for /thr/ (3 lines)\n2\ttwo\n3\tthree');
  fs.unlinkSync(path.join(work, 'up'));
  fs.rmSync(root, { recursive: true, force: true });
});
