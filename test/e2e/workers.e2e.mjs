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
  await app.say('@fake task - Write the release notes\n@@fake tokens 90000\n@@fake result Wrote the release notes.');
  await app.until("!!document.querySelector('#chat-thread .attach[data-task] [data-action=\"reply\"]')", 'the first result');
  let s = await app.state();
  const first = task(s, 'Write the release notes');
  assert.equal(first.status, 'done');
  // Finished with a large context: left as it is, so a follow-up still has all of it.
  assert.equal(s.workers.find((w) => w.id === first.workerId).contextTokens, 90000);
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
  assert.ok(at(/Compacting the conversation \(90K\)/) > at(/\[Task T-0002\]/), log);
  assert.ok(at(/Compacted the conversation \(90K → 23K\)/) < at(/RESULT: Polished/), log);
  assert.equal(s.workers.find((w) => w.id === first.workerId).contextTokens, 22500);
  assert.ok(!s.workers.find((w) => w.id === first.workerId).compactingSince, 'no compaction left under way');
});

flow('a URL in a result is a short link on the card and a link in its words', {}, async (app) => {
  await app.say('@fake task - Publish notes\n@@fake result Published [Release notes](https://claude.ai/artifact/abc123), see https://claude.ai/artifact/abc123 today.');
  await app.until("!!document.querySelector('#chat-thread .attach .rsec-links a[data-href=\"https://claude.ai/artifact/abc123\"]')", 'the artifact link on the result card');
  // The links, then the icon-only conversation, reply and bookmark buttons, named by their labels.
  const card = await app.evaluate("[...document.querySelectorAll('#chat-thread .attach :is(.rsec-links, .rsec-foot) :is(a, button)')].map((a) => a.innerText || a.getAttribute('aria-label')).join('|')");
  assert.match(card, /^Release notes ↗\|Open W-\d+ conversation\|Reply\|Bookmark$/);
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
  assert.match(await app.evaluate("[...document.querySelectorAll('#chat-thread .attach :is(.rsec-links, .rsec-foot) :is(a, button)')].map((a) => a.innerText || a.getAttribute('aria-label')).join('|')"), /^example\.com ↗\|Artifact ↗\|Open W-\d+ conversation\|Reply\|Bookmark$/);
  await app.until(`!!document.querySelector('#chat-ins .res .rsec-links a[data-href="${art}"]')`, 'the artifact link on the inbox row');
  const t = task(await app.state(), 'Audit the UI');
  assert.equal(t.summary, 'Wrote the UI audit.');
  assert.deepEqual(t.links, ['https://example.com/notes', art]);
  // The Worker list names them, its side panel links them, and its conversation shows the LINK line as a link.
  await app.click('button[data-v="worker"]');
  assert.match(await app.evaluate("document.querySelector('#wk-list .wrow').innerText"), /Wrote the UI audit\. · example\.com Artifact/);
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until(`!!document.querySelector('.mini a[data-href="${art}"]')`, 'the artifact link under its tasks');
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
  // In the chat, a row that needs the user: the task, its Worker, the step it stopped at, and Continue as an icon.
  const FAILED = '#chat-thread .evrow[data-ev="failed"]';
  await app.until(`!!document.querySelector('${FAILED} [data-action="worker-continue"]')`, 'the failure row with Continue');
  assert.match(await app.evaluate(`document.querySelector('${FAILED}').innerText`), /T-\d+\s+Break\s+W-\d+\s+Failed 2\/3/);
  assert.match(await app.evaluate(`document.querySelector('${FAILED} .evt').dataset.tip`), /The build is broken/);
  await app.click('button[data-v="worker"]');
  const row = await app.evaluate("document.querySelector('#wk-list .wrow').innerText");
  assert.match(row, /Failed/);
  assert.match(row, /W-\d+ · general · Stopped at 2\/3 · Build it · The build is broken/);
  assert.doesNotMatch(row, /Idle|just now ago/);
  assert.match(await app.evaluate("document.querySelector('#wk-list .vhead small').innerText"), /^1 failed$/);
  // Continue is a button beside the row's own, and sends the Worker on: the task is reopened and finishes.
  assert.equal(await app.evaluate("!!document.querySelector('#wk-list [data-action=\"select-worker\"] [data-action=\"worker-continue\"]')"), false);
  await app.click('#wk-list [data-action="worker-continue"]');
  const done = await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done') && (await window.ide.call('state'));", 'the task done after Continue');
  assert.equal(done.tasks.length, 1);
  await app.until("!document.querySelector('#side [data-sec=\"err\"] .row') && !document.querySelector('#wk-list [data-action=\"worker-continue\"]')", 'the failure mark gone');
});

flow('a message to a Worker stays with it: its end is a row in the chat and a result in the inbox; forward sends one message on to the Dispatcher', {}, async (app) => {
  await app.say('@fake task - Polish\n@@fake result First pass.');
  const s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.status === 'done') && (await window.ide.call('state'));", 'the task done');
  const wid = task(s, 'Polish').workerId;
  const updates = "(await window.ide.call('e2e:updates'))";
  await app.until(`return !(await window.ide.call('state')).dispatcher.busy && ${updates}.length === 0`, 'the Dispatcher done with the first result');
  // Written to the Worker: nothing goes to the Dispatcher, and the end leaves it one line that wakes nothing.
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(wid)}, 'One more.\\n@fake result Second pass.', []); return 1;`);
  await app.until(`return ${updates}.some((u) => u.startsWith('The user worked with ${wid} directly:') && u.includes('Second pass'))`, 'the quiet line for the Dispatcher');
  assert.deepEqual((await app.evaluate(`return ${updates}`)).length, 1);
  await app.until(`const c = (await window.ide.call('state')).chat.find((x) => x.ev?.k === 'direct'); return !!c && !!document.querySelector('#chat-thread .evblk .evln[data-ev="direct"]');`, 'the result as an event line in the chat');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .attach').length"), 1);
  await app.until("document.querySelectorAll('#chat-ins .res').length === 2", 'both results in the inbox');
  // Forward on: one message goes to the Dispatcher too, and its end wakes it.
  await app.click('button[data-v="worker"]');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  await app.until("document.querySelector('#ws-input')?.offsetParent !== null", "the Worker's composer");
  await app.click('#ws-fwd');
  assert.equal(await app.evaluate("document.querySelector('#ws-fwd').getAttribute('aria-pressed')"), 'true');
  await app.evaluate("const el = document.querySelector('#ws-input'); el.value = 'Last one.\\n@fake result Third pass.'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ws-form').requestSubmit(); return 1;");
  await app.until("document.querySelector('#ws-fwd').getAttribute('aria-pressed') === 'false'", 'forward off after one message');
  await app.until("!!document.querySelector('#ws-thread .bub.me .bub-via')", 'the forwarded message marked');
  await app.until(`return (await window.ide.call('state')).chat.some((c) => c.kind === 'result' && !c.ev && c.text.includes('Third pass'))`, 'a result card for the forwarded turn');
  await app.until(`return ${updates}.length === 0`, 'the Dispatcher woke and took the news');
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

flow('a result runs again at the back of the queue, Undo takes it out, and edit or duplicate puts it in the composer', { settings: { maxWorkers: 1 } }, async (app) => {
  await app.say('@fake task - First\n@@fake result One.');
  await app.until("!!document.querySelector('#chat-ins .res[data-ctx=\"result\"]')", 'the result of First');
  await app.say('@fake task - Hold\n@@fake permission npm run hold\n@@fake result Held.');
  await app.until(`!!document.querySelector('${DEC}')`, "Hold's permission card: the one slot is taken");
  let s = await app.state();
  const first = task(s, 'First');
  const res = `#chat-ins .res[data-task="${first.id}"]`;
  // On focus the row's time gives way to Run again and its menu.
  await app.evaluate(`document.querySelector('${res}').focus(); return 1;`);
  await app.until(`getComputedStyle(document.querySelector('${res} .res-t time')).visibility === 'hidden'`, 'the time hidden under the buttons');
  assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${res} .row-acts button')].map((b) => b.getAttribute('aria-label'))`), ['Run again now', 'More', 'Clear']);
  // Run again now: a new task with the same request, last in line; Undo cancels it.
  await app.click(`${res} [data-action="res-rerun"]`);
  s = await app.until(`return (await window.ide.call('state')).tasks.some((x) => x.rerunOf === '${first.id}') && (await window.ide.call('state'));`, 'the rerun');
  const again = s.tasks.find((x) => x.rerunOf === first.id);
  assert.equal(again.status, 'queued');
  assert.equal(again.prompt, first.prompt);
  await app.until(`(document.querySelector('#toasts')?.innerText ?? '').includes('${again.id} added to the queue')`, 'the queued toast');
  await app.click('#toasts .toast .linkbtn');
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

flow('the hand-outs of one turn are a line each that opens the task in its Worker\'s Summary', {}, async (app) => {
  await app.say('@fake task - One\n@@fake result One.\n@fake task - Two\n@@fake permission npm run two\n@@fake result Two.');
  const LINE = '#chat-thread .c-tasks > .c-act[data-action="task-go"]';
  await app.until(`document.querySelectorAll('${LINE}').length === 2`, 'a line for each of the two tasks');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .c-tasks').length"), 1);
  assert.equal(await app.evaluate(`[...document.querySelectorAll('${LINE} b')].map((b) => b.textContent).join('|')`), 'One|Two');
  // While a task asks, its line has the asking icon; there is no Tasks item on the rail.
  await app.until(`!!document.querySelector('${DEC}')`, 'the permission card');
  await app.until(`!!document.querySelector('${LINE}:nth-child(2) .ic.k-ask')`, 'the asking icon on Two');
  assert.equal(await app.evaluate("!!document.querySelector('#ins-tab-tasks')"), false);
  await app.click(answer('allow'));
  await app.until("return (await window.ide.call('state')).tasks.every((x) => x.status === 'done');", 'both tasks done');
  await app.until(`document.querySelectorAll('${LINE} .ic.k-done').length === 2`, 'both lines done');
  // A line opens its Worker's Summary with the task's card ringed.
  const two = (await app.state()).tasks.find((x) => x.title === 'Two');
  await app.click(`${LINE}[data-id="${two.id}"]`);
  await app.until(`!document.querySelector('#ws-sum').hidden && document.querySelector('#ws-sum .sum-task.pane-hit')?.dataset.task === '${two.id}'`, 'Two ringed in its Worker\'s Summary');
  assert.equal(await app.evaluate("document.querySelectorAll('#ws-sum .sum-task.pane-hit').length"), 1);
  await app.evaluate("document.querySelector('#ws-sum').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1;");
  await app.until("!document.querySelector('#ws-sum .pane-hit')", 'the ring gone at the next press');
});

flow('what is typed for one Worker waits for that Worker while another one is open', {}, async (app) => {
  await app.say('@fake task - First\n@@fake result Done.\n@fake task - Second\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 2", 'both tasks done');
  await app.click('#side [data-action="done-toggle"]');
  await app.until("document.querySelectorAll('#side [data-action=\"open-worker\"]').length >= 2", 'both Workers in the sidebar');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  const open = async (id) => {
    await app.click(`#side [data-action="open-worker"][data-id="${id}"]`);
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

flow('two Workers side by side: Ctrl+\\ opens one beside, F6 and a click switch, a narrow window shows one, ✕ closes, a restart brings them back', { repos: ['demo'] }, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  await app.size(1440, 860);
  await app.say('@fake task demo Left\n@@fake write src/left.ts export const L = 1;\n@@fake result Done.\n@fake task - Right\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 2", 'both tasks done');
  await app.click('#side [data-action="done-toggle"]');
  await app.until("document.querySelectorAll('#side [data-action=\"open-worker\"]').length >= 2", 'both Workers in the sidebar');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  const selected = (id) => `document.querySelector('#ws-title').textContent.startsWith('${id} ')`;
  const beside = (id) => `!document.querySelector('#wk-pair').hidden && document.querySelector('#wp-head .st b')?.textContent.startsWith('${id} ')`;
  await app.click(`#side [data-action="open-worker"][data-id="${b}"]`);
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
  // A click in the other pane selects it; the work pane's Overview opens its Summary in the centre, under a back button.
  await app.click('#wp-thread');
  await app.until(`${selected(a)} && ${beside(b)}`, `${a} selected by a click`);
  await app.click('#wp-tab-overview');
  await app.click('#wk-sumbtn');
  await app.until(`${selected(a)} && ${beside(b)} && !document.querySelector('#ws-sum').hidden && !!document.querySelector('#ws-back')`, `${a} selected on its summary`);
  await app.click('#wp-thread');
  await app.until(`${selected(b)} && ${beside(a)}`, `${b} selected again by a click`);
  // Below the width two panes need, one shows; wide again, both are back.
  await app.size(1000, 760);
  await app.until(`document.querySelector('#wk-pair').hidden && ${selected(b)}`, 'one pane in a narrow window');
  await app.size(1440, 860);
  await app.until(beside(a), 'both panes again');
  // A restart opens both as they were, the other pane loading its changes.
  await app.click('#wp-thread');
  await app.until(selected(a), `${a} selected again`);
  await app.click('#wp-tab-changes');
  await app.until("!!document.querySelector('#wk-ins .wp-fp')", 'its changed files in the pane');
  await app.click('#wk-ins .wp-fp');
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

flow('a running row shows a card with its whole title, its steps and what it does now, by hover or keyboard, and Esc closes it', {}, async (app) => {
  const long = 'Lay out the left sidebar below a top strip, keep the traffic lights clear on macOS and check every narrow width';
  await app.say(`@fake task - ${long}\n@@fake steps Reproduce | Fix the wait | Run e2e | Open PR\n@@fake step 1\n@@fake step 2\n@@fake tool gh pr checks 212 --watch\n@@fake wait 60000`);
  await app.until("document.querySelector('#side .rg .row[data-tip-card]')?.innerText.includes('Run e2e')", 'the running row at step 3');
  const CARD = "[document.querySelector('#tip')].find((t) => t.classList.contains('card') && t.classList.contains('on') && !t.hidden)";
  await app.hover('#side .rg .row[data-tip-card] .row-main');
  await app.until(`!!${CARD}?.querySelector('.rc-steps')`, 'the card on hover');
  // The row's own buttons (stop, open) are in the row's line, in sight, and take the click only there.
  const acts = await app.evaluate("const row = document.querySelector('#side .rg .row[data-tip-card]'); const a = row.querySelector('.row-acts'); const r = a.getBoundingClientRect(), b = row.getBoundingClientRect(); const cs = getComputedStyle(a); return { shown: cs.display !== 'none' && cs.opacity === '1', inside: r.top >= b.top && r.bottom <= b.bottom && r.right <= b.right, n: a.children.length };");
  assert.deepEqual(acts, { shown: true, inside: true, n: 2 });
  const c = await app.evaluate(`const t = ${CARD}; return { title: t.querySelector('.rc-t').textContent, steps: [...t.querySelectorAll('.rc-steps li')].map((l) => l.className + ' ' + l.textContent), now: t.querySelector('.rc-now').textContent, n: t.querySelector('.rc-p').textContent, icons: t.querySelectorAll('.rc-steps li.done svg, .rc-steps li.cur svg').length, clicks: getComputedStyle(t).pointerEvents };`);
  assert.equal(c.title, long);
  assert.deepEqual(c.steps, ['done 1. Reproduce', 'done 2. Fix the wait', 'cur 3. Run e2e', 'todo 4. Open PR']);
  assert.match(c.now, /pr checks 212 --watch/);
  assert.equal(c.n, '3/4');
  assert.equal(c.icons, 3);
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
  await app.click('#side [data-action="done-toggle"]');
  await app.until(`!!document.querySelector('#side [data-action="open-worker"][data-id="${w.id}"]')`, 'the Worker row');
  await app.click(`#side [data-action="open-worker"][data-id="${w.id}"]`);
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
  await app.until("!!document.querySelector('.snav-i[data-id=\"general\"]')", 'Settings');
  await app.click('.snav-i[data-id="general"]');
  await app.until("document.getElementById('set-ecmd')?.classList.contains('bad') && /cursor/.test(document.querySelector('.srow .ewarn').textContent)", 'the missing command marked');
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
  await app.click('#side [data-action="done-toggle"]');
  await app.until(`!!document.querySelector('#side [data-action="open-worker"][data-id="${w.id}"]')`, 'the Worker row');
  await app.click(`#side [data-action="open-worker"][data-id="${w.id}"]`);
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
  // The finished Worker may be listed already or wait under Done today.
  const row = `#side [data-action="open-worker"][data-id="${w.id}"]`;
  await app.until(`!!document.querySelector('${row}') || !!document.querySelector('#side [data-action="done-toggle"]')`, 'the Worker row or Done today');
  if (!(await app.evaluate(`return !!document.querySelector('${row}');`))) await app.click('#side [data-action="done-toggle"]');
  await app.until(`!!document.querySelector('${row}')`, 'the Worker row');
  await app.click(row);
  await app.click('#wp-tab-changes');
  await app.until("document.querySelectorAll('#wk-ins .wp-fp').length === 3", 'three files in the pane');
  await app.click('#wk-ins .wp-fp');
  await app.until("document.querySelectorAll('#ws-diff .df').length === 3", 'three file cards');
  const seen = () => app.evaluate("return document.querySelector('#ws-diff .seen-n').textContent;");
  const open = () => app.evaluate("return [...document.querySelectorAll('#ws-diff .df.open .df-t .p')].map((p) => p.textContent);");
  assert.equal(await seen(), '0 / 3 seen');
  assert.equal((await open()).length, 3, 'files not seen are open');

  // A lock file is not drawn until asked.
  const lock = "[...document.querySelectorAll('#ws-diff .df')].find((d) => d.innerText.includes('yarn.lock'))";
  await app.until(`!!${lock}.querySelector('[data-action="diff-big"]')`, 'the lock file folded away');
  await app.evaluate(`${lock}.querySelector('[data-action="diff-big"]').click(); return 1;`);
  await app.until(`!${lock}.querySelector('[data-action="diff-big"]') && !!${lock}.querySelector('.dr.can')`, 'the lock file drawn');

  // Seen on its card closes it.
  await app.evaluate("[...document.querySelectorAll('#ws-diff .df')].find((d) => d.innerText.includes('notes.txt')).querySelector('.xck').click(); return 1;");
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
  await app.key('KeyS', 's', 83);
  await app.until("!!document.querySelector('#ws-diff .df-b.s') && !document.querySelector('#ws-diff .df-b.u')", 'side by side');
  await app.size(1000);
  await app.until(`document.querySelector('${split}').disabled && !document.querySelector('#ws-diff .df-b.s')`, 'one column in a narrow pane', 20_000, `return document.querySelector('#ws-diff').clientWidth + ' wide, split disabled: ' + document.querySelector('${split}').disabled;`);
  assert.equal(await app.evaluate("return document.querySelector('#ws-diff').scrollWidth <= document.querySelector('#ws-diff').clientWidth;"), true, 'nothing scrolls sideways');
  await app.size(1800);
  await app.until("!!document.querySelector('#ws-diff .df-b.s')", 'side by side again when wide');
  await app.evaluate("localStorage.removeItem('oma.diffLayout'); return 1;");
});

flow("the work pane beside a Worker: a turn's tool calls are one chip that rings them in Activity, a changed file is quoted, the log shows the calls (T-0254)", { repos: ['demo'] }, async (app) => {
  await app.say('@fake task demo Tidy the tax\n@@fake tool Read src/tax.ts\n@@fake tool Bash $ npm test !! exit 1\n@@fake write src/tax.ts export const tax = 1;\n@@fake write notes/tax.md # Tax\n@@fake file notes/tax.md\n@@fake result Done.');
  await app.until("document.querySelectorAll('#chat-ins .res').length >= 1", 'the task done');
  const w = (await app.state()).workers[0];
  await app.size(1400, 900);
  const row = `#side [data-action="open-worker"][data-id="${w.id}"]`;
  await app.until(`!!document.querySelector('${row}') || !!document.querySelector('#side [data-action="done-toggle"]')`, 'the Worker row or Done today');
  if (!(await app.evaluate(`return !!document.querySelector('${row}');`))) await app.click('#side [data-action="done-toggle"]');
  await app.until(`!!document.querySelector('${row}')`, 'the Worker row');
  await app.click(row);

  // The thread: one chip for the turn's calls, with what failed; the pane opens on Overview.
  const CHIP = '#ws-thread .c-act[data-action="wp-turn"]';
  await app.until(`!!document.querySelector('${CHIP}')`, 'the turn chip');
  assert.equal(await app.evaluate(`document.querySelectorAll('${CHIP}').length`), 1);
  assert.match(await app.evaluate(`document.querySelector('${CHIP}').innerText.split(/\\s+/).join(' ')`), /^Tools 4 Read · Bash · Write 2 1 failed \d/);
  assert.equal(await app.evaluate("document.querySelector('#wp-tab-overview').getAttribute('aria-selected')"), 'true');
  await app.until("[...document.querySelectorAll('#wk-ins .wp-tabs [role=tab]')].map((b) => b.innerText.split(/\\s+/).join(' ')).join('|') === 'Overview|Activity|Changes 2|Files 1'", 'the tabs with their counts');
  assert.equal(await app.evaluate("document.querySelector('#ws-crumb').hidden && !document.querySelector('.shead [role=tablist]')"), true, 'no tabs over the conversation');

  // The chip: Activity, its turn ringed, a call per row, the failure with its error.
  await app.click(CHIP);
  await app.until("document.querySelector('#wp-tab-activity')?.getAttribute('aria-selected') === 'true' && !!document.querySelector('#wk-ins .wp-turn.pane-hit')", 'the turn ringed in Activity');
  const calls = JSON.parse(await app.evaluate("return JSON.stringify([...document.querySelectorAll('#wk-ins .pane-hit .wp-call')].map((r) => [r.querySelector('b').innerText, r.querySelector('.wp-arg').innerText, r.classList.contains('err')]));"));
  assert.deepEqual(calls, [['Read', 'src/tax.ts', false], ['Bash', '$ npm test', true], ['Write', 'src/tax.ts', false], ['Write', 'notes/tax.md', false]]);
  assert.equal(await app.evaluate("document.querySelector('#wk-ins .wp-call.err .pill').innerText.trim()"), 'exit 1');
  // Each call with when it started and how long it took (what the composer's Log button showed before T-0269).
  const times = JSON.parse(await app.evaluate("return JSON.stringify([...document.querySelectorAll('#wk-ins .pane-hit .wp-call .wp-tm')].map((e) => e.innerText.trim()));"));
  assert.equal(times.length, 4);
  for (const tm of times) assert.match(tm, /^\d\d:\d\d · \d/);
  assert.match(await app.evaluate("document.querySelector('#wk-ins .pane-hit .wp-th').innerText.split(/\\s+/).join(' ')"), /^Turn 1 \d\d:\d\d · 1 failed · \d/);
  assert.equal(await app.evaluate(`const g = document.createElement('section'); g.className = 'group wp-turn'; document.querySelector('#wk-ins .wp-body').append(g);
    const same = getComputedStyle(document.querySelector('#wk-ins .pane-hit')).backgroundColor === getComputedStyle(g).backgroundColor; g.remove(); return same;`), true, 'a ring, no fill');
  // Another tab lets the ring go.
  await app.click('#wp-tab-files');
  await app.click('#wp-tab-activity');
  await app.until("!!document.querySelector('#wk-ins .wp-turn') && !document.querySelector('#wk-ins .pane-hit')", 'no ring once another tab was picked');

  // Changes: the file with its counts; its quote goes into the composer, a click on it opens its diff in the centre.
  await app.click('#wp-tab-changes');
  await app.until("document.querySelectorAll('#wk-ins .wp-file').length === 2", 'the changed files');
  const TAX = '#wk-ins .wp-fp[data-path="src/tax.ts"]';
  assert.match(await app.evaluate(`document.querySelector('${TAX}').closest('.wp-file').innerText.split(/\\s+/).join(' ')`), /^A tax\.ts src \+1 −0$/);
  await app.click('#wk-ins .wp-file [data-action="wp-cite"][data-path="src/tax.ts"]');
  assert.equal(await app.evaluate("document.querySelector('#ws-input').value"), 'src/tax.ts +1 −0 ');
  await app.click(TAX);
  await app.until("!document.querySelector('#ws-diff').hidden && !!document.querySelector('#ws-diff .df.focus') && !!document.querySelector('#ws-back')", 'the diff in the centre');
  assert.match(await app.evaluate("document.querySelector('#ws-crumb .crumb').innerText.split(/\\s+/).join(' ')"), /^Changes 2$/);
  await app.until(`document.querySelector('${TAX}')?.closest('.wp-file').classList.contains('pane-hit')`, 'the file ringed in the pane');

  // Files: what the task made.
  await app.click('#wp-tab-files');
  await app.until("!!document.querySelector('#wk-ins .wp-fl')", 'the file row');
  assert.equal(await app.evaluate("document.querySelector('#wk-ins .wp-fl').innerText.trim()"), 'tax.md');

  // Back to the thread: the composer has no Log button (T-0269).
  await app.click('#ws-back');
  await app.until("!document.querySelector('#ws-thread').hidden", 'the thread back');
  assert.equal(await app.evaluate("!!document.querySelector('#ws-logbtn, #ws-log, #chat-logbtn, #chat-log')"), false);

  // A narrow window: the pane's rows stay inside it.
  await app.click(CHIP);
  await app.size(900, 760);
  await app.until("const ins = document.querySelector('#wk-ins'); return ins.offsetWidth === 0 || ins.scrollWidth <= ins.clientWidth;", 'nothing runs out sideways at 900px');
});

flow("a Worker's conversation is a timeline: a turn for each request, all open until folded, its rows on a rail, the waiting question one row that goes to its card (T-0258)", { repos: ['demo'] }, async (app) => {
  await app.say('@fake task demo Tidy the tax\n@@fake tool Read src/tax.ts\n@@fake tool Bash $ npm test !! exit 1\n@@fake say The rounding test failed.\n@@fake result Done.');
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.status === 'done')", 'the task done');
  const w = (await app.state()).workers[0];
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(w.id)}, 'Round half up.\\n@fake tool Edit src/tax.ts\\n@fake say Half up now.\\n@fake ask Open the PR now? | Open | Wait', []); return 1;`);
  await app.until("return (await window.ide.call('state')).decisions.some((d) => d.status === 'pending')", 'the question');
  await app.size(1400, 900);
  await app.click('button[data-v="worker"]');
  const row = `#wk-list [data-action="select-worker"][data-id="${w.id}"]`;
  await app.until(`!!document.querySelector('${row}')`, 'the Worker row');
  await app.click(row);
  await app.until("document.querySelectorAll('#ws-thread > .turn').length === 2 && !!document.querySelector('#ws-thread .h-need')", 'two turns and the question row');

  // The heads: what was asked, the tools and failures, the Worker's state on the last only; every turn is open (T-0265).
  const heads = JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('#ws-thread > .turn > .turn-h')].map((h) => ({
    title: h.querySelector('b').innerText, cnt: h.querySelector('.cnt').innerText.split(/\\s+/).join(' '), pill: !!h.querySelector('.pill'),
    open: h.getAttribute('aria-expanded'), hidden: document.getElementById(h.getAttribute('aria-controls')).hidden, time: /^\\d\\d:\\d\\d$/.test(h.querySelector('time').innerText) })));`));
  assert.deepEqual(heads, [
    { title: '[Task T-0001] Tidy the tax', cnt: 'Tools 2 1 failed', pill: false, open: 'true', hidden: false, time: true },
    { title: 'Round half up.', cnt: 'Tools 1', pill: true, open: 'true', hidden: false, time: true },
  ]);
  // The last turn's rows on the rail: the request, the Worker's words, its burst, the question; each with its dot.
  const dots = await app.evaluate("[...document.querySelectorAll('#ws-thread > .turn:last-of-type .turn-b > .e')].map((e) => [...e.classList].find((c) => c.startsWith('e-'))).join(' ')");
  // The burst's place among the Worker's rows follows its calls' times, which the fake agent gives in the same moment.
  assert.match(dots, /^e-me ((e-say|e-tool) )+e-ask$/);
  assert.equal(dots.split(' ').filter((d) => d === 'e-tool').length, 1, dots);
  assert.equal(await app.evaluate("!!document.querySelector('#ws-thread > .turn:last-of-type .e-me .bub.me')"), true, 'the request is a card on the rail');

  // A head folds its turn, which stays folded when the thread is drawn again.
  await app.click('#ws-thread > .turn:first-of-type > .turn-h');
  await app.until("document.querySelector('#ws-thread > .turn:first-of-type > .turn-h').getAttribute('aria-expanded') === 'false' && document.querySelector('#ws-thread > .turn:first-of-type > .turn-b').hidden", 'the first turn folded');
  assert.equal(await app.evaluate("document.querySelector('#ws-thread > .turn:first-of-type .e-err .h-burst[data-action=\"wp-turn\"]') !== null"), true, 'the failed burst has a red dot and opens Activity');
  await app.click('#wp-tab-overview');
  await app.click('#wk-sumbtn');
  await app.click('#ws-back');
  await app.until("!!document.querySelector('#ws-thread > .turn') && document.querySelector('#ws-thread > .turn:first-of-type > .turn-b').hidden", 'still folded after a redraw');

  // The question's row takes the keyboard to its card.
  await app.click('#ws-thread .h-need');
  await app.until("!!document.activeElement?.closest('#ws-tray .dec')", 'the focus on the card in the tray');
  // While the question waits, the last turn holds its row and stays open when folded and drawn again.
  await app.click('#ws-thread > .turn:last-of-type > .turn-h');
  await app.click('#wp-tab-overview');
  await app.click('#wk-sumbtn');
  await app.click('#ws-back');
  await app.until("const b = document.querySelector('#ws-thread > .turn:last-of-type > .turn-b'); return !!b && !b.hidden && !!b.querySelector('.h-need');", 'the last turn open with the question');

  // Found words in a folded turn (the first, folded above): the turn opens to show the current match, and every match has its tick.
  await app.until("document.querySelector('#ws-thread > .turn:first-of-type > .turn-b').hidden", 'the first turn still folded');
  await app.evaluate("document.querySelector('#ws-input').focus(); return 1;");
  await app.key('KeyF', 'f', 70, 2);
  await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette opened by Ctrl+F');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'rounding test'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("const el = [...document.querySelectorAll('.cmdk-it')].find((x) => x.innerText.includes('rounding test failed')); el?.click(); return !!el;", 'the Worker line among the results', 20_000);
  await app.until(`const cur = document.querySelector('#ws-thread mark.find.cur'), b = cur?.closest('.turn-b');
    return !!b && !b.hidden && b === document.querySelector('#ws-thread > .turn:first-of-type > .turn-b') && document.querySelectorAll('.find-ticks i').length === document.querySelectorAll('#ws-thread mark.find').length;`, 'the match shown in its opened turn');
  await app.key('Escape', 'Escape', 27);

  // A narrow window: the rail stays inside the thread.
  await app.size(900, 760);
  await app.until("const th = document.querySelector('#ws-thread'); return th.offsetWidth > 0 && th.scrollWidth <= th.clientWidth;", 'nothing runs out sideways at 900px');
});

flow("a Worker's conversation cut back to its last page while followed does not load the cut page straight back, so it does not jump on each new line (T-0271)", {}, async (app) => {
  const says = Array.from({ length: 405 }, (_, i) => `@@fake say Line ${i + 1}.`).join('\n');
  await app.say(`@fake task - Long talk\n${says}\n@@fake result Talked.`);
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.status === 'done')", 'the task done', 120_000);
  const w = (await app.state()).workers[0];
  await app.size(1400, 900);
  await app.click('button[data-v="worker"]');
  const row = `#wk-list [data-action="select-worker"][data-id="${w.id}"]`;
  await app.until(`!!document.querySelector('${row}')`, 'the Worker row');
  // Rows out of the layout: the turns as short as folded ones, so the top of the thread is in reach after a cut.
  await app.evaluate("const s = document.createElement('style'); s.textContent = '#ws-thread .turn-b { display: none; }'; document.head.append(s); return 1;");
  await app.click(row);
  const has = (line) => `document.querySelector('#ws-thread').textContent.includes('${line}')`;
  await app.until(`!document.querySelector('#ws-thread .pg-top') && ${has('Line 1.')}`, 'the whole conversation loaded', 30_000);

  await app.evaluate(`window.__loads = 0;
    new MutationObserver(() => { if (document.querySelector('#ws-thread .pg-top')?.textContent === 'Loading…') window.__loads++; })
      .observe(document.querySelector('#ws-thread'), { subtree: true, childList: true, characterData: true });
    await window.ide.call('worker:send', ${JSON.stringify(w.id)}, 'One more.\\n@fake say Last line.', []); return 1;`);
  await app.until(`!!document.querySelector('#ws-thread .pg-top') && ${has('Last line.')} && !${has('Line 100.')}`, 'the new line drawn, the thread cut to its last page');
  // More lines draw the thread again, each time with its top in reach.
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(w.id)}, 'Again.\\n@fake say Second last line.', []); return 1;`);
  await app.until(has('Second last line.'), 'the next line drawn');
  assert.equal(await app.evaluate('window.__loads'), 0, 'the cut page not loaded back on its own');
  assert.equal(await app.evaluate(`!!document.querySelector('#ws-thread .pg-top') && !${has('Line 100.')}`), true, 'the thread still on its last page');

  // A wheel turned up leaves the end, also when the thread is too short to scroll: reaching the top loads it again.
  await app.evaluate("document.querySelector('#ws-thread').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true })); return 1;");
  // A window off screen draws a frame, and so tells the top's watch, only when the page changes (as harness capture does).
  await app.until(`document.body.style.opacity = document.body.style.opacity ? '' : '0.999'; return ${has('Line 100.')};`, 'the earlier page loaded once the wheel went up');
  await app.evaluate("document.body.style.opacity = ''; return 1;");
});
