// End-to-end flows: Decisions a Worker waits on: permissions, questions, plans, their keys and allowances.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { flow } from './harness.mjs';

const task = (state, title) => state.tasks.find((x) => x.title === title);
/** What IDE memory keeps of the answered decisions, all months together. */
const remembered = (app) => {
  const dir = path.join(app.home, 'memory', 'decisions');
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n') : '';
};
const DEC = '#chat-tray .dec';
const answer = (val) => `${DEC} [data-action="answer"][data-val="${val}"]`;

flow('a permission is asked once, allowed for the task, and the result card has the file', {}, async (app) => {
  await app.say(['Write a note', '@fake task - Write a note', '@@fake permission npm install left-pad', '@@fake permission npm install is-odd',
    '@@fake write out/note.md hello', '@@fake file out/note.md', '@@fake result Wrote the note.'].join('\n'));
  await app.until(`!!document.querySelector('${DEC}')`, 'the permission card');
  assert.match(await app.evaluate(`document.querySelector('${DEC}').innerText`), /npm install left-pad/);
  // Plain words and risk badges above the command; the scope row says what "Allow for this task" covers. Nothing says
  // what this install is for (no plan step, no words before it): the small model's guess fills the reason and the
  // result, dim and marked, after a pulsing mark while it runs.
  await app.until(`!!document.querySelector('${DEC} .kv dd.guess:not(.wait)')`, 'the guessed reason');
  const card = await app.evaluate(`const c = document.querySelector('${DEC}'); return {
    rows: [...c.querySelectorAll('.kv dt')].map((x) => x.textContent), what: c.querySelector('.kv dd.w').textContent,
    guessed: [...c.querySelectorAll('.kv dd.guess')].map((x) => [x.textContent, x.querySelector('.guess-mark')?.getAttribute('aria-label')]),
    risk: [...c.querySelectorAll('.risks .pill')].map((x) => x.textContent), scope: c.querySelector('.kv dd > code')?.textContent };`);
  assert.deepEqual(card, {
    rows: ['Action', 'Reason', 'Expected result', 'Asked because', 'Risk', 'Scope'], what: 'Install dependencies',
    guessed: [['Guessed: the step needs this call', 'Model guess'], ['Guessed: changes files in the worktree', 'Model guess']],
    risk: ['Network', 'Changes files'], scope: 'npm install',
  });
  // The slot clock shows from the start.
  await app.until(`!document.querySelector('${DEC} .dhold').hidden`, 'the slot clock', 5000);
  await app.click(answer('allow-task'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  const s = await app.state();
  const t = task(s, 'Write a note');
  assert.equal(t.status, 'done');
  assert.equal(t.summary, 'Wrote the note.');
  assert.equal(t.files.length, 1);
  assert.equal(s.decisions.filter((d) => d.status === 'pending').length, 0);
  // The second install was the same kind of action: it went ahead without a second card.
  const log = await app.workerLog(t.workerId);
  assert.match(log, /Allowed for this task: npm install/);
  assert.match(log, /Ran: npm install is-odd/);
  // The task keeps the permission for the look back; memory keeps nothing of it.
  assert.equal(t.permissions.length > 0, true);
  assert.doesNotMatch(remembered(app), /Run this command|Allow for this task/);
});

flow('an always-ask rule offers no "Allow for this task", and a denial reaches the Worker', {}, async (app) => {
  await app.say('@fake task - Push it\n@@fake steps Rebase on main | Push the branch\n@@fake step 1\n@@fake say Pushing the rebased branch so the PR shows the fix.\n@@fake permission git push --force origin feature\n@@fake result Left the branch alone.');
  await app.until(`!!document.querySelector('${DEC}')`, 'the permission card');
  assert.equal(await app.evaluate(`!!document.querySelector('${answer('allow-task')}')`), false);
  assert.match(await app.evaluate(`document.querySelector('${DEC}').innerText`), /force push/i);
  // Rows in order: what it does, why (the Worker's own words), why it was asked, the plan step, the risk with the
  // always-ask rule first (its risk in the rule badge's tooltip, T-0397), and the scope asked each time. Allowing once is
  // the red button.
  const look = await app.evaluate(`const c = document.querySelector('${DEC}'); return {
    rows: [...c.querySelectorAll('.kv dt')].map((x) => [x.textContent, x.nextElementSibling.textContent]),
    tips: [...c.querySelectorAll('.kv [data-tip]:not(.guess-mark)')].map((x) => x.dataset.tip), guess: c.querySelectorAll('.guess-mark').length,
    allow: c.querySelector('[data-val="allow"]').className,
  };`);
  assert.deepEqual(look.rows.map(([k]) => k), ['Action', 'Reason', 'Asked because', 'Step', 'Risk', 'Scope']);
  assert.deepEqual(Object.fromEntries(look.rows.filter(([k]) => k !== 'Asked because')), {
    Action: 'Push to the remote', Reason: 'Pushing the rebased branch so the PR shows the fix', Step: '1/2 · Push the branch', Risk: 'force pushNetwork', Scope: 'Ask each time',
  });
  assert.equal(look.rows[2][1], 'Always asks · force push');
  assert.deepEqual([look.tips, look.guess, look.allow], [['Remote branch rewritten · others’ commits may be lost'], 0, 'btn btn-danger']);
  // The Worker's conversation has the same card in the tray over its composer (T-0254), and Deny there answers.
  const wid = (await app.state()).workers[0].id;
  await app.click(`#side [data-action="open-worker"][data-id="${wid}"]`);
  await app.until("!!document.querySelector('#ws-tray.open .dec code')", 'the tray with the command');
  assert.equal(await app.evaluate("document.querySelector('#ws-tray .dec code').textContent"), '$ git push --force origin feature');
  assert.equal(await app.evaluate("document.querySelector('#ws-tray .dec .kv dd').textContent"), look.rows[0][1]);
  await app.click('#ws-tray [data-val="deny"]');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((t) => t.status === 'done'))", 'the task done');
  const t = task(await app.state(), 'Push it');
  assert.match(await app.workerLog(t.workerId), /Not allowed: git push --force origin feature/);
});

flow('with no reason and no guess the card says so; a two-part description is the reason and the expected result', {}, async (app) => {
  await app.say('@fake task - Get the browser\n@@fake permission echo noguess\n@@fake permission npx playwright install chromium ## e2e needs the Chromium build -> downloads it to the Playwright cache\n@@fake result Done.');
  await app.until(`!!document.querySelector('${DEC}') && !document.querySelector('${DEC} .kv dd.wait')`, 'the first card, done waiting for a guess');
  const rows = () => app.evaluate(`const c = document.querySelector('${DEC}'); return { rows: [...c.querySelectorAll('.kv dt')].filter((x) => /Reason|Expected/.test(x.textContent)).map((x) => [x.textContent, x.nextElementSibling.textContent, x.nextElementSibling.className]), marks: c.querySelectorAll('.guess-mark').length };`);
  assert.deepEqual(await rows(), { rows: [['Reason', 'No reason from the Worker', 'none']], marks: 0 });
  await app.click(answer('allow'));
  await app.until(`!!document.querySelector('${DEC}') && document.querySelector('${DEC}').innerText.includes('playwright')`, 'the second card');
  assert.deepEqual(await rows(), { rows: [['Reason', 'e2e needs the Chromium build', 'clamp'], ['Expected result', 'downloads it to the Playwright cache', 'clamp']], marks: 0 });
  await app.click(answer('allow'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
});

flow('while the guess runs the reason row holds only its pulsing mark, then the guess', {}, async (app) => {
  await app.say('@fake task - Wait for it\n@@fake permission echo slowguess\n@@fake result Done.');
  await app.until(`!!document.querySelector('${DEC}')`, 'the permission card');
  // A guessed line is behind the card's details button (T-0352): shut, the row takes no room.
  assert.equal(await app.evaluate(`getComputedStyle(document.querySelector('${DEC} .kv dd.wait')).display`), 'none');
  await app.click(`${DEC} .src [data-fold="more"]`);
  await app.until(`getComputedStyle(document.querySelector('${DEC} .kv dd.wait')).display !== 'none'`, 'the waiting reason row shown with the details');
  // The pulse is the rule on the mark, not a running animation: under reduced motion (a CI runner) it lasts 0s.
  const wait = await app.evaluate(`const d = document.querySelector('${DEC} .kv dd.wait'); return d && { text: d.textContent, mark: d.querySelector('.guess-mark')?.getAttribute('aria-label'), pulse: getComputedStyle(d.querySelector('.guess-mark')).animationName === 'pulse' };`);
  assert.deepEqual(wait, { text: '', mark: 'Model guess', pulse: true });
  await app.until(`!!document.querySelector('${DEC} .kv dd.guess:not(.wait)')`, 'the guessed reason');
  await app.click(answer('allow'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
});

flow('the decision tray grows up from the composer when a card comes and folds back once it is answered; with less motion it does so at once (T-0254)', {}, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const T = '#chat-tray';
  // Closed: out of the layout and out of reach.
  assert.deepEqual(await app.evaluate(`const t = document.querySelector('${T}'); return [t.hidden, t.inert, t.classList.contains('open')];`), [true, true, false]);
  const composer = await app.evaluate("document.querySelector('#chat-form').offsetHeight");
  // What the tray's height did: each transition of its rows that started and ended.
  await app.evaluate(`window.__tr = []; const t = document.querySelector('${T}'); for (const ty of ['transitionstart', 'transitionend']) t.addEventListener(ty, (e) => { if (e.target === t && e.propertyName === 'grid-template-rows') window.__tr.push(ty.slice(10) + ' ' + Math.round(t.getBoundingClientRect().height)); }); return 1;`);
  await app.say('@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  await app.until(`!!document.querySelector('${T}.open .dec')`, 'the tray open with the card');
  // Grown: its last transition ended at its full height. (One may first end at nothing when the card is drawn a
  // frame after the tray opened, as on a macOS runner: `start 0,end 0,start …`; the user sees the one growth.)
  await app.until(`const t = document.querySelector('${T}'), last = window.__tr.at(-1); return !!last && last.startsWith('end') && Number(last.split(' ')[1]) > 40 && Math.abs(Number(last.split(' ')[1]) - Math.round(t.getBoundingClientRect().height)) <= 1;`, 'the tray grown', 20_000, 'window.__tr.join()');
  // It grew from nothing, above the field; the composer under it keeps its height (T-0330).
  const grown = await app.evaluate(`const t = document.querySelector('${T}'); const f = document.querySelector('#chat-input'); return { tr: window.__tr.slice(), tray: Math.round(t.getBoundingClientRect().height), above: t.getBoundingClientRect().bottom <= f.getBoundingClientRect().top + 1, inert: t.inert, form: document.querySelector('#chat-form').offsetHeight, head: t.querySelector('.dtray-h').innerText };`);
  assert.equal(grown.tr[0].split(' ')[0], 'start', grown.tr.join());
  // One growth: any transition that ended before the last one ended at nothing.
  assert.ok(grown.tr.slice(0, -1).every((x) => !x.startsWith('end') || Number(x.split(' ')[1]) <= 1), `one growth: ${grown.tr.join()}`);
  assert.ok(Number(grown.tr[0].split(' ')[1]) < grown.tray / 2, `from small: ${grown.tr.join()} of ${grown.tray}`);
  assert.deepEqual([grown.above, grown.inert, grown.form, grown.tray > 40], [true, false, composer, true]);
  assert.match(grown.head.replace(/\s+/g, ' '), /Needs your decision 1/);
  // The right sidebar, with nothing else, points to the tray rather than standing empty.
  assert.equal(await app.evaluate("document.querySelector('#chat-ins .allclear [data-action=\"next-waiting\"]')?.textContent"), '1');
  // Answered: it folds down with its card, then empties and leaves the layout.
  await app.evaluate('window.__tr = []; return 1;');
  await app.click(`${DEC} [data-val="Left"]`);
  await app.until(`!document.querySelector('${T}').classList.contains('open')`, 'the tray folding');
  assert.ok(await app.evaluate(`document.querySelector('${T}').inert && !!document.querySelector('${T} .dec')`), 'it folds with its card, out of reach');
  await app.until(`document.querySelector('${T}').hidden`, 'the tray closed');
  const folded = await app.evaluate(`const t = document.querySelector('${T}'); return { tr: window.__tr.slice(), empty: !t.firstElementChild.children.length, form: document.querySelector('#chat-form').offsetHeight };`);
  // (Its end may come by the fallback timer: a test window off screen draws few frames.)
  assert.equal(folded.tr[0]?.split(' ')[0], 'start', folded.tr.join());
  assert.deepEqual([folded.empty, folded.form], [true, composer]);
  // Less motion: the next card shows at once, and the answer closes it at once.
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.say('@fake task - Pick two\n@@fake ask Which way? | Up | Down\n@@fake result Picked.');
  await app.until(`!!document.querySelector('${T}.open .dec')`, 'the tray open again');
  assert.equal(await app.evaluate(`getComputedStyle(document.querySelector('${T}')).transitionDuration.split(',').every((d) => parseFloat(d) === 0)`), true);
  await app.click(`${DEC} [data-val="Up"]`);
  await app.until(`document.querySelector('${T}').hidden && !document.querySelector('${T}').firstElementChild.children.length`, 'the tray closed and empty');
});

flow('the tray\'s handle sets its height, the card follows it and its long values stay whole; keys step, fold and reach the ends, a double-click sets it back (T-0258)', {}, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const T = '#chat-tray', G = `${T} .dtray-grab`;
  // A reason and a result longer than two lines each, from the two parts of the command's description.
  const why = 'e2e needs the Chromium build that is not installed on this machine yet, and the visual job compares pictures taken with exactly that build';
  const out = 'downloads about 300 MB into the Playwright cache in the user profile; no file in the repository changes and nothing else is installed';
  await app.say(`@fake task - Get the browser\n@@fake permission npx playwright install chromium ## ${why} -> ${out}\n@@fake result Done.`);
  await app.until(`!!document.querySelector('${T}.open .dec') && !!document.querySelector('${G}') && document.querySelector('${T} .dec').innerText.includes('300 MB')`, 'the tray open with its handle and the long card');
  const look = () => app.evaluate(`const t = document.querySelector('${T}'), box = t.querySelector('.dtray-box'), c = t.querySelector('.dec'), b = c.querySelector('.btns');
    const dd = [...c.querySelectorAll('.kv dd')]; const g = t.querySelector('.dtray-grab');
    return { h: Math.round(t.getBoundingClientRect().height), sized: t.classList.contains('sized'), fold: t.classList.contains('fold'), box: box.offsetParent !== null,
      gap: parseFloat(getComputedStyle(c).rowGap), foot: Math.round(box.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom),
      clamped: dd.some((d) => d.scrollHeight > d.clientHeight + 1), lines: Math.max(...dd.map((d) => Math.round(d.offsetHeight / parseFloat(getComputedStyle(d).lineHeight)))), now: +g.getAttribute('aria-valuenow'), max: +g.getAttribute('aria-valuemax'),
      label: g.getAttribute('aria-label'), role: g.getAttribute('role'), fb: t.querySelector('[data-tray-fold]').getAttribute('aria-expanded') };`);
  const auto = await look();
  assert.deepEqual([auto.sized, auto.fold, auto.role, auto.label, auto.fb, auto.clamped], [false, false, 'separator', 'Decision tray height', 'true', false]);
  assert.ok(auto.lines >= 2, `a long value is whole on its lines: ${auto.lines}`);
  // Dragged up by 120px: that much higher, or as high as it may be in a short window (a macOS runner's), and the card
  // spreads over it with its buttons at the foot.
  await app.drag(G, 0, { dy: -120 });
  const up = await look();
  assert.ok(up.sized && Math.abs(up.h - Math.min(auto.h + 120, up.max)) <= 4, `dragged: ${auto.h} -> ${up.h} (highest ${up.max})`);
  assert.ok(up.gap > auto.gap, `the gaps grow: ${auto.gap} -> ${up.gap}`);
  // (Under them only the box's and the card's own padding.)
  assert.ok(up.foot >= 0 && up.foot <= 24, `the buttons at the foot: ${up.foot}`);
  // The keys: ↓ steps 16px, Home is the lowest, End the highest, Enter folds and opens.
  await app.evaluate(`document.querySelector('${G}').focus(); return 1;`);
  await app.key('ArrowDown', 'ArrowDown', 40);
  const step = await look();
  assert.ok(Math.abs(step.h - (up.h - 16)) <= 2 && step.foot <= 24, `a step: ${step.h}, foot ${step.foot}`);
  await app.key('Home', 'Home', 36);
  const low = await look();
  assert.ok(low.h <= 98 && low.box, `the lowest: ${low.h}`);
  await app.key('End', 'End', 35);
  const high = await look();
  assert.ok(Math.abs(high.h - high.max) <= 2 && high.now === high.max, `the highest: ${high.h} of ${high.max}`);
  await app.key('Enter', 'Enter', 13);
  const folded = await look();
  assert.deepEqual([folded.fold, folded.box, folded.fb], [true, false, 'false']);
  assert.ok(folded.h < 60, `only its head: ${folded.h}`);
  await app.key('Enter', 'Enter', 13);
  assert.equal((await look()).fold, false);
  // A double-click sets it back to the height of its card; the size is kept for the next window.
  assert.match(await app.evaluate("localStorage.getItem('oma.traySize')"), /"fold":false/);
  await app.evaluate(`document.querySelector('${G}').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return 1;`);
  const back = await look();
  assert.deepEqual([back.sized, back.fold], [false, false]);
  assert.ok(Math.abs(back.h - auto.h) <= 2, `back to its card: ${back.h} vs ${auto.h}`);
  // A tray already sized opens at that height with its next card spread over it.
  await app.evaluate(`document.querySelector('${G}').focus(); return 1;`);
  await app.key('End', 'End', 35);
  await app.click(`${DEC} [data-val="allow"]`);
  await app.until(`document.querySelector('${T}').hidden`, 'the tray closed');
  await app.say('@fake task - Get it again\n@@fake permission npx playwright install chromium ## e2e needs it -> downloads it\n@@fake result Done.');
  await app.until(`!!document.querySelector('${T}.open .dec')`, 'the tray open again');
  await app.until(`return (() => { const t = document.querySelector('${T}'), box = t.querySelector('.dtray-box'), b = t.querySelector('.dec .btns'); return t.classList.contains('sized') && box.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom <= 24; })()`, 'the sized tray with its card spread');
  const again = await look();
  assert.ok(Math.abs(again.h - again.max) <= 2, `at the size kept: ${again.h} of ${again.max}`);
});

// The thread's box, its scroll and the bottom of its last message, as the reader sees them; and the room under its end.
const LOOK = `(() => { const th = document.querySelector('#chat-thread'), r = th.getBoundingClientRect(), last = [...th.querySelectorAll('[data-msg]')].pop();
  return [r.top, r.left, r.width, r.height, th.scrollTop, th.scrollHeight, th.clientHeight, last.getBoundingClientRect().bottom].map(Math.round).join(); })()`;
const lookOf = (l) => { const [top, left, width, height, st, sh, ch, last] = l.split(',').map(Number); return { box: [top, left, width, height].join(), st, toEnd: sh - st - ch, last }; };
// The thread's bottom padding past the composer's own room (+38px): the room it keeps for the tray. (No `return` in
// these: `until` runs an expression with one as a function body.)
const ROOM = "((th) => Math.round(parseFloat(getComputedStyle(th).paddingBottom) - parseFloat(th.parentElement.style.getPropertyValue('--composer-h')) - 38))(document.querySelector('#chat-thread'))";
// How far the tray reaches above the composer, gap included.
const REACH = "((t) => t.hidden ? 0 : Math.round(document.querySelector('#chat-form').getBoundingClientRect().top - t.getBoundingClientRect().top))(document.querySelector('#chat-tray'))";
const longChat = (app) => app.say([...Array.from({ length: 12 }, (_, i) => `@fake say Answer ${i + 1}: ${'a long line of text that takes room. '.repeat(6)}`),
  '@fake task - Pick a side', '@@fake wait 4000', '@@fake ask Which side? | Left | Right', '@@fake wait 4000', '@@fake result Picked.'].join('\n'));

flow('the thread keeps room for the tray: its last message shows just above it, a thread at its end follows the tray as it comes, folds and goes, and the room is 0 once it is gone; the tray and its cards are opaque (T-0353, T-0330)', {}, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const T = '#chat-tray';
  await longChat(app);
  await app.until("document.querySelectorAll('#chat-thread .bub.ai').length >= 12 && document.querySelector('#chat-thread').innerText.includes('Pick a side') && document.querySelector('#chat-dstat').hidden", 'the answers and the hand-out in, the Dispatcher done');
  const look = async () => lookOf(await app.evaluate(`return ${LOOK};`));
  // Every look the thread had while something happened, sampled every 10ms.
  const watch = () => app.evaluate(`window.__looks = [${LOOK}]; clearInterval(window.__watch); window.__watch = setInterval(() => window.__looks.push(${LOOK}), 10); return 1;`);
  const seen = async () => (await app.evaluate('clearInterval(window.__watch); return window.__looks;')).map(lookOf);
  const still = (what) => app.until(`const t = document.querySelector('${T}'); return ${what} && !t.getAnimations({ subtree: true }).length;`, 'the tray settled', 20_000);
  // The room matches the tray and the thread is at its end, after the observer's frame.
  const fits = (what) => app.until(`const th = document.querySelector('#chat-thread'); return Math.abs(${ROOM} - ${REACH}) <= 1 && Math.abs(th.scrollTop - (th.scrollHeight - th.clientHeight)) <= 1;`, what, 20_000, `return [${ROOM}, ${REACH}, ${LOOK}].join(' | ');`);
  // The last message's bottom against the tray's top: wholly above it, and close to it.
  const above = async (what) => {
    const v = await app.evaluate(`const t = document.querySelector('${T}').getBoundingClientRect(), last = [...document.querySelectorAll('#chat-thread [data-msg]')].pop().getBoundingClientRect(); return { tray: Math.round(t.top), last: Math.round(last.bottom) };`);
    assert.ok(v.last <= v.tray && v.tray - v.last <= 40, `${what}: ${JSON.stringify(v)}`);
  };
  await app.until(`const th = document.querySelector('#chat-thread'); th.scrollTop = th.scrollHeight; const a = ${LOOK};
    await new Promise((r) => requestAnimationFrame(r)); await new Promise((r) => requestAnimationFrame(r)); return a === ${LOOK};`, 'the thread settled at its end');
  const before = await look();
  assert.equal(await app.evaluate(`document.querySelector('${T}').hidden`), true);
  assert.equal(await app.evaluate(`return ${ROOM};`), 0, 'no room with no tray');
  // The card comes: the thread keeps its box and stays at its end the whole way, its last message coming up above the tray.
  await watch();
  await app.until(`!!document.querySelector('${T}.open .dec')`, 'the tray open with the card', 20_000);
  await still(`t.classList.contains('open')`);
  await fits('the room as high as the tray, the thread at its end');
  const coming = await seen();
  assert.deepEqual([...new Set(coming.map((l) => l.box))], [before.box], 'the thread keeps its box as the tray comes');
  assert.ok(coming.every((l) => l.toEnd <= 2), `at its end the whole way: ${coming.map((l) => l.toEnd)}`);
  const at = await app.evaluate(`const t = document.querySelector('${T}').getBoundingClientRect(), f = document.querySelector('#chat-form').getBoundingClientRect(); return { top: t.top, bottom: t.bottom, form: f.top, h: t.height };`);
  assert.ok(at.bottom <= at.form && at.h > 100, `a popup above the composer: ${JSON.stringify(at)}`);
  await above('the last message just above the tray');
  // Opaque in both themes: the tray, its cards and anything on them hide the conversation under them.
  for (const theme of ['dark', 'light']) {
    const surf = await app.evaluate(`document.documentElement.dataset.theme = '${theme}'; const t = document.querySelector('${T}');
      const alpha = (el) => { const c = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g).map(Number); return c.length > 3 ? c[3] : 1; };
      return { tray: alpha(t.querySelector('.dtray-in')), cards: [...t.querySelectorAll('.group')].map(alpha), blur: getComputedStyle(t).backdropFilter + getComputedStyle(t.querySelector('.dtray-in')).backdropFilter, opacity: getComputedStyle(t).opacity };`);
    assert.deepEqual(surf, { tray: 1, cards: surf.cards.map(() => 1), blur: 'nonenone', opacity: '1' }, `${theme}: ${JSON.stringify(surf)}`);
    assert.ok(surf.cards.length > 0);
  }
  await app.evaluate("document.documentElement.dataset.theme = 'dark'; return 1;");
  // The composer's own popup ("/", "@", history) opens above the tray, not over its cards.
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = '/'; i.setSelectionRange(1, 1); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until(`const p = document.querySelector('#cpop-chat'); return !!p && !p.getAnimations().length && p.getBoundingClientRect().bottom <= document.querySelector('${T}').getBoundingClientRect().top;`, 'the slash list above the tray');
  await app.key('Escape', 'Escape', 27);
  await app.evaluate("const i = document.querySelector('#chat-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until(`!document.querySelector('#cpop-chat') && document.querySelector('${T}').classList.contains('open')`, 'the slash list closed, the tray still open');
  // Folded to its head: the room shrinks to the head and the thread stays at its end, its last message above the head.
  await app.click(`${T} [data-tray-fold]`);
  await still(`t.classList.contains('fold')`);
  await fits('the room as high as the head, the thread at its end');
  assert.ok(await app.evaluate(`return ${REACH};`) < 60, 'only its head');
  await above('the last message just above the head');
  assert.equal((await look()).box, before.box, 'the thread keeps its box');
  // Opened again: the room grows back with it.
  await app.click(`${T} [data-tray-fold]`);
  await still(`!t.classList.contains('fold')`);
  await fits('the room as high as the tray again');
  await above('the last message above the tray again');
  // Something new at the end while it is up: the thread follows it, the new message just above the tray.
  await app.say('@fake say One more answer.');
  await app.until(`const th = document.querySelector('#chat-thread');
    return [...th.querySelectorAll('.bub.ai')].pop()?.innerText.includes('One more answer') && Math.abs(th.scrollTop - (th.scrollHeight - th.clientHeight)) <= 1;`, 'the new answer, the thread at its end', 20_000);
  await fits('the thread at its end over the tray');
  await above('the new message just above the tray');
  // Answered: the tray slides away, the thread stays at its end as its room goes with the tray, and no room is left.
  await watch();
  await app.click(`${DEC} [data-val="Left"]`);
  await app.until(`document.querySelector('${T}').hidden && ${ROOM} === 0 && document.querySelector('#chat-thread').parentElement.style.getPropertyValue('--tray-room') === '0px'`, 'the tray closed and its room gone', 20_000, `return [${ROOM}, ${LOOK}].join(' | ');`);
  await app.until(`const th = document.querySelector('#chat-thread'); return Math.abs(th.scrollTop - (th.scrollHeight - th.clientHeight)) <= 1;`, 'the thread at its end');
  const going = await seen();
  assert.deepEqual([...new Set(going.map((l) => l.box))], [before.box], 'the thread keeps its box as the tray goes');
  assert.ok(going.every((l) => l.toEnd <= 2), `at its end the whole way: ${going.map((l) => l.toEnd)}`);
  // Down with the tray, never back up by more than the few pixels the hand-out above it changes by as it takes the
  // answer (a jump would be the tray's height).
  const lasts = going.map((l) => l.last);
  assert.ok(lasts.every((v, i) => !i || v >= lasts[i - 1] - 8), `only down: ${lasts}`);
  assert.ok(new Set(lasts).size >= 2, `moved with the tray: ${lasts}`);
});

flow('a reader above the end keeps their place as the tray goes, and no room is left under the thread (T-0353)', {}, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await longChat(app);
  await app.until("!!document.querySelector('#chat-tray.open .dec') && !document.querySelector('#chat-tray').getAnimations({ subtree: true }).length", 'the tray open and settled', 20_000);
  await app.until(`Math.abs(${ROOM} - ${REACH}) <= 1 && ${ROOM} > 100`, 'the room as high as the tray');
  // 150px above the end of the room left for the tray: well past what counts as at the end, and above what the room's
  // going takes off the scroll.
  const top = await app.evaluate(`const th = document.querySelector('#chat-thread'); th.scrollTop = th.scrollHeight - th.clientHeight - ${ROOM} - 150; return Math.round(th.scrollTop);`);
  await app.click(`${DEC} [data-val="Left"]`);
  await app.until(`document.querySelector('#chat-tray').hidden && ${ROOM} === 0`, 'the tray closed and its room gone', 20_000);
  assert.ok(Math.abs(await app.evaluate("Math.round(document.querySelector('#chat-thread').scrollTop)") - top) <= 2, 'the reader stays where they were');
});

flow('with the dock open and a tray up, a reader a little above the end stays there when something new comes (T-0323)', { env: { OMA_PTY: '0' } }, async (app) => {
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const long = Array.from({ length: 12 }, (_, i) => `@fake say Answer ${i + 1}: ${'a long line of text that takes room. '.repeat(6)}`);
  await app.say([...long, '@fake task - Pick a side', '@@fake ask Which side? | Left | Right', '@@fake result Picked.', '@fake wait 10000', '@fake say Late one.'].join('\n'));
  await app.until("!!document.querySelector('#chat-tray.open .dec')", 'the tray open with the card', 20_000);
  await app.click('#chat-tm');
  await app.until("document.querySelector('#chat-thread').parentElement.classList.contains('dock-open') && !document.querySelector('#dock').getAnimations({ subtree: true }).length", 'the dock open and settled');
  // 120px above the end: past the 80px that counts as at the end.
  // The reader's place is where the first message in view shows, not scrollTop: when text above it wraps onto one more
  // line, the browser moves scrollTop to keep that message where it was.
  const [id, top] = await app.evaluate("const th = document.querySelector('#chat-thread'); th.scrollTop = th.scrollHeight - th.clientHeight - 120; const y = th.getBoundingClientRect().top; const m = [...th.querySelectorAll('[data-msg]')].find((x) => x.getBoundingClientRect().top >= y); return [m.dataset.msg, m.getBoundingClientRect().top - y];");
  // The user's own message holds the script, so only the Dispatcher's answers count.
  const late = "[...document.querySelectorAll('#chat-thread .bub.ai')].some((b) => b.innerText.includes('Late one.'))";
  assert.equal(await app.evaluate(late), false, 'the late answer is still to come');
  await app.until(late, 'the late answer', 20_000);
  const after = await app.evaluate(`document.querySelector('#chat-thread [data-msg="${id}"]').getBoundingClientRect().top - document.querySelector('#chat-thread').getBoundingClientRect().top`);
  assert.ok(Math.abs(after - top) <= 2, `the reader stays where they were: ${top} -> ${after}`);
});

flow('a question is answered with one of its options', {}, async (app) => {
  await app.say('@fake task - Split or not\n@@fake ask Split the PR in two? | Split | Keep as one\n@@fake result Went with the answer.');
  await app.until(`!!document.querySelector('${answer('Split')}')`, 'the question card with its options');
  // No advisor with fake agents: the reason says memory was not checked, not that it had no answer (T-0547).
  await app.until(`document.querySelector('${DEC}')?.innerText.includes('Memory not checked')`, 'the reason for a question no advisor looked at');
  await app.click(answer('Split'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  const t = task(await app.state(), 'Split or not');
  assert.match(await app.workerLog(t.workerId), /Answer: Split/);
  assert.match(remembered(app), /Split the PR in two\? → Split/, 'a real question and its answer are remembered');
});

flow('a card of several questions stars the recommended option and rings only the one picked (T-0547)', {}, async (app) => {
  await app.say('@fake asks Audit || L3 Gap | A | *B || L4 Text | X | Y');
  const opt = (v) => `${DEC} [data-action="dec-pick"][data-val="${v}"]`;
  await app.until(`!!document.querySelector('${opt('B')}')`, 'the first question and its options');
  // [filled, starred, ringed]: the ring is the 2px inset spread (every .btn has a 1px inset rim).
  const look = (v) => app.evaluate(`const b = document.querySelector('${opt(v)}'); const s = getComputedStyle(b); return [b.classList.contains('btn-primary'), !!b.querySelector('.rec-mark'), /0px 0px 0px 2px inset|inset 0px 0px 0px 2px/.test(s.boxShadow)];`);
  assert.deepEqual(await look('B'), [false, true, false], 'recommended: a star, no fill and no ring');
  assert.deepEqual(await look('A'), [false, false, false]);
  await app.click(opt('A'));
  await app.until(`!!document.querySelector('${opt('X')}')`, 'the next question once A is picked');
  await app.click(`${DEC} [data-action="dec-part"][data-v="go:0"]`);
  await app.until(`document.querySelector('${opt('A')}')?.getAttribute('aria-pressed') === 'true'`, 'A picked');
  assert.deepEqual(await look('A'), [false, false, true], 'picked: the ring');
  assert.deepEqual(await look('B'), [false, true, false]);
});

flow('a click on a decision\'s OS notification opens the window at its card, from any view (T-0548)', {}, async (app) => {
  await app.say('@fake task - Split or not\n@@fake ask Split the PR in two? | Split | Keep as one\n@@fake result Went with the answer.');
  await app.until(`!!document.querySelector('${answer('Split')}')`, 'the question card');
  const id = (await app.state()).decisions.find((d) => d.status === 'pending').id;
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.querySelector('.pane[data-pane]')", 'Settings open');
  await app.evaluate(`await window.ide.call('e2e:notifyClick', ${JSON.stringify(id)}); return 1;`);
  await app.until(`return document.activeElement?.id === ${JSON.stringify(`dec-${id}`)}`, 'the card selected with the focus');
  await app.until("return document.getElementById('sheet').hidden && !document.body.classList.contains('modal')", 'Settings closed for the card');
});

flow('a question links what to read: its Refs chips fold past three, an option with a picture opens it in the viewer that answers, a folded card counts them (T-0366)', {}, async (app) => {
  // Two pictures and two notes where a Worker would leave them; the words before the question name the notes and two pages.
  const dir = path.join(app.home, 'refs');
  fs.mkdirSync(dir);
  const png = Buffer.from((await app.capture()).result.data, 'base64');
  const [a, b, notes, report] = ['inbox-a.png', 'inbox-b.png', 'notes.md', 'report.md'].map((n) => path.join(dir, n));
  for (const f of [a, b]) fs.writeFileSync(f, png);
  for (const f of [notes, report]) fs.writeFileSync(f, 'notes');
  const ART = 'https://claude.ai/artifact/aaaa1111';
  await app.say(['@fake task - Pick a mock-up', `@@fake say Mock-ups ready: https://example.com/brief, ${notes}, ${report} and [the deck](https://claude.ai/artifact/deck22).`,
    `@@fake ask Which inbox mock-up? | A ## Refs row ${a} ${ART} | B ## Viewer ${b} | C ## Thumbnails`, '@@fake result Went with the answer.'].join('\n'));
  await app.until(`!!document.querySelector('${answer('C')}')`, 'the question card');
  const d = (await app.state()).decisions.find((x) => x.title === 'Which inbox mock-up?');
  assert.deepEqual(d.refs, [
    { url: ART, option: 'A' }, { path: a, option: 'A' }, { path: b, option: 'B' },
    { url: 'https://example.com/brief' }, { url: 'https://claude.ai/artifact/deck22', name: 'the deck' }, { path: notes }, { path: report },
  ]);
  const CARD = `${DEC}[data-dec="${d.id}"]`;
  // Four refs of the question: three chips and "+1"; it opens the fourth in place, the focus on it.
  const chips = () => app.evaluate(`return [...document.querySelectorAll('${CARD} .kv dd.drefs .fchip')].map((c) => (c.hidden ? '-' : '') + c.textContent.trim());`);
  assert.deepEqual(await chips(), ['example.com', 'the deck', 'notes.md', '-report.md', '+1']);
  assert.equal(await app.evaluate(`return document.querySelector('${CARD} .kv dt:last-of-type').textContent;`), 'Refs');
  await app.click(`${CARD} .drefs .fchip.refs-more`);
  await app.until(`document.activeElement?.textContent.trim() === 'report.md'`, 'the fourth chip shown and focused');
  assert.deepEqual(await chips(), ['example.com', 'the deck', 'notes.md', 'report.md']);
  // A and B have pictures, so their view button opens the viewer; C keeps the button's room empty.
  const views = await app.evaluate(`return [...document.querySelectorAll('${CARD} .btns.col > .orow')].map((r) => [r.firstElementChild.dataset.val, r.lastElementChild.dataset.action ?? 'none', r.lastElementChild.getAttribute('aria-label') ?? ''].join(' '));`);
  assert.deepEqual(views, ['A dec-view View A', 'B dec-view View B', 'C none ']);
  // An option button reads its links by their short names.
  assert.equal(await app.evaluate(`return document.querySelector('${answer('A')} .opt-d').textContent;`), 'Refs row inbox-a.png Artifact');
  await app.click(`${CARD} .oview[data-val="A"]`);
  const DLG = '#dlg:not([hidden]) .shot-view';
  await app.until(`document.querySelector('${DLG} h2')?.textContent === 'A'`, 'the viewer on A');
  const look = () => app.evaluate(`const v = document.querySelector('${DLG}'); return [v.querySelector('h2').textContent, v.querySelectorAll('.shot-strip button').length, v.querySelector('[data-action="open-url"]')?.dataset.href ?? '', v.querySelector('.shot-foot [data-action="answer"]').textContent].join(' | ');`);
  assert.equal(await look(), `A | 2 | ${ART} | Choose A`);
  assert.equal(await app.evaluate(`return document.activeElement?.dataset.val ?? '';`), 'A', 'the Choose button has the focus');
  await app.key('ArrowRight', 'ArrowRight', 39);
  await app.until(`document.querySelector('${DLG} h2')?.textContent === 'B'`, 'the viewer on B');
  assert.equal(await look(), 'B | 2 |  | Choose B');
  // A second card comes, so this one folds to its head with the count of its refs.
  await app.say('Ship it?\n@fake ask Ship it? | Yes ## https://example.com/release | No');
  await app.until(`!!document.querySelector('${answer('Yes')}')`, 'the Dispatcher card');
  const ship = (await app.state()).decisions.find((x) => x.title === 'Ship it?');
  assert.deepEqual(ship.refs, [{ url: 'https://example.com/release', option: 'Yes' }]);
  assert.equal(await app.evaluate(`return document.querySelector('${DEC}[data-dec="${ship.id}"] .oview')?.dataset.href ?? '';`), 'https://example.com/release', 'a page-only option opens its page');
  await app.click(`${DLG} .shot-foot [data-action="answer"]`);
  await app.until("!!document.querySelector('#dlg[hidden]')", 'the viewer closed');
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  assert.match(await app.workerLog(d.workerId), /Answer: B/);
  // The Dispatcher's card is alone now; with a second one selected it folds to its head and shows its count.
  await app.say('Again\n@fake ask Merge it? | Now | Later');
  await app.until(`!!document.querySelector('${answer('Later')}')`, 'the second Dispatcher card');
  const merge = (await app.state()).decisions.find((x) => x.title === 'Merge it?');
  await app.click(`${DEC}[data-dec="${merge.id}"] .q`);
  await app.until(`document.querySelector('${DEC}[data-dec="${merge.id}"]').classList.contains('sel')`, 'the second card selected');
  await app.until(`[...document.querySelectorAll('${DEC} .drefs-n')].some((n) => n.checkVisibility() && n.textContent === '1')`, "the folded card's refs count");
});

flow('the recommended option comes first, filled with its star and key 1; a card without one fills none (T-0308)', {}, async (app) => {
  await app.say('@fake task - Pick a split\n@@fake ask Split the PR in two? | Split | Keep as one (Recommended) | Ask later\n@@fake ask Which side? | Left | Right\n@@fake result Went with the answers.');
  const CARD = `${DEC}[data-dec]`;
  await app.until(`!!document.querySelector('${answer('Keep as one')}')`, 'the question card with the recommended option');
  const look = () => app.evaluate(`const c = document.querySelector('${CARD}'); return [...c.querySelectorAll('.btns .btn[data-action="answer"]')].map((b) => [b.dataset.val, b.classList.contains('btn-primary'), b.querySelector('.rec-mark')?.getAttribute('aria-label') ?? '', b.querySelector('kbd')?.textContent ?? ''].join(' '));`);
  // The mark left the label for the field, and the option moved to the top with key 1.
  assert.deepEqual(await look(), ['Keep as one true Recommended 1', 'Split false  2', 'Ask later false  3']);
  const d = (await app.state()).decisions.find((x) => x.title === 'Split the PR in two?');
  assert.deepEqual(d.options.map((o) => [o.label, !!o.recommended]), [['Keep as one', true], ['Split', false], ['Ask later', false]]);
  // Selected, 1 answers with the recommended option.
  await app.evaluate(`document.querySelector('${CARD}').focus(); return 1;`);
  await app.key('Enter', 'Enter', 13);
  await app.until(`document.querySelector('${CARD}').getAttribute('aria-current') === 'true'`, 'the card selected');
  await app.key('Digit1', '1', 49);
  await app.until(`!!document.querySelector('${answer('Left')}')`, 'the next question');
  assert.match(await app.workerLog(task(await app.state(), 'Pick a split').workerId), /Answer: Keep as one/);
  // No recommendation: the order stays and no option is filled.
  assert.deepEqual(await look(), ['Left false  1', 'Right false  2']);
  await app.click(answer('Right'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  // The Dispatcher's card reads a mark the same way.
  await app.say('Ship it?\n@fake ask Split the PR? | Split | Keep (추천)');
  await app.until(`!!document.querySelector('${answer('Keep')}')`, 'the Dispatcher card');
  assert.deepEqual(await look(), ['Keep true Recommended 1', 'Split false  2']);
});

flow('the answer field grows in place: Shift+Enter adds a line, a redraw keeps its height, it stops at 40% of the window and its button sends', {}, async (app) => {
  await app.say('@fake task - Pick the schedule\n@@fake ask Cron expression or a list? | List | Cron\n@@fake result Went with the answer.');
  await app.until(`!!document.querySelector('${DEC} [data-fold="reply"]')`, 'the question card');
  await app.click(`${DEC} [data-fold="reply"]`);
  const F = `${DEC} .reply textarea`;
  await app.until(`document.activeElement === document.querySelector('${F}')`, 'the answer field with the focus');
  const look = () => app.evaluate(`const f = document.querySelector('${F}'); const b = f.nextElementSibling.getBoundingClientRect(); const r = f.getBoundingClientRect(); return {
    h: r.height, value: f.value, scrolls: f.scrollHeight > f.clientHeight + 1, max: innerHeight * 0.4, focus: document.activeElement === f,
    btn: f.nextElementSibling.getAttribute('aria-label'), btnBottom: Math.round(b.bottom - r.bottom), fits: f.closest('.dec').scrollWidth <= f.closest('.dec').clientWidth,
    pending: document.querySelectorAll('${DEC}').length,
  };`);
  const one = await look();
  assert.deepEqual([one.btn, one.btnBottom, one.scrolls, one.fits], ['Send', 0, false, true]);
  // Long text wraps and the field grows with it; nothing scrolls sideways.
  await app.cdp('Input.insertText', { text: 'Use the list by default, and let the advanced options take a cron expression. Show the next run time before saving.' });
  await app.until(`document.querySelector('${F}').getBoundingClientRect().height > ${one.h + 10}`, 'the field grown with its text');
  // Shift+Enter is a new line, and an Enter that ends a composition (key 229) sends nothing.
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r', modifiers: 8 });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8 });
  await app.key('Enter', 'Enter', 229);
  await app.cdp('Input.insertText', { text: 'Keep the two old ones as cron.' });
  const grown = await look();
  assert.match(grown.value, /saving\.\nKeep the two/);
  assert.deepEqual([grown.scrolls, grown.fits, grown.pending, grown.btnBottom], [false, true, 1, 0]);
  // A redraw of the inbox keeps the text, the focus and the height.
  await app.say('@fake task - Something else\n@@fake result Done.');
  await app.until("!!document.querySelector('#chat-ins .res')", 'the inbox redrawn with the other task\'s result');
  const kept = await look();
  assert.deepEqual([kept.value, kept.focus, Math.round(kept.h)], [grown.value, true, Math.round(grown.h)]);
  // Past 40% of the window it stops growing and scrolls inside.
  await app.cdp('Input.insertText', { text: ' More.'.repeat(400) });
  await app.until(`document.querySelector('${F}').scrollHeight > document.querySelector('${F}').clientHeight + 1`, 'the field scrolling inside');
  const tall = await look();
  assert.ok(tall.h <= tall.max + 1 && tall.h > grown.h, JSON.stringify(tall));
  // The send button answers with the whole text.
  await app.click(`${DEC} .reply [data-action="answer-custom"]`);
  await app.until("return (await window.ide.call('state')).tasks.some((t) => t.title === 'Pick the schedule' && t.status === 'done')", 'the question answered and its task done');
  assert.match(await app.workerLog(task(await app.state(), 'Pick the schedule').workerId), /Answer: Use the list by default.*\n?Keep the two old ones as cron/s);
});

flow('permission answers and repeats saved in memory before are taken out at launch, with the file kept in data/backups', {
  files: {
    'memory/decisions/2026-11.md': [
      '# Decisions 2026-11', '',
      '- W-06: Run this command? → Allow _(2026-11-24)_',
      '- W-12: Allow recall? → Allow _(2026-11-24)_',
      '- W-20: Review the plan → Approve plan _(2026-11-25)_',
      '- Dispatcher: Push the v0.7.0 tag? → hold: test it first _(2026-11-25)_',
      '- Dispatcher: Push the v0.7.0 tag? → hold: test it first _(2026-11-26)_', '',
    ].join('\n'),
  },
}, async (app) => {
  await app.state();
  assert.equal(remembered(app), '# Decisions 2026-11\n\n- Dispatcher: Push the v0.7.0 tag? → hold: test it first _(2026-11-25)_\n');
  const copies = fs.readdirSync(path.join(app.home, 'data', 'backups')).filter((n) => n.startsWith('memory-decisions-2026-11-'));
  assert.equal(copies.length, 1);
  assert.match(fs.readFileSync(path.join(app.home, 'data', 'backups', copies[0]), 'utf8'), /Run this command\?/);
  // Recall finds the real decision and none of what was taken out.
  const hits = await app.evaluate("return await window.ide.call('memory:search', 'Run this command tag');");
  const texts = (hits.hits ?? hits).map((h) => h.text).join('\n');
  assert.match(texts, /v0\.7\.0 tag/);
  assert.doesNotMatch(texts, /Run this command/);
});

flow('decision cards take the keys: none is selected at first, Enter or ↓ selects, Enter allows, the next card gets the focus and a number picks', {}, async (app) => {
  await app.say('@fake task - Install one\n@@fake permission npm install a\n@@fake result Installed.\n@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  const CARD = `${DEC}[data-dec]`;
  await app.until(`document.querySelectorAll('${CARD}').length === 2 && !document.querySelector('${CARD} .kv dd.wait')`, 'both decision cards, the guess for the install in');
  // Nothing is selected and no card shows key hints; the first card is the list's one Tab stop.
  // kbd: a key hint shows (they keep their room and only fade in). btns: each button's value, left, height above the card's foot and width (a selected card shows its rows whole, decision 312).
  const look = () => app.evaluate(`document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).forEach((a) => a.finish()); const c = [...document.querySelectorAll('${CARD}')]; return c.map((x) => { const r = x.getBoundingClientRect(); return { sel: x.getAttribute('aria-current') === 'true', tab: x.tabIndex, focus: document.activeElement === x, perm: !!x.querySelector('[data-val="deny"]'), kbd: [...x.querySelectorAll('kbd')].some((k) => getComputedStyle(k).opacity !== '0'), outline: getComputedStyle(x).outlineStyle, btns: [...x.querySelectorAll('.btns .btn')].map((b) => { const q = b.getBoundingClientRect(); return [b.dataset.val, Math.round(q.left - r.left), Math.round(r.bottom - q.top), Math.round(q.width)].join(' '); }) }; });`);
  let cards = await look();
  assert.deepEqual(cards.map((c) => [c.sel, c.tab, c.kbd]), [[false, 0, false], [false, -1, false]]);
  // The focus alone selects nothing, and Enter on a card that is not selected selects it instead of answering.
  await app.key('Shift', 'Shift', 16); // a key first, so the focus below is a keyboard one (:focus-visible)
  await app.evaluate(`document.querySelector('${CARD}').focus(); return 1;`);
  cards = await look();
  assert.deepEqual(cards.map((c) => [c.sel, c.focus]), [[false, true], [false, false]]);
  const before = cards;
  await app.key('Enter', 'Enter', 13);
  cards = await look();
  assert.deepEqual(cards.map((c) => [c.sel, c.tab, c.kbd]), [[true, 0, true], [false, -1, false]]);
  // Selecting moves and reorders no button; the focus alone is a dashed outline, focus and selection a solid one.
  // The card that is not the open one is its head only (T-0352), so only the first card's buttons are compared.
  assert.deepEqual(cards[0].btns, before[0].btns);
  assert.equal(before[0].outline, 'dashed');
  assert.equal(cards[0].outline, 'solid');
  assert.equal((await app.state()).decisions.filter((d) => d.status === 'pending').length, 2);
  await app.key('ArrowDown', 'ArrowDown', 40);
  cards = await look();
  assert.deepEqual(cards.map((c) => [c.sel, c.tab, c.focus, c.kbd]), [[false, -1, false, false], [true, 0, true, true]]);
  await app.key('ArrowUp', 'ArrowUp', 38);
  // Go to the permission card and allow it with Enter.
  if (!cards[0].perm) await app.key('ArrowDown', 'ArrowDown', 40);
  await app.key('Enter', 'Enter', 13);
  // The answered card goes; the question is selected and focused, and 2 picks its second option.
  await app.until(`document.querySelectorAll('${CARD}').length === 1 && document.activeElement === document.querySelector('${CARD}')`, 'the focus on the next card');
  await app.key('Digit2', '2', 50);
  await app.until(`document.querySelectorAll('#chat-ins .res').length === 2`, 'both result cards');
  const s = await app.state();
  assert.match(await app.workerLog(task(s, 'Install one').workerId), /Ran: npm install a/);
  assert.match(await app.workerLog(task(s, 'Pick one').workerId), /Answer: Right/);
  // Ctrl/Cmd+/ lists the keys; Escape closes the list.
  await app.key('Slash', '/', 191, process.platform === 'darwin' ? 4 : 2);
  await app.until("!!document.querySelector('#dlg:not([hidden]) .dlg.keys')", 'the shortcut list');
  assert.match(await app.evaluate("document.querySelector('.dlg.keys').innerText"), /D\b[\s\S]*1–9/);
  await app.key('Escape', 'Escape', 27);
  await app.until("document.querySelector('#dlg').hidden", 'the shortcut list closed');
});

flow('the Next button and Ctrl/Cmd+I go round the waiting decisions; the count is on Next and the taskbar only', {}, async (app) => {
  const mod = process.platform === 'darwin' ? 4 : 2;
  await app.say('@fake task - Install one\n@@fake permission npm install a\n@@fake result Installed.\n@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  const CARD = `${DEC}[data-dec]`;
  await app.until(`document.querySelectorAll('${CARD}').length === 2`, 'both decision cards');
  const ids = await app.evaluate(`return [...document.querySelectorAll('${CARD}')].map((c) => c.dataset.dec);`);
  const at = () => app.evaluate(`const c = document.querySelector('${CARD}[aria-current="true"]'); return c && document.activeElement === c ? c.dataset.dec : null;`);
  const go = async (want, what) => app.until(`const c = document.querySelector('${CARD}[aria-current="true"]'); return !!c && c.dataset.dec === ${JSON.stringify(want)} && document.activeElement === c;`, what);
  // The strip's Next button counts them; the right sidebar's button is its icon alone.
  assert.deepEqual(JSON.parse(await app.evaluate("const b = document.querySelector('#next-btn'); return JSON.stringify([b.hidden, b.innerText.trim(), document.querySelector('#rail-toggle').innerText.trim(), b.getAttribute('aria-label')]);")),
    [false, '2', '', 'Next waiting item 2']);
  await app.until("return (async () => (await window.ide.call('e2e:badge')).n === 2)();", 'the taskbar badge at 2');
  if (process.platform === 'win32') assert.equal((await app.evaluate("return await window.ide.call('e2e:badge');")).overlay, true);
  // Nothing is selected: Next goes to the first, then on and round; Shift goes back.
  await app.click('#next-btn');
  await go(ids[0], 'Next: the first card');
  await app.key('KeyI', 'i', 73, mod);
  await go(ids[1], 'Ctrl+I: the second card');
  await app.key('KeyI', 'i', 73, mod);
  await go(ids[0], 'Ctrl+I: round to the first');
  await app.key('KeyI', 'I', 73, mod | 8);
  await go(ids[1], 'Ctrl+Shift+I: back to the second');
  assert.equal(await at(), ids[1]);
  // The palette lists both commands with their keys.
  await app.key('KeyK', 'k', 75, mod);
  await app.until("document.querySelector('#cmdk-q') === document.activeElement", 'the palette');
  await app.evaluate("const q = document.querySelector('#cmdk-q'); q.value = 'waiting'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("[...document.querySelectorAll('#cmdk-list .cmdk-it')].map((x) => x.innerText).join('|').includes('Previous waiting item')", 'both commands in the palette');
  await app.key('Escape', 'Escape', 27);
  // With every decision answered, Next is gone, the badge clears and Ctrl+I says nothing waits.
  for (const id of await app.evaluate(`return [...document.querySelectorAll('${CARD}')].map((c) => c.dataset.dec);`)) {
    await app.evaluate(`await window.ide.call('decision:answer', ${JSON.stringify(id)}, document.querySelector('[data-dec="' + ${JSON.stringify(id)} + '"] [data-val="deny"]') ? 'deny' : 'Left'); return 1;`);
  }
  await app.until(`document.querySelectorAll('${CARD}').length === 0 && document.querySelector('#next-btn').hidden`, 'Next hidden with nothing waiting');
  await app.until("return (async () => (await window.ide.call('e2e:badge')).n === 0)();", 'the taskbar badge cleared');
  await app.key('KeyI', 'i', 73, mod);
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.innerText.includes('Nothing waiting') && x.querySelector('.ic'))", 'the nothing-waiting toast');
});

flow('a plan waits for approval before the work goes on', {}, async (app) => {
  await app.say('@fake task - Plan the change\n@@fake plan WHAT: rename the field\\nHOW: one commit\\nOUTPUT: a PR\\n\\n## Steps\\n### 1. Rename\\n- Files: a.ts\\n- Change: the field\n@@fake result Carried out the plan.');
  await app.until(`!!document.querySelector('${DEC}')`, 'the plan card');
  assert.equal((await app.state()).decisions.find((d) => d.status === 'pending').source, 'plan');
  await app.click(answer('allow'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  const t = task(await app.state(), 'Plan the change');
  assert.match(await app.workerLog(t.workerId), /Plan approved\./);
  assert.deepEqual(t.plan.doc.steps.map((s) => s.title), ['Rename']);
});

flow("a plan card in a Worker's tray opens its text there with ids of its own, its risk badge is a Tab stop once selected, and a failed answer turns its buttons back on (T-0323)", {}, async (app) => {
  await app.say('@fake task - Plan the rename\n@@fake plan WHAT: rename the field\\nHOW: one commit\\nRISK: a caller is missed\\nOUTPUT: a PR\\n\\n## Steps\\n### 1. Rename\\n- Files: a.ts\\n- Change: the field\n@@fake result Renamed.');
  const CARD = `${DEC}.plan`;
  await app.until(`!!document.querySelector('${CARD} .pb-badge')`, 'the plan card with its risk badge');
  // Not selected, the badge is out of the Tab order; selected in place (the same element), it is in it.
  assert.equal(await app.evaluate(`const c = document.querySelector('${CARD}'); c.__kept = 1; return c.querySelector('.pb-badge').getAttribute('tabindex');`), '-1');
  await app.evaluate(`document.querySelector('${CARD}').focus(); return 1;`);
  await app.key('Enter', 'Enter', 13);
  await app.until(`document.querySelector('${CARD}').classList.contains('sel')`, 'the card selected');
  assert.deepEqual(await app.evaluate(`const c = document.querySelector('${CARD}'); return [c.__kept, c.querySelector('.pb-badge').getAttribute('tabindex')];`), [1, null]);
  // In the Worker's tray the plan's text opens at once, the focus stays on its button, and each tray's ids are its own.
  await app.click(`${CARD} [data-action="open-worker"]`);
  await app.until("!!document.querySelector('#ws-tray .dec.plan [data-action=\"plan-toggle\"]')", "the plan in the Worker's tray");
  await app.click('#ws-tray [data-action="plan-toggle"]');
  await app.until("!!document.querySelector('#ws-tray .plan-md')", "the plan's text open in the Worker's tray");
  const ids = await app.evaluate(`const md = [...document.querySelectorAll('.plan-md')].map((x) => x.id);
    return { focus: !!document.activeElement?.closest('#ws-tray') && document.activeElement.dataset.action === 'plan-toggle', unique: new Set(md).size === md.length,
      own: [...document.querySelectorAll('[data-action="plan-toggle"][aria-controls]')].every((b) => { const el = document.getElementById(b.getAttribute('aria-controls')); return !el || b.closest('.dec').contains(el); }) };`);
  assert.deepEqual(ids, { focus: true, unique: true, own: true });
  // The answer fails: an error, and the card's buttons work again.
  await app.evaluate("await window.ide.call('e2e:failNext', 'decision:answer'); return 1;");
  const allow = '#ws-tray [data-action="answer"][data-val="allow"]';
  await app.click(allow);
  await app.until("[...document.querySelectorAll('#toasts .toast')].some((x) => x.innerText.includes('failed'))", 'the error toast');
  await app.until(`document.querySelector('${allow}')?.disabled === false`, 'the buttons on again');
  await app.click(allow);
  await app.until("const s = await window.ide.call('state'); return !s.decisions.some((d) => d.status === 'pending');", 'the plan approved');
});

flow('a structured plan card badges its questions, files and size, and opens a step to its files, change, reason and test', {}, async (app) => {
  const plan = ['WHAT: bind waiting tasks late', 'HOW: an unbound queue', 'RISK: a start path misses a task', 'OUTPUT: one PR', '',
    '## Steps', '### 1. Rule: `bindNow`', '- Files: src/shared/routing.ts', '- Change: a pure rule', '- Why: idle Workers reserved', '- Test: routing.test.ts', '- Size: +80',
    '### 2. Bind at start', '- Files: src/main/agents/workers/queue.ts, src/main/agents/workers/cancel.ts, src/shared/routing.ts', '- Change: `assign` becomes `enqueue` and `bind`', '- Size: +180 -60',
    '## Verification', '- typecheck', '- e2e', '## Out of scope', '- compare_task', '## Open questions', '- Show the W-xx on an unbound row?'].join('\\n');
  await app.say(`@fake task - Plan the binding\n@@fake plan ${plan}\n@@fake result Done.`);
  const CARD = `${DEC}.plan`;
  await app.until(`!!document.querySelector('${CARD}')`, 'the plan card');
  const look = () => app.evaluate(`const c = document.querySelector('${CARD}'); const vis = (el) => !!el && el.getClientRects().length > 0; return {
    pills: [...c.querySelectorAll('.pb-meta .pill')].map((x) => x.textContent),
    rows: [...c.querySelectorAll('.pb-rows .pb-st')].map((x) => [x.querySelector('.t').textContent, x.querySelector('.r').textContent, x.getAttribute('aria-expanded')]),
    det: [...c.querySelectorAll('.pb-det')].filter(vis).map((x) => [...x.querySelectorAll('dt')].map((d) => d.textContent + ': ' + d.nextElementSibling.textContent)),
    kv: [...c.querySelectorAll('.pb-kv dt')].map((d) => d.textContent + ': ' + [...d.nextElementSibling.children].map((s) => s.textContent).join('|')),
    fits: c.scrollWidth <= c.clientWidth,
    icons: [...c.querySelectorAll('.pb-btns .btn-icon')].map((b) => [b.getAttribute('aria-label'), b.dataset.tip]),
  };`);
  let c = await look();
  assert.deepEqual(c.pills.slice(0, 5), ['Risks 1', 'Questions 1', '2 steps', 'Files 3', '+260 −60']);
  assert.deepEqual(c.rows, [['Rule: bindNow', 'Files 1+80', 'false'], ['Bind at start', 'Files 3+180 −60', 'false']]);
  assert.deepEqual(c.det, []);
  assert.deepEqual(c.kv, ['Checks: typecheck|e2e', 'Out of scope: compare_task', 'Questions: Show the W-xx on an unbound row?']);
  assert.deepEqual(c.icons.map((x) => x[0]), ['What to change', 'Full plan', 'Open conversation']);
  assert.ok(c.icons.every(([label, tip]) => label && label === tip), 'icon buttons carry their label and tip');
  // A step opens in place; it stays open over a redraw (the plan text opening).
  await app.click(`${CARD} .pb-st[data-fold="step0"]`);
  await app.click(`${CARD} [data-action="plan-toggle"]`);
  await app.until(`!!document.querySelector('${CARD} .plan-md')`, 'the plan opened');
  c = await look();
  assert.equal(c.rows[0][2], 'true');
  assert.deepEqual(c.det, [['Files: src/shared/routing.ts', 'Change: a pure rule', 'Why: idle Workers reserved', 'Test: routing.test.ts']]);
  assert.ok(c.fits, 'nothing runs out of the card');
  await app.click(answer('allow'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
});

flow('a plan in the older form is sent back once, then shown with the steps read from its text and the plan behind its button', {}, async (app) => {
  const long = 'Remove the inner list and detail split from the right panel so that every tab is one column at any width, and keep the selection ring on the row that was chosen before the split went away';
  const steps = '## Steps\\n1. **Parser** — read the plan\\n2. Card: draw it\\n3. Fold the text\\n4. Tests\\n5. Shots';
  const plan = `WHAT: ${long}\\nHOW: drop the split mode\\nRISK: visual baselines change; one e2e flow moves\\nOUTPUT: one merged PR, new baselines\\n\\n${steps}`;
  await app.say(`@fake task - Plan the panel\n@@fake plan ${plan}\n@@fake plan ${plan}\n@@fake result Done.`);
  const CARD = `${DEC}.plan`;
  await app.until(`!!document.querySelector('${CARD}')`, 'the plan card');
  const look = () => app.evaluate(`const c = document.querySelector('${CARD}'); const inp = c.querySelector('.reply textarea'); const vis = (el) => !!el && el.getClientRects().length > 0; return {
    head: c.querySelector('.pb-h').textContent,
    pills: [...c.querySelectorAll('.pb-meta .pill')].map((x) => x.textContent),
    badge: c.querySelector('.pb-badge').getAttribute('aria-expanded'),
    risks: vis(c.querySelector('.pb-risks')) ? [...c.querySelectorAll('.pb-risks li')].map((x) => x.textContent) : null,
    how: c.querySelector('.pb-lab span').textContent,
    steps: [...c.querySelectorAll('.pb-steps li:not(.pb-rest)')].filter(vis).map((x) => x.querySelector('b').textContent),
    rest: vis(c.querySelector('.pb-rest span')) ? c.querySelector('.pb-rest span').textContent : null,
    chips: [...c.querySelectorAll('.pb-chips .pill')].map((x) => x.textContent),
    md: !!c.querySelector('.plan-md'),
    fits: c.scrollWidth <= c.clientWidth,
    inp: c.querySelector('.reply').hidden, focus: document.activeElement === inp,
    icons: [...c.querySelectorAll('.pb-btns .btn-icon')].map((b) => [b.getAttribute('aria-label'), b.dataset.tip]),
  };`);
  let c = await look();
  // The headline is the WHAT line whole, stored whole; badges for the risks, the step count and the task.
  assert.equal(c.head, long);
  assert.equal((await app.state()).decisions.find((d) => d.status === 'pending').summary.what, long);
  assert.equal(c.pills.length, 3);
  assert.deepEqual(c.pills.slice(0, 2), ['Risks 2', '5 steps']);
  assert.match(c.pills[2], /^T-\d+$/);
  assert.deepEqual([c.badge, c.risks], ['true', ['visual baselines change', 'one e2e flow moves']]);
  // How over the plan's first three steps, "+2" for the rest; the result as chips; the plan itself folded.
  assert.deepEqual([c.how, c.steps, c.rest], ['drop the split mode', ['Parser', 'Card', 'Fold the text'], '+2']);
  assert.deepEqual(c.chips, ['one merged PR', 'new baselines']);
  assert.deepEqual([c.md, c.fits, c.inp], [false, true, true]);
  assert.deepEqual(c.icons, [['What to change', 'What to change'], ['Full plan', 'Full plan'], ['Open conversation', 'Open conversation']]);
  assert.match(await app.workerLog(task(await app.state(), 'Plan the panel').workerId), /Plan sent back: The plan is missing its steps and sections/);
  // The badge folds the risks away, "+2" shows every step, and both stay so when the plan opens (a redraw).
  await app.click(`${CARD} .pb-badge`);
  await app.click(`${CARD} .pb-rest button`);
  await app.click(`${CARD} [data-action="plan-toggle"]`);
  await app.until(`!!document.querySelector('${CARD} .plan-md')`, 'the plan opened');
  c = await look();
  assert.deepEqual([c.badge, c.risks, c.steps.length, c.rest, c.fits], ['false', null, 5, null, true]);
  // The reply button opens the text field with the focus; Enter sends it back.
  await app.click(`${CARD} [data-fold="reply"]`);
  c = await look();
  assert.deepEqual([c.inp, c.focus], [false, true]);
  await app.cdp('Input.insertText', { text: 'Make it two PRs' });
  await app.key('Enter', 'Enter', 13);
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  assert.match(await app.workerLog(task(await app.state(), 'Plan the panel').workerId), /Plan sent back: .*Make it two PRs/);
});

flow('with two cards waiting, the one not selected clamps its question to 3 lines and its chevron shows the rest', {}, async (app) => {
  const q = 'In the automation schedule editor, should the repeat interval be typed as a cron expression or picked from a daily, weekly or monthly list? All seven existing automations are stored as cron expressions, and two of them cannot be shown as a list item if we switch, so the list would need a way to show them.';
  await app.say(`@fake task - Edit the schedule\n@@fake ask ${q} | Pick from a list | Cron expression\n@@fake result ok`);
  await app.until(`document.querySelectorAll('${DEC}').length === 1`, 'the question card');
  await app.say('@fake task - Clean the build\n@@fake pspermission Remove-Item -Recurse -Force ./dist\n@@fake result ok');
  await app.until(`document.querySelectorAll('${DEC}').length === 2`, 'two cards');
  const Q = `${DEC}.brief`;
  const look = () => app.evaluate(`const c = document.querySelector('${Q}'); const q = c.querySelector('.q'); const lh = parseFloat(getComputedStyle(q).lineHeight); return {
    text: q.textContent, lines: Math.round(q.clientHeight / lh), cut: q.scrollHeight > q.clientHeight + 1,
    chevron: getComputedStyle(c.querySelector('[data-fold="more"]')).display !== 'none', fits: c.scrollWidth <= c.clientWidth,
    more: c.classList.contains('has-more'), open: c.classList.contains('open'),
  };`);
  const fitted = (on) => app.until(`document.querySelector('${Q}').hasAttribute('data-fitted') === ${on}`, `the question card's chevron ${on ? 'shown' : 'hidden'}`);
  await fitted(true);
  let c = await look();
  assert.equal(c.text, q);
  assert.deepEqual([c.lines, c.cut, c.chevron, c.fits], [3, true, true, true]);
  // Its chevron opens the whole question with the long text, and closes it again.
  await app.click(`${Q} [data-fold="more"]`);
  await app.until(`document.querySelector('${Q}').classList.contains('open')`, 'the question card open');
  c = await look();
  assert.ok(c.lines > 3 && !c.cut && c.chevron, JSON.stringify(c));
  await app.click(`${Q} [data-fold="more"]`);
  await app.until(`!document.querySelector('${Q}').classList.contains('open')`, 'the question card closed');
  // Selected, it shows the whole question; nothing is cut any more, so only its long text keeps the chevron.
  await app.click(`${Q} .src`);
  await app.until(`document.querySelector('${Q}').classList.contains('sel')`, 'the question card selected');
  await fitted(false);
  c = await look();
  assert.ok(c.lines > 3 && !c.cut && c.chevron === c.more, JSON.stringify(c));
});

flow('in the tray only the open card is whole: the others are their head with what they ask, and their button opens them (T-0352)', {}, async (app) => {
  await app.say('@fake task - Install one\n@@fake permission npm install a\n@@fake result ok\n@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result ok');
  const CARD = `${DEC}[data-dec]`;
  await app.until(`document.querySelectorAll('${CARD}').length === 2`, 'two cards');
  const look = () => app.evaluate(`const vis = (el) => !!el && el.getClientRects().length > 0; return [...document.querySelectorAll('${CARD}')].map((c) => ({ sel: c.classList.contains('sel'), btns: vis(c.querySelector('.btns')), body: vis(c.querySelector('.kv, .qrow')), sum: vis(c.querySelector('.src .ws')) ? c.querySelector('.src .who').innerText : '', open: vis(c.querySelector('.src .dopen')), h: Math.round(c.getBoundingClientRect().height) }));`);
  let c = await look();
  // None is selected yet: the first is whole, the second one line.
  assert.deepEqual(c.map((x) => [x.sel, x.btns, x.body, x.open]), [[false, true, true, false], [false, false, false, true]]);
  const folded = c.find((x) => x.open);
  assert.match(folded.sum, /^W-\d+ · (Which side\?|(\$ )?npm install a)$/);
  assert.ok(folded.h <= 48, `a folded card is one line, ${folded.h}px`);
  const box = await app.evaluate(`const b = document.querySelector('#chat-tray .dtray-box'); return [b.clientHeight, innerHeight];`);
  assert.ok(box[0] <= Math.min(360, box[1] * 0.4) + 1, `the tray's cards take at most 40% of the window, ${box}`);
  await app.evaluate(`document.querySelectorAll('${CARD}')[1].querySelector('.src .dopen').click(); return 1;`);
  await app.until(`document.querySelectorAll('${CARD}')[1].classList.contains('sel')`, 'the second card selected');
  c = await look();
  assert.deepEqual(c.map((x) => [x.sel, x.btns, x.open]), [[false, false, true], [true, true, false]]);
});

flow('a PowerShell delete without a description says what it does, is red, has no "Allow for this task", and shows its short command with no chevron', {}, async (app) => {
  await app.say('@fake task - Clean the build\n@@fake pspermission Remove-Item -Recurse -Force .\\dist, .\\node_modules\\.cache\n@@fake result Cleaned.');
  await app.until(`!!document.querySelector('${DEC}.perm')`, 'the permission card');
  const look = () => app.evaluate(`const c = document.querySelector('${DEC}.perm'); const code = c.querySelector('.cmd .clamp'); return {
    kind: c.querySelector('.dkind').textContent, what: c.querySelector('.kv dd.w').textContent,
    risk: [...c.querySelectorAll('.risks .pill')].map((x) => [x.textContent, x.dataset.tone]),
    scope: c.querySelector('.kv dd:last-of-type').textContent,
    btns: [...c.querySelectorAll('.btns .btn')].map((b) => b.dataset.val + ' ' + b.className),
    folded: code.scrollHeight > code.clientHeight + 1, fits: c.scrollWidth <= c.clientWidth,
    chevron: getComputedStyle(c.querySelector('[data-fold="cmd"]')).display !== 'none',
  };`);
  const c = await look();
  assert.deepEqual(c, {
    kind: 'Command', what: 'Delete dist · node_modules/.cache', risk: [['Deletes', 'danger']], scope: 'Ask each time',
    btns: ['deny btn', 'allow btn btn-danger'], folded: false, fits: true, chevron: false,
  });
  // The answer reaches the Worker: denied, the command does not run.
  await app.click(answer('deny'));
  await app.until("!!document.querySelector('#chat-ins .res')", 'the result card');
  assert.match(await app.workerLog(task(await app.state(), 'Clean the build').workerId), /Not allowed: Remove-Item/);
});

flow('a long command shows its first 3 lines, and its chevron the whole of it', {}, async (app) => {
  const dirs = Array.from({ length: 24 }, (_, i) => `./build/part-${i}/cache`).join(', ');
  await app.say(`@fake task - Clean the parts\n@@fake pspermission Remove-Item -Recurse -Force ${dirs}\n@@fake result Cleaned.`);
  await app.until(`document.querySelector('${DEC}.perm .cmd')?.hasAttribute('data-fitted')`, 'the permission card, its command measured');
  const look = () => app.evaluate(`const c = document.querySelector('${DEC}.perm'); const code = c.querySelector('.cmd .clamp'); const lh = parseFloat(getComputedStyle(code).lineHeight); return {
    lines: Math.round(code.clientHeight / lh), cut: code.scrollHeight > code.clientHeight + 1, text: code.textContent.length,
    chevron: getComputedStyle(c.querySelector('[data-fold="cmd"]')).display !== 'none', fits: c.scrollWidth <= c.clientWidth,
  };`);
  let c = await look();
  assert.deepEqual([c.lines, c.cut, c.chevron, c.fits], [3, true, true, true]);
  await app.click(`${DEC}.perm [data-fold="cmd"]`);
  c = await look();
  assert.deepEqual([c.cut, c.chevron], [false, true]);
  assert.ok(c.lines > 3, JSON.stringify(c));
});

flow('an allowance for a task is kept on the task and can be taken back', {}, async (app) => {
  await app.say('@fake task - Install twice\n@@fake permission npm install a\n@@fake wait 1500\n@@fake permission npm install b\n@@fake result Installed.');
  await app.until(`!!document.querySelector('${DEC}')`, 'the first permission card');
  await app.click(answer('allow-task'));
  let s = await app.until("return (await window.ide.call('state')).tasks.some((x) => x.grants?.length) && (await window.ide.call('state'));", 'the allowance on the task');
  const t = task(s, 'Install twice');
  assert.deepEqual(t.grants, [{ key: 'bash:npm install', label: 'npm install' }]);
  // Taken back while the Worker is between the two installs: the second one asks again.
  await app.click('button[data-v="worker"]');
  await app.click(`#wk-list [data-action="select-worker"][data-id="${t.workerId}"]`);
  await app.until("!!document.querySelector('[data-action=\"grant-revoke\"]')", 'the allowance in the Worker view');
  await app.click('[data-action="grant-revoke"]');
  s = await app.until("return (await window.ide.call('state')).decisions.some((d) => d.status === 'pending') && (await window.ide.call('state'));", 'the second permission asked again');
  assert.deepEqual(task(s, 'Install twice').grants, []);
  assert.match(s.decisions.find((d) => d.status === 'pending').code, /npm install b/);
});

flow('a reply to the Dispatcher message a card came with closes that card with the reply as its answer (T-0237)', {}, async (app) => {
  await app.say('Ship it?\n@fake say Split or keep?\n@fake ask Split the PR? | Split | Keep');
  await app.until(`!!document.querySelector('${answer('Keep')}')`, 'the Dispatcher card');
  const bline = "[...document.querySelectorAll('#chat-thread .bline')].find((b) => b.innerText.includes('Split or keep?'))";
  await app.evaluate(`${bline}.querySelector('[data-action="reply"]').click(); return 1;`);
  await app.until("!document.querySelector('#chat-reply').hidden", 'the reply opened');
  await app.evaluate("const i = document.querySelector('#chat-input'); i.value = 'Keep it as one'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until(`!document.querySelector('${answer('Keep')}')`, 'the card closed');
  const s = await app.state();
  const d = s.decisions.find((x) => x.title === 'Split the PR?');
  assert.deepEqual([d.status, d.answer], ['answered', 'Keep it as one']);
  assert.ok(s.chat.some((c) => c.kind === 'decision' && c.text.includes('Split the PR?')), 'the answer is in the chat as from the inbox');
});

/** Presses Enter or the approve button on a card the moment it is the open one, as the second press of a double one does. `__early` counts the presses. */
const pressAtOnce = (app, id, how) => app.evaluate(`window.__early = 0;
  const done = new MutationObserver(() => {
    const c = document.querySelector('#chat-tray [data-dec="${id}"].sel');
    if (!c || (${JSON.stringify(how)} === 'key' && document.activeElement !== c)) return;
    done.disconnect();
    window.__early++;
    if (${JSON.stringify(how)} === 'key') c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    else c.querySelector('[data-action="answer"][data-val="allow"]').click();
  });
  done.observe(document.querySelector('#chat-tray'), { subtree: true, childList: true, attributes: true });
  return 1;`);
const waiting = async (app) => (await app.state()).decisions.filter((d) => d.status === 'pending').map((d) => d.id);

for (const how of ['key', 'click']) {
  flow(`a double ${how === 'key' ? 'Enter' : 'click'} allows one command only: the next card takes no answer for its first half second, then does (T-0629)`, {}, async (app) => {
    await app.say('@fake task - Install one\n@@fake permission npm install a\n@@fake result Installed.\n@fake task - Install two\n@@fake permission npm install b\n@@fake result Installed.');
    await app.until(`document.querySelectorAll('${DEC}[data-dec]').length === 2`, 'both command cards');
    const [first, second] = await app.evaluate(`return [...document.querySelectorAll('${DEC}[data-dec]')].map((c) => c.dataset.dec);`);
    await app.evaluate(`document.querySelector('[data-dec="${first}"]').focus(); return 1;`);
    await app.key('Enter', 'Enter', 13); // selects it
    await pressAtOnce(app, second, how);
    if (how === 'key') await app.key('Enter', 'Enter', 13); else await app.click(`[data-dec="${first}"] [data-val="allow"]`);
    await app.until('window.__early === 1', 'the second press on the next card');
    assert.deepEqual(await waiting(app), [second], 'the unread command still waits');
    assert.equal(await app.evaluate(`return document.querySelector('[data-dec="${second}"] [data-val="allow"]').disabled;`), false, 'its buttons are on');
    // Once read, the same press answers it.
    if (how === 'key') await app.key('Enter', 'Enter', 13); else await app.click(`[data-dec="${second}"] [data-val="allow"]`);
    await app.until(`document.querySelectorAll('${DEC}[data-dec]').length === 0`, 'the second command allowed');
  });
}

flow('text written on a card of several questions answers its own question: the picks stay and one answer lists them all (T-0629)', {}, async (app) => {
  await app.say('@fake asks Audit || L3 Gap | A | *B || L4 Text | X | Y || L5 Tone | P | Q');
  const on = (n) => `document.querySelector('${DEC} .dq-steps [aria-selected="true"]')?.dataset.v === 'go:${n}'`;
  const field = `${DEC} .reply:not([hidden]) textarea`;
  const write = async (text) => {
    await app.click(`${DEC} [data-fold="reply"]`);
    await app.until(`document.activeElement === document.querySelector('${field}')`, 'the text field open with the focus');
    assert.equal(await app.evaluate(`return document.querySelector('${field}').value;`), '', 'an empty field for this question');
    await app.cdp('Input.insertText', { text });
    await app.key('Enter', 'Enter', 13);
  };
  await app.until(on(0), 'the first question');
  await app.click(`${DEC} [data-action="dec-pick"][data-val="A"]`);
  await app.until(on(1), 'the second question');
  await write('Icon with a short word');
  await app.until(on(2), 'the third question, the card still open');
  let d = (await app.state()).decisions.at(-1);
  assert.deepEqual([d.status, d.parts.map((p) => p.answer)], ['pending', ['A', 'Icon with a short word', null]]);
  await write('Muted');
  await app.until(on(3), 'the summary');
  assert.match(await app.evaluate(`return document.querySelector('${DEC} .dq-sum').innerText;`), /A[\s\S]*Icon with a short word[\s\S]*Muted/);
  // Back on a question answered in words, its field still has them.
  await app.click(`${DEC} [data-action="dec-part"][data-v="go:1"]`);
  await app.until(`document.querySelector('${field}')?.value === 'Icon with a short word'`, 'the written answer in its field');
  await app.click(`${DEC} [data-action="dec-part"][data-v="go:3"]`);
  await app.until(on(3), 'the summary again');
  // What is written on the summary goes with the answers, also when Send is pressed instead of Enter.
  await app.click(`${DEC} [data-fold="reply"]`);
  await app.until(`document.activeElement === document.querySelector('${field}')`, "the summary's text field");
  await app.cdp('Input.insertText', { text: 'After lunch' });
  await app.click(`${DEC} [data-action="dec-send"]`);
  await app.until(`!document.querySelector('${DEC}')`, 'the card answered');
  d = (await app.state()).decisions.at(-1);
  assert.equal(d.answer, 'L3 Gap: A (recommended: B)\nL4 Text: Icon with a short word\nL5 Tone: Muted\nNote: After lunch');
});

flow('a card that comes while the tray is folded is a Tab stop once it unfolds (T-0629)', {}, async (app) => {
  const T = '#chat-tray';
  await app.say('@fake task - Pick one\n@@fake ask Which side? | Left | Right\n@@fake result Picked.');
  await app.until(`!!document.querySelector('${DEC}')`, 'the first card');
  await app.click(`${T} [data-tray-fold]`);
  await app.until(`document.querySelector('${T}').classList.contains('fold')`, 'the tray folded');
  await app.say('@fake ask Split it? | Split | Keep');
  await app.until(`document.querySelectorAll('${DEC}').length === 2`, 'the second card');
  await app.click(`${T} [data-tray-fold]`);
  await app.until(`!document.querySelector('${T}').classList.contains('fold')`, 'the tray unfolded');
  await app.evaluate(`document.querySelector('${T} [data-tray-fold]').focus(); return 1;`);
  await app.key('Tab', 'Tab', 9);
  assert.equal(await app.evaluate(`return !!document.activeElement.closest('${DEC}');`), true, 'Tab goes on into the card');
  await app.key('Tab', 'Tab', 9);
  assert.equal(await app.evaluate(`return document.activeElement.matches('${DEC} button');`), true, 'and to its buttons');
});
