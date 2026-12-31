// End-to-end flows: The merge queue: ready PRs merged one at a time, each on the base the one before it left.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
// In the stand-in a merge leaves the repository's other open PRs behind their base, and `update-branch` gives a PR a
// new head with the fields of its `afterUpdate` (see gh-stub.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const pr = (n) => `https://github.com/o/demo/pull/${n}`;
const one = (n) => `@fake task demo Change ${n}\n@@fake write file${n}.txt ${n}\n@@fake commit Change ${n}\n@@fake pr ${pr(n)}\n@@fake result Changed ${n}.`;
/** One check named "test": passed, failed, or still running when no conclusion is given. */
const check = (conclusion) => [conclusion ? { name: 'test', status: 'COMPLETED', conclusion } : { name: 'test', status: 'IN_PROGRESS' }];
const open = (fields = {}) => ({ state: 'OPEN', mergeable: 'MERGEABLE', reviewDecision: 'APPROVED', checks: check('SUCCESS'), ...fields });
const task = (state, title) => state.tasks.find((x) => x.title === title);

/** One round of the queue's runner now, not at its next tick. */
const RUN = "await window.ide.call('mq:run');";
/** The sidebar's queue: the rows behind the merge under way and the ones that left, each as one line of text. */
const ROWS = "[...document.querySelectorAll('#side-sec-merge .mq-row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim())";
/** The merge under way there: its repository and place, title and steps. */
const HEAD = "(document.querySelector('#side-sec-merge .mq-head')?.innerText ?? '').replace(/\\s+/g, ' ').trim()";
/** Nothing in the queue: no merge under way and no row. */
const NO_QUEUE = "!document.querySelector('#side-sec-merge :is(.mq-head, .mq-row)')";
/** What stands under the section's heading, each by its class, with the pixels above it. */
const GAPS = "[...document.querySelectorAll('#side-sec-merge > :not(h4)')].map((x) => Math.round(x.getBoundingClientRect().top - x.previousElementSibling.getBoundingClientRect().bottom) + ' ' + [...x.classList].find((k) => /^(mq-|q-line)/.test(k))).join(' ')";
/** In the card of the merge, with a second task that starts next whose name takes two lines: the pixels from the row to the
 *  first, between them, and to the border; the same with the focus on the row; how far each icon is from the middle of its first line. */
const THEN = `const card = document.querySelector('#side-sec-merge .mq-head'), row = card.querySelector('.row'), one = card.querySelector('.mq-then');
  const more = one.cloneNode(true), box = (x) => x.getBoundingClientRect(); more.lastElementChild.textContent = 'Starts next · ' + '오른쪽 파일 탭의 섬네일과 파일 뷰어의 속도 '.repeat(2); one.after(more);
  const gaps = () => [box(one).top - box(row).bottom, box(more).top - box(one).bottom, box(card).bottom - box(more).bottom].map(Math.round);
  const mid = (x) => { const r = document.createRange(); r.selectNodeContents(x); const l = r.getClientRects()[0]; return (l.top + l.bottom) / 2; };
  const off = [one, more].map((x) => { const i = box(x.querySelector('svg')); return Math.abs((i.top + i.bottom) / 2 - mid(x.lastElementChild)) <= 0.5; });
  // The icon and the words are one group in the middle of the card; a long name stays inside it, right after its icon.
  const ends = (x) => { const r = document.createRange(); r.selectNodeContents(x.lastElementChild); return [box(x.querySelector('svg')).left, box(r).left, box(r).right, box(x.querySelector('svg')).right]; };
  const [a, , b] = ends(one), [l, words, end, icon] = ends(more), c = box(card);
  const middle = Math.abs((a + b) / 2 - (c.left + c.right) / 2) <= 1, inside = l >= c.left + 8 && end <= c.right - 8 && words - icon <= 5;
  const out = { width: c.width, off, middle, inside, two: box(more).height > 1.5 * box(one).height, gaps: gaps() }; row.querySelector('.row-main').focus(); out.focused = gaps();
  document.activeElement.blur(); more.remove(); return out;`;
/** The tasks in the chat's request card, each with its state. */
const CARD = "[...document.querySelectorAll('#chat-thread .hand .hrow')].map((r) => r.querySelector('.t > b').textContent + ': ' + r.querySelector('.pill').textContent)";
/** What the queue asked of GitHub, in order: "merge 1", "update 2". */
const asked = (app) => app.gh().calls.map((c) => {
  const m = /^pr merge \S+\/pull\/(\d+)/.exec(c);
  const u = /pulls\/(\d+)\/update-branch/.exec(c);
  return m ? `merge ${m[1]}` : u ? `update ${u[1]}` : '';
}).filter(Boolean);
const mergedCount = (n) => `${RUN} return (await window.ide.call('state')).tasks.filter((x) => x.prState === 'MERGED').length === ${n};`;

/** PR n is out of the queue and waits for the user. */
const leftQueue = (n) => `${RUN} return (await window.ide.call('state')).mergeQueue.some((e) => e.prUrl === ${JSON.stringify(pr(n))} && e.left);`;

/** Opens n PRs (Change 1..n) and puts them all in the queue with "Merge n". */
async function queueAll(app, n) {
  await app.say(Array.from({ length: n }, (_, i) => one(i + 1)).join('\n'));
  await app.until(`return (await window.ide.call('state')).tasks.filter((x) => x.status === 'pr_open').length === ${n};`, `${n} PRs open`);
  await app.until(`await window.ide.call('pr:check'); return document.querySelector('[data-action="pr-merge-all"]')?.textContent === 'Merge ${n}';`, `"Merge ${n}" in the sidebar`);
  await app.click('[data-action="pr-merge-all"]');
  await app.click('[data-action="pr-merge-all"]');
}

flow('two PRs merge in order, the second on the base the first one left', {
  repos: ['demo'], gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ afterUpdate: { checks: check() } }) } },
}, async (app) => {
  await queueAll(app, 2);
  // The first is merged, which leaves the second behind: the base goes into its branch and it waits for the new checks.
  await app.until(`${RUN} return /^demo PR #2 Change 2 Take in main CI · .+ Merge$/.test(${HEAD});`, 'the second PR waiting for its checks in the sidebar');
  assert.equal(app.gh().prs[pr(1)].state, 'MERGED');
  assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
  assert.deepEqual(asked(app), ['merge 1', 'update 2']);
  // In the queue's section only: not among the PRs in review, and no list in the Worker view.
  assert.equal(await app.evaluate("document.querySelectorAll('#side-sec-pr .row').length"), 0);
  assert.equal(await app.evaluate("document.querySelector('#side-tabs [data-v=\"merge\"] .n')?.textContent"), '1');
  // The checks of the new head pass: it is merged, at the commit they ran on.
  await app.ghPr(pr(2), { checks: check('SUCCESS') });
  await app.until(mergedCount(2), 'both PRs merged');
  assert.deepEqual(asked(app), ['merge 1', 'update 2', 'merge 2']);
  const head = app.gh().prs[pr(2)].headOid;
  assert.ok(app.gh().calls.includes(`pr merge ${pr(2)} --squash --match-head-commit ${head}`), 'merged at the updated head');
  // What is left is the last merges, folded: opened, both by their numbers, the newest first.
  await app.until(NO_QUEUE, 'the queue gone from the sidebar');
  await app.click('#side [data-action="mq-recent"]');
  await app.until("[...document.querySelectorAll('#side-sec-merge .mq-done small')].map((x) => x.textContent).join() === 'demo · #2,demo · #1'", 'the last merges');
});

flow('a PR whose checks fail after the update leaves the queue, and the next one is merged', {
  repos: ['demo'], gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ afterUpdate: { checks: check('FAILURE') } }), [pr(3)]: open() } },
}, async (app) => {
  await queueAll(app, 3);
  await app.until(mergedCount(2), 'the first and the third PR merged');
  const s = await app.state();
  assert.equal(task(s, 'Change 2').prState, 'OPEN');
  assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
  assert.deepEqual(asked(app), ['merge 1', 'update 2', 'update 3', 'merge 3']);
  // It stays listed with the reason, and its Worker gets the failure to fix.
  await app.until(`return ${ROWS}.length === 1 && /^Change 2 checks failed/.test(${ROWS}[0]);`, 'the second PR listed as left');
  const wid = task(s, 'Change 2').workerId;
  await app.until(`return (await window.ide.call('worker:log', ${JSON.stringify(wid)})).items.some((x) => x.text.includes('CI checks failed'));`, 'the CI failure with its Worker');
  // Once its checks pass it can go back in, at the back.
  await app.ghPr(pr(2), { checks: check('SUCCESS') });
  await app.until(`await window.ide.call('pr:check'); return !!document.querySelector('#side .mq-row [data-action="mq-again"]');`, 'the button that puts it back');
  await app.click('#side .mq-row [data-action="mq-again"]');
  await app.until(mergedCount(3), 'the second PR merged too');
  // The request's card tells the merges (T-0695), folded once all are in. Leaving the queue was the Worker's to fix: no
  // line (T-0694), and nothing of it is left in the task's row.
  await app.until(`document.querySelector('#chat-thread .hand-h[aria-expanded="false"] .rq-n')?.textContent === '3/3 finished'`, 'the request finished in the chat');
  await app.click('#chat-thread .hand-h');
  await app.until(`${CARD}.join() === 'Change 1: Finished,Change 2: Finished,Change 3: Finished'`, 'the merges in the chat');
  assert.equal(await app.evaluate(`document.querySelectorAll('#chat-thread .evrow[data-ev="merged"]').length`), 0);
  assert.equal(await app.evaluate(`document.querySelectorAll('#chat-thread [data-ev="queueLeft"]').length`), 0);
});

flow('a PR that conflicts with the new base leaves the queue and goes to its Worker', {
  repos: ['demo'], gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ conflictOnUpdate: true }), [pr(3)]: open() } },
}, async (app) => {
  await queueAll(app, 3);
  await app.until(mergedCount(2), 'the first and the third PR merged');
  const s = await app.state();
  assert.equal(task(s, 'Change 2').prState, 'OPEN');
  assert.deepEqual(asked(app), ['merge 1', 'update 2', 'update 3', 'merge 3']);
  await app.until(`return ${ROWS}.some((r) => /^Change 2 conflict, sent to its Worker/.test(r));`, 'the second PR listed as left');
  const wid = task(s, 'Change 2').workerId;
  await app.until(`return (await window.ide.call('worker:log', ${JSON.stringify(wid)})).items.some((x) => x.text.includes('The PR conflicts with its base'));`, 'the conflict with its Worker');
  // The PR watch sees the same conflict at its next round and does not send it a second time.
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  const log = await app.workerLog(wid);
  assert.equal(log.split('The PR conflicts with its base').length - 1, 1);
});

flow('a PR taken out of the queue in the sidebar is not merged', {
  repos: ['demo'], gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ afterUpdate: { checks: check() } }) } },
}, async (app) => {
  await queueAll(app, 2);
  await app.until(`${RUN} return / CI · /.test(${HEAD});`, 'the second PR waiting for its checks');
  await app.click('#side .mq-head [data-action="mq-remove"]');
  await app.until(NO_QUEUE, 'the queue empty');
  // Its checks pass after that: nothing merges it.
  await app.ghPr(pr(2), { checks: check('SUCCESS') });
  await app.evaluate(`${RUN} await window.ide.call('pr:check'); ${RUN} return 1;`);
  const s = await app.state();
  assert.deepEqual(s.mergeQueue, []);
  assert.equal(task(s, 'Change 2').prState, 'OPEN');
  assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
  assert.deepEqual(asked(app), ['merge 1', 'update 2']);
});

flow('a queue that was at work when the app quit goes on at the next start', {
  own: true,
  repos: ['demo'], gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ afterUpdate: { checks: check() } }) } },
}, async (app) => {
  await queueAll(app, 2);
  await app.until(`${RUN} const s = await window.ide.call('state'); return s.tasks.some((x) => x.prState === 'MERGED') && s.mergeQueue[0]?.phase === 'checks';`, 'the second PR waiting for its checks');
  // What the app finds after a restart is what it saved: wait for the queue on disk.
  const file = path.join(app.home, 'data', 'state.json');
  const onDisk = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).mergeQueue?.[0]?.phase; } catch { return null; } };
  await waitFor(() => onDisk() === 'checks', 'The queue was never saved');
  // Its checks pass while the app is closed; the new run reads the PR and merges it, with nothing asked twice.
  await app.ghPr(pr(2), { checks: check('SUCCESS') });
  await app.restart();
  await app.until("return (await window.ide.call('state')).tasks.every((x) => x.prState === 'MERGED');", 'the second PR merged after the start');
  assert.deepEqual(asked(app), ['merge 1', 'update 2', 'merge 2']);
  assert.deepEqual((await app.state()).mergeQueue, []);
});

flow('a conflict notice that waits for a slot outlives a restart: it reaches its Worker once, and one that is over is dropped (T-0674)', {
  own: true,
  repos: ['demo'], settings: { maxWorkers: 1 },
  gh: { prs: { [pr(1)]: open(), [pr(2)]: open({ conflictOnUpdate: true }), [pr(3)]: open({ conflictOnUpdate: true }) } },
}, async (app) => {
  await app.say([1, 2, 3].map(one).join('\n'));
  await app.until("return (await window.ide.call('state')).tasks.filter((x) => x.status === 'pr_open').length === 3;", 'three PRs open');
  // Another task takes the only slot, so the two conflicts wait.
  await app.say('@fake task - Long work\n@@fake wait 120000\n@@fake result Worked.');
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.title === 'Long work' && x.status === 'running');", 'the long task running');
  const s = await app.state();
  const ids = [1, 2, 3].map((n) => task(s, `Change ${n}`).id);
  await app.evaluate(`await window.ide.call('pr:check'); await window.ide.call('mq:add', ${JSON.stringify(ids)}); return 1;`);
  await app.until(`${RUN} const s = await window.ide.call('state'); return s.mergeQueue.filter((e) => e.left?.why === 'conflict').length === 2 && s.tasks.filter((x) => x.status === 'queued').length === 2;`, 'both conflicts waiting for a slot');
  const file = path.join(app.home, 'data', 'state.json');
  const kept = () => { try { return (JSON.parse(fs.readFileSync(file, 'utf8')).notices ?? []).map((x) => x.taskId); } catch { return null; } };
  await waitFor(() => kept()?.length === 2, 'The notices were never saved');
  // The third PR's conflict is solved while the app is closed.
  await app.ghPr(pr(3), { mergeable: 'MERGEABLE' });
  await app.restart();
  /** The turns a change's Worker ended with a result: the first made the PR. */
  const rounds = async (n) => (await app.state()).chat.filter((c) => c.kind === 'result' && c.ref === ids[n - 1]).length;
  await app.evaluate(`const x = (await window.ide.call('state')).tasks.find((t) => t.title === 'Long work'); if (x.status === 'running') await window.ide.call('task:cancel', x.id); return 1;`);
  await app.until("return (await window.ide.call('state')).tasks.filter((x) => x.status === 'pr_open').length === 2;", 'both PRs settled again');
  await waitFor(() => kept()?.length === 0, 'The notices were never cleared');
  assert.deepEqual([await rounds(2), await rounds(3)], [2, 1]);
  const told = await app.evaluate("return await window.ide.call('e2e:told')");
  assert.ok(told.some((u) => /conflict of T-[0-9]+ "Change 3" .* was gone before its Worker heard of it/.test(u)), told.join('\n'));
  assert.equal(told.some((u) => /conflict of T-[0-9]+ "Change 2"/.test(u)), false);
  // Nothing goes out again at the next start.
  await app.restart();
  await app.evaluate(`await window.ide.call('pr:check'); ${RUN} return 1;`);
  assert.deepEqual([await rounds(2), await rounds(3)], [2, 1]);
});

flow('merges in a local-only repository, by the queue and by hand, are told like merged PRs, once each and not again after a restart (T-0641)', {
  own: true,
  repos: ['demo'], local: ['demo'],
}, async (app) => {
  await app.evaluate("await window.ide.call('auto:add', 'After a merge\\n@fake say The automation ran.', { kind: 'merged' }); return 1;");
  const work = (n) => `@fake task demo Change ${n}\n@@fake write file${n}.txt ${n}\n@@fake commit Change ${n}\n@@fake result Changed ${n}.`;
  await app.say([work(1), work(2)].join('\n'));
  await app.until("const s = await window.ide.call('state'); return s.tasks.filter((x) => x.status === 'done').length === 2;", 'both tasks done');
  const [queued, byHand] = ['Change 1', 'Change 2'];
  // The fake Worker commits in its folder without a branch: named here, as a real one does.
  const repo = path.join(app.home, '..', 'repos', 'demo');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', ...args], { cwd: repo, stdio: 'pipe' }).toString().trim();
  for (const x of (await app.state()).tasks) git('branch', x.branch, git('-C', path.join(app.home, 'worktrees', 'demo', x.workerId), 'rev-parse', 'HEAD'));
  const id = task(await app.state(), queued).id;
  await app.evaluate(`await window.ide.call('mq:add', ['${id}']); return 1;`);
  await app.until(`${RUN} return !!(await window.ide.call('state')).tasks.find((x) => x.id === '${id}').mergeCommit;`, 'the first branch merged by the queue');
  const lines = (title) => `(await window.ide.call('state')).chat.filter((c) => c.text === '${title}: merged into main').length`;
  const runs = "(await window.ide.call('state')).automations[0].runs?.n ?? 0";
  assert.deepEqual(await app.evaluate(`return [${lines(queued)}, ${runs}];`), [1, 1]);
  await app.until("document.querySelector('#chat-thread').innerText.includes('The automation ran.')", "the automation's turn in the chat");
  // The merge is told in the request's card, not as a line of its own (T-0695). No task waits for the second branch, so
  // git is not asked whether it is merged (T-0601): its work is finished too.
  await app.until("document.querySelector('#chat-thread .hand .rq-n')?.textContent === '2/2 finished'", "the request's card, finished");
  await app.click('#chat-thread .hand-h');
  await app.until(`${CARD}.join() === 'Change 1: Finished,Change 2: Finished'`, 'both tasks in the card');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .evrow[data-ev=merged]').length"), 0);
  // Put in the queue again: refused, as it is merged.
  assert.match(await app.evaluate(`return window.ide.call('mq:add', ['${id}']).then(() => '', (e) => e.message);`), /merged already/);

  // The second by hand, in the repository folder.
  git('merge', '-q', '--squash', task(await app.state(), byHand).branch);
  git('commit', '-q', '-m', 'By hand');
  const told = `return [${lines(queued)}, ${lines(byHand)}, ${runs}];`;
  await app.restart();
  await app.until(`await window.ide.call('pr:check'); return (await window.ide.call('state')).tasks.every((x) => x.mergeCommit);`, 'the merge by hand found after the start');
  assert.deepEqual(await app.evaluate(told), [1, 1, 2]);
  await app.restart();
  await app.evaluate(`await window.ide.call('pr:check'); ${RUN} return 1;`);
  assert.deepEqual(await app.evaluate(told), [1, 1, 2]);
});

const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const seedTask = (n, more = {}) => ({ id: `T-000${n}`, title: `Change ${n}`, prompt: 'Do it.', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'done', branch: `agent/t-000${n}`, prUrl: null, prState: null, summary: 'Did it.', files: [], createdAt: ago(30), updatedAt: ago(20), finishedAt: ago(20), reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, ...more });

/** Before the app starts, as it reads at once which finished branches are not merged: two branches, on a main whose tests hold until `tests-go` is there. */
function holdingBranches(dir) {
  const repo = path.join(dir, 'repos', 'demo'), go = path.join(dir, 'tests-go');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', ...args], { cwd: repo, stdio: 'pipe' });
  const commit = (file, text) => { fs.writeFileSync(path.join(repo, file), text); git('add', '-A'); git('commit', '-q', '-m', `Add ${file}`); };
  // Its tests hold until the flow lets them end, or two minutes: left behind by a failed flow, they kept the run from ending.
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'node hold.js' } }));
  commit('hold.js', `const fs = require('fs'); const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(go)})) clearInterval(t); }, 50); setTimeout(() => process.exit(1), 120000).unref();\n`);
  for (const n of [1, 2]) { git('checkout', '-q', '-b', `agent/t-000${n}`, 'main'); commit(`file${n}.txt`, 'x\n'); }
  git('checkout', '-q', 'main');
}

flow('the sidebar shows a local-only merge from every view: its step, the line behind it and the task that starts after it (T-0839)', {
  repos: ['demo'], local: ['demo'],
  files: { 'data/state.json': (home) => holdingBranches(path.dirname(home)) ?? JSON.stringify({
    version: 1, counters: { task: 4, worker: 1 },
    repos: [{ name: 'demo', url: '', path: path.join(home, '..', 'repos', 'demo'), description: 'e2e', defaultBranch: 'main', addedAt: ago(90), local: true }],
    workers: [{ id: 'W-01', title: 'Change 1', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001', 'T-0002'], createdAt: ago(60), lastActiveAt: ago(5), knowledge: '' }],
    tasks: [seedTask(1, { toMerge: true }), seedTask(2, { toMerge: true }), seedTask(4, { mergeCommit: 'a'.repeat(40), mergedAt: ago(20) }), seedTask(3, { title: 'After it', workerId: null, status: 'blocked', branch: null, afterTaskId: 'T-0001', finishedAt: null, summary: null })],
  }) },
}, async (app) => {
  const go = path.join(app.dir, 'tests-go');
  // The card of the merge stands off from what follows it, and the rows after it stay together (T-0879).
  await app.evaluate("await window.ide.call('mq:add', ['T-0001']); return 1;");
  await app.until(`${GAPS} === '0 mq-head 6 mq-fold'`, 'the last merges set off from the only merge');
  // At the sidebar's usual width and at its narrowest (shared/panelWidth.ts).
  let wide = Infinity;
  for (const width of ['236px', '200px']) {
    await app.evaluate(`document.querySelector('#win').style.setProperty('--sidebar-w', '${width}'); return 1;`);
    const { width: card, ...then } = await app.evaluate(THEN);
    assert.ok(card < wide, `the card is ${card}px wide at ${width}`);
    wide = card;
    assert.deepEqual(then, { off: [true, true], middle: true, inside: true, two: true, gaps: [8, 4, 8], focused: [8, 4, 8] }, `what starts next, in the middle of the card, ${width}`);
  }
  await app.evaluate("document.querySelector('#win').style.removeProperty('--sidebar-w'); return 1;");
  await app.evaluate("await window.ide.call('mq:add', ['T-0002']); return 1;");
  await app.until(`${GAPS} === '0 mq-head 6 q-line 0 mq-fold'`, 'the line set off from the merge, the last merges right after it');
  await app.click('#side [data-action="mq-recent"]');
  await app.until(`${GAPS} === '0 mq-head 6 q-line 0 mq-fold 0 mq-done'`, 'the last merges open');
  await app.click('#side [data-action="mq-recent"]');
  for (const v of ['worker', 'chat']) {
    await app.click(`#views button[data-v="${v}"]`);
    await app.until(`return /^demo \\S+ Change 1 Tests · .+ Merge Starts next · After it$/.test(${HEAD}) && ${ROWS}.length === 1 && /^2 Change 2 demo · /.test(${ROWS}[0]);`, `the merge and its line in the ${v} view`);
  }
  assert.equal(await app.evaluate("document.querySelector('#side-sec-merge').nextElementSibling.id"), 'side-sec-queue');
  assert.equal(await app.evaluate("document.querySelectorAll('#wk-list .mq-row').length"), 0);
  // A narrow window keeps the rail's icon and count; a press opens the panel at the section.
  await app.size(900, 760);
  const shown = "document.querySelector('#side-sec-merge')?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true && document.querySelector('#side-sec-merge').getBoundingClientRect().width > 100";
  await app.until(`!(${shown})`, 'the panel put away in a narrow window');
  assert.equal(await app.evaluate("document.querySelector('#side-tabs [data-v=\"merge\"] .n')?.textContent"), '2');
  await app.click('#side-tabs [data-v="merge"]');
  await app.until(shown, 'the section opened from its icon');
  assert.equal(await app.evaluate("[...document.querySelectorAll('#side-sec-merge, #side-sec-merge *')].every((e) => e.getBoundingClientRect().right <= document.querySelector('#side').getBoundingClientRect().right + 1)"), true, 'nothing past the panel');
  fs.writeFileSync(go, '');
  await app.until(`${RUN} return (await window.ide.call('state')).tasks.filter((x) => x.mergeCommit).length === 3;`, 'both branches merged');
  await app.until(NO_QUEUE, 'the queue empty');
  assert.equal(await app.evaluate(GAPS), '0 mq-fold');
});

// CI against main's own (T-0424): main's CI fails the "dots" flow in its last two runs.
const RUNS = (id) => `https://github.com/o/demo/actions/runs/${id}/job/1`;
const job = (name) => ({ name, conclusion: 'failure', steps: [{ name: 'End-to-end flows', conclusion: 'failure' }] });
const flowLog = (name, ...flows) => flows.map((f) => `${name}\tEnd-to-end flows\t2026-12-17T03:12:44.1234567Z ✖ ${f} (12.5ms)`).join('\n');
const mainRun = (id, conclusion, title) => ({ databaseId: id, headSha: `${id}`.repeat(40).slice(0, 40), status: 'completed', conclusion, workflowName: 'CI', displayTitle: title });
const failed = (id, shard) => [{ __typename: 'CheckRun', name: `e2e (windows-latest, ${shard}/4)`, workflowName: 'CI', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: RUNS(id), startedAt: '2026-12-17T03:00:00Z' }];
const BADGES = "[...document.querySelectorAll('#chat-ins .prst i')].map((i) => i.textContent)";

flow('a PR failing only where main fails can merge; a new failure holds it; main red is offered for repair once', {
  repos: ['demo'],
  gh: {
    prs: { [pr(1)]: open({ checks: failed(21, 3) }) },
    runs: [mainRun(11, 'failure', 'Break the dots'), mainRun(10, 'failure', 'Change the bots'), mainRun(9, 'success', 'Green')],
    runJobs: { 11: [job('e2e (windows-latest, 2/4)')], 10: [job('e2e (windows-latest, 2/4)')], 21: [job('e2e (windows-latest, 3/4)')], 22: [job('e2e (windows-latest, 3/4)')] },
    runLogs: {
      11: flowLog('e2e (windows-latest, 2/4)', 'the dots flow'),
      10: flowLog('e2e (windows-latest, 2/4)', 'the dots flow'),
      // On another shard than main's: the same flow still counts as main's.
      21: flowLog('e2e (windows-latest, 3/4)', 'the dots flow'),
      22: flowLog('e2e (windows-latest, 3/4)', 'the dots flow', 'a new flow'),
    },
  },
}, async (app) => {
  await app.say(one(1));
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the PR open');
  await app.until(`await window.ide.call('pr:check'); return ${BADGES}.includes('Failing on main too');`, 'the badge for a failure main has too');
  assert.deepEqual(await app.evaluate(BADGES), ['Failing on main too', 'Approved']);
  assert.equal(await app.evaluate("!!document.querySelector('#chat-ins .prmerge:not(.wait)')"), true, 'the Merge button open');
  // Main is red since run 10: one card offers one repair task, recommended, naming the cause and the failing flow.
  const cards = "return (await window.ide.call('state')).decisions.filter((d) => d.title === 'Main CI on demo is red. Create a repair task?')";
  const card = (await app.until(`${cards}.length === 1 && ${cards.slice(7)}[0]`, 'the repair card'));
  assert.equal(card.options[0].label, 'Create repair task');
  assert.equal(card.options[0].recommended, true);
  assert.match(card.detail, /Cause: 10101010 "Change the bots"/);
  assert.match(card.detail, /CI \/ e2e \(windows-latest\): the dots flow/);
  assert.ok((await app.evaluate("return await window.ide.call('e2e:told')")).some((u) => u.startsWith("CI on demo's main is red for 2 run(s)")));
  // The next round offers no second card in the same red spell.
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  assert.equal((await app.evaluate(cards)).length, 1);
  // A new head fails a flow main does not: CI failed, named, and the Merge button waits.
  await app.ghPr(pr(1), { checks: failed(22, 3) });
  await app.until(`await window.ide.call('pr:check'); return ${BADGES}.includes('CI failed');`, 'the new failure');
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .prmerge.wait')?.dataset.tip"), 'Waiting: failed checks');
  // CI waived for today: the PR can merge, the badge says so, and the queue line shows the waiver until it is taken off.
  await app.evaluate("await window.ide.call('e2e:waive', 'today'); return 1;");
  await app.until(`${BADGES}.includes('CI waived')`, 'the waived badge');
  await app.until("!!document.querySelector('#chat-ins .prmerge:not(.wait)')", 'the Merge button open again');
  await app.until("/^CI waived · today until 23:59$/.test(document.querySelector('#side-sec-merge .mq-pol')?.innerText.trim() ?? '')", 'the waiver on the queue line');
  await app.click('#side-sec-merge .mq-pol [data-action="mq-unwaive"]');
  await app.until("!document.querySelector('#side-sec-merge')", 'the queue section gone with the waiver');
  assert.deepEqual((await app.evaluate("return (await window.ide.call('state')).mergePolicy")), []);
});

/**
 * A branch in the test repository made beside the app: main plus `files`, and the repository's own screen check, a
 * stand-in for `npm run e2e:visual` that fails with a picture of the board screen (as a real run leaves it).
 */
function visualBranch(app, name, files) {
  const repo = path.join(app.dir, 'repos', 'demo');
  const wt = path.join(app.dir, `wt-${name}`);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  git(repo, 'worktree', 'add', '-q', '-b', name, wt, 'main');
  const all = {
    'package.json': JSON.stringify({ name: 'demo', scripts: { 'e2e:visual': 'node visual.js' } }),
    'visual.js': "const fs = require('fs'); fs.mkdirSync('test-results/visual', { recursive: true }); fs.writeFileSync('test-results/visual/board-dark-actual.png', 'x'); process.exit(1);\n",
    ...files,
  };
  for (const [f, text] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true }); fs.writeFileSync(path.join(wt, f), text); }
  git(wt, 'add', '-A');
  git(wt, '-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', name);
  const sha = git(wt, 'rev-parse', 'HEAD').toString().trim();
  git(repo, 'worktree', 'remove', '--force', wt);
  return sha;
}

flow('a PR is compared on its base before it merges, and stops when a screen it does not change looks different', {
  repos: ['demo'],
  gh: {
    prs: {
      // Changes a stylesheet only, yet the board looks different: it stops.
      [pr(1)]: open({ head: 'vis-1', files: ['src/app.css'] }),
      // Changes the board's picture itself: the board differing is what it means.
      [pr(2)]: open({ head: 'vis-2', files: ['src/app.css', 'test/e2e/visual/board-dark.png'] }),
      // Nothing that moves the look: not compared.
      [pr(3)]: open({ files: ['src/main/x.ts'] }),
    },
  },
}, async (app) => {
  // The queue checks the very commit GitHub names as the PR's head.
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'vis-1', { 'src/app.css': 'a { }\n' }) });
  await app.ghPr(pr(2), { headOid: visualBranch(app, 'vis-2', { 'src/app.css': 'b { }\n', 'test/e2e/visual/board-dark.png': 'x' }) });
  fs.writeFileSync(path.join(app.dir, 'repos', 'demo', 'package.json'), JSON.stringify({ name: 'demo', scripts: { 'e2e:visual': 'node visual.js' } }));
  await queueAll(app, 3);
  // Each step by itself: a comparison takes many seconds on a busy PC (T-0897).
  await app.until(leftQueue(1), 'the first PR held for its screens');
  await app.until(mergedCount(1), 'the second PR merged');
  await app.until(mergedCount(2), 'the third PR merged');
  const q = (await app.evaluate("return (await window.ide.call('state')).mergeQueue")).find((e) => e.prUrl === pr(1));
  assert.equal(q.left?.why, 'visual');
  assert.equal(q.left?.detail, 'board');
  // Known before the check ran, from the script in the repository's checkout (T-0839).
  assert.equal(q.screens, true);
  assert.equal(app.gh().prs[pr(1)].state, 'OPEN');
  assert.deepEqual(asked(app).filter((x) => x.startsWith('merge')), ['merge 2', 'merge 3']);
  await app.until(`${ROWS}.some((r) => /^Change 1 other screens changed/.test(r))`, 'the reason on its row');
  // Each check ran in a worktree of its own, removed after it.
  const left = execFileSync('git', ['worktree', 'list'], { cwd: path.join(app.dir, 'repos', 'demo') }).toString();
  assert.doesNotMatch(left, /oma-visual/);
});

flow('a PR whose screens could not be compared is checked twice, then held for the user\'s own answer, and the others merge', {
  repos: ['demo'],
  gh: {
    prs: {
      // Its screen check fails before it compares anything.
      [pr(1)]: open({ head: 'hold-1', files: ['src/app.css'] }),
      // Its package.json cannot be read: not "no screen check".
      [pr(2)]: open({ head: 'hold-2', files: ['src/app.css'] }),
      // A screen with no baseline yet, and nothing else.
      [pr(3)]: open({ head: 'hold-3', files: ['src/app.css'] }),
      [pr(4)]: open({ files: ['src/main/x.ts'] }),
    },
  },
}, async (app) => {
  const runs = path.join(app.dir, 'visual-runs.txt');
  const fails = `require('fs').appendFileSync(${JSON.stringify(runs)}, 'x'); process.exit(1);\n`;
  const fresh = "const fs = require('fs'); fs.mkdirSync('test-results/visual', { recursive: true }); fs.writeFileSync('test-results/visual/menu-dark-new.png', 'x'); process.exit(1);\n";
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'hold-1', { 'src/app.css': 'a { }\n', 'visual.js': fails }) });
  await app.ghPr(pr(2), { headOid: visualBranch(app, 'hold-2', { 'src/app.css': 'b { }\n', 'package.json': '{ "scripts": ' }) });
  await app.ghPr(pr(3), { headOid: visualBranch(app, 'hold-3', { 'src/app.css': 'c { }\n', 'visual.js': fresh }) });
  // The check folder of another app that is still running (this test's own process) is not this app's to clear: PR #536.
  const other = path.join(os.tmpdir(), 'oma-visual', String(process.pid), 'demo-9-1');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'f.txt'), 'x');
  try {
    // Away: nobody answers for the user.
    await app.click('#away-btn');
    await app.until("!document.querySelector('#away-pop').hidden && !!document.querySelector('#away-on')", 'the Away popover');
    await app.click('#away-on');
    await app.until("window.ide.call('state').then((s) => !!s.away?.on)", 'Away on');
    await queueAll(app, 4);
    // Five checks one after the other, each in a worktree of its own: every step is waited for by itself, so one that hangs
    // is named, and a busy PC does not have to do all of them in the time of one (T-0897).
    const ran = () => (fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8') : '');
    await waitFor(() => ran(), 'the first check of the first PR');
    await waitFor(() => ran().length > 1, 'its second check');
    await app.until(leftQueue(1), 'the first PR held');
    await app.until(leftQueue(2), 'the second PR held');
    await app.until(mergedCount(1), 'the third PR merged');
    await app.until(mergedCount(2), 'the fourth PR merged');
    assert.equal(fs.readFileSync(runs, 'utf8'), 'xx', 'the check ran twice');
    assert.ok(fs.existsSync(path.join(other, 'f.txt')), 'the other app\'s folder is still there');
    let s = await app.state();
    const left = (n) => s.mergeQueue.find((e) => e.prUrl === pr(n))?.left;
    assert.equal(left(1)?.why, 'visualError');
    assert.equal(left(1)?.detail, 'failed before comparing');
    assert.equal(left(2)?.why, 'visualError');
    assert.equal(left(2)?.detail, 'package.json could not be read');
    assert.deepEqual(asked(app).filter((x) => x.startsWith('merge')), ['merge 3', 'merge 4']);
    await app.until(`${ROWS}.some((r) => /^Change 1 screens not compared/.test(r))`, 'the reason on its row');
    // One card each, the user's own to answer; Away leaves them open.
    const cards = () => s.decisions.filter((d) => d.status === 'pending' && d.mergeHold);
    assert.deepEqual(cards().map((d) => d.title).sort(), ['Screens of #1 "Change 1" could not be compared. Merge anyway?', 'Screens of #2 "Change 2" could not be compared. Merge anyway?']);
    assert.deepEqual(cards()[0].options.map((o) => o.label), ['Merge anyway', 'Keep held']);
    assert.ok(cards().every((d) => d.userOnly));
    const updates = async () => await app.evaluate("return await window.ide.call('e2e:told')");
    let told = await updates();
    assert.ok(told.some((u) => /Change 3" was merged; new screens with no baseline picture: menu-dark/.test(u)), told.join('\n'));
    // Nothing says the held PRs merged.
    assert.ok(!told.some((u) => /Change [12]" was merged/.test(u)), told.join('\n'));
    await app.evaluate(`${RUN} ${RUN} return 1;`);
    s = await app.state();
    assert.equal(cards().length, 2);
    assert.equal(app.gh().prs[pr(1)].state, 'OPEN');
    assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
    // "Keep held": the second stays out. "Merge anyway": the first merges without the screen check, on the base as it is now.
    const card = (n) => cards().find((d) => d.mergeHold.prUrl === pr(n)).id;
    await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(card(2))}, 'Keep held'); return 1;`);
    await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(card(1))}, 'Merge anyway'); return 1;`);
    await app.until(mergedCount(3), 'the first PR merged on the user\'s word');
    assert.equal(fs.readFileSync(runs, 'utf8'), 'xx', 'not checked again');
    assert.deepEqual(asked(app).filter((x) => x.startsWith('merge')), ['merge 3', 'merge 4', 'merge 1']);
    told = await updates();
    assert.ok(told.some((u) => /Change 1" was merged; its screens were not compared \(the user said to merge it anyway\)/.test(u)), told.join('\n'));
    s = await app.state();
    assert.equal(cards().length, 0);
    assert.equal(left(2)?.why, 'visualError');
    assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
  } finally {
    fs.rmSync(path.dirname(other), { recursive: true, force: true });
  }
});

flow('the e2e files of what a PR changes run on what would merge: a failing flow goes to its Worker, a run that could not start is held for the user', {
  repos: ['demo'],
  gh: { prs: { [pr(1)]: open({ head: 'e2e-1', files: ['src/main/x.ts'] }), [pr(2)]: open({ head: 'e2e-2', files: ['src/main/x.ts'] }), [pr(3)]: open({ head: 'e2e-3', files: ['src/main/x.ts'] }) } },
}, async (app) => {
  // The repository has the script (T-0570); each branch's stand-in for it ends as a real run would.
  const pkg = JSON.stringify({ name: 'demo', scripts: { 'e2e:affected': 'node e2e.js' } });
  fs.writeFileSync(path.join(app.dir, 'repos', 'demo', 'package.json'), pkg);
  const runs = path.join(app.dir, 'e2e-runs.txt');
  const ran = (n, more) => `require('fs').appendFileSync(${JSON.stringify(runs)}, '${n}:' + process.env.OMA_E2E_BASE + ' '); ${more}\n`;
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'e2e-1', { 'package.json': pkg, 'e2e.js': ran(1, "console.log('✖ the chat opens (test/e2e/chat.e2e.mjs:3)'); process.exit(1);") }) });
  // The second has a real commit again once the queue takes the base in, so its tests find it after "Merge anyway".
  const second = (name, more) => visualBranch(app, name, { 'package.json': pkg, 'e2e.js': ran(2, "console.error('e2e:affected could not run: the build failed'); process.exit(3);"), ...more });
  await app.ghPr(pr(2), { headOid: second('e2e-2', {}), afterUpdate: { headOid: second('e2e-2-updated', { 'base.txt': 'taken in' }) } });
  await app.ghPr(pr(3), { headOid: visualBranch(app, 'e2e-3', { 'package.json': pkg, 'e2e.js': ran(3, 'process.exit(0);') }) });
  await queueAll(app, 3);
  // Three runs one after the other, each waited for by itself (T-0897).
  await app.until(leftQueue(1), 'the first PR back with its Worker');
  await app.until(leftQueue(2), 'the second PR held');
  await app.until(mergedCount(1), 'the third PR merged');
  // Each ran once, told what the change is measured from.
  assert.equal(fs.readFileSync(runs, 'utf8'), '1:origin/main 2:origin/main 3:origin/main ');
  let s = await app.state();
  const left = (n) => s.mergeQueue.find((e) => e.prUrl === pr(n))?.left;
  // A failing flow: like a failing test, back to the PR's Worker with the end of the output.
  assert.deepEqual([left(1)?.why, left(1)?.detail], ['tests', 'npm run e2e:affected']);
  const wid = task(s, 'Change 1').workerId;
  await app.until(`return (await window.ide.call('worker:log', ${JSON.stringify(wid)})).items.some((x) => x.text.includes('The merge queue handed the merge back'));`, 'the failed flow with its Worker');
  // A run that could not start: held, with one card that only the user answers.
  assert.equal(left(2)?.why, 'e2eError');
  assert.match(left(2)?.detail, /could not run its files \(exit 3\): e2e:affected could not run: the build failed/);
  await app.until(`${ROWS}.some((r) => /^Change 2 e2e could not run/.test(r))`, 'the reason on its row');
  const cards = () => s.decisions.filter((d) => d.status === 'pending' && d.mergeHold);
  assert.deepEqual(cards().map((d) => [d.title, d.mergeHold.kind, d.userOnly, d.options.map((o) => o.label)]), [['The e2e files of #2 "Change 2" could not be run. Merge anyway?', 'e2e', true, ['Merge anyway', 'Keep held']]]);
  assert.deepEqual(asked(app).filter((x) => x.startsWith('merge')), ['merge 3']);
  // "Merge anyway": it merges after its tests and build, without the e2e files.
  await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(cards()[0].id)}, 'Merge anyway'); return 1;`);
  await app.until(mergedCount(2), 'the second PR merged on the user\'s word');
  assert.equal(fs.readFileSync(runs, 'utf8').split('2:').length - 1, 1, 'its e2e files not run again');
  const told = await app.evaluate("return await window.ide.call('e2e:told')");
  assert.ok(told.some((u) => /Change 2" was merged; its e2e files were not run on what merged \(the user said to merge it anyway\)/.test(u)), told.join('\n'));
  s = await app.state();
  assert.equal(cards().length, 0);
  assert.equal(app.gh().prs[pr(1)].state, 'OPEN');
});

flow('a PR put back with the same content does not run its tests again, also after a restart, and its step says so (T-0880)', {
  own: true,
  repos: ['demo'], gh: { prs: { [pr(1)]: open({ head: 'reuse-1', files: ['src/app.css'] }) } },
}, async (app) => {
  const at = (name) => JSON.stringify(path.join(app.dir, name));
  const pkg = JSON.stringify({ name: 'demo', scripts: { test: 'node t.js', 'e2e:visual': 'node visual.js' } });
  fs.writeFileSync(path.join(app.dir, 'repos', 'demo', 'package.json'), pkg);
  // The first comparison finds another screen changed; the next one passes once the flow lets it end.
  const visual = `const fs = require('fs');
if (!fs.existsSync(${at('second')})) { fs.mkdirSync('test-results/visual', { recursive: true }); fs.writeFileSync('test-results/visual/board-dark-actual.png', 'x'); process.exit(1); }
const i = setInterval(() => { if (fs.existsSync(${at('go')})) clearInterval(i); }, 50);
`;
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'reuse-1', { 'src/app.css': 'a { }\n', 'package.json': pkg, 't.js': `require('fs').appendFileSync(${at('runs.txt')}, 'x');\n`, 'visual.js': visual }) });
  await app.say(one(1));
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open')", 'the PR open');
  const id = task(await app.state(), 'Change 1').id;
  const inLine = (what) => app.until(`await window.ide.call('pr:check'); await window.ide.call('mq:add', ['${id}']); return (await window.ide.call('state')).mergeQueue.some((e) => e.taskId === '${id}' && !e.left);`, what);
  await inLine('the PR in line');
  await app.until("return (await window.ide.call('state')).mergeQueue.some((e) => e.left?.why === 'visual')", 'held by its screens, after its tests passed');
  assert.equal(fs.readFileSync(path.join(app.dir, 'runs.txt'), 'utf8'), 'x');
  await app.restart();
  fs.writeFileSync(path.join(app.dir, 'second'), '');
  await inLine('the PR back in line');
  await app.until(`${RUN} return / Tests · reused Compare screens · /.test(${HEAD});`, 'the tests taken from the first run while its screens are compared');
  fs.writeFileSync(path.join(app.dir, 'go'), '');
  await app.until(mergedCount(1), 'the PR merged');
  assert.equal(fs.readFileSync(path.join(app.dir, 'runs.txt'), 'utf8'), 'x', 'the tests did not run again');
});

flow('build only: a PR merges without its tests and e2e files, a failing build still goes to its Worker, and full runs the tests again', {
  repos: ['demo'],
  gh: { prs: { [pr(1)]: open({ head: 'bo-1', files: ['src/main/x.ts'] }), [pr(2)]: open({ head: 'bo-2', files: ['src/main/x.ts'] }) } },
}, async (app) => {
  // Every script fails but the build, which fails only on the second branch (T-0659).
  const pkg = JSON.stringify({ name: 'demo', scripts: { test: 'node no.js', 'e2e:affected': 'node no.js', build: 'node build.js' } });
  fs.writeFileSync(path.join(app.dir, 'repos', 'demo', 'package.json'), pkg);
  const files = (code) => ({ 'package.json': pkg, 'no.js': 'process.exit(1);\n', 'build.js': `process.exit(${code});\n` });
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'bo-1', files(0)) });
  // The base is taken into the second after the first merged: a real commit again.
  await app.ghPr(pr(2), { headOid: visualBranch(app, 'bo-2', files(1)), afterUpdate: { headOid: visualBranch(app, 'bo-2-updated', { ...files(1), 'base.txt': 'taken in' }) } });
  const left = async (n) => (await app.state()).mergeQueue.find((e) => e.prUrl === pr(n))?.left;
  const queued = "return (await window.ide.call('state')).mergeQueue";
  /** Back in line as its row's button does it, once its Worker's turn on the failure is over. */
  const again = async (n) => {
    const id = task(await app.state(), `Change ${n}`).id;
    await app.until(`await window.ide.call('mq:add', ['${id}']); return !(await window.ide.call('state')).mergeQueue.find((e) => e.taskId === '${id}')?.left;`, `#${n} back in line`);
  };
  // By default the failing tests hold both.
  await queueAll(app, 2);
  await app.until(`${queued}.filter((e) => e.left?.why === 'tests').length === 2`, 'both held by their tests');
  await app.evaluate("await window.ide.call('e2e:mergeChecks', 'build', null); return 1;");
  await again(1);
  await again(2);
  await app.until(mergedCount(1), 'the first PR merged on its build');
  await app.until(`${queued}.some((e) => e.left?.why === 'build')`, 'the second held by its build');
  assert.deepEqual([(await left(2))?.why, (await left(2))?.detail], ['build', 'npm run build']);
  const told = await app.evaluate("return await window.ide.call('e2e:told')");
  assert.ok(told.some((u) => /Change 1" was merged; its tests, e2e files and screens were not checked on what merged/.test(u)), told.join('\n'));
  // Back to full: the tests hold it again.
  await app.evaluate("await window.ide.call('e2e:mergeChecks', 'full', null); return 1;");
  await again(2);
  await app.until(`${queued}.some((e) => e.left?.why === 'tests')`, 'the second held by its tests again');
});

flow('a test run that does not end is tried once more, then a card names it and asks, and "Try again" merges the PR (T-0674)', {
  own: true,
  repos: ['demo'], env: { OMA_CHECK_LIMIT_MS: '5000' },
  gh: { prs: { [pr(1)]: open({ head: 'slow-1', files: ['a.txt'] }), [pr(2)]: open({ head: 'slow-2', files: ['b.txt'] }) } },
}, async (app) => {
  const pkg = JSON.stringify({ name: 'demo', scripts: { test: 'node t.js' } });
  fs.writeFileSync(path.join(app.dir, 'repos', 'demo', 'package.json'), pkg);
  const runs = (n) => path.join(app.dir, `runs-${n}.txt`);
  const count = (n) => fs.readFileSync(runs(n), 'utf8').length;
  const script = (n, more) => `const fs = require('fs'); fs.appendFileSync(${JSON.stringify(runs(n))}, 'x'); ${more}\n`;
  // The first hangs in its first two runs; the second fails.
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'slow-1', { 'package.json': pkg, 't.js': script(1, `if (fs.readFileSync(${JSON.stringify(runs(1))}, 'utf8').length < 3) { console.log('test/slow.test.js still running'); setInterval(() => {}, 1000); }`) }) });
  await app.ghPr(pr(2), { headOid: visualBranch(app, 'slow-2', { 'package.json': pkg, 't.js': script(2, "console.log('boom'); process.exit(1);") }) });
  await queueAll(app, 2);
  // Two runs that are stopped at their limit (5 s each), one after the other, and a third one: more than the usual wait on a busy PC.
  await app.until(`${RUN} return (await window.ide.call('state')).mergeQueue.filter((e) => e.left).length === 2;`, 'both out of the queue', 60_000);
  assert.deepEqual([count(1), count(2)], [2, 1], 'the one that hung ran twice, the one that failed once');
  let s = await app.state();
  const cards = () => s.decisions.filter((d) => d.status === 'pending' && d.mergeHold);
  assert.deepEqual(cards().map((d) => [d.title, d.mergeHold.kind, d.userOnly, d.options.map((o) => o.label)]), [['The checks of #1 "Change 1" did not finish twice. What next?', 'unfinished', true, ['Try again', 'Hand to its Worker']]]);
  assert.match(cards()[0].detail, /Stuck file: test.slow.test.js/);
  // The answer is still open after a restart, and nothing is tried meanwhile.
  const file = path.join(app.home, 'data', 'state.json');
  await waitFor(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).decisions.some((d) => d.status === 'pending' && d.mergeHold); } catch { return false; } }, 'The card was never saved');
  await app.restart();
  await app.evaluate(`${RUN} ${RUN} return 1;`);
  s = await app.state();
  assert.equal(cards().length, 1);
  assert.equal(count(1), 2);
  await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(cards()[0].id)}, 'Try again'); return 1;`);
  await app.until(mergedCount(1), 'the first PR merged at the third run');
  assert.equal(count(1), 3);
  s = await app.state();
  assert.equal(cards().length, 0);
  assert.equal(app.gh().prs[pr(2)].state, 'OPEN');
});

flow('after a build-only merge the full tests run once by themselves: cut off by a quit they run again, and a failure makes one repair task (T-0675)', {
  own: true,
  repos: ['demo'], env: { OMA_FULL_RUN_QUIET_MS: '0' },
  gh: { prs: { [pr(1)]: open({ head: 'fr-1', files: ['a.txt'] }) } },
}, async (app) => {
  const repo = path.join(app.dir, 'repos', 'demo');
  const runs = path.join(app.dir, 'full-runs.txt');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.invalid', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const ran = () => (fs.existsSync(runs) ? fs.readFileSync(runs, 'utf8').trim().split(/\s+/) : []);
  // The tests of main hang in their first run (they end by themselves once the flow is over) and fail in the next; the build passes.
  const pkg = JSON.stringify({ name: 'demo', scripts: { test: 'node t.js', build: 'node b.js' } });
  const files = {
    'package.json': pkg, 'b.js': 'process.exit(0);\n',
    't.js': `const fs = require('fs'); const sha = require('child_process').execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
fs.appendFileSync(${JSON.stringify(runs)}, sha + ' ');
if (fs.readFileSync(${JSON.stringify(runs)}, 'utf8').trim().split(' ').length < 2) { setTimeout(() => process.exit(1), 60000); setInterval(() => { if (!fs.existsSync(${JSON.stringify(runs)})) process.exit(1); }, 500); }
else { console.log('✖ adds two numbers (1.2ms)'); process.exit(1); }`,
  };
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(repo, f), text);
  git('add', '-A');
  git('commit', '-q', '-m', 'tests');
  git('push', '-q', 'origin', 'main');
  const tip = git('rev-parse', 'main');
  await app.ghPr(pr(1), { headOid: visualBranch(app, 'fr-1', { ...files, 'a.txt': 'a' }) });
  await app.evaluate("await window.ide.call('e2e:mergeChecks', 'build', null); return 1;");
  await app.say(one(1));
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the PR is open');
  await app.until(`await window.ide.call('pr:check'); return window.ide.call('mq:add', ['${task(await app.state(), 'Change 1').id}']).then(() => true, () => false);`, 'the PR in the queue');
  await app.until(mergedCount(1), 'the PR merged on its build');
  await waitFor(() => ran().length === 1, 'The full run never started');
  // Quit as the installer asks for it: a killed app would leave the hanging tests behind, holding its DevTools port.
  await app.once(['--quit-for-update'], { beside: true });
  await waitFor(() => !fs.existsSync(path.join(app.home, 'data', 'running.json')), 'The app never quit');
  await app.restart();
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.title.startsWith('Fix the full test run on main'));", 'the repair task');
  assert.deepEqual(ran(), [tip, tip], 'cut off once, then run to its end, on the default branch as it is on GitHub');
  const fixes = async () => (await app.state()).tasks.filter((x) => x.title.startsWith('Fix the full test run'));
  const [fix] = await fixes();
  for (const has of ['- adds two numbers', `"Change 1" (${pr(1)})`, tip]) assert.ok(fix.prompt.includes(has), `${has}\n${fix.prompt}`);
  const said = `The full tests of demo failed, so ${fix.id} was created to fix them (${tip.slice(0, 7)})`;
  await app.until(`return (await window.ide.call('state')).chat.filter((c) => c.text === ${JSON.stringify(said)}).length === 1;`, 'the line in the chat');
  // Nothing more after another start: the commit had its run, and the checks are full again.
  const file = path.join(app.home, 'data', 'state.json');
  await waitFor(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).fullRuns.demo.failure.taskId === fix.id; } catch { return false; } }, 'The result was never saved');
  await app.restart();
  await app.evaluate(`${RUN} return 1;`);
  assert.deepEqual([(await fixes()).length, ran().length], [1, 2]);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).mergePolicy.some((p) => p.checks === 'build' && p.repo === null), true, 'the other repositories under "*" keep build only');
});
