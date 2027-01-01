import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProcTree, parsePsProcs, parseWinProcs, psTimeMs, type ProcRow, type ProcUse } from '../src/shared/procTree';

const read = (t: ProcTree, rows: ProcRow[], at: number) => { t.read(rows, at); return t.take(); };

const row = (pid: number, ppid: number, start: number, more: Partial<ProcRow> = {}): ProcRow => ({ pid, ppid, start, cpuMs: 0, mem: 0, name: 'p', ...more });
const pids = (by: Map<string, ProcUse[]>, id: string) => (by.get(id) ?? []).map((u) => u.row.pid).sort((a, b) => a - b);
/** The app (pid 10) started at 1000, with a Worker's session (pid 20) at 2000. */
const APP = row(10, 4, 1000);
const SESSION = row(20, 10, 2000);
function tree() {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005);
  t.track(20, 'W-01', 2010);
  return t;
}

test('procTree: the Windows table reads pid, parent, start, CPU time in ms, memory and a name without .exe', () => {
  const rows = parseWinProcs('0,0,,,21518571875000,8192,,System Idle Process\r\n4120,800,134111376010000000,,15000000,104857600,,claude.exe\r\nnoise\r\n');
  assert.deepEqual(rows[1], { pid: 4120, ppid: 800, start: Date.UTC(2025, 11, 25, 12, 0, 1), cpuMs: 1500, mem: 104857600, name: 'claude' });
  assert.deepEqual([rows.length, rows[0].start], [2, 0]);
  const [bash, chrome] = parseWinProcs('10,8,134111376010000000,,0,0,12,bash.exe\n11,8,134111376010000000,134111376020000000,0,0,0,chrome.exe');
  assert.deepEqual([bash.group, bash.gui, chrome.group, chrome.gui, chrome.end! - chrome.start], [12, undefined, undefined, true, 1000]);
});

test('procTree: ps CPU times read in every form ps writes', () => {
  assert.equal(psTimeMs('0:01.50'), 1500);
  assert.equal(psTimeMs('01:02:03'), 3723_000);
  assert.equal(psTimeMs('2-00:00:01'), 172_801_000);
  assert.ok(Number.isNaN(psTimeMs('x')));
});

test('procTree: ps lines give the group and the start, keep the command file name and count memory in bytes', () => {
  const [r] = parsePsProcs('  512     1   498 Thu Dec 25 12:00:01 2025   0:02.00  2048 /Applications/Oh My Agent IDE.app/Contents/MacOS/Oh My Agent IDE\n');
  assert.deepEqual(r, { pid: 512, ppid: 1, group: 498, start: Date.UTC(2025, 11, 25, 12, 0, 1), cpuMs: 2000, mem: 2048 * 1024, name: 'Oh My Agent IDE' });
});

test('procTree: what the app starts goes to the nearest process started for someone, the rest to the app', () => {
  const t = tree();
  t.track(30, 'Dispatcher', 2020);
  const by = read(t, [row(1, 0, 0), APP, SESSION, row(21, 20, 3000), row(30, 10, 2015), row(31, 30, 3000), row(40, 10, 3000), row(99, 1, 3000)], 5000);
  assert.deepEqual([pids(by, 'IDE'), pids(by, 'W-01'), pids(by, 'Dispatcher')], [[10, 40], [20, 21], [30, 31]]);
  assert.equal([...by.values()].flat().length, 6);
});

test('procTree: what a Worker started stays its own after the parent and the session ended', () => {
  const t = tree();
  read(t, [APP, SESSION, row(21, 20, 3000), row(22, 21, 3100)], 5000);
  assert.deepEqual(pids(read(t, [APP, SESSION, row(22, 21, 3100)], 10_000), 'W-01'), [20, 22]);
  t.ended(20, 12_000);
  for (const at of [15_000, 20_000, 25_000]) assert.deepEqual(pids(read(t, [APP, row(22, 21, 3100)], at), 'W-01'), [22]);
  assert.deepEqual(pids(read(t, [APP, row(22, 21, 3100), row(23, 22, 26_000)], 30_000), 'W-01'), [22, 23], 'and what it starts later');
});

test('procTree: a parent that ended between two tables still gives its child', () => {
  const t = tree();
  read(t, [APP, SESSION, row(21, 20, 3000)], 5000);
  assert.deepEqual(pids(read(t, [APP, SESSION, row(24, 21, 6000)], 10_000), 'W-01'), [20, 24]);
});

test('procTree: a session that came and went between two tables gives what it left', () => {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005);
  read(t, [APP], 1500);
  t.track(20, 'W-01', 2010);
  t.ended(20, 4000);
  assert.deepEqual(pids(read(t, [APP, row(21, 20, 3000)], 5000), 'W-01'), [21]);
});

test('procTree: a program that got a reused pid is not counted, nor what it starts', () => {
  const t = tree();
  read(t, [APP, SESSION, row(21, 20, 3000)], 5000);
  const by = read(t, [APP, SESSION, row(21, 99, 8000), row(50, 21, 9000)], 10_000);
  assert.deepEqual(pids(by, 'W-01'), [20]);
  assert.deepEqual(pids(by, 'IDE'), [10]);
});

test('procTree: a child older than the program that now has its parent pid is not that one\'s', () => {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005);
  t.track(20, 'W-01', 2010);
  assert.deepEqual(pids(read(t, [APP, SESSION, row(60, 20, 500)], 5000), 'W-01'), [20]);
});

test('procTree: a session started with a pid that was another program\'s before counts, the old one does not', () => {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005);
  read(t, [APP, row(20, 99, 1200)], 5000);
  t.track(20, 'W-01', 7000);
  assert.deepEqual(pids(read(t, [APP, row(20, 10, 6990)], 10_000), 'W-01'), [20]);
});

test('procTree: a pid that another program had just before goes to the session from its start', () => {
  const t = tree();
  read(t, [APP, SESSION], 5000);
  t.track(40, 'W-02', 7000);
  const by = read(t, [row(40, 99, 6100, { cpuMs: 500, end: 6500 }), APP, SESSION, row(40, 10, 6995), row(41, 40, 8000)], 10_000);
  assert.deepEqual(by.get('W-02')!.map((u) => [u.row.pid, u.usedMs]).sort(), [[40, 0], [41, 0]]);
});

test('procTree: a session told of as ended that still runs keeps its children, and its time counts once', () => {
  const t = tree();
  read(t, [APP, { ...SESSION, cpuMs: 900 }], 5000);
  t.ended(20, 6000);
  for (const at of [10_000, 15_000]) {
    const by = read(t, [APP, { ...SESSION, cpuMs: 900 }, row(21, 20, 7000)], at);
    assert.deepEqual([pids(by, 'IDE'), by.get('W-01')!.map((u) => u.usedMs)], [[10], [0, 0]]);
  }
});

test('procTree: a program the user opened from the app is not counted, nor what it starts', () => {
  const t = tree();
  t.track(70, null, 3000);
  const by = read(t, [APP, SESSION, row(70, 10, 2990), row(71, 70, 3500)], 5000);
  assert.deepEqual([pids(by, 'IDE'), pids(by, 'W-01')], [[10], [20]]);
});

test('procTree: a browser the app opened for a link is not counted, a tool without a console yet is', () => {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005, true);
  const app = { ...APP, name: 'Oh My Agent IDE', gui: true };
  const rows = [app, row(11, 10, 1100, { name: 'Oh My Agent IDE', gui: true }), row(70, 10, 3000, { name: 'chrome', gui: true }), row(71, 70, 3100, { name: 'chrome', gui: true }), row(72, 10, 4900, { name: 'git', gui: true })];
  assert.deepEqual(pids(read(t, rows, 4950), 'IDE'), [10, 11, 70, 71, 72], 'not known yet');
  rows[4] = row(72, 10, 4900, { name: 'git', group: 73 });
  assert.deepEqual(pids(read(t, [...rows, row(74, 71, 6000, { name: 'chrome', gui: true })], 10_000), 'IDE'), [10, 11, 72]);
});

test('procTree: CPU time counts from the last table, all of it for a process that started since', () => {
  const t = tree();
  const used = (by: Map<string, ProcUse[]>) => by.get('W-01')!.map((u) => u.usedMs);
  assert.deepEqual(used(read(t, [APP, { ...SESSION, cpuMs: 900 }], 5000)), [0], 'nothing to compare yet');
  assert.deepEqual(used(read(t, [APP, { ...SESSION, cpuMs: 1000 }, row(21, 20, 6000, { cpuMs: 300 })], 10_000)), [100, 300]);
  // The pid used again by a child of the same session: the old one's time is not taken off.
  assert.deepEqual(used(read(t, [APP, { ...SESSION, cpuMs: 1000 }, row(21, 20, 11_000, { cpuMs: 200 })], 15_000)), [0, 200]);
});

test('procTree: a process told of once as ended counts its time, and its children are still found', () => {
  const t = tree();
  read(t, [APP, SESSION], 5000);
  const by = read(t, [APP, SESSION, row(21, 20, 6000, { cpuMs: 80, end: 6200 }), row(22, 21, 6100, { cpuMs: 40, end: 6300 }), row(23, 22, 6250)], 10_000);
  assert.deepEqual(by.get('W-01')!.map((u) => [u.row.pid, u.usedMs]).sort(), [[20, 0], [21, 80], [22, 40], [23, 0]]);
  assert.deepEqual(pids(read(t, [APP, SESSION, row(23, 22, 6250)], 15_000), 'W-01'), [20, 23]);
});

test('procTree: on macOS an orphan handed to process 1 is found by its process group', () => {
  const t = tree();
  const g = (group: number) => ({ group });
  const by = read(t, [row(1, 0, 0, g(1)), { ...APP, group: 10 }, { ...SESSION, group: 10 }, row(21, 20, 3000, g(21)), row(25, 1, 3000, g(21)), row(80, 1, 3000, g(80))], 5000);
  assert.deepEqual(pids(by, 'W-01'), [20, 21, 25]);
  assert.deepEqual(pids(by, 'IDE'), [10]);
});

test('procTree: on Windows an orphan whose parent was never seen is found by its console host', () => {
  const t = tree();
  const conhost = row(26, 21, 3010, { gui: true });
  const by = read(t, [APP, SESSION, row(21, 20, 3000, { group: 26 }), conhost, row(28, 27, 3500, { group: 26 }), row(81, 82, 3500, { group: 83 })], 5000);
  assert.deepEqual(pids(by, 'W-01'), [20, 21, 26, 28]);
  assert.deepEqual(pids(read(t, [APP, SESSION, conhost, row(31, 30, 6000, { group: 26 })], 10_000), 'W-01'), [20, 26, 31]);
});

test('procTree: a console or group shared with the app itself says nothing about an orphan', () => {
  const by = read(tree(), [{ ...APP, group: 9 }, { ...SESSION, group: 9 }, row(85, 86, 3000, { group: 9 })], 5000);
  assert.deepEqual([pids(by, 'IDE'), pids(by, 'W-01')], [[10], [20]]);
});

test('procTree: rows that name each other as parent do not hang the walk', () => {
  const by = read(tree(), [APP, row(90, 91, 3000), row(91, 90, 3000)], 5000);
  assert.deepEqual([...by.keys()], ['IDE']);
});

test('procTree: what a limited process starts is limited too, also after the one in between ended', () => {
  const t = new ProcTree();
  t.track(10, 'IDE', 1005, true);
  t.track(20, 'W-01', 2010, false, true);
  t.track(30, 'IDE', 2020, false, true);
  t.read([APP, SESSION, row(30, 10, 2015), row(21, 20, 3000), row(22, 21, 3100), row(31, 30, 3000), row(40, 10, 3000)], 5000);
  assert.deepEqual(t.limited().map((r) => r.pid).sort(), [20, 21, 22, 30, 31]);
  t.read([APP, SESSION, row(22, 21, 3100), row(23, 22, 6000), row(40, 10, 3000)], 10_000);
  assert.deepEqual(t.limited().map((r) => r.pid).sort(), [20, 22, 23]);
});
