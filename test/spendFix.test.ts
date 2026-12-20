import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIX_RATIO, HANDED_MS, Recount, startMarks, fixSummary, fixedSpend, folderWorker, grownSince, needsFix, taskAt, taskMarks, transcriptTask, transcriptUsage } from '../src/shared/spendFix';
import { spendUnsure, type Spend } from '../src/shared/spend';
import { recountTokens } from '../src/main/spendRecount';

const sp = (costUsd: number, cacheRead: number, o: Partial<Spend> = {}): Spend => ({ costUsd, input: 10, output: 1000, cacheRead, cacheWrite: 50_000, ...o });
const AT = '2026-12-20T01:00:00.000Z';
const msg = (id: string, ts: string, usage: Record<string, number>) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage } });
const prompt = (ts: string, content: unknown) => JSON.stringify({ type: 'user', timestamp: ts, message: { role: 'user', content } });

test('spend fix: only old spend not looked at yet, never the fixed meter\'s', () => {
  assert.equal(needsFix({ spend: sp(200, 4e8) }), true);
  assert.equal(needsFix({ spend: sp(200, 4e8), spendV: 2 }), false);
  assert.equal(needsFix({ spend: sp(200, 4e8), spendFix: { how: 'none', at: AT } }), false);
  assert.equal(needsFix({}), false);
});

test('spend fix: a transcript line gives one request\'s tokens, a compaction the tokens it read', () => {
  const u = transcriptUsage(msg('m1', '2026-12-18T12:00:00Z', { input_tokens: 2, output_tokens: 300, cache_read_input_tokens: 9000, cache_creation_input_tokens: 400 }));
  assert.deepEqual(u, { id: 'm1', at: Date.parse('2026-12-18T12:00:00Z'), tokens: { costUsd: 0, input: 2, output: 300, cacheRead: 9000, cacheWrite: 400 } });
  const c = transcriptUsage(JSON.stringify({ type: 'system', subtype: 'compact_boundary', uuid: 'c1', timestamp: '2026-12-18T12:01:00Z', compactMetadata: { preTokens: 120_000 } }));
  assert.deepEqual(c?.tokens, { costUsd: 0, input: 120_000, output: 0, cacheRead: 0, cacheWrite: 0 });
  assert.equal(transcriptUsage(JSON.stringify({ type: 'user', message: { content: 'assistant usage' } })), null);
  assert.equal(transcriptUsage('{"type":"assistant","usage" cut short'), null);
});

test('spend fix: the task a Worker was on is the last one it was prompted with or named before the message', () => {
  // A "[Task …]" handed over counts only when its prompt follows soon: T-0455 waited for T-0446 and started later.
  const logged = taskMarks([
    { ts: '2026-12-18T12:00:00Z', from: 'dispatcher', text: '[Task T-0446] Fix the chip' },
    { ts: '2026-12-18T12:01:00Z', from: 'dispatcher', text: '[Task T-0455] Waits for T-0446' },
    { ts: '2026-12-18T12:05:00Z', from: 'event', text: 'Step 1 done', task: 'T-0446' },
  ]);
  assert.deepEqual(logged.map((m) => [m.task, !!m.handed]), [['T-0446', true], ['T-0455', true], ['T-0446', false]]);
  const marks = startMarks([...logged, { at: Date.parse('2026-12-18T12:00:30Z'), task: 'T-0446' }, { at: Date.parse('2026-12-18T14:00:00Z'), task: 'T-0455' }]);
  assert.deepEqual(marks.map((m) => m.task), ['T-0446', 'T-0446', 'T-0446', 'T-0455']);
  assert.equal(startMarks([{ at: 0, task: 'T-1', handed: true }, { at: HANDED_MS + 1, task: 'T-1' }]).length, 1);
  assert.deepEqual(transcriptTask(prompt('2026-12-18T12:00:00Z', '[Task T-0446] Fix the chip')), { at: Date.parse('2026-12-18T12:00:00Z'), task: 'T-0446' });
  assert.equal(transcriptTask(prompt('2026-12-18T12:00:00Z', [{ type: 'text', text: '[Task T-0447] B' }]))?.task, 'T-0447');
  assert.equal(transcriptTask(prompt('2026-12-18T12:00:00Z', 'The summary: [Task T-0446] was about…')), null);
  assert.equal(taskAt(marks, Date.parse('2026-12-18T11:59:00Z')), null);
  assert.equal(taskAt(marks, Date.parse('2026-12-18T13:30:00Z')), 'T-0446');
  assert.equal(taskAt(marks, Date.parse('2026-12-18T14:00:00Z')), 'T-0455');
  assert.equal(folderWorker('C--Users-u-oh-my-agent-ide-worktrees-repo-W-22', 'C--Users-u-oh-my-agent-ide'), 'W-22');
  assert.equal(folderWorker('C--Users-u-OhMyAgentIDE-worktrees-repo-W-22', 'C--Users-u-oh-my-agent-ide'), null);
  assert.equal(folderWorker('C--Users-u-oh-my-agent-ide-worktrees-repo-W-22-sub', 'C--Users-u-oh-my-agent-ide'), null);
});

test('spend fix: a message written once per content block counts once, with its largest figures, and only up to the start', () => {
  const r = new Recount();
  r.mark('W-1', { at: 100, task: 'T-1' });
  r.add('W-1', { id: 'm1', at: 110, tokens: sp(0, 100, { output: 3 }) });
  r.add('W-1', { id: 'm1', at: 111, tokens: sp(0, 100, { output: 900 }) });
  r.add('W-1', { id: 'm0', at: 50, tokens: sp(0, 7) });
  r.add('W-1', { id: 'm2', at: 500, tokens: sp(0, 5) });
  assert.deepEqual([r.byTask(400).get('T-1')!.cacheRead, r.byTask(400).get('T-1')!.output, r.byTask(400).size], [100, 900, 1]);
  assert.equal(r.byTask().get('T-1')!.cacheRead, 105);
});

test('spend fix: a count well over the recount is replaced, priced at what the record paid per token', () => {
  const stored = sp(233.5, 467e6);
  const found = sp(0, 27e6);
  const r = fixedSpend(stored, found, AT);
  assert.equal(r.fix.how, 'fixed');
  assert.deepEqual(r.fix.was, stored);
  assert.equal(r.spend.cacheRead, 27e6);
  assert.ok(r.spend.costUsd > 13 && r.spend.costUsd < 14, String(r.spend.costUsd));
  // Within FIX_RATIO the old count was right; nothing to recount from leaves it unsure.
  const close = fixedSpend(sp(10, 1e7), sp(0, 1e7 / FIX_RATIO * 1.05, { input: 10, output: 1000, cacheWrite: 50_000 }), AT);
  assert.deepEqual([close.fix.how, close.spend.costUsd], ['kept', 10]);
  assert.deepEqual(fixedSpend(stored, null, AT), { spend: stored, fix: { how: 'none', at: AT } });
  assert.equal(spendUnsure({ spend: stored }), true);
  assert.equal(spendUnsure({ spend: stored, spendFix: { how: 'none', at: AT } }), true);
  assert.equal(spendUnsure({ spend: stored, spendFix: { how: 'kept', at: AT } }), false);
});

test('spend fix: a turn charged while it read stays on top, and the summary counts both sides', () => {
  assert.equal(grownSince(sp(5, 10), sp(5, 10)), null);
  assert.deepEqual(grownSince(sp(6, 15), sp(5, 10)), { costUsd: 1, input: 0, output: 0, cacheRead: 5, cacheWrite: 0 });
  assert.deepEqual(fixSummary([{ before: sp(200, 1), after: sp(5, 1), how: 'fixed' }, { before: sp(3, 1), after: sp(3, 1), how: 'kept' }]), { before: 203, after: 8, fixed: 1, kept: 1, none: 0 });
});

test('spend fix: recounts the Workers\' transcripts and their subagents under the app\'s home', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-spendfix-'));
  try {
    const projects = path.join(root, 'projects'), logs = path.join(root, 'workers');
    const home = 'C--h-oma';
    const dir = path.join(projects, `${home}-worktrees-repo-W-22`);
    fs.mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
    fs.mkdirSync(path.join(projects, 'C--other-W-22'), { recursive: true });
    fs.mkdirSync(logs);
    fs.writeFileSync(path.join(logs, 'W-22.jsonl'), [
      JSON.stringify({ ts: '2026-12-18T12:00:00Z', from: 'dispatcher', text: '[Task T-0446] A' }),
      JSON.stringify({ ts: '2026-12-18T12:01:00Z', from: 'dispatcher', text: '[Task T-0455] B, after T-0446' }),
      JSON.stringify({ ts: '2026-12-18T12:15:00Z', from: 'event', text: 'Step 1 done', task: 'T-0446' }),
    ].join('\n'));
    const u = { input_tokens: 1, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 };
    fs.writeFileSync(path.join(dir, 's1.jsonl'), [prompt('2026-12-18T12:00:01Z', '[Task T-0446] A'), prompt('2026-12-18T14:00:00Z', '[Task T-0455] B'), msg('a', '2026-12-18T12:10:00Z', u), msg('a', '2026-12-18T12:10:01Z', u), msg('b', '2026-12-18T14:10:00Z', u), msg('z', '2026-12-18T11:00:00Z', u)].join('\n'));
    fs.writeFileSync(path.join(dir, 's1', 'subagents', 'agent-1.jsonl'), msg('c', '2026-12-18T12:20:00Z', u));
    fs.writeFileSync(path.join(projects, 'C--other-W-22', 'x.jsonl'), msg('d', '2026-12-18T12:30:00Z', u));
    const { recount, files } = await recountTokens(new Set(['W-22']), { projects, homeSlug: home, workerLogs: logs });
    assert.equal(files, 2);
    // T-0455 was handed over at 12:01 but started at 14:00: what came between is T-0446's.
    const got = recount.byTask();
    assert.equal(got.get('T-0446')!.cacheRead, 2000);
    assert.equal(got.get('T-0455')!.cacheRead, 1000);
    assert.deepEqual(await recountTokens(new Set(['W-22']), { projects: path.join(root, 'none'), homeSlug: home, workerLogs: logs }).then((x) => x.files), 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
