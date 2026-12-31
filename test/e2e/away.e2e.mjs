// End-to-end flows: Away mode (T-0316). The top strip's toggle and its popover, the decisions it settles while on,
// what still waits for the user, and the digest when it ends. Fake agents and the fake Dispatcher judgment only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow, waitFor } from './harness.mjs';

const DEC = '#chat-tray .dec';
const pending = (s) => s.decisions.filter((d) => d.status === 'pending');
/** Ctrl+Shift+A, as the keyboard sends it (2 Ctrl, 8 Shift). */
const awayKey = (app) => app.key('KeyA', 'A', 65, 2 | 8);

flow('Turning Away on settles the permission cards that are open: judged, or refused when only the user can allow it (T-0717)', {}, async (app) => {
  await app.say(['@fake task - Fetch the notes', '@@fake permission curl https://example.com/notes', '@@fake permission git push --force origin feature', '@@fake result Fetched the notes.'].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.status === 'pending' && d.source === 'permission'))", 'the permission card');
  await awayKey(app);
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done with nobody answering');
  const s = await app.state();
  assert.equal(pending(s).length, 0);
  assert.deepEqual(s.away.on.handled.map((e) => [e.by, e.answer, !!e.userOnly]), [['dispatcher', 'allow', false], ['rule', 'deny', true]]);
});

flow('Away settles a plan, a worktree permission and a question, and refuses a force push; the digest lists them', {}, async (app) => {
  // Off: the cup and its word, no count.
  assert.equal(await app.evaluate("document.querySelector('#away-btn .al').textContent"), 'Away');
  assert.equal(await app.evaluate("document.querySelector('#away-btn').classList.contains('on')"), false);
  // The popover: the switch, the length, the policy, a three-way choice per always-ask rule (Wait by default), the locked kinds.
  await app.click('#away-btn');
  await app.until("!document.querySelector('#away-pop').hidden && !!document.querySelector('#away-on')", 'the Away popover');
  const pop = await app.evaluate(`const p = document.querySelector('#away-pop'); return {
    rules: [...p.querySelectorAll('.seg-ring[role="radiogroup"]')].length,
    picked: [...p.querySelectorAll('[data-action="away-rule"][aria-checked="true"]')].map((b) => b.dataset.v),
    locks: p.querySelectorAll('.ap-locks .pill').length,
    ends: p.querySelector('[data-action="away-hours"][aria-checked="true"]').dataset.v,
  };`);
  assert.deepEqual(pop, { rules: 6, picked: ['wait', 'wait', 'wait', 'wait', 'wait'], locks: 6, ends: '0' });
  // The chosen segment is a ring, with nothing filled under its text.
  const look = await app.evaluate(`const b = getComputedStyle(document.querySelector('[data-action="away-rule"][aria-checked="true"]')); return { bg: b.backgroundColor, ring: b.boxShadow };`);
  assert.equal(look.bg, 'rgba(0, 0, 0, 0)');
  assert.match(look.ring, /inset/);
  await app.click('#away-on');
  await app.until("window.ide.call('state').then((s) => !!s.away?.on)", 'Away on');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#away-pop').hidden", 'the popover closed');
  await app.until("document.querySelector('#away-btn').classList.contains('on')", 'the indigo pill');
  assert.equal(await app.evaluate("document.querySelector('#away-btn .al').textContent"), 'Away');

  await app.say(['@fake task - Tidy the notes', '@@fake plan WHAT: tidy the notes\\nHOW: one pass\\nOUTPUT: a notes folder\\n\\n## Steps\\n### 1. Tidy\\n- Files: notes.md\\n- Change: one pass',
    '@@fake permission mkdir -p out/notes', '@@fake ask Which file name? | notes.md | todo.md',
    '@@fake permission git push --force origin feature', '@@fake result Tidied the notes.'].join('\n'));
  // The force push is locked: it is refused at once, with no card, and the Worker goes on to its end (T-0717).
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  // A card only the user may decide still waits.
  await app.say('@fake ask !Rename the product? | Yes | *No');
  await app.until(`!!document.querySelector('${DEC}')`, 'the card for the user');
  let s = await app.state();
  const held = pending(s);
  assert.deepEqual(held.map((d) => d.source), ['dispatcher']);
  assert.deepEqual(s.away.on.held, [held[0].id]);
  // Four were settled: the plan, the mkdir and the force push by the rules, the question by the Dispatcher with its reason.
  assert.deepEqual(s.away.on.handled.map((e) => [e.source, e.by, e.answer]), [['plan', 'rule', 'allow'], ['permission', 'rule', 'allow'], ['question', 'dispatcher', 'notes.md'], ['permission', 'rule', 'deny']]);
  assert.match(s.away.on.handled[2].reason, /Fake judgment/);
  assert.deepEqual([s.away.on.handled[3].reason, s.away.on.handled[3].userOnly], ['Force push · only the user can allow', true]);
  const answered = s.decisions.filter((d) => d.status === 'answered');
  assert.deepEqual(answered.map((d) => d.away?.by), ['rule', 'rule', 'dispatcher', 'rule']);
  // Both permissions are on the task's record, as settled while away.
  assert.deepEqual(s.tasks[0].permissions.map((p) => [p.answer, p.away]), [['allow', true], ['deny', true]]);
  await app.until("document.querySelector('#away-btn .n').textContent === '4'", 'the count badge');
  const wid = s.workers[0].id;
  const log = await app.workerLog(wid);
  assert.match(log, /Away · settled by rule: \$ mkdir -p out\/notes → Allow/);
  assert.match(log, /Away · the Dispatcher decided: Which file name\? → notes\.md \(Fake judgment/);
  // The Worker hears the answer as the Dispatcher's, not the user's.
  assert.match(log, /Answer: \(Answered by the Dispatcher while the user is away, not by the user[^)]*\) notes\.md/);

  // Off from the keyboard: the digest leads the inbox.
  await awayKey(app);
  await app.until("!!document.querySelector('#sec-awm')", 'the return digest');
  s = await app.state();
  assert.equal(s.away.on, null);
  const digest = await app.evaluate(`const d = document.querySelector('#sec-awm'); return {
    head: d.querySelector('.ins-h b').textContent, groups: [...d.querySelectorAll('.awm-gh b')].map((x) => x.textContent),
    rows: d.querySelectorAll('.awm-row').length, why: [...d.querySelectorAll('.awm-why')].map((x) => x.textContent),
    open: d.querySelectorAll('.awm-row [data-action="open-worker"]').length,
  };`);
  // What only the user could have allowed leads what was handled.
  assert.deepEqual(digest, { head: 'While you were away', groups: ['Waiting · 1', 'Handled · 4', 'Tasks · 1'], rows: 4, why: ['Force push · only the user can allow', 'Fake judgment: the first option fits the task.'], open: 4 });
  // Each group's head has room above and below, one height with its button or without, and starts at the rows' edge (T-0314).
  const heads = await app.evaluate(`const d = document.querySelector('#sec-awm'); const x = (s) => d.querySelector(s).getBoundingClientRect().left;
    return { h: [...d.querySelectorAll('.awm-gh')].map((g) => Math.round(g.getBoundingClientRect().height)), edge: Math.round(x('.awm-gh > svg') - x('.awm-row .pill')) };`);
  assert.deepEqual(heads, { h: [40, 40, 40], edge: 0 });
  // The waiting one opens in the decision tray, where it is answered as always.
  await app.click('#sec-awm [data-action="goto-decision"]');
  await app.until(`!!document.querySelector('${DEC}.sel')`, 'the held card selected');
  await app.click(`${DEC} [data-action="answer"]`);
  await app.until("document.querySelector('#sec-awm .awm-gh b')?.textContent === 'Waiting · 0'", 'nothing waits');
  // The tasks of the run are in the digest too, so a choice made without a card shows in what came of it (T-0387 F1).
  assert.equal(await app.evaluate("document.querySelector('#sec-awm .away-row b').textContent"), 'Tidy the notes');
  await app.click('#sec-awm [data-action="away-seen"]');
  await app.until("!document.querySelector('#sec-awm')", 'the digest gone');
  assert.equal((await app.state()).away.last, null);
});

flow('Away lets the Dispatcher settle its own cards with the option it recommends; risky and user-only cards wait (T-0335)', {}, async (app) => {
  const card = (s, title) => s.decisions.find((d) => d.title === title);
  // Off: a card with a recommended option waits for the user as always.
  await app.say('@fake ask Pick a name | *Alpha | Beta');
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.title === 'Pick a name'))", 'the card posted');
  let s = await app.state();
  assert.equal(card(s, 'Pick a name').status, 'pending');
  assert.equal(card(s, 'Pick a name').away ?? null, null);

  // On: the card already waiting is settled with its recommended option, by the Dispatcher, and the chat says so.
  await awayKey(app);
  await app.until("window.ide.call('state').then((s) => s.decisions.find((d) => d.title === 'Pick a name')?.status === 'answered')", 'the waiting card settled');
  s = await app.state();
  assert.deepEqual([card(s, 'Pick a name').answer, card(s, 'Pick a name').away?.by], ['Alpha', 'dispatcher']);
  assert.ok(s.chat.some((c) => c.kind === 'decision' && c.text === 'Away · Pick a name → Alpha'));

  // New cards: settled at once with the recommended option; one marked needs_user and one about a force push wait.
  await app.say(['Carry on.', '@fake ask Which mock-up? | A | *B', '@fake ask !Rename the product? | Yes | *No', '@fake ask Force push the rewrite? | *Yes | No', '@fake echo [Away]'].join('\n'));
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.title === 'Force push the rewrite?'))", 'the cards posted');
  // Every turn while away tells the Dispatcher so; one the user wrote at the desk says they are here (T-0387 F5).
  await app.until("[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('[Away] Away is still on, but the user is at the desk now'))", 'the Away note in what the Dispatcher received');
  s = await app.state();
  assert.deepEqual([card(s, 'Which mock-up?').status, card(s, 'Which mock-up?').answer, card(s, 'Which mock-up?').away?.by], ['answered', 'B', 'dispatcher']);
  const held = ['Rename the product?', 'Force push the rewrite?'].map((q) => card(s, q));
  assert.deepEqual(held.map((d) => d.status), ['pending', 'pending']);
  assert.deepEqual(held.map((d) => s.away.on.held.includes(d.id)), [true, true]);
  assert.deepEqual(s.away.on.handled.filter((e) => e.source === 'dispatcher').map((e) => [e.title, e.answer, e.by]), [['Pick a name', 'Alpha', 'dispatcher'], ['Which mock-up?', 'B', 'dispatcher']]);
  // The popover states the policy for them.
  await app.click('#away-btn');
  await app.until("!document.querySelector('#away-pop').hidden", 'the Away popover');
  const rows = await app.evaluate("return [...document.querySelectorAll('#away-pop .ap-r')].map((r) => [...r.children].map((c) => c.textContent).join('='));");
  assert.ok(rows.includes('Dispatcher decisions=Recommended option'), rows.join(' | '));
  assert.ok(rows.includes('Other permissions=Dispatcher judges'), rows.join(' | '));
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#away-pop').hidden", 'the popover closed');

  // Back: the digest lists what the Dispatcher decided and the two that wait.
  await awayKey(app);
  await app.until("!!document.querySelector('#sec-awm')", 'the return digest');
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#sec-awm .awm-gh b')].map((x) => x.textContent);"), ['Waiting · 2', 'Handled · 2']);
  const why = await app.evaluate("return [...document.querySelectorAll('#sec-awm .awm-why')].map((x) => x.textContent);");
  assert.deepEqual(why, ['Recommended option', 'Recommended option']);

  // Off again: a new card with a recommended option waits for the user.
  await app.say('@fake ask Pick a colour | *Red | Blue');
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.title === 'Pick a colour'))", 'the card posted');
  s = await app.state();
  assert.equal(card(s, 'Pick a colour').status, 'pending');
  assert.equal(card(s, 'Pick a colour').away ?? null, null);
});

const account = { id: 'a', label: 'Team A', kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: null, fiveHour: null, sevenDay: null };
flow('Away takes a card held by a usage limit once it lifts, and offers to turn off when the user writes at the desk (T-0387)', { settings: { accounts: [account] } }, async (app) => {
  const card = (s, title) => s.decisions.find((d) => d.title === title);
  await app.say('@fake ask Pick a name | *Alpha | Beta');
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.title === 'Pick a name'))", 'the card posted');
  await app.evaluate(`await window.ide.call('e2e:limit', ${Date.now() + 5000}); return 1;`);
  await awayKey(app);
  await app.until("window.ide.call('state').then((s) => !!s.away?.on)", 'Away on');
  let s = await app.state();
  assert.equal(s.away.paused, true);
  assert.deepEqual([card(s, 'Pick a name').status, s.away.on.held.includes(card(s, 'Pick a name').id)], ['pending', true]);
  // F4: the limit lifts and the card is settled with its recommended option, without anything else coming in.
  await app.until("window.ide.call('state').then((s) => s.decisions.find((d) => d.title === 'Pick a name')?.status === 'answered')", 'the held card settled once the limit lifted');
  s = await app.state();
  assert.deepEqual([card(s, 'Pick a name').answer, s.away.paused], ['Alpha', false]);
  assert.deepEqual(s.away.on.handled.map((e) => [e.title, e.answer]), [['Pick a name', 'Alpha']]);
  // F5: the user writes at the desk: a toast offers to turn Away off, once.
  await app.say('Hello.');
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((t) => t.innerText.includes('Away is on'))", 'the Away toast');
  assert.ok((await app.state()).away.on.here);
  await app.evaluate("[...document.querySelectorAll('#toasts .toast')].find((t) => t.innerText.includes('Away is on')).querySelector('.toast-act').click(); return 1;");
  await app.until("window.ide.call('state').then((s) => !s.away?.on)", 'Away off from the toast');
  await app.until("!!document.querySelector('#sec-awm')", 'the return digest');
});

flow('Away keeps its length and rule choices, holds over a restart, and ends when its time is up', { own: true }, async (app) => {
  await app.click('#away-btn');
  await app.until("!!document.querySelector('#away-pop [data-action=\"away-hours\"]')", 'the Away popover');
  await app.click('#away-pop [data-action="away-hours"][data-v="1"]');
  await app.click('#away-pop [data-action="away-rule"][data-rule="ask.pushMain"][data-v="allow"]');
  await app.until(`window.ide.call('state').then((s) => s.settings.awayHours === 1 && s.settings.awayRules['ask.pushMain'] === 'allow')`, 'the choices saved');
  await app.until(`document.querySelector('#away-pop [data-rule="ask.pushMain"][data-v="allow"]')?.getAttribute('aria-checked') === 'true'`, 'the choice ringed');
  await app.click('#away-on');
  await app.until("window.ide.call('state').then((s) => !!s.away?.on?.until)", 'Away on for an hour');
  await app.until("!!document.querySelector('#away-pop .pp-hd small')", 'the time left');
  // The rule set to Allow lets a push to main through without a card.
  await app.say('@fake task - Ship the fix\n@@fake permission git push origin main\n@@fake result Pushed.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  let s = await app.state();
  assert.equal(pending(s).length, 0);
  assert.deepEqual(s.away.on.handled.map((e) => [e.code, e.by]), [['$ git push origin main', 'rule']]);

  // What the app finds after a restart is what it saved: wait for the run on disk.
  const saved = path.join(app.home, 'data', 'state.json');
  const onDisk = () => { try { return JSON.parse(fs.readFileSync(saved, 'utf8')).away?.on?.handled?.length ?? 0; } catch { return 0; } };
  await waitFor(() => onDisk() === 1, 'The Away run was never saved');
  await app.restart();
  await app.until("document.querySelector('#away-btn')?.classList.contains('on')", 'still away after the restart');
  s = await app.state();
  assert.equal(s.away.on.handled.length, 1);
  assert.equal(s.settings.awayRules['ask.pushMain'], 'allow');
  await app.until("document.querySelector('#away-btn .n').textContent === '1'", 'the count kept');

  // Its hour is up: it ends by itself and the digest is there.
  await app.evaluate("await window.ide.call('e2e:awayExpire'); return 1;");
  await app.until("!!document.querySelector('#sec-awm')", 'the return digest');
  assert.equal(await app.evaluate("document.querySelector('#away-btn').classList.contains('on')"), false);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#sec-awm .awm-gh b')].map((x) => x.textContent);"), ['Waiting · 0', 'Handled · 1', 'Tasks · 1']);
});

flow('Ctrl+Shift+A held down switches Away once, and turned off behind Settings leaves the screen as it is (T-0323)', {}, async (app) => {
  const down = { code: 'KeyA', key: 'A', windowsVirtualKeyCode: 65, modifiers: 2 | 8 };
  await app.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...down });
  await app.until("document.querySelector('#away-btn').classList.contains('on')", 'the window showing Away on');
  // The key's repeats, each after the window knows it is on: none of them switches it back.
  await app.evaluate("window.__keys = 0; document.addEventListener('keydown', (e) => { if (e.repeat) window.__keys++; }); return 1;");
  for (let i = 1; i <= 3; i++) {
    await app.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...down, autoRepeat: true });
    await app.until(`window.__keys === ${i}`, `repeat ${i}`);
    await app.evaluate("await window.ide.call('state'); return 1;");
  }
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...down });
  assert.equal(await app.evaluate("return !!(await window.ide.call('state')).away?.on;"), true, 'the repeats did not switch it back');
  assert.equal(await app.evaluate("document.querySelector('#away-btn').classList.contains('on')"), true);

  await app.click('#views button[data-v="memory"]');
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.getElementById('set-q')?.offsetParent", 'Settings');
  await awayKey(app);
  await app.until("window.ide.call('state').then((s) => !s.away?.on)", 'Away off');
  assert.deepEqual(await app.evaluate("return { settings: !!document.getElementById('set-q')?.offsetParent, memory: !document.getElementById('mem-list').closest('[hidden]') && !!document.getElementById('mem-list').offsetParent };"), { settings: true, memory: true });
});
