// End-to-end flows: Workers and their tasks: hand-outs, results, failures, slots, compaction and what is typed for each.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const task = (state, title) => state.tasks.find((x) => x.title === title);
const DEC = '#chat-tray .dec';
const answer = (val) => `${DEC} [data-action="answer"][data-val="${val}"]`;

flow('a Worker is compacted before its next task, not when its task finishes', {}, async (app) => {
  await app.say('@fake task - Write the release notes\n@@fake tokens 120000\n@@fake result Wrote the release notes.');
  await app.until("!!document.querySelector('#chat-thread .attach[data-task] [data-action=\"reply\"]')", 'the first result');
  let s = await app.state();
  const first = task(s, 'Write the release notes');
  assert.equal(first.status, 'done');
  // Finished with a large context: left as it is, so a follow-up still has all of it.
  assert.equal(s.workers.find((w) => w.id === first.workerId).contextTokens, 120000);
  assert.doesNotMatch(await app.workerLog(first.workerId), /Compact/);
  // The next task on the same Worker: compacted first, then the task message goes out.
  await app.say('@fake task - Polish the release notes\n@@fake result Polished the release notes.');
  await app.until("document.querySelectorAll('#chat-thread .attach[data-task] [data-action=\"reply\"]').length === 2", 'the second result');
  s = await app.state();
  const second = task(s, 'Polish the release notes');
  assert.equal(second.workerId, first.workerId, 'the same Worker took it');
  assert.equal(second.status, 'done');
  const log = await app.workerLog(first.workerId);
  const at = (re) => log.search(re);
  // The conversation shows the task as given, then the compaction, then the work on it.
  assert.ok(at(/Compacting the conversation \(120K\)/) > at(/\[Task T-0002\]/), log);
  assert.ok(at(/Compacted the conversation \(120K → 30K\)/) < at(/RESULT: Polished/), log);
  assert.equal(s.workers.find((w) => w.id === first.workerId).contextTokens, 30000);
  assert.ok(!s.workers.find((w) => w.id === first.workerId).compactingSince, 'no compaction left under way');
});

flow('a URL in a result is a short link on the card and a link in its words', {}, async (app) => {
  await app.say('@fake task - Publish notes\n@@fake result Published [Release notes](https://claude.ai/artifact/abc123), see https://claude.ai/artifact/abc123 today.');
  await app.until("!!document.querySelector('#chat-thread .attach .rsec-links a[data-href=\"https://claude.ai/artifact/abc123\"]')", 'the artifact link on the result card');
  // The links, then the icon-only conversation, run again, reply and bookmark buttons, named by their labels.
  const card = await app.evaluate("[...document.querySelectorAll('#chat-thread .attach :is(.rsec-links, .rsec-foot) :is(a, button)')].map((a) => a.innerText || a.getAttribute('aria-label')).join('|')");
  assert.match(card, /^Release notes ↗\|Open W-\d+ conversation\|Run again now\|Reply\|Bookmark$/);
  // Its zones in order, the empty one (files) left out; the links zone is labelled and names the link's host.
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-thread .attach > .rsec')].map((z) => z.className)"), ['rsec rsec-head', 'rsec rsec-body', 'rsec rsec-links', 'rsec rsec-foot']);
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-thread .attach .rsec-links :is(.zl, small)')].map((e) => e.innerText)"), ['Links 1', 'claude.ai']);
  // In the words, the Markdown link reads its title and the bare URL is a link too.
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .attach .sm').innerText"), 'Published Release notes, see https://claude.ai/artifact/abc123 today.');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .attach .sm a[data-action=\"open-url\"]').length"), 2);
  await app.until("!!document.querySelector('#chat-ins .res .rsec-links a[data-href=\"https://claude.ai/artifact/abc123\"]')", 'the artifact link on the inbox row');
});

flow('a click on a link opens it whatever is selected, a drag over it selects, and its menu opens or copies it', {}, async (app) => {
  const url = 'https://claude.ai/artifact/abc123';
  await app.say(`@fake task - Publish notes\n@@fake result Published [Release notes](${url}), see ${url} today.`);
  const onCard = `#chat-thread .attach .rsec-links a[data-href="${url}"]`, inWords = '#chat-thread .attach .sm a:last-of-type';
  await app.until(`!!document.querySelector('${onCard}')`, 'the artifact link on the result card');
  const opened = () => app.evaluate("return (await window.ide.call('e2e:opened')).filter((o) => o[0] === 'open:external').map((o) => o[1]);");
  const copied = () => app.evaluate('return window.__copied;');
  await app.evaluate('window.__copied = []; navigator.clipboard.writeText = (s) => { window.__copied.push(s); return Promise.resolve(); }; return 1;');
  // Words selected earlier stay selected when the press lands where nothing can be selected: the link still opens,
  // and what was selected is not copied a second time.
  await app.evaluate("getSelection().selectAllChildren(document.querySelector('#chat-thread .attach .sm')); return 1;");
  await app.press(onCard);
  await app.until("return (await window.ide.call('e2e:opened')).some((o) => o[0] === 'open:external')", 'the link opened with words selected elsewhere');
  assert.deepEqual(await opened(), [url]);
  await app.until("String(getSelection()) === ''", 'the selection cleared after the link opened');
  assert.deepEqual(await copied(), []);
  // A press that slips a pixel or two is still a click.
  await app.drag(inWords, 2);
  await app.until("return (await window.ide.call('e2e:opened')).filter((o) => o[0] === 'open:external').length === 2", 'the link opened by a press that moved a little');
  assert.deepEqual(await copied(), []);
  // A drag across the link's own words selects and copies them; it opens nothing.
  await app.drag(inWords, 60, { steps: 6 });
  await app.until('window.__copied.length === 1', 'the dragged words copied');
  assert.ok(url.includes((await copied())[0]) && (await copied())[0].length > 2, `part of the link's words: ${await copied()}`);
  assert.equal((await opened()).length, 2);
  // The link's menu: open it, or copy its address.
  const item = (action) => `#ctxmenu:not([hidden]) [data-action="${action}"][data-href="${url}"]`;
  await app.press(onCard, { button: 'right' });
  await app.until(`!!document.querySelector('${item('open-url')}') && !!document.querySelector('${item('copy-url')}')`, 'the link menu');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#ctxmenu .menu-item')].map((b) => b.innerText.trim())"), ['Open in browser', 'Copy link']);
  await app.click(item('copy-url'));
  await app.until('window.__copied.length === 2 && document.querySelector("#ctxmenu").hidden', 'the address copied and the menu closed');
  assert.equal((await copied())[1], url);
  await app.press(inWords, { button: 'right' });
  await app.until(`!!document.querySelector('${item('open-url')}')`, 'the menu on a link in the words');
  await app.click(item('open-url'));
  await app.until("return (await window.ide.call('e2e:opened')).filter((o) => o[0] === 'open:external').length === 3", 'the link opened from its menu');
});

flow('an artifact a report names below its RESULT line reaches the card, the inbox and the Worker', {}, async (app) => {
  const art = 'https://claude.ai/artifact/2hL4515n1HmJCSDrwV96T7';
  await app.say(`@fake task - Audit the UI\n@@fake result Wrote the UI audit.\n@@fake link https://example.com/notes\n@@fake body 아티팩트: ${art}`);
  await app.until(`!!document.querySelector('#chat-thread .attach .rsec-links a[data-href="${art}"]')`, 'the artifact link on the result card');
  assert.match(await app.evaluate("[...document.querySelectorAll('#chat-thread .attach :is(.rsec-links, .rsec-foot) :is(a, button)')].map((a) => a.innerText || a.getAttribute('aria-label')).join('|')"), /^example\.com ↗\|Artifact ↗\|Open W-\d+ conversation\|Run again now\|Reply\|Bookmark$/);
  await app.until(`!!document.querySelector('#chat-ins .res .rsec-links a[data-href="${art}"]')`, 'the artifact link on the inbox row');
  const t = task(await app.state(), 'Audit the UI');
  assert.equal(t.summary, 'Wrote the UI audit.');
  assert.deepEqual(t.links, ['https://example.com/notes', art]);
  // The Worker list names them, its side panel links them, and its conversation shows the LINK line as a link.
  await app.click('button[data-v="worker"]');
  assert.match(await app.evaluate("document.querySelector('#wk-list .wrow').innerText"), /Wrote the UI audit\. · example\.com Artifact/);
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until(`!!document.querySelector('#wk-ins .ins-tasks .tli a[data-href="${art}"]')`, 'the artifact link under its tasks');
  await app.until("!!document.querySelector('.bub.wk .rep-l a[data-href=\"https://example.com/notes\"]')", 'the LINK line as a link in the conversation');
});

flow('an old artifact the report only mentions stays off the result card (T-0263)', {}, async (app) => {
  const made = 'https://claude.ai/artifact/NewDraft22', old = 'https://claude.ai/artifact/OldDraft11';
  await app.say(`@fake task - Second draft\n@@fake result Published the second draft.\n@@fake link ${made}\n@@fake body 이전 아티팩트(${old})는 건드리지 않았습니다.`);
  await app.until(`!!document.querySelector('#chat-thread .attach .rsec-links a[data-href="${made}"]')`, 'the new artifact on the result card');
  assert.deepEqual(await app.evaluate("[...document.querySelectorAll('#chat-thread .attach .rsec-links a')].map((a) => a.dataset.href)"), [made]);
  assert.deepEqual(task(await app.state(), 'Second draft').links, [made]);
});

flow('a failed turn fails its task', {}, async (app) => {
  await app.say('@fake task - Break\n@@fake say Trying\n@@fake fail The build is broken');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'failed') && (await window.ide.call('state'));", 'a failed task');
  assert.equal(task(s, 'Break').status, 'failed');
});

flow('a Worker whose turn failed is listed as stopped with an error, says where it stopped, and Continue reopens its task', {}, async (app) => {
  await app.say('@fake task - Break\n@@fake steps Read the code | Build it | Report\n@@fake step 1\n@@fake fail The build is broken');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'failed') && (await window.ide.call('state'));", 'a failed task');
  const t = task(s, 'Break');
  // The failed turn left the Worker idle; the sidebar, the chat and the Worker list still say it failed.
  assert.equal(s.workers.find((w) => w.id === t.workerId).status, 'idle');
  await app.until("!!document.querySelector('#side [data-sec=\"err\"] .row')", 'the Worker under "Stopped with an error"');
  // In the chat, the row of its request's card needs the user: the task, the step it stopped at and why, and Continue as an
  // icon; the task's and its Worker's ids are in the name's tooltip (T-0695).
  const FAILED = '#chat-thread .hand.one .hrow-l';
  await app.until(`!!document.querySelector('${FAILED} [data-action="worker-continue"]')`, 'the failure row with Continue');
  assert.deepEqual(await app.evaluate(`const r = document.querySelector('${FAILED} .hrow'), p = r.querySelector('.pill'); return [r.querySelector('b').textContent, r.querySelector('small').textContent, p.textContent, p.dataset.tone];`),
    ['Break', 'Stopped at 1/3 · Build it · The build is broken', 'Needs attention', 'danger']);
  assert.deepEqual(await app.evaluate(`return document.querySelector('${FAILED} .hrow b').dataset.tip.split('\\n').slice(0, 2);`), [`${t.id} Break`, `${t.workerId} · general`]);
  await app.click('button[data-v="worker"]');
  const row = await app.evaluate("document.querySelector('#wk-list .wrow').innerText");
  // More rows than fit keep their height: the list scrolls.
  assert.equal(await app.evaluate("const r = document.querySelector('#wk-list .wrow'), l = r.parentElement, h = r.offsetHeight; for (let i = 0; i < 40; i++) { const c = r.cloneNode(true); c.classList.add('fx-row'); l.append(c); } const same = r.offsetHeight === h && l.scrollHeight > l.clientHeight; l.querySelectorAll('.fx-row').forEach((c) => c.remove()); return same;"), true, 'rows not squeezed');
  assert.match(row, /Failed/);
  // The Worker's id is on the line above, once.
  assert.equal(row.match(/W-\d+/g).length, 1);
  assert.match(row, /general · Stopped at 1\/3 · Build it · The build is broken/);
  assert.doesNotMatch(row, /Idle|just now ago/);
  assert.match(await app.evaluate("document.querySelector('#wk-list .vhead small').innerText"), /^1 failed$/);
  // Continue is a button beside the row's own, and sends the Worker on: the task is reopened and finishes.
  assert.equal(await app.evaluate("!!document.querySelector('#wk-list [data-action=\"select-worker\"] [data-action=\"worker-continue\"]')"), false);
  await app.click('#wk-list [data-action="worker-continue"]');
  const done = await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done') && (await window.ide.call('state'));", 'the task done after Continue');
  assert.equal(done.tasks.length, 1);
  await app.until("!document.querySelector('#side [data-sec=\"err\"] .row') && !document.querySelector('#wk-list [data-action=\"worker-continue\"]')", 'the failure mark gone');
});

flow('a message to a Worker stays with it: its end is a row in the chat and a result in the inbox; forward sends messages on to the Dispatcher until turned off', {}, async (app) => {
  await app.say('@fake task - Polish\n@@fake result First pass.');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'done') && (await window.ide.call('state'));", 'the task done');
  const wid = task(s, 'Polish').workerId;
  const updates = "(await window.ide.call('e2e:updates'))";
  await app.until(`return !(await window.ide.call('state')).dispatcher.busy && ${updates}.length === 0`, 'the Dispatcher done with the first result');
  // Written to the Worker: nothing goes to the Dispatcher, and the end leaves it one line that wakes nothing.
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(wid)}, 'One more.\\n@fake result Second pass.', []); return 1;`);
  await app.until(`return ${updates}.some((u) => u.startsWith('The user worked with ${wid} directly:') && u.includes('Second pass'))`, 'the quiet line for the Dispatcher');
  assert.deepEqual((await app.evaluate(`return ${updates}`)).length, 1);
  await app.until(`!!document.querySelector('#chat-thread .evrow[data-ev="direct"]')`, 'the result as a row in the chat');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .attach').length"), 1);
  await app.until("document.querySelectorAll('#chat-ins .res').length === 2", 'both results in the inbox');
  // Forward on: the message goes to the Dispatcher too, its end wakes it, and Forward stays on (T-0550).
  await app.click('button[data-v="worker"]');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until("document.querySelector('#ws-input')?.offsetParent !== null", "the Worker's composer");
  await app.click('#ws-fwd');
  assert.equal(await app.evaluate("document.querySelector('#ws-fwd').getAttribute('aria-pressed')"), 'true');
  await app.evaluate("const el = document.querySelector('#ws-input'); el.value = 'Last one.\\n@fake result Third pass.'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ws-form').requestSubmit(); return 1;");
  await app.until("!!document.querySelector('#ws-thread .bub.me .bub-via')", 'the forwarded message marked');
  assert.equal(await app.evaluate("document.querySelector('#ws-fwd').getAttribute('aria-pressed')"), 'true');
  await app.until(`return (await window.ide.call('state')).chat.some((c) => c.kind === 'result' && !c.ev && c.text.includes('Third pass'))`, 'a result card for the forwarded turn');
  await app.until(`return ${updates}.length === 0`, 'the Dispatcher woke and took the news');
});

flow('the Worker composer names the question its text answers, and its × sends the text as a message instead', {}, async (app) => {
  await app.say('@fake task - Pick a side\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.status === 'pending')", 'the question');
  await app.click('button[data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]')", 'the Worker row');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  const CHIP = "document.getElementById('ws-answer')";
  await app.until(`!${CHIP}.hidden && ${CHIP}.querySelector('span').innerText === 'Which side?'`, 'the answer chip naming the question');
  await app.click('#ws-answer [data-action="dec-as-message"]');
  await app.until(`${CHIP}.hidden && !!document.querySelector('#ws-tray [data-action="dec-answer-it"]')`, 'no chip, and Answer it in the tray head');
  assert.match(await app.evaluate("document.querySelector('#ws-input').placeholder"), /W-\d+/, 'a normal message goes to the Worker');
  await app.evaluate("const el = document.querySelector('#ws-input'); el.value = 'Not yet.'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ws-form').requestSubmit(); return 1;");
  await app.until("!!document.querySelector('#ws-thread .bub.me')", 'the text sent as a message');
  assert.equal((await app.state()).decisions.filter((d) => d.status === 'pending').length, 1);
  await app.click('#ws-tray [data-action="dec-answer-it"]');
  await app.until(`!${CHIP}.hidden`, 'the chip back');
});

flow('with one slot, the second task waits and starts when the first ends', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - First\n@@fake permission npm run one\n@@fake result One.\n@fake task - Second\n@@fake permission npm run two\n@@fake result Two.');
  await app.until(`!!document.querySelector('${DEC}')`, "the first task's permission card");
  let s = await app.state();
  assert.equal(task(s, 'Second').status, 'queued');
  assert.equal(task(s, 'Second').queueReason, 'slot');
  // The queue says how full the slots are, the task's place in line and what starts it.
  const side = await app.evaluate("document.querySelector('#side').innerText");
  assert.match(side, /1\/1 slots/);
  assert.match(side, /next, when a slot frees/);
  assert.equal(await app.evaluate("document.querySelector('#side .q-row.next .q-pos')?.textContent"), '1');
  assert.equal(await app.evaluate("document.querySelectorAll('#side .q-slots i').length + ':' + document.querySelectorAll('#side .q-slots i.on').length"), '1:1');
  // It waits with no Worker yet (T-0146): its row opens its waiting card, with no Worker selected.
  assert.equal(task(s, 'Second').workerId, null);
  assert.equal(s.workers.length, 1);
  await app.click('#side .q-row [data-action="open-queued"]');
  await app.until("(document.querySelector('#wk-ins .qcard')?.innerText ?? '').includes('Second') && !!document.querySelector('#side .q-row.sel')", 'the waiting card of Second');
  await app.click('button[data-v="chat"]');
  await app.click(answer('allow'));
  // The first finishes, the second takes the slot and asks in its turn.
  await app.until(`(document.querySelector('${DEC}')?.innerText ?? '').includes('npm run two')`, "the second task's permission card");
  await app.click(answer('allow'));
  s = await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done') && (await window.ide.call('state'));", 'both tasks done');
  assert.equal(s.tasks.length, 2);
});

flow('the queue moves with Alt+arrows, P, the row menu and a drag, and the free slot goes to the new first', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - First\n@@fake permission npm run one\n@@fake result One.\n@fake task - B\n@@fake result B.\n@fake task - C\n@@fake result C.\n@fake task - D\n@@fake result D.');
  await app.until(`!!document.querySelector('${DEC}')`, "the first task's permission card");
  const ORDER = "[...document.querySelectorAll('#side .q-line .q-row')].map((r) => r.querySelector('b').textContent + (r.classList.contains('pinned') ? '*' : '')).join(' ')";
  const order = (want, what) => app.until(`(${ORDER}) === ${JSON.stringify(want)}`, `${what}: ${want}`);
  await order('B C D', 'B, C and D in line');
  const s = await app.state();
  const id = (title) => task(s, title).id;
  const row = (title) => `#side .q-row[data-id="${id(title)}"]`;
  // Alt+Up on the focused row moves it one place up, and the focus stays on it; P pins it.
  await app.evaluate(`document.querySelector('${row('D')} .row-main').focus(); return 1;`);
  await app.key('ArrowUp', 'ArrowUp', 38, 1);
  await order('B D C', 'D one place up');
  await app.until(`document.activeElement?.closest('.q-row')?.dataset.id === '${id('D')}'`, 'the focus still on D');
  await app.key('KeyP', 'p', 80);
  await order('D* B C', 'D pinned');
  // The row menu: start next puts C first of all, pinned as D was ahead of it.
  await app.click(`${row('C')} [data-action="queue-menu"]`);
  await app.until("!document.querySelector('#ctxmenu').hidden && document.querySelectorAll('#ctxmenu .menu-item').length === 4", 'the queue menu');
  await app.click('#ctxmenu [data-action="queue-move"][data-v="next"]');
  await order('C* D* B', 'C started next');
  // Dragged below the last row, D leaves the pinned ones.
  const dy = await app.evaluate(`const a = document.querySelector('${row('D')}').getBoundingClientRect(), b = document.querySelector('${row('B')}').getBoundingClientRect(); return Math.round(b.bottom - 3 - (a.top + a.height / 2));`);
  await app.drag(`${row('D')} .row-main`, 0, { dy, steps: 6, ready: "!document.getElementById('q-drop')?.hidden" });
  await order('C* B D', 'D dropped at the end');
  // Ctrl+/ lists the queue's keys.
  await app.key('Slash', '/', 191, 2);
  await app.until("(document.querySelector('#dlg .keys')?.innerText ?? '').includes('Row menu')", "the queue's keys in the list");
  await app.click('#dlg [data-action="keys-close"]');
  // The slot goes to C, then B, then D.
  await app.click(answer('allow'));
  const done = await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done') && (await window.ide.call('state'));", 'every task done');
  const at = (title) => Date.parse(task(done, title).finishedAt);
  assert.ok(at('C') <= at('B') && at('B') <= at('D'), `finished C ${at('C')}, B ${at('B')}, D ${at('D')}`);
  assert.equal(done.tasks.some((x) => x.queueRank != null || x.queuePinned), false);
});

flow('held tasks wait for the user: a row button, the row menu and Start all held start them (T-0400)', {}, async (app) => {
  await app.say(['A', 'B', 'C', 'D'].map((x) => `@fake task - hold=1 Held ${x}\n@@fake result ${x}.`).join('\n'));
  let s = await app.until("return (await window.ide.call('state')).tasks.length === 4 && (await window.ide.call('state'));", 'four tasks');
  assert.deepEqual(s.tasks.map((x) => [x.status, x.held, x.workerId]), s.tasks.map(() => ['queued', true, null]));
  assert.equal(s.workers.length, 0);
  const id = (title) => task(s, title).id;
  const row = (title) => `#side .q-row[data-id="${id(title)}"]`;
  // Each row says how it starts and carries its start button; the heading starts them all.
  await app.until(`(document.querySelector('${row('Held A')}')?.innerText ?? '').includes('manual start')`, 'a held row');
  assert.equal(await app.evaluate(`document.querySelectorAll('#side .q-row [data-action="queue-start"]').length`), 4);
  assert.equal(await app.evaluate(`document.querySelector('${row('Held A')} [data-action="queue-start"]').getAttribute('aria-label')`), 'Start: Held A');
  assert.ok(await app.evaluate(`!!document.querySelector('#side h4 [data-action="queue-start"][data-id="*"]')`));
  // The row menu starts one.
  await app.click(`${row('Held C')} [data-action="queue-menu"]`);
  await app.until("!document.querySelector('#ctxmenu').hidden && !!document.querySelector('#ctxmenu [data-action=\"queue-start\"]')", 'the queue menu with Start');
  await app.click('#ctxmenu [data-action="queue-start"]');
  await app.until(`window.ide.call('state').then((s) => s.tasks.find((x) => x.id === '${id('Held C')}').status === 'done')`, 'C started and done');
  // Its row button starts another.
  await app.click(`${row('Held A')} [data-action="queue-start"]`);
  await app.until(`window.ide.call('state').then((s) => s.tasks.find((x) => x.id === '${id('Held A')}').status === 'done')`, 'A started and done');
  s = await app.state();
  assert.deepEqual([task(s, 'Held B').held, task(s, 'Held D').held], [true, true]);
  // Start all held starts the rest.
  await app.click('#side h4 [data-action="queue-start"][data-id="*"]');
  await app.until("window.ide.call('state').then((s) => s.tasks.every((x) => x.status === 'done' && !x.held))", 'every task done');
  await app.until(`!document.querySelector('#side [data-action="queue-start"]')`, 'no start button left');
});

flow('a result runs again at the back of the queue, Undo takes it out, and edit or duplicate puts it in the composer', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - First\n@@fake result One.');
  await app.until("!!document.querySelector('#chat-ins .res[data-ctx=\"result\"]')", 'the result of First');
  await app.say('@fake task - Hold\n@@fake permission npm run hold\n@@fake result Held.');
  await app.until(`!!document.querySelector('${DEC}')`, "Hold's permission card: the one slot is taken");
  let s = await app.state();
  const first = task(s, 'First');
  const res = `#chat-ins .res[data-task="${first.id}"]`;
  // On focus Run again and its menu float over the row; its time stays, under the title.
  await app.evaluate(`document.querySelector('${res}').focus(); return 1;`);
  await app.until(`getComputedStyle(document.querySelector('${res} .row-acts')).opacity === '1'`, 'the buttons over the row');
  assert.ok(await app.evaluate(`!!document.querySelector('${res} .rmeta time') && !document.querySelector('${res} .res-t time')`), 'the time is not on the line under the title');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${res} .row-acts button')].map((b) => b.getAttribute('aria-label'))`), ['Run again now', 'More', 'Clear']);
  // Run again now: a new task with the same request, last in line; Undo cancels it.
  await app.click(`${res} [data-action="res-rerun"]`);
  s = await app.until(`return (await window.ide.call('state')).tasks.some((x) => x.rerunOf === '${first.id}') && (await window.ide.call('state'));`, 'the rerun');
  const again = s.tasks.find((x) => x.rerunOf === first.id);
  assert.equal(again.status, 'queued');
  assert.equal(again.prompt, first.prompt);
  await app.until(`(document.querySelector('#toasts')?.innerText ?? '').includes('${again.id} added to the queue')`, 'the queued toast');
  await app.click('#toasts .toast .toast-act');
  await app.until(`return (await window.ide.call('state')).tasks.find((x) => x.id === '${again.id}')?.status === 'cancelled';`, 'the rerun cancelled');
  await app.until(`(document.querySelector('#toasts')?.innerText ?? '').includes('${again.id} cancelled')`, 'the undone toast');
  // Duplicate: the chip names a new Worker; its ✕ takes the untouched request out with it.
  await app.click(`${res} [data-action="res-menu"]`);
  await app.until("!document.querySelector('#ctxmenu').hidden && document.querySelectorAll('#ctxmenu .menu-item').length === 4", 'the result menu');
  await app.click('#ctxmenu [data-action="res-duplicate"]');
  await app.until("(document.querySelector('#chat-reply')?.innerText ?? '').includes('New Worker')", 'the duplicate chip');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), first.prompt);
  assert.equal(await app.evaluate("document.querySelector('#chat-reply [data-action=\"reply-cancel\"]').getAttribute('aria-label')"), 'Cancel the duplicate');
  await app.click('#chat-reply [data-action="reply-cancel"]');
  assert.equal(await app.evaluate("document.querySelector('#chat-reply').hidden + ':' + document.querySelector('#chat-input').value"), 'true:');
  // Edit and run again: the edited text is the new request, on the Worker that ran it.
  await app.click(`${res} [data-action="res-menu"]`);
  await app.click('#ctxmenu [data-action="res-rerun-edit"]');
  await app.until(`(document.querySelector('#chat-reply')?.innerText ?? '').includes('${first.id} run again')`, 'the rerun chip');
  await app.evaluate("const i = document.querySelector('#chat-input'); i.value = '@fake result Edited.'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.click('#chat-send');
  s = await app.until(`return (await window.ide.call('state')).tasks.filter((x) => x.rerunOf === '${first.id}').length === 2 && (await window.ide.call('state'));`, 'the edited rerun');
  const edited = s.tasks.filter((x) => x.rerunOf === first.id).at(-1);
  assert.equal(edited.prompt, '@fake result Edited.');
  assert.equal(await app.evaluate("document.querySelector('#chat-reply').hidden"), true);
  // The slot frees, and the edited rerun goes to First's Worker.
  await app.click(answer('allow'));
  s = await app.until(`return (await window.ide.call('state')).tasks.find((x) => x.id === '${edited.id}')?.status === 'done' && (await window.ide.call('state'));`, 'the edited rerun done');
  assert.equal(s.tasks.find((x) => x.id === edited.id).workerId, first.workerId);
});

const pausedState = () => {
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  return JSON.stringify({
    version: 1, counters: { task: 1, worker: 1 },
    workers: [{ id: 'W-01', title: 'Held work', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status: 'idle', statusText: '', contextTokens: 0, taskIds: ['T-0001'], createdAt: at(60), lastActiveAt: at(5), knowledge: '' }],
    tasks: [{ id: 'T-0001', title: 'Held work', prompt: 'Do it.', kind: 'code', repo: 'demo', workerId: 'W-01', status: 'paused', steps: [{ title: 'Read', doneAt: at(30) }, { title: 'Write', doneAt: null }], branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at(60), updatedAt: at(5), finishedAt: null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null }],
    chat: [{ id: 'c1', ts: at(60), kind: 'event', sub: 'handout', ref: 'T-0001', text: 'Gave T-0001 to W-01' }],
  });
};

flow('a paused task shows the pause icon and Paused in the sidebar, the Workers list and its hand-out (T-0563)', { repos: ['demo'], files: { get 'data/state.json'() { return pausedState(); } } }, async (app) => {
  const mark = (sel) => `[...document.querySelectorAll('${sel} svg use')].map((u) => u.getAttribute('href')).filter((h) => h.startsWith('#g-')).join()`;
  await app.until("!!document.querySelector('#chat-thread .hand')", 'the hand-out');
  // The mark is the pause icon the app has already.
  assert.ok(await app.evaluate("const g = document.getElementById('g-pause'); return !!g && g.innerHTML === document.getElementById('e-pause').innerHTML;"));
  // One task is one row with no heading (T-0695): it says Paused, with the pause icon and no spinner.
  assert.deepEqual(await app.evaluate(`return [document.querySelectorAll('#chat-thread .hrow').length, !!document.querySelector('#chat-thread .hand-h'), document.querySelector('#chat-thread .hrow .pill').textContent, ${mark('#chat-thread .hrow')}, !!document.querySelector('#chat-thread .hrow .ic.run')];`), [1, false, 'Paused', '#g-pause', false]);
  await app.until(`${mark('#side .row-main[data-id="W-01"]')} === '#g-pause'`, 'the icon in the left sidebar', undefined, mark('#side .row-main[data-id="W-01"]'));
  // Its steps are in the paused colour, and the current one does not pulse.
  assert.deepEqual(await app.evaluate("const s = document.querySelector('#side .row[data-id=\"W-01\"] .stp'); return [s.classList.contains('paused'), s.classList.contains('run'), getComputedStyle(s.querySelector('.cur i'), '::after').animationName];"), [true, false, 'none']);
  await app.click('#views button[data-v="worker"]');
  const row = '#wk-list .wrow[data-key="W-01"]';
  await app.until(`!!document.querySelector('${row}')`, 'the Workers list');
  assert.equal(await app.evaluate(`return ${mark(row)}.split(',')[0];`), '#g-pause');
  assert.match(await app.evaluate(`return document.querySelector('${row}').innerText;`), /Paused/);
  assert.doesNotMatch(await app.evaluate(`return document.querySelector('${row}').innerText;`), /Idle/);
});

const waitingState = () => {
  const s = JSON.parse(pausedState());
  s.counters.task = 2;
  s.tasks.push({ ...s.tasks[0], id: 'T-0002', title: 'Next work', workerId: null, status: 'blocked', steps: [], afterTaskId: 'T-0001' });
  s.chat.push({ ...s.chat[0], id: 'c2', ref: 'T-0002', text: 'T-0002 waits' });
  return JSON.stringify(s);
};

flow('a hand-out that waits for a Worker names its repository and opens its place in the queue (T-0644)', { repos: ['demo'], files: { get 'data/state.json'() { return waitingState(); } } }, async (app) => {
  const row = '#chat-thread .hrow[data-id="T-0002"]';
  await app.until("!!document.querySelector('#chat-thread .hand')", 'the hand-out');
  if (await app.evaluate("return document.querySelector('#chat-thread .hand-h').getAttribute('aria-expanded') !== 'true'")) await app.click('#chat-thread .hand-h');
  await app.until(`!!document.querySelector('${row}')`, 'its row');
  // The repository is in the name's tooltip, as on every row of a request's card (T-0695).
  assert.deepEqual(await app.evaluate(`return document.querySelector('${row} b').dataset.tip.split('\\n');`), ['T-0002 Next work', 'demo']);
  await app.click(row);
  await app.until("document.querySelector('#views [data-v=\"worker\"]').getAttribute('aria-selected') === 'true' && document.querySelector('#wk-ins').textContent.includes('Next work')", 'the task in the queue');
});

flow('the hand-outs of one turn fold into one block with a row per task', {}, async (app) => {
  await app.say('@fake task - One\n@@fake result One.\n@fake task - Two\n@@fake permission npm run two\n@@fake result Two.');
  await app.until("document.querySelectorAll('#chat-thread .hand .hrow').length === 2", 'one block with two rows');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .hand').length"), 1);
  const rows = await app.evaluate("[...document.querySelectorAll('#chat-thread .hand .hrow b')].map((b) => b.textContent).join('|')");
  assert.equal(rows, 'One|Two');
  // While a task still asks, the block stays open; the header folds it by hand.
  await app.until(`!!document.querySelector('${DEC}')`, 'the permission card');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .hand-h').getAttribute('aria-expanded')"), 'true');
  await app.click('#chat-thread .hand-h');
  await app.until("document.querySelector('#chat-thread .hand-h').getAttribute('aria-expanded') === 'false'", 'the block folded');
  await app.click(answer('allow'));
  await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done');", 'both tasks done');
});

flow('what is typed for one Worker waits for that Worker while another one is open', {}, async (app) => {
  await app.say('@fake task - First\n@@fake result Done.\n@fake task - Second\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 2", 'both tasks done');
  await app.click('#side [data-action="open-today"]');
  await app.until("document.querySelectorAll('#today-main .tref[data-worker]').length >= 2", 'both tasks in the Today view');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  // A finished Worker opens from its task's link in the Today view (T-0444).
  const open = async (id) => {
    await app.click('#side [data-action="open-today"]');
    await app.until(`!!document.querySelector('#today-main .tref[data-worker="${id}"]')?.offsetParent`, `${id} in the Today view`);
    await app.click(`#today-main .tref[data-worker="${id}"]`);
    await app.until(`!!document.querySelector('#ws-form').offsetParent && document.querySelector('#ws-title').textContent.startsWith('${id} ')`, `the conversation of ${id}`);
  };
  const typed = () => app.evaluate("document.querySelector('#ws-input').value");
  const type = (v) => app.evaluate(`const i = document.querySelector('#ws-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await open(a);
  await type('Only for the first Worker\nand its second line');
  const tall = await app.evaluate("document.querySelector('#ws-input').offsetHeight");
  // The other Worker starts with an empty box, one line high.
  await open(b);
  assert.equal(await typed(), '');
  assert.ok((await app.evaluate("document.querySelector('#ws-input').offsetHeight")) < tall, 'the box is back to one line');
  await type('For the second');
  // Back at the first: its text, and the box as tall as the text.
  await open(a);
  assert.equal(await typed(), 'Only for the first Worker\nand its second line');
  assert.equal(await app.evaluate("document.querySelector('#ws-input').offsetHeight"), tall);
  // Another view in between changes nothing.
  await app.click('button[data-v="chat"]');
  await open(b);
  assert.equal(await typed(), 'For the second');
  // Sent, it goes to the Worker it was written for and leaves the box; the other draft still waits.
  await app.evaluate("document.querySelector('#ws-form').requestSubmit(); return 1;");
  await app.until("document.querySelector('#ws-thread').innerText.includes('For the second') && document.querySelector('#ws-input').value === ''", 'the message sent to the second Worker');
  await open(a);
  assert.equal(await typed(), 'Only for the first Worker\nand its second line');
  assert.equal(await app.evaluate("document.querySelector('#ws-thread').innerText.includes('For the second')"), false);
  await open(b);
  assert.equal(await typed(), '');
});

flow('two Workers side by side: Ctrl+\\ opens one beside, F6 and a click switch, a narrow window shows one, ✕ closes, a restart brings them back', { own: true, repos: ['demo'] }, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  await app.size(1440, 860);
  await app.say('@fake task demo Left\n@@fake write src/left.ts export const L = 1;\n@@fake result Done.\n@fake task - Right\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 2", 'both tasks done');
  await app.click('#side [data-action="open-today"]');
  await app.until("document.querySelectorAll('#today-main .tref[data-worker]').length >= 2", 'both tasks in the Today view');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  const selected = (id) => `document.querySelector('#ws-title').textContent.startsWith('${id} ')`;
  const beside = (id) => `!document.querySelector('#wk-pair').hidden && document.querySelector('#wp-head .st b')?.textContent.startsWith('${id} ')`;
  await app.click(`#today-main .tref[data-worker="${b}"]`);
  await app.until(selected(b), `the conversation of ${b}`);
  await app.evaluate("const i = document.querySelector('#ws-input'); i.focus(); i.value = 'Kept for the right one'; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); return 1;");
  // Ctrl+\ opens the last other Worker beside and selects it; the first one keeps its side and its draft.
  await app.key('Backslash', '\\', 220, mod);
  await app.until(`${selected(a)} && ${beside(b)}`, `${a} selected with ${b} beside it`);
  await app.until("document.querySelector('#wp-input').textContent === 'Kept for the right one'", 'the draft in the other pane');
  const leftOf = () => app.evaluate("return document.querySelector('#wk-pair').getBoundingClientRect().x > document.querySelector('#wk-session').getBoundingClientRect().x;");
  assert.equal(await leftOf(), false, `${b} stays on the left`);
  // F6 selects the other pane; the panes stay where they are.
  await app.key('F6', 'F6', 117);
  await app.until(`${selected(b)} && ${beside(a)}`, `${b} selected with ${a} beside it`);
  assert.equal(await app.evaluate("document.querySelector('#ws-input').value"), 'Kept for the right one');
  assert.equal(await leftOf(), true, `${a} stays on the right`);
  // A click in the other pane selects it, with the tab it was clicked on.
  await app.click('#wk-pair [data-action="pane-tab"][data-v="changes"]');
  await app.until(`${selected(a)} && ${beside(b)} && !document.querySelector('#ws-diff').hidden`, `${a} selected on its changes`);
  await app.click('#wp-thread');
  await app.until(`${selected(b)} && ${beside(a)}`, `${b} selected again by a click`);
  assert.ok((await app.evaluate("document.querySelector('#ws-input').placeholder")).includes(b), 'the composer names its Worker');
  // The same gap on the left, between and on the right; close buttons of one size.
  assert.deepEqual(await app.evaluate("const r = (q) => document.querySelector(q).getBoundingClientRect(), c = r('.content.panes'), l = r('#wk-session'), p = r('#wk-pair'), i = document.querySelector('#win').matches('.ins-min, .ins-over') ? c.right : r('#wk-ins').left; const [a, b] = l.left < p.left ? [l, p] : [p, l]; return [a.left - c.left, b.left - a.right, i - b.right].map(Math.round);"), [8, 8, 8]);
  assert.equal(await app.evaluate("document.querySelector('#wp-head .pclose').offsetWidth === document.querySelector('#ws-close').offsetWidth"), true);
  // The other pane's ⋯ opens its menu, as the selected one's does, and closes it again (T-0630).
  for (const head of ['#wp-head', '#ws-more']) {
    const more = head === '#ws-more' ? head : `${head} [data-action="export-menu"]`;
    await app.press(more);
    await app.until("!document.querySelector('#ctxmenu').hidden && document.querySelector('#ctxmenu').dataset.for === 'export'", `the menu of ${head}`);
    await app.press(more);
    await app.until("document.querySelector('#ctxmenu').hidden", `the menu of ${head} closed by its button`);
  }
  // Below the width two panes need, one shows; wide again, both are back.
  await app.size(1000, 760);
  await app.until(`document.querySelector('#wk-pair').hidden && ${selected(b)}`, 'one pane in a narrow window');
  await app.size(1440, 860);
  await app.until(beside(a), 'both panes again');
  // A restart opens both as they were, the other pane loading its changes.
  await app.click('#wk-pair [data-action="pane-tab"][data-v="changes"]');
  await app.until(`${selected(a)} && !!document.querySelector('#ws-diff .df')`, `${a} selected on its changes`);
  await app.key('F6', 'F6', 117);
  await app.until(`${selected(b)} && ${beside(a)} && !document.querySelector('#wp-diff').hidden`, `${a} beside on its changes`);
  await waitFor(() => { try { const pair = JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'state.json'), 'utf8')).session?.screen?.pair; return pair?.id === a && pair.tab === 'changes'; } catch { return false; } }, 'The pair was never saved');
  await app.restart();
  await app.size(1440, 860);
  await app.until(`${selected(b)} && ${beside(a)} && !!document.querySelector('#wp-diff .df')?.textContent.includes('src/left.ts')`, 'both panes after the restart, with the changes beside');
  // ✕ closes the other pane; Ctrl+\ in a narrow window says why nothing opens.
  await app.click('#wp-head [data-action="pane-close"]');
  await app.until(`document.querySelector('#wk-pair').hidden && ${selected(b)}`, 'one pane after ✕');
  await app.size(1000, 760);
  await app.evaluate('document.activeElement?.blur(); return 1;');
  await app.key('Backslash', '\\', 220, mod);
  await app.until("[...document.querySelectorAll('.toast')].some((x) => x.textContent.includes('Window too narrow'))", 'the narrow window toast');
  assert.equal(await app.evaluate("document.querySelector('#wk-pair').hidden"), true);
});

flow('Ctrl+W in a Worker split closes the other pane and keeps the one in use, puts the right sidebar away, and with one pane closes nothing', {}, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  const closeKey = () => app.key('KeyW', 'w', 87, mod);
  await app.size(1440, 860);
  await app.say('@fake task - Left\n@@fake result Done.\n@fake task - Right\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 2", 'both tasks done');
  await app.click('#side [data-action="open-today"]');
  await app.until("document.querySelectorAll('#today-main .tref[data-worker]').length >= 2", 'both tasks in the Today view');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  const selected = (id) => `document.querySelector('#ws-title').textContent.startsWith('${id} ')`;
  await app.click(`#today-main .tref[data-worker="${b}"]`);
  await app.until(selected(b), `the conversation of ${b}`);
  await app.key('Backslash', '\\', 220, mod);
  await app.until(`${selected(a)} && !document.querySelector('#wk-pair').hidden`, 'two panes');
  // In the selected pane's composer: the other pane closes, this one stays with the keys.
  await app.evaluate("document.querySelector('#ws-input').focus(); return 1;");
  await closeKey();
  await app.until(`document.querySelector('#wk-pair').hidden && ${selected(a)} && document.activeElement?.id === 'ws-input'`, 'one pane, the one in use');
  // One pane: nothing closes, and the window stays.
  await closeKey();
  await app.until(`document.querySelector('#wk-pair').hidden && ${selected(a)} && document.activeElement?.id === 'ws-input' && !document.querySelector('#wk-session').hidden`, 'the Worker as it was');
  // In the right sidebar: it is put away and the composer gets the keys.
  assert.equal(await app.evaluate("document.querySelector('#win').classList.contains('ins-min')"), false);
  await app.evaluate("document.querySelector('#wk-ins button, #wk-ins [tabindex=\"0\"]').focus(); return 1;");
  await closeKey();
  await app.until("document.querySelector('#win').classList.contains('ins-min') && document.activeElement?.id === 'ws-input'", 'the right sidebar put away, the keys in the composer');
});

// A Worker running T-1, with T-2 chained after it on the same Worker (after_task_id): T-2 is last in its taskIds.
const NOW = new Date().toISOString();
const seeded = (id, more) => ({ id, title: `${id} title`, prompt: '', kind: 'other', repo: null, workerId: 'W-01', status: 'running', branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: NOW, updatedAt: NOW, startedAt: null, finishedAt: null, steps: null, ...more });
/** The Worker declares three steps on its task, marks one, and stays in its turn while the window is looked at. */
const STEPS_SCRIPT = ['@fake steps Read the code | Change it | Report', '@fake step 1', '@fake wait 20000', '@fake result Done.'].join('\n');
const chained = JSON.stringify({
  version: 1,
  workers: [{ id: 'W-01', title: 'T-1 title', model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: null, status: 'running', statusText: '', contextTokens: 0, taskIds: ['T-1', 'T-2'], createdAt: NOW, lastActiveAt: NOW, knowledge: '' }],
  tasks: [seeded('T-1', { prompt: STEPS_SCRIPT }), seeded('T-2', { status: 'blocked', afterTaskId: 'T-1', prompt: '@fake result Done.' })],
  counters: { task: 2, worker: 1 },
});

flow('a follow-up chained after the running task on the same Worker does not hide that task or its steps', { files: { 'data/state.json': chained } }, async (app) => {
  await app.until("window.ide.call('state').then((s) => s.tasks.find((t) => t.id === 'T-1')?.steps?.filter((x) => x.doneAt).length === 1)", 'T-1 has its steps, one done');
  const s = await app.state();
  assert.deepEqual(s.tasks.filter((t) => t.steps?.length).map((t) => t.id), ['T-1'], 'main put the steps on the running task');
  assert.deepEqual(s.openTasks, { 'W-01': 'T-1' });
  // The row of the Running list names the running task and draws its Stepper, not the follow-up waiting after it.
  await app.until("const r = document.querySelector('#side .row[data-id=\"W-01\"]'); return r?.querySelector('.t b')?.textContent === 'T-1 title' && !!r.querySelector('.stp');", 'the W-01 row names T-1 and draws its Stepper');
});

flow('T-0337: a Worker compacted in the middle of its task keeps its row and steps after its turn ends, and gets its task record back', {}, async (app) => {
  // The Worker plans, marks a step, is compacted by Claude Code mid-turn, then ends the turn to wait: its task stays open.
  // The window gets the state a moment later than main has it: the checks below wait for the push of the idle Worker.
  await app.evaluate("window.__wkPushed = {}; window.ide.onState((m) => { const ws = m.kind === 'full' ? m.state.workers : m.changes.lists.workers?.put ?? m.changes.set.workers ?? []; for (const w of ws) window.__wkPushed[w.id] = w.status; }); return 1;");
  await app.say('@fake task - Keep steps\n@@fake steps Find | Fix | Check\n@@fake step 1\n@@fake tokens 300000\n@@fake compact\n@@fake silent');
  const s = await app.until("return window.ide.call('state').then((s) => { const x = s.tasks.find((t) => t.title === 'Keep steps'); const w = x && s.workers.find((v) => v.id === x.workerId); return w?.status === 'idle' && x.status === 'running' && w.contextTokens === 75000 && s; });", 'the Worker idle on its open task after the compaction');
  const x = task(s, 'Keep steps');
  assert.deepEqual(x.steps.map((st) => !!st.doneAt), [true, false, false]);
  await app.until(`window.__wkPushed['${x.workerId}'] === 'idle'`, 'the window told the Worker is idle');
  // Still under Running, with its Stepper on step 2, in the sidebar and in the Worker list.
  await app.until(`const r = document.querySelector('#side .rg .row[data-id="${x.workerId}"]'); return !!r?.querySelector('.stp') && r.innerText.includes('1/3 · Fix');`, 'its running row with the Stepper and one step done');
  await app.click('button[data-v="worker"]');
  await app.until("document.querySelector('#wk-list .wrow')?.innerText.includes('1/3 · Fix')", 'the Worker list row with one step done');
  const log = await app.workerLog(x.workerId);
  assert.match(log, /Compacted the conversation \(300K → 75K\)\.\nTask record given back \(T-\d+, steps 1\/3\)\./);
});

flow('a running row shows a card with its whole title, its steps and what it does now, by hover or keyboard, and Esc closes it', {}, async (app) => {
  const long = 'Lay out the left sidebar below a top strip, keep the traffic lights clear on macOS and check every narrow width';
  await app.say(`@fake task - ${long}\n@@fake steps Reproduce | Fix the wait | Run e2e | Open PR\n@@fake step 1\n@@fake step 2\n@@fake tool gh pr checks 212 --watch\n@@fake wait 60000`);
  await app.until("document.querySelector('#side .rg .row[data-tip-card]')?.innerText.includes('Run e2e')", 'the running row at step 3');
  const CARD = "[document.querySelector('#tip')].find((t) => t.classList.contains('card') && t.classList.contains('on') && !t.hidden)";
  await app.hover('#side .rg .row[data-tip-card] .row-main');
  await app.until(`!!${CARD}?.querySelector('.rc-steps')`, 'the card on hover');
  // The row's own buttons (pause, stop, open) are in the row's line, in sight, and take the click only there.
  const acts = await app.evaluate("const row = document.querySelector('#side .rg .row[data-tip-card]'); const a = row.querySelector('.row-acts'); const r = a.getBoundingClientRect(), b = row.getBoundingClientRect(); const cs = getComputedStyle(a); return { shown: cs.display !== 'none' && cs.opacity === '1', inside: r.top >= b.top && r.bottom <= b.bottom && r.right <= b.right, n: a.children.length };");
  assert.deepEqual(acts, { shown: true, inside: true, n: 3 });
  const c = await app.evaluate(`const t = ${CARD}; return { title: t.querySelector('.rc-t').textContent, steps: [...t.querySelectorAll('.rc-steps li')].map((l) => l.className + ' ' + l.querySelector('span').textContent), now: t.querySelector('.rc-steps li.cur .rc-now').textContent, n: t.querySelector('.rc-p').textContent, clicks: getComputedStyle(t).pointerEvents };`);
  assert.equal(c.title, long);
  assert.deepEqual(c.steps, ['done Reproduce', 'done Fix the wait', 'cur Run e2e', 'todo Open PR']);
  assert.match(c.now, /pr checks 212 --watch/);
  assert.equal(c.n, '2/4');
  assert.equal(c.clicks, 'none');
  await app.key('Escape', 'Escape', 27);
  await app.until(`!${CARD}`, 'the card closed by Esc');
  // A one-line title, opened from the keyboard: the card sits beside the sidebar, inside the window.
  await app.say('@fake task - Fix tip\n@@fake wait 60000');
  await app.until("[...document.querySelectorAll('#side .rg .row[data-tip-card]')].some((r) => r.innerText.includes('Fix tip'))", 'the second running row');
  await app.hover({ x: 700, y: 500 });
  await app.key('ShiftLeft', 'Shift', 16);
  await app.evaluate("[...document.querySelectorAll('#side .rg .row[data-tip-card]')].find((r) => r.innerText.includes('Fix tip')).querySelector('.row-main').focus(); return 1;");
  await app.until(`${CARD}?.querySelector('.rc-t')?.textContent === 'Fix tip'`, 'the one-line card on focus');
  const box = await app.evaluate(`const r = ${CARD}.getBoundingClientRect(); return { left: r.left, right: r.right, side: document.querySelector('#side').getBoundingClientRect().right, w: innerWidth, steps: !!${CARD}.querySelector('.rc-steps') };`);
  assert.ok(box.left >= box.side && box.right <= box.w, JSON.stringify(box));
  assert.equal(box.steps, false);
  assert.equal(await app.evaluate("return document.activeElement.getAttribute('aria-describedby');"), 'tip');
  await app.key('Escape', 'Escape', 27);
  await app.until(`!${CARD} && !document.activeElement.hasAttribute('aria-describedby')`, 'the card closed and the button as it was');
});

flow('a Worker folder opens in the editor, the terminal and the file manager, and a missing editor says so', { repos: ['demo'] }, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  const opened = () => app.evaluate("return await window.ide.call('e2e:opened');");
  const last = async (n) => { await app.until(`return (await window.ide.call('e2e:opened')).length >= ${n}`, `${n} things opened`); return (await opened())[n - 1]; };
  await app.say('@fake task demo Open the folder\n@@fake write README.md # Demo\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 1", 'the task done');
  const w = (await app.state()).workers[0];
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('#today-main .tref[data-worker="${w.id}"]')`, 'the task in the Today view');
  await app.click(`#today-main .tref[data-worker="${w.id}"]`);
  await app.until("!!document.querySelector('#ws-open [data-action=\"open-editor\"]')", 'the open button in the Worker header');
  assert.equal(await app.evaluate("return document.querySelector('#ws-open .osplit-main').getAttribute('aria-label');"), 'Open in VS Code');

  // The main part opens the default editor; Ctrl/Cmd+O does the same for the open Worker.
  await app.click('#ws-open [data-action="open-editor"]');
  assert.deepEqual(await last(1), ['open:with', `code ${w.cwd}`]);
  await app.evaluate("document.activeElement?.blur(); return 1;");
  await app.key('KeyO', 'o', 79, mod);
  assert.deepEqual(await last(2), ['open:with', `code ${w.cwd}`]);

  // The menu: the editors found, the terminal, the file manager, then the copies.
  await app.click('#ws-open [data-action="open-menu"]');
  await app.until("!document.getElementById('ctxmenu').hidden && document.getElementById('ctxmenu').dataset.for === 'open'", 'the open menu');
  assert.equal(await app.evaluate("return document.querySelector('#ws-open [data-action=\"open-menu\"]').getAttribute('aria-expanded');"), 'true');
  const items = await app.evaluate("return [...document.querySelectorAll('#ctxmenu .menu-item')].map((b) => b.dataset.v);");
  assert.deepEqual(items, ['vscode', 'terminal', 'reveal', 'path', 'branch']);
  await app.click('#ctxmenu [data-v="terminal"]');
  const term = await last(3);
  assert.equal(term[0], 'open:with');
  assert.ok(term[1].endsWith(w.cwd), term[1]);
  await app.click('#ws-open [data-action="open-menu"]');
  await app.until("!document.getElementById('ctxmenu').hidden", 'the open menu again');
  await app.click('#ctxmenu [data-v="reveal"]');
  assert.deepEqual(await last(4), ['open:path', w.cwd]);

  // An editor that is not on this computer: nothing starts, a toast names it and leads to Settings.
  await app.evaluate("await window.ide.call('settings:save', { editor: 'cursor' }); return 1;");
  await app.until("document.querySelector('#ws-open .osplit-main').getAttribute('aria-label') === 'Open in Cursor'", 'Cursor as the default');
  await app.click('#ws-open [data-action="open-editor"]');
  await app.until("[...document.querySelectorAll('.toast')].some((t) => /Cursor/.test(t.textContent) && /cursor/.test(t.textContent))", 'the missing-editor toast');
  assert.equal((await opened()).length, 4);

  // Settings: the missing preset shows its command, marked; picking another preset over it is not a custom command.
  await app.click('.side-foot [data-action="open-settings"]');
  await app.until("!!document.querySelector('.snav-i[data-id=\"workspace\"]')", 'Settings');
  await app.click('.snav-i[data-id="workspace"]');
  await app.until("document.getElementById('set-ecmd')?.classList.contains('is-warning') && /cursor/.test(document.querySelector('.srow .ewarn').textContent)", 'the missing command marked');
  await app.click('[data-dd="set-editor"]');
  await app.until(`!!document.querySelector('.menu.pop [data-v="vscode"]')`, 'the editor list');
  await app.click('.menu.pop [data-v="vscode"]');
  await app.until("return (await window.ide.call('state')).settings.editor === 'vscode' && !document.getElementById('set-ecmd')", 'VS Code saved and the command row gone');
});

flow("a Worker's work is copied and saved as Markdown and published from its header menu, with secrets hidden", { repos: ['demo'] }, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  const opened = () => app.evaluate("return await window.ide.call('e2e:opened');");
  await app.say('@fake task demo Usage forecast\n@@fake write README.md # Demo\n@@fake result Done. env: ANTHROPIC_API_KEY=sk-ant-abcdefghij1234');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 1", 'the task done');
  const w = (await app.state()).workers[0];
  const x = (await app.state()).tasks[0];
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('#today-main .tref[data-worker="${w.id}"]')`, 'the task in the Today view');
  await app.click(`#today-main .tref[data-worker="${w.id}"]`);
  await app.until("!!document.querySelector('#ws-more')?.offsetParent", 'the export button in the Worker header');
  assert.equal(await app.evaluate("return document.querySelector('#ws-more').getAttribute('aria-label');"), 'Export');

  // The menu: copy, save, publish (with its shortcut).
  await app.click('#ws-more');
  await app.until("!document.getElementById('ctxmenu').hidden && document.getElementById('ctxmenu').dataset.for === 'export'", 'the export menu');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#ctxmenu .menu-item')].map((b) => b.dataset.action);"), ['export-copy', 'export-save', 'export-publish']);
  assert.equal(await app.evaluate("return document.querySelector('#ws-more').getAttribute('aria-expanded');"), 'true');

  // Copy: the Markdown, its token hidden.
  await app.evaluate("window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; return 1;");
  await app.click('#ctxmenu [data-action="export-copy"]');
  await app.until('window.__copied.length === 1', 'the Markdown copied');
  const md = await app.evaluate('return window.__copied[0];');
  assert.ok(md.startsWith(`## ${x.id} Usage forecast\n`), md.slice(0, 80));
  assert.ok(md.includes('ANTHROPIC_API_KEY=[hidden]') && !md.includes('sk-ant-abc'), 'the token is hidden');

  // Save: a file named after the task.
  await app.click('#ws-more');
  await app.until("!document.getElementById('ctxmenu').hidden", 'the export menu again');
  await app.click('#ctxmenu [data-action="export-save"]');
  await app.until(`return (await window.ide.call('e2e:opened')).some(([k, v]) => k === 'export:save' && v === '${x.id}.md')`, 'the .md saved');

  // Publish with Ctrl/Cmd+Shift+E: the parts with their counts, what is hidden, and a preview that follows the boxes.
  await app.evaluate("document.activeElement?.blur(); return 1;");
  await app.key('KeyE', 'E', 69, mod | 8);
  await app.until("!!document.querySelector('#dlg .dlg.pub')", 'the publish dialog');
  const rows = () => app.evaluate("return [...document.querySelectorAll('#dlg .xrow')].map((r) => [r.querySelector('.xck').value, r.querySelector('.xck').checked, r.querySelector('small').textContent]);");
  const parts = await rows();
  assert.deepEqual(parts.map(([k, on]) => [k, on]), [['chat', true], ['report', true], ['diff', false], ['shots', false]]);
  assert.match(await app.evaluate("return document.querySelector('#dlg .pub-hid').textContent;"), /^Hidden [1-9]\d* · tokens [1-9]\d* · paths \d+$/);
  assert.ok(await app.evaluate("return [...document.querySelectorAll('#dlg .pub-prev mark')].some((m) => m.textContent === '[hidden]');"), 'the preview marks a hidden value');
  await app.click('#dlg .xck[value="report"]');
  await app.click('#dlg .xck[value="chat"]');
  await app.until("document.querySelector('#dlg .pub-hid').textContent.startsWith('Hidden 0')", 'nothing left to hide');
  await app.click('#dlg .xck[value="report"]');
  await app.click('#dlg [data-action="export-go"]');
  await app.until("!!document.querySelector('#dlg .pub-url')", 'the published link');
  // Drawn again in place: the dialog does not play its opening again (T-0311).
  assert.equal(await app.evaluate("return getComputedStyle(document.querySelector('#dlg .dlg.pub')).animationName;"), 'none');
  assert.equal(await app.evaluate("return document.querySelector('#dlg .pub-link').textContent;"), 'https://claude.ai/artifact/e2e-export');
  assert.deepEqual((await opened()).filter(([k]) => k === 'export:publish'), [['export:publish', `${x.id} Usage forecast`]]);
  await app.click('#dlg .pub-btns [data-action="export-close"]');
  await app.until("document.getElementById('dlg').hidden", 'the dialog closed');

  // Without a claude.ai login the publish fails and says so; Retry is offered, Escape closes.
  await app.evaluate("return window.ide.call('e2e:publish', 'login', 0);");
  await app.click('#ws-more');
  await app.until("!document.getElementById('ctxmenu').hidden", 'the export menu once more');
  await app.click('#ctxmenu [data-action="export-publish"]');
  await app.until("!!document.querySelector('#dlg .dlg.pub')", 'the publish dialog again');
  await app.click('#dlg [data-action="export-go"]');
  await app.until("!!document.querySelector('#dlg .pub-err')", 'the publish error');
  assert.equal(await app.evaluate("return document.querySelector('#dlg .pub-err').textContent;"), 'Publish failed · claude.ai login needed');
  assert.equal(await app.evaluate("return document.querySelector('#dlg .pub-btns .btn-primary').textContent;"), 'Retry');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.getElementById('dlg').hidden", 'Escape closed the dialog');

  // Closed while publishing: the session is stopped, not left to publish unseen.
  await app.evaluate("return window.ide.call('e2e:publish', null, 5000);");
  await app.click('#ws-more');
  await app.until("!document.getElementById('ctxmenu').hidden", 'the export menu a third time');
  await app.click('#ctxmenu [data-action="export-publish"]');
  await app.until("!!document.querySelector('#dlg .dlg.pub')", 'the publish dialog a third time');
  await app.click('#dlg [data-action="export-go"]');
  await app.until("!!document.querySelector('#dlg .pub-btns .btn-primary.busy')", 'publishing');
  await app.click('#dlg .pub-btns [data-action="export-close"]');
  await app.until("document.getElementById('dlg').hidden", 'Cancel closed the dialog while publishing');
  await waitFor(async () => (await opened()).some(([k]) => k === 'export:cancelled'), 'the publish stopped');
  await app.evaluate("return window.ide.call('e2e:publish', null, 0);");
});

flow('the Changes tab marks files as seen, folds them, steps through them by key and lays them side by side only when wide', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task demo Review me\n@@fake write src/a.ts const a = 1;\nexport function f() { return a; }\n@@fake write notes.txt one\ntwo\n@@fake write yarn.lock lock\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 1", 'the task done');
  const w = (await app.state()).workers[0];
  await app.size(1800);
  // The finished Worker opens from its task's link in the Today view.
  const row = `#today-main .tref[data-worker="${w.id}"]`;
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('${row}')`, 'the task in the Today view');
  await app.click(row);
  await app.click('#ws-tab-changes');
  await app.until("document.querySelectorAll('#ws-diff .df').length === 3", 'three file cards');
  const seen = () => app.evaluate("return document.querySelector('#ws-diff .seen-n').textContent;");
  const open = () => app.evaluate("return [...document.querySelectorAll('#ws-diff .df.open .df-t .p')].map((p) => p.textContent);");
  assert.equal(await seen(), '0 / 3 seen');
  // The branch and its base are one line, in line with the list below.
  assert.equal(await app.evaluate("const b = document.querySelector('#ws-diff .diff-br'), r = (e) => e.getBoundingClientRect(); return r(b).height < 1.8 * parseFloat(getComputedStyle(b).fontSize) && Math.abs(r(b).left - r(document.querySelector('#ws-diff .dlist')).left) < 1;"), true, 'one line, not indented');
  assert.equal((await open()).length, 3, 'files not seen are open');

  // A lock file is not drawn until asked.
  const lock = "[...document.querySelectorAll('#ws-diff .df')].find((d) => d.innerText.includes('yarn.lock'))";
  await app.until(`!!${lock}.querySelector('[data-action="diff-big"]')`, 'the lock file folded away');
  await app.evaluate(`${lock}.querySelector('[data-action="diff-big"]').click(); return 1;`);
  await app.until(`!${lock}.querySelector('[data-action="diff-big"]') && !!${lock}.querySelector('.dr.can')`, 'the lock file drawn');

  // Seen in the list closes its card.
  await app.evaluate("[...document.querySelectorAll('#ws-diff .dli')].find((d) => d.innerText.includes('notes.txt')).querySelector('.xck').click(); return 1;");
  await app.until("document.querySelector('#ws-diff .seen-n').textContent === '1 / 3 seen'", 'one seen');
  assert.ok(!(await open()).includes('notes.txt'), 'the seen file is folded');

  // J and K move the ring.
  const focused = () => app.evaluate("return document.querySelector('#ws-diff .df.focus .df-t .p')?.textContent ?? null;");
  await app.evaluate('document.activeElement?.blur(); return 1;');
  await app.key('KeyJ', 'j', 74);
  await app.until("!!document.querySelector('#ws-diff .df.focus')", 'a file with the ring');
  const first = await focused();
  await app.key('KeyJ', 'j', 74);
  await app.until(`document.querySelector('#ws-diff .df.focus .df-t .p')?.textContent !== ${JSON.stringify(first)}`, 'the ring on the next file');
  await app.key('KeyK', 'k', 75);
  await app.until(`document.querySelector('#ws-diff .df.focus .df-t .p')?.textContent === ${JSON.stringify(first)}`, 'the ring back');
  // V turns seen on and off for the file with the ring.
  const was = await app.evaluate("return document.querySelector('#ws-diff .df.focus .df-seen input').checked;");
  await app.key('KeyV', 'v', 86);
  await app.until(`document.querySelector('#ws-diff .seen-n').textContent === '${was ? 0 : 2} / 3 seen'`, 'V turned seen over');
  await app.key('KeyV', 'v', 86);
  await app.until("document.querySelector('#ws-diff .seen-n').textContent === '1 / 3 seen'", 'V turned it back');

  // Fold all, then open all.
  await app.click('#ws-diff [data-action="diff-fold-all"]');
  await app.until("document.querySelectorAll('#ws-diff .df.open').length === 0", 'all folded');
  await app.click('#ws-diff [data-action="diff-fold-all"]');
  await app.until("document.querySelectorAll('#ws-diff .df.open').length === 3", 'all open');

  // S lays a wide pane side by side; a narrow one goes back to one column and cannot be split.
  const split = '#ws-diff [data-action="diff-layout"][data-v="split"]';
  await app.until(`!document.querySelector('${split}').disabled`, 'room for side by side');
  assert.equal(await app.evaluate(`document.querySelector('${split}').dataset.tip ?? null`), null);
  await app.key('KeyS', 's', 83);
  await app.until("!!document.querySelector('#ws-diff .df-b.s') && !document.querySelector('#ws-diff .df-b.u')", 'side by side');
  await app.size(1000);
  await app.until(`document.querySelector('${split}').disabled && !document.querySelector('#ws-diff .df-b.s')`, 'one column in a narrow pane', 20_000, `return document.querySelector('#ws-diff').clientWidth + ' wide, split disabled: ' + document.querySelector('${split}').disabled;`);
  assert.equal(await app.evaluate(`document.querySelector('${split}').dataset.tip`), 'Split · pane too narrow');
  assert.equal(await app.evaluate("return document.querySelector('#ws-diff').scrollWidth <= document.querySelector('#ws-diff').clientWidth;"), true, 'nothing scrolls sideways');
  await app.size(1800);
  await app.until("!!document.querySelector('#ws-diff .df-b.s')", 'side by side again when wide');
  // Back in the conversation, the composer still says whose it is.
  await app.click('#ws-tab-chat');
  await app.until("!document.querySelector('#ws-thread').hidden", 'the conversation');
  assert.ok((await app.evaluate("document.querySelector('#ws-input').placeholder")).includes(w.id));
  await app.evaluate("localStorage.removeItem('oma.diffLayout'); return 1;");
});

{
  // Two accounts (T-0334): a Worker opens on the one with less use, TEAM-A.
  const at = (mins) => new Date(Date.now() + mins * 60_000).toISOString();
  const win = (utilization) => ({ utilization, resetsAt: at(120) });
  const acc = (id, label, use, x = {}) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: at(-2), fiveHour: win(use), sevenDay: win(use), paused: false, pausedUntil: null, ...x });
  const assign = (id, mode) => `await window.ide.call('account:assign', '${id}', '${mode}'); return 1;`;
  const running = "const s = await window.ide.call('state'); return s.tasks[0]?.status === 'running' && s.workers[0]?.status === 'running' && s;";
  const done = "const s = await window.ide.call('state'); return s.tasks[0]?.status === 'done' && s;";
  const moved = (wid) => `return (await window.ide.call('worker:log', '${wid}')).items.some((x) => x.text === 'Account TEAM-A → TEAM-B · switched off');`;

  flow('an account switched off under a running Worker: it moves to the account that is on and finishes the same task there', { settings: { accounts: [acc('a', 'TEAM-A', 10), acc('b', 'TEAM-B', 40)] } }, async (app) => {
    await app.say('@fake task - Long job\n@@fake wait 60000');
    const wid = (await app.until(running, 'the Worker at work')).workers[0].id;
    await app.evaluate(assign('a', 'off'));
    const s = await app.until(done, 'the task finished after the move');
    assert.deepEqual([s.workers.length, s.tasks[0].workerId, s.workers[0].accountId], [1, wid, 'b']);
    await app.until(moved(wid), 'the move in the Worker log');
  });

  flow('a task pinned to an account that is off waits for that one, not the one that is on, and starts there when it is switched on', { settings: { accounts: [acc('a', 'TEAM-A', 10), acc('b', 'TEAM-B', 40, { paused: true })] } }, async (app) => {
    await app.say('@fake task - account=team-b Pinned job');
    await app.until("document.querySelector('#side').innerText.includes('when TEAM-B is switched on')", 'the queue row waiting for TEAM-B');
    let s = await app.state();
    assert.deepEqual([s.tasks[0].status, s.tasks[0].workerId, s.tasks[0].account], ['queued', null, 'b']);
    await app.evaluate(assign('b', 'on'));
    s = await app.until(done, 'the pinned task done');
    assert.equal(s.workers.find((w) => w.id === s.tasks[0].workerId).accountId, 'b');
  });

  flow('with every account off, the work of the one switched off waits, and goes on when another is switched on', { settings: { accounts: [acc('a', 'TEAM-A', 10), acc('b', 'TEAM-B', 40, { paused: true })] } }, async (app) => {
    await app.say('@fake task - Long job\n@@fake wait 60000');
    const wid = (await app.until(running, 'the Worker at work')).workers[0].id;
    await app.evaluate(assign('a', 'off'));
    await app.until("const s = await window.ide.call('state'); return s.tasks[0].status === 'queued' && s.tasks[0].queueReason === 'limit';", 'the task waiting for an account');
    await app.until("document.querySelector('#side').innerText.includes('waiting for an account')", 'the queue row waiting for an account');
    await app.evaluate(assign('b', 'on'));
    const s = await app.until(done, 'the task finished on TEAM-B');
    assert.deepEqual([s.tasks[0].workerId, s.workers[0].accountId], [wid, 'b']);
    await app.until(moved(wid), 'the move in the Worker log');
  });

  // T-0382: a usage reading with room ends a limit mark at once (a reset ticket), not when the mark runs out. The
  // mark is saved before the app starts, as one from an earlier run: a reading right after a rejection keeps it.
  const week = { limitedUntil: at(6 * 1440) };
  const usage = (id, pct) => `await window.ide.call('e2e:usage', '${id}', ${pct}, '${at(120)}'); return 1;`;
  flow('every account at its limit: a refreshed usage reading with room ends the limit, and the held message and its task go on (T-0382)', { settings: { accounts: [acc('a', 'TEAM-A', 10, week)] } }, async (app) => {
    await app.say('@fake task - Held job');
    await app.until("window.ide.call('state').then((s) => s.accounts[0].limited && !s.tasks.length)", 'the message held by the limit');
    await app.evaluate(usage('a', 0));
    const s = await app.until(done, 'the task done after the reading');
    assert.equal(s.accounts[0].limited, false);
  });

  flow('a task pinned to an account at its limit waits for it, and starts there when a refreshed reading shows room (T-0382)', { settings: { accounts: [acc('a', 'TEAM-A', 10), acc('b', 'TEAM-B', 40, week)] } }, async (app) => {
    await app.say('@fake task - account=team-b Pinned job');
    await app.until("document.querySelector('#side').innerText.includes('TEAM-B limit resets')", 'the queue row waiting for TEAM-B');
    assert.deepEqual(((s) => [s.tasks[0].status, s.tasks[0].workerId])(await app.state()), ['queued', null]);
    await app.evaluate(usage('b', 100));
    assert.equal((await app.state()).tasks[0].status, 'queued');
    await app.evaluate(usage('b', 0));
    const s = await app.until(done, 'the pinned task done');
    assert.equal(s.workers.find((w) => w.id === s.tasks[0].workerId).accountId, 'b');
  });

  // T-0579: the hold near the usage limit. 85% three hours into the 5h window: the rest goes in about half an hour,
  // 90 minutes before the reset.
  const near = [acc('a', 'TEAM-A', 85)];
  const held = (title) => `const x = (await window.ide.call('state')).tasks.find((x) => x.title === '${title}'); return x?.status === 'queued' && x.queueReason === 'limit' && !!x.usageHold && x;`;
  const finished = (title) => `const s = await window.ide.call('state'); return s.tasks.find((x) => x.title === '${title}')?.status === 'done' && s;`;
  const save = (patch) => `await window.ide.call('settings:save', ${JSON.stringify(patch)}); return 1;`;
  flow('with the hold off a task starts though every account is forecast to run out; with it on a new task waits with the reason and time on its row, and starts by the button, as urgent, when the forecast clears or the setting goes off (T-0579)', { settings: { accounts: near } }, async (app) => {
    // Off, as at first: nothing waits.
    await app.say('@fake task - Free job');
    await app.until(finished('Free job'), 'the task done with the hold off');
    await app.evaluate(save({ usageHold: true }));

    // On: the new task waits without a Worker; its row says the limit and the reset's time, with a start button.
    await app.say('@fake task - Held job');
    const t1 = await app.until(held('Held job'), 'the task held near the limit');
    assert.equal(t1.workerId, null);
    assert.ok(Math.abs(Date.parse(t1.usageHold) - Date.parse(near[0].fiveHour.resetsAt)) <= 60_000, 'held until the reset');
    const row = (id) => `#side .q-row[data-id="${id}"]`;
    await app.until(`!!document.querySelector('${row(t1.id)} [data-action="queue-start-now"]')`, 'the start button on its row');
    assert.match(await app.evaluate(`document.querySelector('${row(t1.id)}').innerText`), /· limit · (?:[A-Z][a-z]{2} )?\d\d:\d\d$/);
    assert.deepEqual(await app.evaluate(`const b = document.querySelector('${row(t1.id)} [data-action="queue-start-now"]'); return [b.getAttribute('aria-label'), b.dataset.tip, b.textContent.trim(), b.querySelector('use').getAttribute('href')];`),
      ['Start now: Held job', 'Start now', '', '#s-play']);
    // The hand-out card in the chat names the same reason and time as the row, not a limit that was reached (T-0585).
    const card = `#chat-thread .hrow`;
    await app.until(`[...document.querySelectorAll('${card}')].some((r) => /Held job/.test(r.textContent) && /limit · /.test(r.querySelector('small').textContent))`, 'the reason and time on the hand-out card');
    assert.match(await app.evaluate(`return [...document.querySelectorAll('${card}')].find((r) => /Held job/.test(r.textContent)).querySelector('small').textContent;`), /^limit · (?:[A-Z][a-z]{2} )?\d\d:\d\d$/);
    assert.equal(await app.evaluate(`return [...document.querySelectorAll('${card} b')].find((b) => b.textContent === 'Held job').dataset.tip.split('\\n')[1];`), 'general');
    // A later reset moves the time on the card with the one on the row.
    const cardTime = `return [...document.querySelectorAll('${card}')].find((r) => /Held job/.test(r.textContent)).querySelector('small').textContent;`;
    const before = await app.evaluate(cardTime);
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 85, '${at(185)}'); return 1;`);
    await app.until(`const now = (() => { ${cardTime} })(); return now !== ${JSON.stringify(before)};`, 'the card with the new time');
    assert.equal(await app.evaluate(cardTime), (await app.evaluate(`return document.querySelector('${row(t1.id)}').innerText;`)).split('· ').slice(-2).join('· '));
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 85, '${at(120)}'); return 1;`);
    // The chat line for the new task says so, with the time.
    assert.ok((await app.state()).chat.some((c) => c.kind === 'event' && c.ref === t1.id && /^Queued "Held job"; near the usage limit, it starts about /.test(c.text)), 'the chat event');
    await app.click(`${row(t1.id)} [data-action="queue-start-now"]`);
    await app.until(finished('Held job'), 'the task done after Start now');
    assert.ok((await app.evaluate("return window.ide.call('e2e:updates');")).some((u) => u.includes('started') && u.includes('Held job')), 'the Dispatcher hears of the start');

    // Urgent: pinned first from its row menu, it is not held.
    await app.say('@fake task - Urgent job');
    const t2 = await app.until(held('Urgent job'), 'the second task held');
    await app.until(`!!document.querySelector('${row(t2.id)} [data-action="queue-menu"]')`, 'its row');
    await app.click(`${row(t2.id)} [data-action="queue-menu"]`);
    await app.until("!document.querySelector('#ctxmenu').hidden", 'the queue menu');
    await app.click('#ctxmenu [data-action="queue-move"][data-v="pin"]');
    await app.until(finished('Urgent job'), 'the urgent task done');

    // Two tasks in one message: each row of the card has the reason and time, and each chat line says so.
    await app.say('@fake task - Pair one\n@fake task - Pair two');
    await app.until(held('Pair two'), 'both tasks of one message held');
    await app.until(`[...document.querySelectorAll('${card}')].filter((r) => /Pair (one|two)/.test(r.textContent) && /^limit · (?:[A-Z][a-z]{2} )?\\d\\d:\\d\\d$/.test(r.querySelector('small').textContent)).length === 2`, 'both rows of the card with the reason and time');
    const pair = (await app.state()).tasks.filter((x) => /^Pair/.test(x.title));
    for (const x of pair) assert.ok((await app.state()).chat.some((c) => c.kind === 'event' && c.ref === x.id && /near the usage limit, it starts about /.test(c.text)), `the chat event of ${x.title}`);
    for (const x of pair) await app.evaluate(`await window.ide.call('queue:startNow', '${x.id}'); return 1;`);
    await app.until(finished('Pair two'), 'the pair done after Start now');

    // The forecast clears (a reading with room): it starts by itself.
    await app.say('@fake task - Cleared job');
    await app.until(held('Cleared job'), 'the third task held');
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 20, '${at(120)}'); return 1;`);
    await app.until(finished('Cleared job'), 'the task done once the forecast cleared');

    // Held again at 85%; the setting switched off lets it go.
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 85, '${at(120)}'); return 1;`);
    await app.say('@fake task - Last job');
    await app.until(held('Last job'), 'the fourth task held');
    await app.evaluate(save({ usageHold: false }));
    const s = await app.until(finished('Last job'), 'the task done with the hold off again');
    assert.equal(s.tasks.some((x) => x.usageHold), false);
  });

  flow('the hold near the usage limit leaves a running task alone, goes by the pinned account alone, and an account without a forecast frees the task (T-0579)', { settings: { usageHold: true, accounts: [acc('a', 'TEAM-A', 10), acc('b', 'TEAM-B', 85)] } }, async (app) => {
    // TEAM-A lasts: nothing is held.
    await app.say('@fake task - Long job\n@@fake wait 60000');
    await app.until("const s = await window.ide.call('state'); return s.tasks.find((x) => x.title === 'Long job')?.status === 'running';", 'the long task running');
    // Pinned to TEAM-B, which runs out: held, though TEAM-A is free.
    await app.say('@fake task - account=team-b Pinned job');
    await app.until(held('Pinned job'), 'the pinned task held');
    // TEAM-A runs out too: a new task waits, and the running one goes on.
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 85, '${at(120)}'); return 1;`);
    await app.say('@fake task - New job');
    await app.until(held('New job'), 'the new task held');
    assert.equal((await app.state()).tasks.find((x) => x.title === 'Long job').status, 'running');
    // TEAM-A's window resets: ten minutes in there is no forecast, which counts as free. The pinned one still waits.
    await app.evaluate(`await window.ide.call('e2e:usage', 'a', 4, '${at(290)}'); return 1;`);
    const s = await app.until(finished('New job'), 'the new task done on the account without a forecast');
    assert.equal(s.tasks.find((x) => x.title === 'Pinned job').status, 'queued');
    assert.equal(s.tasks.find((x) => x.title === 'Long job').status, 'running');
  });

  // T-0365: an Ollama server is an account of its own provider; a task on one of its models runs there, never on Claude.
  const ollama = (id, label, models) => acc(id, label, null, { kind: 'login', provider: 'ollama', usageSource: null, usageUpdatedAt: null, ollama: { url: 'http://127.0.0.1:9', models: models.map((m) => ({ id: m, ctx: 131072 })), version: '0.40.21', checkedAt: at(-1) } });
  flow('a task on an Ollama model runs on the Ollama server that holds it, and the model is on the model list', { settings: { workerModel: 'qwen3-coder:30b', accounts: [acc('a', 'TEAM-A', 10), ollama('o', 'GPU box', ['gpt-oss:20b']), ollama('p', 'Big box', ['qwen3-coder:30b'])] } }, async (app) => {
    const list = await app.evaluate("return (await window.ide.call('models:list', 'cached')).models.filter((m) => m.provider === 'ollama').map((m) => m.id).sort();");
    assert.deepEqual(list, ['gpt-oss:20b', 'qwen3-coder:30b']);
    await app.say('@fake task - Local job');
    const s = await app.until(done, 'the task done');
    assert.deepEqual([s.workers[0].model, s.workers[0].accountId], ['qwen3-coder:30b', 'p']);
  });

  // T-0403: on an Ollama server, the account's permission setting, or the task's own, lets calls through without a card.
  const log = async (app, id) => JSON.stringify(await app.evaluate(`return await window.ide.call('worker:log', '${id}');`));
  flow('an Ollama server set to safe commands runs tests without a card and still asks for anything else (T-0403)', { settings: { workerModel: 'qwen3-coder:30b', accounts: [ollama('p', 'Big box', ['qwen3-coder:30b'])].map((a) => ({ ...a, ollamaPermit: 'safe' })) } }, async (app) => {
    await app.say('@fake task - Local job\n@@fake permission npm test\n@@fake permission rm -rf dist\n@@fake result Done.');
    await app.until(`(document.querySelector('${DEC}')?.innerText ?? '').includes('rm -rf dist')`, 'the card for rm -rf only');
    assert.equal(await app.evaluate(`return document.querySelectorAll('${DEC}').length;`), 1);
    await app.click(answer('allow'));
    const s = await app.until(done, 'the task done');
    assert.equal(s.tasks[0].ollamaPermit, undefined);
    const text = await log(app, s.workers[0].id);
    assert.match(text, /Ran: npm test/);
    assert.match(text, /Ran: rm -rf dist/);
  });

  flow('a task given permission all on an Ollama server asks nothing, and the same on Claude still asks (T-0403)', { settings: { workerModel: 'qwen3-coder:30b', accounts: [ollama('p', 'Big box', ['qwen3-coder:30b']), acc('a', 'TEAM-A', 10)] } }, async (app) => {
    await app.say('@fake task - permission=all Local job\n@@fake permission rm -rf dist\n@@fake result Done.');
    let s = await app.until(done, 'the Ollama task done without a card');
    assert.deepEqual([s.tasks[0].ollamaPermit, s.workers[0].accountId], ['all', 'p']);
    assert.match(await log(app, s.workers[0].id), /Ran: rm -rf dist/);
    // The task's choice shows on its row in the Worker's inspector.
    await app.click('#views button[data-v="worker"]');
    await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]') || !!document.querySelector('#wk-ins .tli')", 'the Worker list or its inspector');
    if (!(await app.evaluate("return !!document.querySelector('#wk-ins .tli');"))) await app.click('#wk-list .wrow [data-action="select-worker"]');
    await app.until("[...document.querySelectorAll('#wk-ins .tli small')].some((x) => x.textContent.includes('Allow all'))", 'Allow all on the task row');
    await app.click('#views button[data-v="chat"]');
    // A Claude account ignores it: the card comes as before.
    await app.evaluate("await window.ide.call('settings:save', { workerModel: 'claude-opus-5-5' }); return 1;");
    await app.say('@fake task - permission=all Cloud job\n@@fake permission rm -rf dist\n@@fake result Done.');
    await app.until(`(document.querySelector('${DEC}')?.innerText ?? '').includes('rm -rf dist')`, 'the card on the Claude account');
    await app.click(answer('allow'));
    s = await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done') && (await window.ide.call('state'));", 'both tasks done');
    assert.equal(s.workers.find((w) => w.id === s.tasks[1].workerId).accountId, 'a');
  });
}

const menuRows = "[...document.querySelectorAll('#ctxmenu:not([hidden]) .menu-item')].map((b) => [b.dataset.action, b.dataset.v, b.disabled ? 'off' : ''].filter(Boolean).join(' '))";
const goneState = () => {
  const s = JSON.parse(pausedState());
  // Its folder went with the merge; the other Worker is there to go on to.
  s.workers = [{ ...s.workers[0], cwd: path.join(os.tmpdir(), 'oma-no-such-folder') }, { ...s.workers[0], id: 'W-02', title: 'Next one', status: 'idle', taskIds: [] }];
  // 'merged' is no status of the app, on purpose: a record it does not know must not stop the window from drawing (T-0730).
  s.tasks[0] = { ...s.tasks[0], status: 'merged', finishedAt: s.tasks[0].createdAt };
  s.counters.worker = 2;
  return JSON.stringify(s);
};

flow('a Worker has one menu, by the right button and Shift+F10, in the Workers list as in the sidebar; with its folder gone, the ways into it are off (T-0653)', { repos: ['demo'], files: { get 'data/state.json'() { return goneState(); } } }, async (app) => {
  await app.click('#views button[data-v="worker"]');
  const row = '#wk-list .wrow[data-key="W-01"] .li-main';
  await app.until(`!!document.querySelector('${row}')`, 'the Workers list');
  const OFF = ['open-with editor off', 'open-with terminal off', 'open-with reveal off', 'open-worker', 'open-beside'];
  const isOff = `${menuRows}.slice(0, 5).join('|') === '${OFF.join('|')}'`;
  await app.evaluate(`const e = document.querySelector('${row}'), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 })); return 1;`);
  await app.until(isOff, 'the menu, the folder ways off', undefined, menuRows);
  assert.equal(await app.evaluate("document.activeElement.dataset.action"), 'open-worker', 'the focus on the first row that is on');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#ctxmenu').hidden", 'the menu closed');
  await app.evaluate(`document.querySelector('${row}').focus(); return 1;`);
  await app.key('F10', 'F10', 121, 8);
  await app.until(isOff, 'the same menu from the keyboard', undefined, menuRows);
  await app.key('Escape', 'Escape', 27);
  // The header's button is off too, and says why; the copies in its menu stay.
  await app.click(row);
  await app.until("document.querySelector('#ws-open .osplit-main')?.getAttribute('aria-disabled') === 'true'", 'the open button off');
  assert.match(await app.evaluate("document.querySelector('#ws-open .osplit-main').dataset.tip"), /No worktree/);
  assert.equal(await app.evaluate("document.querySelector('#ws-open .osplit-main').hasAttribute('data-action')"), false);
  // Archived, its button is gone: the toast says so, and the focus goes on to the other Worker.
  await app.click('#wk-ins [data-action="worker-archive"]');
  await app.until("!document.getElementById('dlg').hidden || (document.querySelector('#confirm-ok')?.getClientRects().length ?? 0) > 0", 'the question');
  await app.click('[data-action="confirm-ok"]');
  await app.until("(document.querySelector('#toasts')?.innerText ?? '').includes('W-01 archived')", 'the toast');
  await app.until("document.activeElement !== document.body && !!document.activeElement?.getClientRects().length", 'the focus somewhere on the screen');
});

flow('a conversation that could not be read says so, not that it is empty (T-0653)', { repos: ['demo'], files: { get 'data/state.json'() { return goneState(); } } }, async (app) => {
  const thread = "document.querySelector('#ws-thread').innerText.trim()";
  await app.click('#views button[data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow[data-key=\"W-02\"]')", 'the Workers list');
  await app.evaluate("await window.ide.call('e2e:failNext', 'worker:log', 1); return 1;");
  await app.click('#wk-list .wrow[data-key="W-02"] .li-main');
  await app.until(`${thread} === 'Messages could not be read'`, 'the failure in the conversation', undefined, thread);
});

flow('the Worker tab pressed again in a Worker\'s conversation goes back to the Worker list (T-0369)', {}, async (app) => {
  await app.say('@fake task - Write the notes\n@@fake result Wrote the notes.');
  await app.until("window.ide.call('state').then((s) => s.workers.length === 1)", 'a Worker');
  const talk = "document.querySelector('#ws-input')?.offsetParent != null";
  await app.click('#views button[data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]')", 'the Worker list');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until(talk, "the Worker's conversation");
  await app.click('#views button[data-v="worker"]');
  await app.until(`!(${talk}) && !!document.querySelector('#wk-list .wrow')?.offsetParent`, 'the Worker list again');
  // From another view the tab shows the Worker view as it was left.
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until(talk, 'the conversation again');
  await app.click('#views button[data-v="chat"]');
  await app.click('#views button[data-v="worker"]');
  await app.until(talk, 'the conversation kept after the Chat tab');
});

// Every Worker on an open task (running, or waiting for the user or the Dispatcher) has its row under Running, and no
// other Worker does (T-0416): compared with the app's own state, so it holds whatever the Workers are doing.
const runMatches = (n, more = 'true') => `const s = await window.ide.call('state');
  const open = (w) => { const x = [...w.taskIds].reverse().map((id) => s.tasks.find((t) => t.id === id)).find((t) => t && ['running', 'waiting', 'queued'].includes(t.status)); return x && x.status !== 'queued'; };
  const want = s.workers.filter((w) => w.status !== 'archived' && w.status !== 'error' && (open(w) || ['running', 'starting', 'waiting'].includes(w.status))).map((w) => w.id).sort();
  const rows = [...document.querySelectorAll('#side-sec-run [data-ctx="worker"]')].map((r) => r.dataset.id).sort();
  window.__runSeen = [want, rows];
  return want.length ${n ? `=== ${n}` : '> 0'} && JSON.stringify(want) === JSON.stringify(rows) && ${more};`;

flow('every Worker at work is listed under Running, waiting for the user or the Dispatcher too, folded, narrow and after a restart (T-0416)', { own: true }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(1280, 800);
  await app.say(['@fake task - Hold for a permission', '@@fake permission npm install x', '@@fake result Installed.',
    '@fake task - Need a token', '@@fake blocked Need a token',
    '@fake task - Long run', '@@fake compact', '@@fake wait 15000', '@@fake result Ran.'].join('\n'));
  const three = runMatches(3);
  await app.until(runMatches(3, "s.workers.some((w) => w.status === 'waiting') && s.workers.some((w) => w.request)"), 'three Workers under Running: one asking the user, one the Dispatcher, one at work', 30_000);
  // Folded and back, and at 900px (folded by I1) once opened: the same rows.
  await app.click('#side-toggle');
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the panel folded');
  await app.click('#side-toggle');
  await app.until(three, 'the three rows after unfolding');
  await app.size(900, 700);
  await app.until("document.querySelector('#win').classList.contains('side-min')", 'the panel folded at 900px');
  await app.click('#side-toggle');
  await app.until(`const sd = document.querySelector('#side'); if (sd.scrollWidth > sd.clientWidth) return false; ${three}`, 'the three rows at 900px, no sideways scroll');
  await app.size(1280, 800);
  // The permission granted, that Worker finishes: its row goes, live.
  await app.click(answer('allow'));
  await app.until(runMatches(2), 'two rows once the permission was answered and its task done', 30_000);
  // After a restart: the Worker waiting for the Dispatcher is still listed, and every resumed one too.
  await waitFor(() => { try { return JSON.parse(fs.readFileSync(path.join(app.home, 'data', 'state.json'), 'utf8')).workers.some((w) => w.request); } catch { return false; } }, 'the request was never saved');
  await app.restart();
  await app.until(runMatches(0), 'the rows under Running after a restart', 30_000);
  // When the long run ends, only the Worker waiting for the Dispatcher stays.
  await app.until(runMatches(1), 'one row left: the Worker waiting for the Dispatcher', 40_000);
});
