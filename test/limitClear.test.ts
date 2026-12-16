import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accounts } from '../src/main/accounts';

// Two token accounts a usage limit rejected for a week; the usage endpoint is stubbed below (T-0382).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-limit-'));
process.env.OMA_DATA_DIR = tmp;
const week = new Date(Date.now() + 6 * 86400_000).toISOString();
const later = new Date(Date.now() + 3600_000).toISOString();
const raw = 'raw:' + Buffer.from('tok', 'utf8').toString('base64');
fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
  home: path.join(tmp, 'home'), language: 'en', usageRefreshMins: 0,
  accounts: ['a1', 'a2'].map((id) => ({
    id, label: id, kind: 'token', plan: 'team', tokenEnc: raw, limitedUntil: week,
    fiveHour: { utilization: 100, resetsAt: later }, sevenDay: { utilization: 100, resetsAt: week },
  })),
}));

const realFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(tmp, { recursive: true, force: true });
});

let reading = { five_hour: { utilization: 0, resets_at: later }, seven_day: { utilization: 0, resets_at: week } };
globalThis.fetch = (async () => new Response(JSON.stringify(reading), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

let resumed = 0;
accounts.on('resumed', () => resumed++);
const view = (id: string) => accounts.views().find((a) => a.id === id)!;

test('limit clear: a refreshed reading at 0% ends the mark, frees the account and resumes the waiting work', async () => {
  assert.equal(accounts.isFree('a1'), false);
  assert.equal(accounts.pinWait('a1')?.kind, 'limit');
  await accounts.refresh('a1');
  assert.equal(view('a1').limited, false);
  assert.equal(accounts.isFree('a1'), true);
  assert.equal(accounts.pinWait('a1'), null);
  assert.equal(resumed, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'settings.json'), 'utf8')).accounts.find((a: { id: string }) => a.id === 'a1');
  assert.equal(saved.limitedUntil, null);
});

test('limit clear: a reading that is still full keeps the mark and resumes nothing', async () => {
  reading = { five_hour: { utilization: 20, resets_at: later }, seven_day: { utilization: 100, resets_at: week } };
  await accounts.refresh('a2');
  assert.equal(view('a2').limited, true);
  assert.equal(resumed, 1);
});

test('limit clear: usage a session reports with room ends the mark too', () => {
  accounts.applyUsage('a2', { five_hour: { utilization: 3, resets_at: later }, seven_day: { utilization: 4, resets_at: week } });
  assert.equal(view('a2').limited, false);
  assert.equal(resumed, 2);
});

test('limit clear: a failed reading keeps the mark', async () => {
  accounts.markLimited('a1', Date.parse(week));
  globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch;
  await accounts.refresh('a1');
  assert.equal(view('a1').limited, true);
  assert.equal(resumed, 2);
});

test('limit clear: a reading right after a rejection does not undo it, its figures may be older', () => {
  accounts.applyUsage('a1', { five_hour: { utilization: 1, resets_at: later }, seven_day: { utilization: 1, resets_at: week } });
  assert.equal(view('a1').limited, true);
  assert.equal(resumed, 2);
});
