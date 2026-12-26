// End-to-end flows: what the user typed is kept, and a call that failed is not reported as done (T-0607). A failing
// call is made with the test hook `e2e:failNext`; its text is "<channel> failed (e2e)". Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

/** Makes the next call of a channel fail. */
const failNext = (app, channel) => app.evaluate(`await window.ide.call('e2e:failNext', ${JSON.stringify(channel)}, 1); return 1;`);
/** The toasts so far, as text. */
const toasts = (app) => app.evaluate("return [...document.querySelectorAll('#toasts .toast')].map((x) => x.textContent.trim());");
/** Waits for the error of a failed call and checks that nothing said it went well. */
const failedOnly = async (app, channel, good) => {
  await app.until(`[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes(${JSON.stringify(channel)}))`, `the error of ${channel}`);
  assert.equal((await toasts(app)).some((x) => x.includes(good)), false, `no "${good}"`);
};
/** Types into a field as a person does (the page gets input events). */
const type = async (app, selector, text) => {
  await app.until(`!!document.querySelector(${JSON.stringify(selector)})`, `the field ${selector}`);
  await app.evaluate(`const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); e.select?.(); return 1;`);
  await app.cdp('Input.insertText', { text });
};
const settled = (app, title) => app.until(`const s = await window.ide.call('state'); return s.tasks.find((x) => x.title === ${JSON.stringify(title)} && x.status === 'done');`, `"${title}" done`, 30_000);
const openChanges = async (app, wid) => {
  await app.click('button[data-v="worker"]');
  const row = `#wk-list [data-action="select-worker"][data-id="${wid}"]`;
  await app.until(`!!document.querySelector('${row}')`, `${wid} in the list of Workers`);
  await app.click(row);
  await app.until("!!document.querySelector('#ws-tab-changes')", 'its tabs');
  await app.click('#ws-tab-changes');
};

const acc = { id: 'a', label: 'Team A', kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null };

flow('Settings: a token, an account name, a voice word and a theme that could not be saved stay where they were typed', { settings: { accounts: [acc], voiceOn: true } }, async (app) => {
  await app.click('[data-action="open-settings"]');

  await app.until("!!document.querySelector('#sheet [data-action=\"acc-menu\"][data-id=\"a\"]')", 'the account');
  await app.click('#sheet [data-action="acc-menu"][data-id="a"]');
  await app.click('#sheet [data-action="acc-rename"]');
  await type(app, '#acc-rename', 'Night shift');
  await failNext(app, 'account:rename');
  await app.click('[data-action="acc-rename-save"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('account:rename'))", 'the error');
  assert.equal(await app.evaluate("return document.querySelector('#acc-rename')?.value ?? null;"), 'Night shift');
  await app.click('[data-action="acc-rename-save"]');
  await app.until("!document.querySelector('#acc-rename')", 'the name saved');
  // The field is gone: the focus goes to the account's menu button (T-0653).
  await app.until("document.activeElement?.matches('#sheet [data-action=\"acc-menu\"][data-id=\"a\"]')", "the focus on the account's menu button");
  assert.equal((await app.state()).accounts[0].label, 'Night shift');

  await app.click('[data-action="pane"][data-id="integrations"]');
  await failNext(app, 'jira:token');
  await type(app, '#set-jtok', 'jira-token-typed');
  await app.evaluate("document.querySelector('#set-jtok').blur(); return 1;");
  await failedOnly(app, 'jira:token', 'Jira token saved');
  assert.equal(await app.evaluate("return document.querySelector('#set-jtok').value;"), 'jira-token-typed');

  await app.click('[data-action="pane"][data-id="voice"]');
  await failNext(app, 'settings:save');
  await type(app, '#set-vterm', 'planPaste');
  await app.key('Enter', 'Enter', 13);
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('settings:save'))", 'the error');
  assert.deepEqual(await app.evaluate("return { chips: document.querySelectorAll('#set-vmine .vterm').length, typed: document.querySelector('#set-vterm').value };"), { chips: 0, typed: 'planPaste' });

  await app.click('[data-action="pane"][data-id="display"]');
  await app.click('#tc-group [data-te="new"]');
  await app.click('#te [data-te="from"][data-id="ocean"]');
  await app.until("!!document.querySelector('#te-name')", 'the theme editor');
  await type(app, '#te-name', 'My sea');
  await failNext(app, 'settings:save');
  await app.click('#te [data-te="apply"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].filter((x) => x.textContent.includes('settings:save')).length > 0 && document.querySelector('#te-name')?.value === 'My sea'", 'the editor still open with the theme');
  await app.click('#te [data-te="apply"]');
  await app.until("!document.querySelector('#te-name')", 'the editor closed after the save');
  assert.deepEqual((await app.state()).settings.customThemes.map((c) => c.name), ['My sea']);
});

flow('the inspector: a memo, a suggestion and a cleared list whose call failed stay as they were, with what was typed', { repos: [] }, async (app) => {
  await app.evaluate("await window.ide.call('memo:add', 'Release notes go out on Thursdays'); return 1;");
  await app.click('[data-action="ins-tab"][data-v="memo"]');
  await app.until("!!document.querySelector('#chat-ins .memo[data-action=\"pick\"]')", 'the memo');
  await app.click('#chat-ins .memo[data-action="pick"]');
  await app.until("!!document.querySelector('#chat-ins [data-action=\"memo-edit\"]')", 'the memo open');
  await app.click('#chat-ins [data-action="memo-edit"]');
  await type(app, '#chat-ins .memo textarea', 'Release notes go out on Fridays');
  await failNext(app, 'memo:update');
  await app.click('#chat-ins [data-action="memo-save"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('memo:update'))", 'the error');
  assert.equal(await app.evaluate("return document.querySelector('#chat-ins .memo textarea')?.value ?? null;"), 'Release notes go out on Fridays');
  await app.click('#chat-ins [data-action="memo-save"]');
  await app.until("!document.querySelector('#chat-ins .memo textarea') && document.querySelector('#chat-ins .memo').textContent.includes('Fridays')", 'the memo saved');

  // A memo that could not be deleted is there again, open.
  await failNext(app, 'memo:remove');
  await app.click('#chat-ins [data-action="memo-remove"]');
  await app.until("!!document.querySelector('#chat-ins .mact.del.sure')", 'the question');
  await app.click('#chat-ins [data-action="memo-remove"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('memo:remove'))", 'the error');
  assert.deepEqual(await app.evaluate("const m = document.querySelector('#chat-ins .memo'); return { asking: !!m.querySelector('.mact.del.sure'), folding: m.getAnimations().length, overflow: m.style.overflow, tall: m.getBoundingClientRect().height > 20 };"), { asking: false, folding: 0, overflow: '', tall: true });

  await app.click('[data-action="ins-tab"][data-v="inbox"]');
  await app.evaluate("await window.ide.call('e2e:suggest', 'Always write release notes in Korean'); return 1;");
  await app.until("!!document.querySelector('.dec.sug [data-action=\"sug-edit\"]')", 'the suggestion');
  await app.click('.dec.sug [data-action="sug-edit"]');
  await type(app, '.dec.sug [data-keep^="sug-"]', 'Write release notes in Korean and English');
  await failNext(app, 'suggest:save');
  await app.click('.dec.sug [data-action="sug-save"]');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.textContent.includes('suggest:save'))", 'the error');
  assert.deepEqual(await app.evaluate("const c = document.querySelector('.dec.sug'); return { typed: c.querySelector('[data-keep^=\"sug-\"]')?.value ?? null, off: [...c.querySelectorAll('button')].filter((b) => b.disabled).length };"), { typed: 'Write release notes in Korean and English', off: 0 });

  await app.say('@fake task - Small job\n@@fake result Done with it.');
  await settled(app, 'Small job');
  await app.until("!!document.querySelector('[data-action=\"clear\"][data-kind=\"result\"]')", 'Clear on the results');
  await failNext(app, 'chat:clear');
  await app.click('[data-action="clear"][data-kind="result"]');
  await failedOnly(app, 'chat:clear', 'cleared');
});

flow('going back to a checkpoint that fails says why, not that the files are back', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task demo Keep notes\n@@fake write notes.txt one\n@@fake commit Add notes\n@@fake result Started the notes.');
  const wid = (await settled(app, 'Keep notes')).workerId;
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(wid)}, 'Go on.\\n@fake write notes.txt two\\n@fake say Second draft written.', []); return 1;`);
  await app.until(`return (await window.ide.call('worker:checkpoints', ${JSON.stringify(wid)})).length > 0 && (await window.ide.call('state')).workers.find((w) => w.id === ${JSON.stringify(wid)}).status === 'idle';`, 'a checkpoint', 20_000);
  await openChanges(app, wid);
  await app.until("!!document.querySelector('#ws-diff [data-action=\"ckpt-menu\"]')", 'the Checkpoints button');
  await app.click('#ws-diff [data-action="ckpt-menu"]');
  await app.until("!!document.querySelector('.menu.pop .menu-item[data-v]')", 'the checkpoints listed');
  await app.click('.menu.pop .menu-item[data-v]');
  await app.until("!!document.querySelector('#ws-diff [data-action=\"ckpt-restore\"]')", 'the question before going back');
  await failNext(app, 'worker:restore');
  await app.click('#ws-diff [data-action="ckpt-restore"]');
  await failedOnly(app, 'worker:restore', 'The files are back');
});

flow('Changes: a comment being typed is there after another tab, Refresh and another line, until it is added', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task demo Add a list\n@@fake write list.txt alpha\\nbeta\\ngamma\n@@fake commit Add a list\n@@fake result Added the list.');
  const wid = (await settled(app, 'Add a list')).workerId;
  await openChanges(app, wid);
  const line = (code) => app.evaluate(`[...document.querySelectorAll('#ws-diff [data-action="diff-note"]')].find((x) => x.querySelector('.dc').textContent === '${code}').click(); return 1;`);
  const box = () => app.evaluate("return document.querySelector('#dnote-in')?.value ?? null;");
  await app.until("[...document.querySelectorAll('#ws-diff [data-action=\"diff-note\"] .dc')].some((x) => x.textContent === 'alpha')", 'the changed lines');
  const words = 'Read this from the settings, see <docs> & co';
  await line('alpha');
  await type(app, '#dnote-in', words);

  await app.click('#ws-tab-chat');
  await app.until("document.querySelector('#ws-tab-chat').getAttribute('aria-selected') === 'true' && !document.querySelector('#dnote-in')?.offsetParent", 'the chat tab');
  // Escape there is not for the comment, which is not on screen.
  await app.key('Escape', 'Escape', 27);
  await app.click('#ws-tab-changes');
  await app.until("!!document.querySelector('#dnote-in')?.offsetParent", 'the comment box again');
  assert.equal(await box(), words, 'after another tab');

  await app.evaluate("document.querySelector('#dnote-in').was = true; return 1;");
  await app.click('#ws-diff [data-action="diff-refresh"]');
  await app.until("!!document.querySelector('#dnote-in') && !document.querySelector('#dnote-in').was", 'the changes read again');
  assert.equal(await box(), words, 'after Refresh');

  // The Worker puts a line above it: the box stays with its line.
  const under = () => app.evaluate("return document.querySelector('#dnote-in')?.closest('.dnotes').previousElementSibling.querySelector('.dc').textContent ?? null;");
  assert.equal(await under(), 'alpha');
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(wid)}, 'Go on.\\n@fake write list.txt first\\\\nalpha\\\\nbeta\\\\ngamma\\n@fake say One more line.', []); return 1;`);
  await app.until(`const v = await window.ide.call('worker:diff', ${JSON.stringify(wid)}); return v.files.some((f) => f.patch.includes('+first')) && (await window.ide.call('state')).workers.find((w) => w.id === ${JSON.stringify(wid)}).status === 'idle';`, 'the line above it written', 20_000);
  await app.click('#ws-diff [data-action="diff-refresh"]');
  await app.until("[...document.querySelectorAll('#ws-diff .dc')].some((x) => x.textContent === 'first') && !!document.querySelector('#dnote-in')", 'the new line shown');
  assert.equal(await under(), 'alpha', 'under the same line');
  assert.equal(await box(), words, 'after the lines moved');

  await line('beta');
  assert.equal(await box(), words, 'on another line');
  await app.click('#ws-diff [data-action="diff-note-add"]');
  await app.until("!document.querySelector('#dnote-in') && !!document.querySelector('#ws-diff .dnote p')", 'the comment added');
  assert.equal(await app.evaluate("return document.querySelector('#ws-diff .dnote p').textContent;"), words);
  await line('gamma');
  assert.equal(await box(), '', 'a new comment starts empty');

  // A comment on another Worker's changes leaves this one alone.
  await type(app, '#dnote-in', 'For the first Worker');
  // The first one is busy, so the next task goes to a new one.
  await app.evaluate(`await window.ide.call('worker:send', ${JSON.stringify(wid)}, 'Go on.\\n@fake wait 60000', []); return 1;`);
  await app.until(`return (await window.ide.call('state')).workers.find((w) => w.id === ${JSON.stringify(wid)}).status !== 'idle';`, 'the first Worker busy');
  await app.say('@fake task demo Add a second list\n@@fake write other.txt delta\n@@fake commit Add another list\n@@fake result Added the second list.');
  const other = (await settled(app, 'Add a second list')).workerId;
  assert.notEqual(other, wid);
  await openChanges(app, other);
  await app.until("[...document.querySelectorAll('#ws-diff [data-action=\"diff-note\"] .dc')].some((x) => x.textContent === 'delta')", 'the changes of the other Worker');
  await line('delta');
  assert.equal(await box(), '');
  await type(app, '#dnote-in', 'For the second Worker');
  await openChanges(app, wid);
  await app.until("[...document.querySelectorAll('#ws-diff .dc')].some((x) => x.textContent === 'gamma') && !!document.querySelector('#dnote-in')", 'the first Worker again');
  assert.equal(await box(), 'For the first Worker');
});

flow('the "@" list: the row chosen with the arrows stays chosen when the tasks change, and Enter puts that one in', { repos: ['demo'] }, async (app) => {
  await app.say('@fake task - First thing\n@@fake result One.');
  await settled(app, 'First thing');
  await app.say('@fake task - Second thing\n@@fake result Two.');
  await settled(app, 'Second thing');
  await app.until("!document.querySelector('#chat-input').value", 'the composer empty');
  await type(app, '#chat-input', '@');
  const rows = "[...document.querySelectorAll('#cpop-chat .cpop-it')].map((r) => r.textContent.trim())";
  await app.until(`${rows}.some((x) => x.includes('First thing')) && !document.querySelector('#cpop-chat .cpop-st')`, 'the tasks in the list');
  const on = () => app.evaluate("return document.querySelector('#cpop-chat .cpop-it.on')?.textContent.trim() ?? null;");
  const steps = await app.evaluate(`return ${rows}.findIndex((x) => x.includes('First thing'));`);
  for (let i = 0; i < steps; i++) await app.key('ArrowDown', 'ArrowDown', 40);
  const chosen = await on();
  assert.match(chosen, /First thing/);
  // A newer task comes in over it.
  await app.evaluate("await window.ide.call('chat:send', '@fake task - Third thing\\n@@fake result Three.'); return 1;");
  await app.until(`${rows}.some((x) => x.includes('Third thing'))`, 'the new task in the list', 30_000);
  assert.equal(await on(), chosen);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .mchip').length === 1", 'its chip');
  assert.match(await app.evaluate("return document.querySelector('#chat-preset .mchip').textContent;"), new RegExp(/T-\d+/.exec(chosen)[0]));
});

flow('a note, an open edit and a new script keep what was typed while another tab is open (T-0644)', {}, async (app) => {
  const value = (sel) => app.evaluate(`return document.querySelector(${JSON.stringify(sel)})?.value ?? null;`);
  const tab = async (v) => {
    await app.click(`#ins-tab-${v}`);
    await app.until(`document.querySelector('#ins-panel')?.getAttribute('aria-labelledby') === 'ins-tab-${v}'`, `the ${v} tab`);
  };
  await app.evaluate("await window.ide.call('memo:add', 'Saved note'); return 1;");
  await tab('memo');
  await type(app, '#memo-new', 'Half a note');
  await app.until("!!document.querySelector('#chat-ins .memo[data-memo]')", 'the saved note');
  if (!await app.evaluate("return !!document.querySelector('#chat-ins [data-action=\"memo-edit\"]');")) await app.click('#chat-ins .memo[data-memo]');
  await app.click('#chat-ins [data-action="memo-edit"]');
  const edit = '#chat-ins textarea[data-keep^="memo-"]:not(#memo-new)';
  await type(app, edit, 'Changed note');
  await tab('script');
  await type(app, '#chat-ins [data-keep="script-name-new"]', 'Build');
  await type(app, '#chat-ins [data-keep="script-cmd-new"]', 'npm run build');
  await tab('memo');
  assert.deepEqual([await value('#memo-new'), await value(edit)], ['Half a note', 'Changed note']);
  await tab('script');
  assert.deepEqual([await value('#chat-ins [data-keep="script-name-new"]'), await value('#chat-ins [data-keep="script-cmd-new"]')], ['Build', 'npm run build']);
  // Added, or cancelled: nothing is kept.
  await app.click('#chat-ins [data-action="script-save"][data-id="new"]');
  await app.until("return (await window.ide.call('state')).scripts.length === 1;", 'the script saved');
  await tab('memo');
  await app.click('#chat-ins [data-action="memo-edit-cancel"]');
  await app.click('#chat-ins [data-action="memo-edit"]');
  assert.equal(await value(edit), 'Saved note');
  await app.click('#chat-ins [data-action="memo-add"]');
  await app.until("document.querySelector('#memo-new').value === '' && document.querySelectorAll('#chat-ins .memo[data-memo]').length >= 1", 'the note added');
  await tab('script');
  await tab('memo');
  assert.equal(await value('#memo-new'), '');
});
