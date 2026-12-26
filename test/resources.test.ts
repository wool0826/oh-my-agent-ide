import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODEX, DISPATCHER, IDE, appTotal, cpuAxisMax, areaPath, bytesShort, bytesText, chipCut, chipFontKey, cpuTimes, diskRoot, diskUsedPct, fakeSample, groupOrder,
  chartSlots, groupsOf, inRange, linePath, machineCpu, memAxisMax, pctText, pushRing,
  resHigh, spark, stackPaths, type ResSample,
} from '../src/shared/resources';
import type { ProcUse } from '../src/shared/procTree';

const use = (usedMs: number, mem = 0, name = 'p', end?: number): ProcUse => ({ row: { pid: 1, ppid: 0, start: 0, cpuMs: usedMs, mem, name, end }, usedMs });
const sample = (at: number, cpu: number, groups: ResSample['groups'] = []): ResSample => ({ at, cpu, mem: 0, memTotal: 100, groups });

test('resources: groups come IDE, Dispatcher, Codex, then Workers by number', () => {
  assert.deepEqual(['W-10', CODEX, 'W-2', IDE, DISPATCHER].sort(groupOrder), [IDE, DISPATCHER, CODEX, 'W-2', 'W-10']);
});

test('resources: CPU % is the CPU time used over the time passed on every core', () => {
  // 4 cores, 1 s: 4000 ms of CPU is 100%.
  const { groups, procs } = groupsOf(new Map([['W-01', [use(1000, 100, 'claude'), use(0, 50, 'node'), use(500, 50, 'node')]]]), 1000, 4);
  assert.deepEqual(groups, [{ id: 'W-01', kind: 'worker', cpu: 37.5, mem: 200, n: 3 }]);
  assert.deepEqual(procs['W-01'].map((p) => [p.name, p.n, p.cpu]), [['claude', 1, 25], ['node', 2, 12.5]]);
});

test('resources: a process that ended since the last reading adds its CPU, not its memory or a process', () => {
  const { groups, procs } = groupsOf(new Map([['W-01', [use(400, 100, 'node'), use(400, 100, 'git', 5)]]]), 1000, 4);
  assert.deepEqual(groups, [{ id: 'W-01', kind: 'worker', cpu: 20, mem: 100, n: 1 }]);
  assert.deepEqual(procs['W-01'].map((p) => [p.name, p.n, p.cpu, p.mem]), [['node', 1, 10, 100], ['git', 0, 10, 0]]);
});

test('resources: the first reading has no CPU % yet', () => {
  assert.equal(groupsOf(new Map([[IDE, [use(9000)]]]), 0, 8).groups[0].cpu, 0);
});

test('resources: the computer CPU % is the busy share of the cores time between readings', () => {
  const t = (user: number, idle: number) => ({ times: { user, nice: 0, sys: 0, irq: 0, idle } });
  const a = cpuTimes([t(100, 900), t(100, 900)]);
  const b = cpuTimes([t(150, 950), t(200, 1000)]);
  assert.equal(machineCpu(null, b), 0);
  assert.equal(machineCpu(a, b), 50);
});

test('resources: the ring keeps an hour and drops what is older', () => {
  const ring: ResSample[] = [];
  for (const at of [0, 30 * 60_000, 61 * 60_000, 62 * 60_000]) pushRing(ring, sample(at, 1));
  assert.deepEqual(ring.map((s) => s.at), [30 * 60_000, 61 * 60_000, 62 * 60_000]);
});

test('resources: a range keeps the readings in it and the one just before it', () => {
  const ring = [0, 60, 120, 240, 360].map((s) => sample(s * 1000, 1));
  assert.deepEqual(inRange(ring, '5m').map((s) => s.at / 1000), [0, 60, 120, 240, 360]);
  assert.deepEqual(inRange([...ring, sample(600_000, 1)], '5m').map((s) => s.at / 1000), [240, 360, 600]);
});

test('resources: a line ends at the right edge with the last reading, and its area closes at the bottom', () => {
  const line = linePath([{ at: 0, v: 0 }, { at: 150_000, v: 50 }, { at: 300_000, v: 100 }], 300_000, 100, 100, 22);
  assert.equal(line, 'M0 21L50 11L100 1');
  assert.equal(areaPath(line, 100, 22), 'M0 21L50 11L100 1L100 22L0 22Z');
  assert.equal(linePath([], 1, 1, 1, 1), '');
});

test('resources: one reading draws a short flat line at the right edge', () => {
  assert.equal(spark([sample(5, 50)], '5m', 'cpu', 100, 100, 22).line, 'M99 11L100 11');
});

test('resources: stacked bands sit on each other, a missing group counting 0', () => {
  const g = (id: string, cpu: number) => ({ id, kind: 'worker' as const, cpu, mem: 0, n: 1 });
  const ring = [sample(0, 0, [g('a', 10), g('b', 20)]), sample(300_000, 0, [g('a', 30)])];
  const [a, b] = stackPaths(ring, '5m', 'cpu', [['a'], ['b']], 100, 100, 102);
  assert.equal(a, 'M0 91L100 71L100 101L0 101Z');
  assert.equal(b, 'M0 71L100 71L100 71L0 91Z');
  // Several groups in one band are added up.
  assert.deepEqual(stackPaths(ring, '5m', 'cpu', [['a', 'b']], 100, 100, 102), ['M0 71L100 71L100 101L0 101Z']);
});

test('resources: values read as people expect', () => {
  assert.equal(pctText(0), '0%');
  assert.equal(pctText(0.4), '<1%');
  assert.equal(pctText(12.6), '13%');
  assert.equal(bytesText(612 * 1024 ** 2), '612 MB');
  assert.equal(bytesText(2.15 * 1024 ** 3), '2.1 GB');
  assert.equal(bytesText(182 * 1024 ** 3), '182 GB');
  assert.deepEqual([612 * 1024 ** 2, 999.6 * 1024 ** 2, 3.44 * 1024 ** 3, 9.96 * 1024 ** 3, 128 * 1024 ** 3].map(bytesShort), ['612M', '1.0G', '3.4G', '10.0G', '128G']);
  assert.deepEqual([20.4 * 1024 ** 3, 99.94 * 1024 ** 3, 99.96 * 1024 ** 3].map(bytesShort), ['20.4G', '99.9G', '100G']);
  assert.deepEqual([999 * 1024 ** 3, 1536 * 1024 ** 3].map(bytesShort), ['999G', '1.5T']);
  assert.equal(diskRoot('C:\\Users\\me\\oh-my-agent-ide'), 'C:');
  assert.equal(diskRoot('/Users/me'), '/');
  assert.equal(diskUsedPct({ root: 'C:', free: 25, total: 100 }), 75);
});

test('resources: the chip warns at 90% CPU or memory', () => {
  assert.equal(resHigh({ at: 0, cpu: 89, mem: 89, memTotal: 100, groups: [] }), false);
  assert.equal(resHigh({ at: 0, cpu: 90, mem: 0, memTotal: 100, groups: [] }), true);
  assert.equal(resHigh({ at: 0, cpu: 0, mem: 90, memTotal: 100, groups: [] }), true);
});

test('resources: on macOS the chip warns on memory pressure, not on the share in use', () => {
  assert.equal(resHigh({ at: 0, cpu: 0, mem: 95, memTotal: 100, memPressure: 'ok', groups: [] }), false);
  assert.equal(resHigh({ at: 0, cpu: 0, mem: 50, memTotal: 100, memPressure: 'warn', groups: [] }), true);
  assert.equal(resHigh({ at: 0, cpu: 0, mem: 50, memTotal: 100, memPressure: 'critical', groups: [] }), true);
});

test('resources: the chip shows only whole, with half a pixel of rounding let through', () => {
  assert.equal(chipCut(140, 133), false);
  assert.equal(chipCut(133, 133.4), false);
  assert.equal(chipCut(132, 133), true);
  // Shrunk to nothing on a short strip, or not laid out yet.
  assert.equal(chipCut(0, 133), true);
});

test('resources: the chip is measured again when its font family, size, weight or the screen scale changes', () => {
  const at = (fontSize: string, fontFamily = '-apple-system', fontWeight = '600', scale = 2) => chipFontKey({ fontFamily, fontSize, fontWeight }, scale);
  assert.equal(at('12px'), at('12px'));
  assert.notEqual(at('12px'), at('13.8462px'));
  assert.notEqual(at('12px'), at('12px', 'Pretendard, -apple-system'));
  assert.notEqual(at('12px'), at('12px', '-apple-system', '700'));
  // Zoomed in, or moved to a display with another scale.
  assert.notEqual(at('12px'), at('12px', '-apple-system', '600', 2.2));
  assert.equal(chipFontKey({ fontFamily: 'a', fontSize: '12px', fontWeight: '600' }), chipFontKey({ fontFamily: 'a', fontSize: '12px', fontWeight: '600' }, 1));
});

test('resources: the app total adds the groups, and memory axes round up to a whole GB', () => {
  const s: ResSample = { at: 0, cpu: 0, mem: 0, memTotal: 0, groups: [{ id: IDE, kind: 'ide', cpu: 2, mem: 1.2 * 1024 ** 3, n: 3 }, { id: 'W-01', kind: 'worker', cpu: 5, mem: 0.5 * 1024 ** 3, n: 2 }] };
  assert.deepEqual(appTotal(s), { cpu: 7, mem: 1.7 * 1024 ** 3, n: 5 });
  assert.equal(memAxisMax([s], '5m'), 2 * 1024 ** 3);
});

const used = (at: number, cpu: Record<string, number>) => sample(at, 0, Object.entries(cpu).map(([id, v]) => ({ id, kind: 'worker' as const, cpu: v, mem: 100 - v, n: 1 })));

test('resources: the five groups that use the most have a colour each, the rest one neutral', () => {
  const ring = [used(0, { [IDE]: 1, [DISPATCHER]: 2, 'W-01': 9, 'W-02': 8, 'W-03': 7, 'W-04': 6, 'W-05': 5 })];
  assert.deepEqual([...chartSlots(ring, 'cpu')], [[IDE, 'cx'], [DISPATCHER, 'cx'], ['W-01', 'c0'], ['W-02', 'c1'], ['W-03', 'c2'], ['W-04', 'c3'], ['W-05', 'c4']]);
  // By memory it is another five.
  assert.deepEqual([...chartSlots(ring, 'mem')].filter(([, c]) => c === 'cx').map(([id]) => id), ['W-01', 'W-02']);
  assert.deepEqual([...chartSlots([used(0, { [IDE]: 0, 'W-01': 0 })], 'cpu').values()], ['c0', 'c1']);
  assert.equal(chartSlots([], 'cpu').size, 0);
});

test('resources: a group keeps its colour while it is among the five, and one busy reading does not change them', () => {
  const a = used(0, { 'W-01': 9, 'W-02': 8, 'W-03': 7, 'W-04': 6, 'W-05': 5, 'W-06': 1 });
  const first = chartSlots([a], 'cpu');
  const blip = used(5_000, { 'W-01': 0, 'W-02': 8, 'W-03': 7, 'W-04': 6, 'W-05': 5, 'W-06': 3 });
  assert.deepEqual(chartSlots([a, blip], 'cpu', first), first);
  // A minute on, W-06 has taken W-01's place: its colour too, and the others keep theirs.
  const later = used(120_000, { 'W-01': 0, 'W-02': 8, 'W-03': 7, 'W-04': 6, 'W-05': 5, 'W-06': 9 });
  assert.deepEqual([...chartSlots([a, blip, later], 'cpu', first).values()], ['cx', 'c1', 'c2', 'c3', 'c4', 'c0']);
});

test('resources: fake readings are the same for the same number and list every group', () => {
  const a = fakeSample(7, ['W-02', IDE, DISPATCHER]);
  assert.deepEqual(a, fakeSample(7, ['W-02', IDE, DISPATCHER]));
  assert.deepEqual(a.sample.groups.map((g) => g.id), [IDE, DISPATCHER, 'W-02']);
  assert.ok(a.sample.cpu >= appTotal(a.sample).cpu);
});

test('resources: the CPU axis fits the busiest moment with room, at 10, 25, 50 or 100%', () => {
  assert.equal(cpuAxisMax([sample(0, 4)], '5m'), 10);
  assert.equal(cpuAxisMax([sample(0, 9.5)], '5m'), 25);
  assert.equal(cpuAxisMax([sample(0, 30), sample(1, 12)], '5m'), 50);
  assert.equal(cpuAxisMax([sample(0, 95)], '5m'), 100);
});
