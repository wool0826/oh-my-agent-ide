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
  assert.deepEqual(await app.evaluate("const b = document.querySelector('#chat-ins .prmerge.wait'); return [b.getAttribute('aria-disabled'), b.dataset.tip, getComputedStyle(b).opacity];"), ['true', 'Merge opens once the PR is approved', '0.45']);
  await app.click('#chat-ins .prmerge.wait');
  assert.equal(await app.evaluate("!!document.querySelector('#chat-ins .prmerge.sure')"), false);
  // Approved: the same button opens.
  await app.ghPr(url, { reviewDecision: 'APPROVED' });
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('#chat-ins .prmerge:not(.wait)')", 'the Merge button');
  await app.click('#chat-ins .prmerge');
  await app.until("!!document.querySelector('#chat-ins .prmerge.sure')", 'the question before merging');
  await app.click('#chat-ins .prmerge.sure');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.prState === 'MERGED') && (await window.ide.call('state'));", 'the PR merged');
  assert.equal(task(s, 'Add a line').prState, 'MERGED');
  assert.ok(app.gh().calls.some((c) => c.startsWith(`pr merge ${url} --squash`)));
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
  // The Worker's Tasks list names them on the task's line, in the same order (T-0287); the chips are in its Summary.
  const wid = (await app.state()).tasks[0].workerId;
  await app.click(`#side [data-action="open-worker"][data-id="${wid}"]`);
  await app.until(`[...document.querySelectorAll('#wk-ins .ins-tasks .tli small a[data-href*="/pull/"]')].map((a) => a.textContent).join('|') === '#1|#2|#3'`, 'the three PRs on the task line of the Tasks list');
  await app.click('#wk-ins .ins-tasks .tli');
  await app.until(`${chips('#ws-sum .sum-task .rsec-prs')} === '1 Open|2 Merged|3 Closed'`, 'the same chips in the Summary the row opens');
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

flow('a bundle across repositories is merged in the order its tasks were made', { repos: ['api', 'web'] }, async (app) => {
  const pr = (repo) => `https://github.com/o/${repo}/pull/1`;
  const one = (repo, title) => `@fake task ${repo} bundle=rename_field ${title}\n@@fake write README.md # ${repo}\\nRenamed.\n@@fake commit Rename\n@@fake pr ${pr(repo)}\n@@fake result Renamed.`;
  await app.say(`${one('api', 'Rename in the API')}\n${one('web', 'Rename in the web app')}`);
  await app.until("return (await window.ide.call('state')).tasks.filter((x) => x.status === 'pr_open').length === 2;", 'both PRs open');
  await app.evaluate("await window.ide.call('pr:check'); return 1;");
  await app.until("!!document.querySelector('[data-action=\"bundle-merge\"]')", '"Merge 2 in order"');
  assert.match(await app.evaluate("document.querySelector('[data-action=\"bundle-merge\"]').closest('.sect').innerText"), /Across repositories[\s\S]*rename field[\s\S]*api[\s\S]*web/);
  await app.click('[data-action="bundle-merge"]');
  await app.click('[data-action="bundle-merge"]');
  await app.until("return (await window.ide.call('state')).tasks.every((x) => x.prState === 'MERGED');", 'both PRs merged');
  const merges = app.gh().calls.filter((c) => c.startsWith('pr merge')).map((c) => c.replace(/ --match-head-commit \w+$/, ''));
  assert.deepEqual(merges, [`pr merge ${pr('api')} --squash`, `pr merge ${pr('web')} --squash`]);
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

flow('an automation is changed from its card: the form opens filled in, Cancel keeps it, Save updates it', {}, async (app) => {
  await app.evaluate("await window.ide.call('auto:add', 'Check the build\\nand say what broke', { kind: 'daily', time: '09:00', weekdays: false }); return 1;");
  const auto = "return (await window.ide.call('state')).automations[0]";
  const id = (await app.evaluate(auto)).id;
  await app.evaluate("await window.ide.call('auto:toggle', '" + id + "', false); return 1;");
  const before = await app.evaluate(auto);
  await app.click('#ins-rail [data-action="ins-tab"][data-v="auto"]');
  const slot = `#chat-ins .pk[data-pick="${id}"]`;
  await app.until(`!!document.querySelector('${slot}')`, 'the automation in the list');
  await app.click(`${slot} [data-action="pick"]`);
  await app.click(`${slot} [data-action="auto-edit"]`);
  // The form is the card, filled in with what the automation is, and the text has the focus.
  const form = `const f = document.querySelector('${slot} .auto-add'); return f && [f.querySelector('#auto-prompt-e').value, f.querySelector('#auto-time-e').value, f.dataset.kind, document.activeElement?.id];`;
  assert.deepEqual(await app.evaluate(form), ['Check the build\nand say what broke', '09:00', 'daily', 'auto-prompt-e']);
  // The form that adds one stays closed until + is pressed.
  assert.equal(await app.evaluate("document.querySelectorAll('#auto-prompt').length"), 0);
  // Cancel: nothing is saved and the card is back.
  await app.evaluate("document.getElementById('auto-prompt-e').value = 'Thrown away'; return 1;");
  await app.click(`${slot} [data-action="auto-edit-cancel"]`);
  await app.until(`!document.querySelector('${slot} .auto-add') && !!document.querySelector('${slot} [data-action="auto-edit"]')`, 'the card after Cancel');
  assert.deepEqual(await app.evaluate(auto), before);
  // A time that is not one is not saved, and what was typed stays.
  await app.click(`${slot} [data-action="auto-edit"]`);
  await app.evaluate("document.getElementById('auto-prompt-e').value = 'Check the tests\\nand the lint'; document.getElementById('auto-time-e').value = '25:00'; return 1;");
  await app.click(`${slot} [data-action="auto-save"]`);
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.innerText.includes('Write the time as 09:00.'))", 'the toast about the time');
  assert.deepEqual((await app.evaluate(form)).slice(0, 2), ['Check the tests\nand the lint', '25:00']);
  assert.deepEqual(await app.evaluate(auto), before);
  // Save: the text, its name, the time and the weekdays change; it stays switched off and keeps its id.
  await app.evaluate("document.getElementById('auto-time-e').value = '7:30'; return 1;");
  await app.click(`${slot} [data-action="auto-trig"]`);
  await app.until("!!document.querySelector('.menu-item[data-v=\"weekdays\"]')", 'the trigger menu');
  await app.click('.menu-item[data-v="weekdays"]');
  await app.click(`${slot} [data-action="auto-save"]`);
  await app.until(`!document.querySelector('${slot} .auto-add') && (document.querySelector('${slot} .memo')?.innerText ?? '').includes('Weekdays 07:30')`, 'the card after Save');
  const after = await app.evaluate(auto);
  assert.deepEqual([after.id, after.title, after.prompt, after.trigger, after.enabled, after.createdAt],
    [id, 'Check the tests', 'Check the tests\nand the lint', { kind: 'daily', time: '07:30', weekdays: true }, false, before.createdAt]);
  assert.notEqual(after.nextRunAt, before.nextRunAt);
  assert.match(await app.evaluate(`document.querySelector('${slot} .memo').innerText`), /Check the tests[\s\S]*Weekdays 07:30/);
  // To "PR merged": the time gives way to the repository and branch, and the saved trigger has no time.
  await app.click(`${slot} [data-action="auto-edit"]`);
  await app.click(`${slot} [data-action="auto-trig"]`);
  await app.until("!!document.querySelector('.menu-item[data-v=\"merged\"]')", 'the trigger menu');
  await app.click('.menu-item[data-v="merged"]');
  const shown = `const f = document.querySelector('${slot} .auto-add'); const on = (s) => getComputedStyle(f.querySelector(s)).display !== 'none'; return [f.dataset.kind, on('#auto-time-e'), on('[data-action="auto-repo"]'), on('#auto-branch-e')];`;
  assert.deepEqual(await app.evaluate(shown), ['merged', false, true, true]);
  await app.click(`${slot} [data-action="auto-save"]`);
  await app.until("return (await window.ide.call('state')).automations[0].trigger.kind === 'merged'", 'the merged trigger');
  assert.equal((await app.evaluate(auto)).nextRunAt, null);
});

flow('a CI failure on GitHub sets off its automation, up to its limit a day', {
  repos: ['demo'],
  gh: { runs: [{ databaseId: 1, conclusion: 'failure', headBranch: 'main', displayTitle: 'Old', url: 'https://github.com/o/demo/actions/runs/1' }] },
}, async (app) => {
  const run = (id, branch = 'main', conclusion = 'failure') => ({ databaseId: id, conclusion, headBranch: branch, displayTitle: `Run ${id}`, url: `https://github.com/o/demo/actions/runs/${id}` });
  // With none set up the form is open; the trigger menu picks "CI failed", which shows the repository and its branch.
  await app.click('#ins-rail [data-action="ins-tab"][data-v="auto"]');
  await app.until("!!document.getElementById('auto-prompt')", 'the form for a new automation');
  await app.evaluate("document.getElementById('auto-prompt').value = 'Fix CI\\n@fake say CI fixed.'; return 1;");
  await app.click('#chat-ins [data-action="auto-trig"]');
  await app.until("!!document.querySelector('.menu-item[data-v=\"ciFailed\"]')", 'the trigger menu');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.menu .menu-h')].map((h) => h.textContent)"), ['Schedule', 'Event']);
  await app.click('.menu-item[data-v="ciFailed"]');
  assert.deepEqual(await app.evaluate("[document.querySelector('#chat-ins [data-action=\"auto-repo\"]').innerText.trim(), document.getElementById('auto-branch').value, document.getElementById('auto-max').value]"), ['demo', 'main', '3']);
  await app.evaluate("document.getElementById('auto-max').value = '1'; return 1;");
  await app.click('[data-action="auto-add"]');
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
  // At its limit: the next failure waits for tomorrow, and the card says so.
  await app.ghEdit((db) => { db.runs = [run(5), ...db.runs]; });
  await app.evaluate("await window.ide.call('e2e:autoPoll'); return 1;");
  assert.equal((await app.evaluate(auto)).runs.n, 1);
  await app.until("!!document.querySelector('#chat-ins .memo.auto .alimit')", 'the limit line on the card');
  assert.match(await app.evaluate("document.querySelector('#chat-ins .memo.auto').innerText"), /CI failed · main[\s\S]*1\/1/);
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
