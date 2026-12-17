import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { linuxMem, macMem, macPressure, parseVmStat, sysMem } from '../src/shared/sysMem';

const GB = 1024 ** 3;
const KB = 1024;

// A 16 GB Apple silicon Mac (16 KB pages, 1,048,576 of them) in vm_stat's own format. Activity Monitor for these
// counts: App Memory 6.2 GB, Wired 2.1 GB, Compressed 2.2 GB, Memory Used 10.5 GB, Cached Files 5.0 GB.
const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               32768.
Pages active:                            380000.
Pages inactive:                          345000.
Pages speculative:                         9003.
Pages throttled:                              0.
Pages wired down:                        137626.
Pages purgeable:                           3072.
"Translation faults":                 812345678.
Pages copy-on-write:                   23456789.
Pages zero filled:                    345678901.
Pages reactivated:                      4567890.
Pages purged:                           1234567.
File-backed pages:                       324608.
Anonymous pages:                         409395.
Pages stored in compressor:              512345.
Pages occupied by compressor:            144179.
Decompressions:                        12345678.
Compressions:                          23456789.
Pageins:                                3456789.
Pageouts:                                 45678.
Swapins:                                      0.
Swapouts:                                     0.
`;

const MEMINFO = `MemTotal:       16314448 kB
MemFree:          812340 kB
MemAvailable:    9876544 kB
Buffers:          234560 kB
Cached:          7012340 kB
SwapCached:            0 kB
Active:          6543210 kB
Inactive:        5432100 kB
Active(anon):    3210000 kB
Shmem:            345678 kB
SReclaimable:     456780 kB
SUnreclaim:       123450 kB
`;

test('sysMem: vm_stat gives its page size and counts by name', () => {
  const v = parseVmStat(VM_STAT)!;
  assert.equal(v.page, 16384);
  assert.equal(v.n.get('Pages wired down'), 137626);
  assert.equal(v.n.get('Translation faults'), 812345678);
  assert.equal(parseVmStat('no header'), null);
});

test('sysMem: macOS used is App Memory + Wired + Compressed, as Activity Monitor', () => {
  const m = macMem(VM_STAT, 16 * GB)!;
  assert.equal(m.used, 10.5 * GB);
  assert.equal(m.cached, 5 * GB);
  assert.equal(m.total, 16 * GB);
});

test('sysMem: macOS no longer counts Cached Files as used', () => {
  // Electron's free on macOS is the free pages only: total − free was 15.5 of 16 GB here.
  const m = sysMem({ platform: 'darwin', totalKb: 16 * GB / KB, freeKb: 0.5 * GB / KB, vmStat: VM_STAT, pressure: '1\n' });
  assert.deepEqual(m, { total: 16 * GB, used: 10.5 * GB, cached: 5 * GB, pressure: 'ok' });
});

test('sysMem: macOS pressure level 1, 2 and 4 are normal, warning and critical', () => {
  assert.equal(macPressure('1'), 'ok');
  assert.equal(macPressure('2\n'), 'warn');
  assert.equal(macPressure('4'), 'critical');
  assert.equal(macPressure(''), undefined);
  assert.equal(macPressure(null), undefined);
});

test('sysMem: macOS without vm_stat falls back to total − free, keeping the pressure', () => {
  const m = sysMem({ platform: 'darwin', totalKb: 16 * GB / KB, freeKb: 4 * GB / KB, vmStat: null, pressure: '2' });
  assert.deepEqual(m, { total: 16 * GB, used: 12 * GB, pressure: 'warn' });
  assert.equal(macMem('Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: 1.\n', GB), null);
});

test('sysMem: Linux used is MemTotal − MemAvailable, as free and htop', () => {
  const m = linuxMem(MEMINFO)!;
  assert.equal(m.total, 16314448 * KB);
  assert.equal(m.used, (16314448 - 9876544) * KB);
  assert.equal(m.cached, (234560 + 7012340 + 456780) * KB);
});

test('sysMem: Linux without MemAvailable leaves free and buff/cache out', () => {
  const m = linuxMem(MEMINFO.replace(/^MemAvailable.*\n/m, ''))!;
  assert.equal(m.used, (16314448 - 812340 - 234560 - 7012340 - 456780) * KB);
});

test('sysMem: Linux reads /proc/meminfo, not Electron\'s free', () => {
  const m = sysMem({ platform: 'linux', totalKb: 16314448, freeKb: 812340, meminfo: MEMINFO });
  assert.equal(m.used, (16314448 - 9876544) * KB);
  assert.deepEqual(sysMem({ platform: 'linux', totalKb: 100, freeKb: 40, meminfo: null }), { total: 100 * KB, used: 60 * KB });
});

test('sysMem: Windows keeps total − free, its free being the available memory', () => {
  // A Windows PC: 31,912 MB, 18,122 MB available (4,957 MB free + 13,165 MB standby cache).
  const m = sysMem({ platform: 'win32', totalKb: 31912 * 1024, freeKb: 18122 * 1024 });
  assert.deepEqual(m, { total: 31912 * 1024 * KB, used: (31912 - 18122) * 1024 * KB });
});

test('sysMem: used never goes below 0 or above the total', () => {
  assert.equal(sysMem({ platform: 'win32', totalKb: 10, freeKb: 20 }).used, 0);
  const odd = VM_STAT.replace('Anonymous pages:                         409395.', 'Anonymous pages: 9999999.');
  assert.equal(macMem(odd, 16 * GB)!.used, 16 * GB);
});

// On the system itself (the macOS CI job; Linux when run there): the real text parses and adds up.
test('sysMem: this Mac\'s vm_stat parses into used and cached within the total', { skip: process.platform !== 'darwin' }, () => {
  const total = Number(execFileSync('/usr/sbin/sysctl', ['-n', 'hw.memsize'], { encoding: 'utf8' }));
  const m = macMem(execFileSync('/usr/bin/vm_stat', { encoding: 'utf8' }), total)!;
  assert.ok(m && m.used > 0 && m.used < total, `used ${m?.used} of ${total}`);
  assert.ok(m.cached! >= 0 && m.used + m.cached! <= total * 1.02, `used ${m.used} + cached ${m.cached} of ${total}`);
  assert.ok(macPressure(execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' })));
});

test('sysMem: this Linux /proc/meminfo parses into used within the total', { skip: process.platform !== 'linux' }, () => {
  const m = linuxMem(fs.readFileSync('/proc/meminfo', 'utf8'))!;
  assert.ok(m.used > 0 && m.used < m.total);
});
