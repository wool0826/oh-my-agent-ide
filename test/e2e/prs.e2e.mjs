// End-to-end flows: Pull requests, merges, the automations they fire, and issues handed to the Dispatcher.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const task = (state, title) => state.tasks.find((x) => x.title === title);

flow('a code task opens a PR, which is merged from the app', { repos: ['demo'] }, async (app) => {
  const url = 'https://github.com/o/demo/pull/1';
  await app.say(`@fake task demo Add a line\n@@fake write README.md # Demo\\nA line.\n@@fake commit Add a line\n@@fake pr ${url}\n@@fake result Added the line.`);
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the task with its PR open');
  // Waiting for a review: the button is there, dimmed, says when it opens, and a click does nothing.
  await app.ghPr(url, { reviewDecision: 'REVIEW_REQUIRED' });
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('#chat-ins .prmerge.wait')", 'the Merge button, not ready yet');
  assert.deepEqual(await app.evaluate("const b = document.querySelector('#chat-ins .prmerge.wait'); return [b.getAttribute('aria-disabled'), b.dataset.tip, getComputedStyle(b).opacity];"), ['true', 'Waiting: approval', '0.45']);
  // What it waits for is also a pill beside it, without hovering (T-0546).
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .prmerge.wait + .mwait')?.innerText"), 'Waiting: approval');
  await app.click('#chat-ins .prmerge.wait');
  assert.equal(await app.evaluate("!!document.querySelector('#chat-ins .prmerge.sure')"), false);
  // Approved: the same button opens.
  await app.ghPr(url, { reviewDecision: 'APPROVED' });
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('#chat-ins .prmerge:not(.wait)')", 'the Merge button');
  assert.equal(await app.evaluate("!!document.querySelector('#chat-ins .mwait')"), false, 'no reason once it can merge');
  await app.click('#chat-ins .prmerge');
  await app.until("!!document.querySelector('#chat-ins .prmerge.sure')", 'the question before merging');
  await app.click('#chat-ins .prmerge.sure');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.prState === 'MERGED') && (await window.ide.call('state'));", 'the PR merged');
  assert.equal(task(s, 'Add a line').prState, 'MERGED');
  assert.ok(app.gh().calls.some((c) => c.startsWith(`pr merge ${url} --squash`)));
});

flow('new commits after a merged PR open a follow-up task linked to it; a question opens none (T-0426)', { repos: ['demo'] }, async (app) => {
  const url = 'https://github.com/o/demo/pull/1';
  const next = 'https://github.com/o/demo/pull/2';
  const state = "(await window.ide.call('state'))";
  await app.say(`@fake task demo Chip memory\n@@fake write README.md # Demo\\nA line.\n@@fake commit Add a line\n@@fake pr ${url}\n@@fake result Added the line.`);
  await app.until(`return ${state}.tasks.some((x) => x.status === 'pr_open');`, 'the task with its PR open');
  await app.ghPr(url, { state: 'MERGED' });
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until(`return ${state}.tasks[0]?.prState === 'MERGED';`, 'the PR merged');
  // A question makes no commit: no task is opened or reopened for it.
  await app.evaluate("await window.ide.call('worker:send', 'W-01', 'Which file changed?\\n@fake say README.md', []); return 1;");
  await app.until("window.ide.call('worker:log', 'W-01').then((l) => l.items.some((x) => x.from === 'worker' && x.text === 'README.md'))", 'the answer');
  await app.until(`const s = ${state}; return s.workers[0].status === 'idle' && s.tasks.length === 1 && s.tasks[0].prState === 'MERGED';`, 'one task, still merged');
  // New work with a commit: a follow-up of its own, with its own PR and result card; the merged task keeps its PR.
  await app.evaluate(`await window.ide.call('worker:send', 'W-01', ${JSON.stringify(`Show memory on the chip too\n@fake write README.md # Demo\\nA line.\\nMemory.\n@fake commit Show memory\n@fake pr ${next}\n@fake result Added memory.`)}, []); return 1;`);
  const s = await app.until(`const s = ${state}; return s.tasks.find((x) => x.id === 'T-0002')?.status === 'pr_open' && s;`, 'the follow-up with its PR open');
  const [parent, f] = s.tasks;
  assert.deepEqual([f.title, f.parentId, f.workerId, f.prUrl, f.kind, f.repo], ['Show memory on the chip too', 'T-0001', 'W-01', next, 'code', 'demo']);
  assert.deepEqual([parent.prUrl, parent.prState, parent.summary], [url, 'MERGED', 'Added the line.']);
  assert.deepEqual(s.workers[0].taskIds, ['T-0001', 'T-0002']);
  assert.ok(s.chat.some((c) => c.sub === 'handout' && c.ref === 'T-0002' && c.text === 'W-01 opened T-0002 "Show memory on the chip too", a follow-up to T-0001'), 'the follow-up line in the chat');
  assert.ok(s.chat.some((c) => c.kind === 'result' && c.ref === 'T-0002'), 'its own result card');
});

flow('every PR of a task is a chip with where it stands, open first, the open one with its Merge button (T-0266)', { repos: ['demo'] }, async (app) => {
  const pr = (n) => `https://github.com/o/demo/pull/${n}`;
  await app.ghPr(pr(2), { state: 'MERGED' });
  await app.ghPr(pr(3), { state: 'CLOSED' });
  await app.say(`@fake task demo Add a line\n@@fake write README.md # Demo\\nA line.\n@@fake commit Add a line\n@@fake pr ${pr(1)}\n@@fake result Added the line, after ${pr(3)} and ${pr(2)}. https://claude.ai/artifact/abc`);
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the task with its PR open');
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  const chips = (root) => `[...document.querySelectorAll('${root} .prs .prchip')].map((a) => a.dataset.href.split('/').pop() + ' ' + (a.querySelector('.pill')?.textContent ?? '')).join('|')`;
  await app.until(`${chips('#chat-thread .attach .rsec-prs')} === '1 Open|2 Merged|3 Closed'`, 'the three PRs, open first, each with its state');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .attach .rsec-prs .zl').textContent"), 'PRs 3');
  // Drawn once the PR's readiness is read, which can come a redraw after the chips.
  await app.until("!!document.querySelector('#chat-thread .attach .rsec-prs .pru .prchip[data-href$=\"/1\"] + .prst .prmerge')", 'Merge beside the open one');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .attach .rsec-prs .prmerge').length"), 1, 'none on the PRs no task opened');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .attach .rsec-links .zl').textContent"), 'Links 1');
  // The room at each end of a chip: as much after the number as before the icon, less after a state pill (T-0729).
  assert.deepEqual(await app.evaluate(`const chips = [...document.querySelectorAll('#chat-thread .attach .rsec-prs .prchip')];
    const room = (a) => { const box = a.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(a); const all = [...r.getClientRects()]; return [Math.min(...all.map((x) => x.left)) - box.left, box.right - Math.max(...all.map((x) => x.right))].map(Math.round).join(' '); };
    const look = () => chips.map((a) => room(a) + (a.scrollWidth > a.clientWidth ? ' clipped' : ''));
    const read = look(); chips[0].querySelector('.pill').remove(); return [read, look()[0]];`), [['8 4', '8 4', '8 4'], '8 8']);
  // The Worker's Tasks list names them on the task's line, in the same order (T-0287).
  const wid = (await app.state()).tasks[0].workerId;
  await app.click(`#side [data-action="open-worker"][data-id="${wid}"]`);
  await app.until(`[...document.querySelectorAll('#wk-ins .ins-tasks .tli small a[data-href*="/pull/"]')].map((a) => a.textContent).join('|') === '#1|#2|#3'`, 'the three PRs on the task line of the Tasks list');
});

flow('Merge in a thread scrolled up asks in place, and once confirmed never reads "Merge" again', { repos: ['demo'] }, async (app) => {
  const url = 'https://github.com/o/demo/pull/4';
  await app.say(`@fake task demo Add a line\n@@fake write README.md # Demo\\nA line.\n@@fake commit Add a line\n@@fake pr ${url}\n@@fake result Added the line.`);
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the task with its PR open');
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  const btn = '#chat-thread .prmerge';
  await app.until(`!!document.querySelector('${btn}:not(.wait)')`, 'the Merge button in the thread');
  const long = Array.from({ length: 10 }, (_, i) => `@fake say Answer ${i + 1}: ${'a long line of text that takes room. '.repeat(6)}`);
  await app.say(long.join('\n'));
  await app.until("document.querySelectorAll('#chat-thread .bub.ai').length >= 10", 'the answers after the result');
  // The reader scrolls up to the result: its button in the middle of the thread, far from the end.
  const where = `const th = document.querySelector('#chat-thread'); const b = document.querySelector('${btn}'); return [th.scrollTop, Math.round(b.getBoundingClientRect().top), th.scrollHeight - th.scrollTop - th.clientHeight > 80];`;
  await app.evaluate(`document.querySelector('${btn}').scrollIntoView({ block: 'center' }); return 1;`);
  const before = await app.evaluate(where);
  assert.equal(before[2], true, 'scrolled up, away from the end');
  // Every label the button has from here on.
  await app.evaluate(`window.__labels = []; new MutationObserver(() => { const t = document.querySelector('${btn}')?.textContent; if (t && t !== window.__labels.at(-1)) window.__labels.push(t); }).observe(document.querySelector('#chat-thread'), { subtree: true, childList: true, characterData: true }); return 1;`);
  await app.press(btn);
  await app.until(`!!document.querySelector('${btn}.sure')`, 'the question before merging');
  const after = await app.evaluate(where);
  assert.ok(after[0] === before[0] && Math.abs(after[1] - before[1]) <= 2 && after[2], `the thread and the button stay where they were: ${before} → ${after}`);
  await app.press(`${btn}.sure`);
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.prState === 'MERGED');", 'the PR merged');
  const labels = await app.evaluate('window.__labels');
  assert.equal(labels[0], 'Merge it?');
  assert.ok(!labels.slice(1).includes('Merge'), `after the question the button never says Merge again: ${labels.join(' → ')}`);
});

flow("a PR's line keeps the height of its chip in every state of its merge (T-0882)", { repos: ['demo'] }, async (app) => {
  const pr = (n) => `https://github.com/o/demo/pull/${n}`;
  const check = (conclusion) => [conclusion ? { name: 'test', status: 'COMPLETED', conclusion } : { name: 'test', status: 'IN_PROGRESS' }];
  const ready = { reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', checks: check('SUCCESS') };
  // Every part of a line as high as the chip, in the chat's cards and the inbox's rows; in the chat, where all fit on
  // one line, also on the chip's centre, and the line no higher than the chip.
  const same = async (state, oneLine = true) => assert.deepEqual(await app.evaluate(`const box = (e) => { const b = e.getBoundingClientRect(); return [b.height, (b.top + b.bottom) / 2]; };
    const off = (a, b) => Math.abs(a - b) > .5;
    return [...document.querySelectorAll('.rsec-prs .prs')].flatMap((r) => {
      const [h, mid] = box(r.querySelector('.prchip')), chat = ${oneLine} && !!r.closest('#chat-thread');
      return [...r.querySelectorAll('.prst > *'), ...(chat ? [r] : [])].filter((e) => off(box(e)[0], h) || (chat && off(box(e)[1], mid))).map((e) => e.className + ' "' + e.textContent + '" ' + box(e) + ' beside ' + [h, mid]);
    });`), [], state);
  for (const n of [1, 2, 3]) await app.ghPr(pr(n), { ...ready, ...(n === 2 ? { afterUpdate: { checks: check() } } : {}) });
  await app.say([1, 2, 3].map((n) => `@fake task demo Change ${n}\n@@fake write file${n}.txt ${n}\n@@fake commit Change ${n}\n@@fake pr ${pr(n)}\n@@fake result Changed ${n}.`).join('\n'));
  await app.until("await window.ide.call('pr:check'); return document.querySelectorAll('#chat-thread .prmerge:not(.wait)').length === 3;", 'the three Merge buttons');
  await same('ready');
  await app.click('#chat-thread .prmerge');
  await app.until("!!document.querySelector('#chat-thread .prmerge.sure')", 'the question before merging');
  await same('asked');
  await app.ghPr(pr(1), { reviewDecision: 'REVIEW_REQUIRED' });
  await app.ghPr(pr(2), { checks: check() });
  await app.ghPr(pr(3), { reviewDecision: 'REVIEW_REQUIRED', checks: check() });
  await app.until("await window.ide.call('pr:check'); return document.querySelectorAll('#chat-thread .prmerge.wait').length === 3;", 'the three PRs waiting');
  await same('waiting for approval and checks');
  // One merges, the next takes the base in and waits for its checks, the last is in line behind it.
  for (const n of [1, 2, 3]) await app.ghPr(pr(n), ready);
  await app.until("await window.ide.call('pr:check'); return document.querySelector('[data-action=\"pr-merge-all\"]')?.textContent === 'Merge 3';", '"Merge 3" in the sidebar');
  await app.click('[data-action="pr-merge-all"]');
  await app.click('[data-action="pr-merge-all"]');
  await app.until("await window.ide.call('mq:run'); return document.querySelector('#chat-thread .prmerge.going + .mwait')?.textContent === '#2 in line' && document.querySelectorAll('#chat-thread .prmerge').length === 2;", 'one merged, one at its checks, one in line');
  await same('merged, checks and in line');
  // The largest text, where the lines may wrap: still one height.
  await app.evaluate("await window.ide.call('settings:save', { fontSize: 20 }); return 1;");
  await app.until("parseFloat(getComputedStyle(document.querySelector('#chat-thread .prchip')).fontSize) > 16", 'the largest text');
  await same('the largest text', false);
});

flow('"Merge N" merges every ready PR from the sidebar', { repos: ['demo'] }, async (app) => {
  const one = (n) => `@fake task demo Change ${n}\n@@fake write file${n}.txt ${n}\n@@fake commit Change ${n}\n@@fake pr https://github.com/o/demo/pull/${n}\n@@fake result Changed ${n}.`;
  await app.say(`${one(1)}\n${one(2)}`);
  await app.until("return (await window.ide.call('state')).tasks.filter((x) => x.status === 'pr_open').length === 2;", 'both PRs open');
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('[data-action=\"pr-merge-all\"]')", '"Merge 2" in the sidebar');
  assert.equal(await app.evaluate("document.querySelector('[data-action=\"pr-merge-all\"]').textContent"), 'Merge 2');
  await app.click('[data-action="pr-merge-all"]');
  await app.click('[data-action="pr-merge-all"]');
  await app.until("return (await window.ide.call('state')).tasks.every((x) => x.prState === 'MERGED');", 'both PRs merged');
});

flow('a merged PR fires the automation set for merges', { repos: ['demo'] }, async (app) => {
  await app.evaluate("await window.ide.call('auto:add', 'After a merge\\n@fake say The automation ran.', { kind: 'merged' }); return 1;");
  await app.say('@fake task demo Small change\n@@fake write a.txt a\n@@fake commit Small change\n@@fake pr https://github.com/o/demo/pull/9\n@@fake result Changed.');
  await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'pr_open');", 'the PR open');
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('#chat-ins .prmerge')", 'the Merge button');
  await app.click('#chat-ins .prmerge');
  await app.click('#chat-ins .prmerge.sure');
  await app.until("document.querySelector('#chat-thread').innerText.includes('The automation ran.')", "the automation's turn in the chat");
});

flow('a CI failure on GitHub sets off its automation, up to its limit a day', {
  repos: ['demo'],
  gh: { runs: [{ databaseId: 1, conclusion: 'failure', headBranch: 'main', displayTitle: 'Old', url: 'https://github.com/o/demo/actions/runs/1' }] },
}, async (app) => {
  const run = (id, branch = 'main', conclusion = 'failure') => ({ databaseId: id, conclusion, headBranch: branch, displayTitle: `Run ${id}`, url: `https://github.com/o/demo/actions/runs/${id}` });
  await app.evaluate("await window.ide.call('auto:add', 'Fix CI\\n@fake say CI fixed.', { kind: 'ciFailed', repo: 'demo', branch: 'main' }, 1); return 1;");
  const auto = "return (await window.ide.call('state')).automations[0]";
  await app.until("return (await window.ide.call('state')).automations[0]?.trigger.kind === 'ciFailed'", 'the automation in the list');
  const made = await app.evaluate(auto);
  assert.deepEqual([made.trigger, made.maxPerDay], [{ kind: 'ciFailed', repo: 'demo', branch: 'main' }, 1]);
  // The first look only takes note: the failure already there does not set it off.
  await app.evaluate("await window.ide.call('e2e:autoPoll'); await window.ide.call('e2e:autoPoll'); return 1;");
  assert.ok(app.gh().calls.some((c) => c.startsWith('run list')), 'gh run list was asked');
  assert.equal((await app.evaluate(auto)).lastRunAt, null);
  // A new failure on main sets it off (one on another branch, or a pass, does not), told which run it was.
  await app.ghEdit((db) => { db.runs = [run(4, 'dev'), run(3, 'main', 'success'), run(2), ...db.runs]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  await app.until("document.querySelector('#chat-thread').innerText.includes('CI fixed.')", "the automation's turn in the chat");
  const fired = await app.evaluate(auto);
  assert.deepEqual(fired.runs?.n, 1);
  assert.match(await app.evaluate("document.querySelector('#chat-thread').innerText"), /actions\/runs\/2/);
  // At its limit: the next failure waits for tomorrow.
  await app.ghEdit((db) => { db.runs = [run(5), ...db.runs]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  assert.equal((await app.evaluate(auto)).runs.n, 1);
});

flow('a new PR comment by someone else and a new security alert set off their automations (T-0341)', {
  repos: ['demo'],
  gh: { login: 'me', comments: [], alerts: [{ number: 1, state: 'open', html_url: 'https://github.com/o/demo/security/dependabot/1' }] },
}, async (app) => {
  const comment = (id, login, type = 'User') => ({ id, body: `Comment ${id}\nmore`, html_url: `https://github.com/o/demo/pull/7#issuecomment-${id}`, user: { login, type } });
  await app.evaluate("await window.ide.call('auto:add', 'Answer it\\n@fake say Comment handled.', { kind: 'prComment', repo: 'demo' }); await window.ide.call('auto:add', 'Check it\\n@fake say Alert handled.', { kind: 'securityAlert', repo: 'demo' }); return 1;");
  const autos = "return (await window.ide.call('state')).automations.map((a) => [a.trigger.kind, a.lastRunAt])";
  // The first look only takes note.
  await app.evaluate("await window.ide.call('e2e:autoPoll'); await window.ide.call('e2e:autoPoll'); return 1;");
  assert.ok(app.gh().calls.some((c) => c.startsWith('api repos/o/demo/issues/comments?')), 'the comments were asked');
  assert.ok(app.gh().calls.some((c) => c.startsWith('api repos/o/demo/dependabot/alerts?')), 'the alerts were asked');
  assert.deepEqual(await app.evaluate(autos), [['prComment', null], ['securityAlert', null]]);
  // The user's own comment and a bot's do not set it off; someone else's does, with who wrote it.
  await app.ghEdit((db) => { db.comments = [comment(11, 'me'), comment(12, 'ci-bot[bot]', 'Bot')]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  assert.deepEqual(await app.evaluate(autos), [['prComment', null], ['securityAlert', null]]);
  await app.ghEdit((db) => { db.comments = [comment(13, 'alice'), ...db.comments]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  await app.until("document.querySelector('#chat-thread').innerText.includes('Comment handled.')", "the PR comment automation's turn");
  assert.ok((await app.evaluate("document.querySelector('#chat-thread').innerText")).includes('New PR comment https://github.com/o/demo/pull/7#issuecomment-13 by @alice ("Comment 13")'));
  // A new open alert sets off its own.
  await app.ghEdit((db) => { db.alerts = [{ number: 2, state: 'open', html_url: 'https://github.com/o/demo/security/dependabot/2', dependency: { package: { name: 'lodash' } }, security_advisory: { severity: 'high', summary: 'Prototype pollution' } }, ...db.alerts]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  await app.until("document.querySelector('#chat-thread').innerText.includes('Alert handled.')", "the security alert automation's turn");
  assert.ok((await app.evaluate("document.querySelector('#chat-thread').innerText")).includes('Security alert https://github.com/o/demo/security/dependabot/2 ("high · lodash: Prototype pollution")'));
});

flow('an issue of a repository is handed to the Dispatcher', {
  repos: ['demo'],
  gh: { issues: [{ number: 12, title: 'Tax is rounded twice', url: 'https://github.com/o/demo/issues/12', labels: [{ name: 'bug' }], updatedAt: '2026-11-20T00:00:00Z' }] },
}, async (app) => {
  await app.click('button[data-v="repo"]');
  await app.click('#repo-main [data-action="repo-select"]');
  await app.until("!!document.querySelector('[data-action=\"issue-assign\"]')", 'the issue with its Assign button');
  assert.match(await app.evaluate("document.querySelector('.mini.issue').innerText"), /#12 Tax is rounded twice[\s\S]*bug/);
  await app.click('[data-action="issue-assign"]');
  await app.until("document.querySelector('#chat-thread').innerText.includes('Work on issue #12: Tax is rounded twice')", 'the message in the chat');
});

flow('the result card opens its changes in one click and runs its task again (T-0546)', { repos: ['demo'] }, async (app) => {
  const url = 'https://github.com/o/demo/pull/1';
  await app.say(`@fake task demo Add a line\n@@fake write README.md # Demo\\nA line.\n@@fake commit Add a line\n@@fake pr ${url}\n@@fake result Added the line.`);
  const card = '#chat-thread .attach[data-src^="card:"]';
  await app.until(`!!document.querySelector('${card} .rsec-foot .rdiff')`, 'the Changes button on the card');
  const x = task(await app.state(), 'Add a line');
  // Its Worker's, with how many files the branch changed; then run again, before reply and bookmark.
  const n = x.changedFiles.length;
  assert.deepEqual(await app.evaluate(`const b = document.querySelector('${card} .rdiff'); return [b.dataset.id, b.getAttribute('aria-label'), b.dataset.tip, b.innerText.trim()];`), [x.workerId, `Changed files: ${n}`, `Changed files: ${n}`, String(n)]);
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${card} .rsec-foot button')].map((b) => b.dataset.action).slice(0, 3)`), ['open-worker', 'cmp-changes', 'res-rerun']);
  // One click: the Worker's Changes tab.
  await app.click(`${card} .rdiff`);
  await app.until("document.querySelector('#ws-tab-changes')?.getAttribute('aria-selected') === 'true' && !document.querySelector('#ws-diff').hidden", "the Worker's Changes tab");
  // Back in the chat, Run again now makes the same request a new task.
  await app.click('#views [data-v="chat"]');
  await app.until(`!!document.querySelector('${card} [data-action="res-rerun"]')?.offsetParent`, 'the card again');
  await app.click(`${card} [data-action="res-rerun"]`);
  const again = await app.until(`return (await window.ide.call('state')).tasks.find((t) => t.rerunOf === '${x.id}');`, 'the rerun');
  assert.equal(again.prompt, x.prompt);
});
