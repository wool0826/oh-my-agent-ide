// End-to-end flows: The chat with the Dispatcher: its status line, reply branches, a new conversation and the first run.
// Each flow starts the built app on its own empty profile with fake agents and a stand-in for gh. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { flow } from './harness.mjs';

flow('while the Dispatcher works, the composer has a status line with Stop and the Chat tab a dot', {}, async (app) => {
  await app.say('@fake wait 4000\n@fake say Done waiting.');
  await app.until("!document.querySelector('#chat-dstat').hidden", 'the status line');
  assert.match(await app.evaluate("document.querySelector('#chat-dstat').innerText"), /Dispatcher/);
  assert.equal(await app.evaluate("!!document.querySelector('#chat-dstat [data-action=\"chat-stop\"]')"), true);
  assert.equal(await app.evaluate("!!document.querySelector('#views button[data-v=\"chat\"].busy')"), true);
  await app.click('#chat-dstat [data-action="chat-stop"]');
  await app.until("document.querySelector('#chat-dstat').hidden && !document.querySelector('#views button[data-v=\"chat\"].busy')", 'the status line gone after Stop');
});

flow('scrolled up, new answers stay below and a jump button counts them until the reader is back at the end', {}, async (app) => {
  const long = Array.from({ length: 12 }, (_, i) => `@fake say Answer ${i + 1}: ${'a long line of text that takes room. '.repeat(6)}`);
  await app.say([...long, '@fake wait 3000', '@fake say Late one.', '@fake say Late two.'].join('\n'));
  const ai = "document.querySelectorAll('#chat-thread .bub.ai')";
  await app.until(`${ai}.length >= 12`, 'the first answers');
  await app.evaluate("document.querySelector('#chat-thread').scrollTop = 0; return 1;");
  assert.equal(await app.evaluate("!!document.querySelector('#chat-thread .jump:not([hidden])')"), false, 'scrolled up with nothing new shows no button');
  await app.until(`${ai}.length >= 14 && !!document.querySelector('#chat-thread .jump:not([hidden])')`, 'the jump button after the late answers');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread').scrollTop"), 0, 'the reader stays where they were');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread .jump .count').textContent"), '2');
  assert.match(await app.evaluate("document.querySelector('#chat-thread .jump-btn').getAttribute('aria-label')"), /Jump to latest/);
  await app.click('#chat-thread .jump-btn');
  await app.until("const th = document.querySelector('#chat-thread'); return th.scrollHeight - th.scrollTop - th.clientHeight < 2 && th.querySelector('.jump').hidden", 'at the end with the button gone');
  // Back at the end by scrolling also clears it.
  await app.say('@fake wait 1500\n@fake say Later still.');
  await app.until(`${ai}.length >= 14 && document.querySelector('#chat-dstat') && !document.querySelector('#chat-dstat').hidden`, 'the Dispatcher at work');
  await app.evaluate("document.querySelector('#chat-thread').scrollTop = 0; return 1;");
  await app.until("!!document.querySelector('#chat-thread .jump:not([hidden])')", 'the jump button for the next answer');
  await app.evaluate("const th = document.querySelector('#chat-thread'); th.scrollTop = th.scrollHeight; return 1;");
  await app.until("document.querySelector('#chat-thread .jump').hidden", 'the button gone at the end');
});

flow('replies hang one step in under what they answer on opaque branches that light up and go back to it', {}, async (app) => {
  const send = (text) => app.evaluate(`const i = document.querySelector('#chat-input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chat-form').requestSubmit(); return 1;`);
  // The Worker reports after the Dispatcher's turn has ended, so nothing comes between the card and the reply.
  await app.say('@fake task - Write the notes\n@@fake wait 800\n@@fake result Wrote the notes.');
  const card = '#chat-thread > .attach[data-task]';
  const link = `${card} [data-action="reply"]`;
  const br = `${card} + .br`;
  await app.until(`!!document.querySelector(${JSON.stringify(link)})`, 'Reply on the result card');
  await app.click(link);
  await send('Why so short?\n@fake say The notes cover one change.');
  await app.until(`document.querySelector(${JSON.stringify(br)})?.innerText.includes('The notes cover one change.')`, 'the branch under the card');
  // Both messages stay in the chat, one step in, on the branch's end: the user's bubble where the Dispatcher's is,
  // without the quote of the card the line already shows.
  const near = await app.evaluate(`const c = document.querySelector(${JSON.stringify(card)}), b = c.nextElementSibling, rows = [...b.querySelectorAll(':scope > .br-r')];
    const left = (r) => Math.round(r.querySelector('.bub').getBoundingClientRect().left);
    return { late: b.classList.contains('late'), sides: rows.map((r) => r.classList[1]), step: left(rows[0]) - Math.round(c.getBoundingClientRect().left), same: left(rows[0]) === left(rows[1]),
      quote: !!rows[0].querySelector('.bq'), text: rows[0].innerText.trim().split(String.fromCharCode(10))[0], gap: Math.round(rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom) };`);
  assert.deepEqual(near, { late: false, sides: ['me', 'ai'], step: 48, same: true, quote: false, text: 'Why so short?', gap: 6 });
  // The line: one opaque colour; each row's trunk piece ends where its elbow starts, so no two pieces overlap.
  const lines = await app.evaluate(`const r = document.querySelector(${JSON.stringify(`${br} > .br-r`)}), b = getComputedStyle(r, '::before'), a = getComputedStyle(r, '::after'), el = getComputedStyle(r.querySelector('.el'));
    return { colors: new Set([b.borderLeftColor, a.borderLeftColor, el.borderLeftColor, el.borderBottomColor]).size, color: el.borderLeftColor,
      meet: parseFloat(b.top) + parseFloat(b.height) === parseFloat(a.top) && parseFloat(a.top) === parseFloat(el.top) };`);
  assert.equal(lines.colors, 1);
  assert.match(lines.color, /^rgb\(/, 'opaque');
  assert.equal(lines.meet, true);
  // Under the pointer the way back turns blue and the card gets its ring; away, it goes back.
  const lastEl = `document.querySelector(${JSON.stringify(`${br} > .br-r:last-child > .el`)})`;
  await app.evaluate(`document.querySelector(${JSON.stringify(`${br} > .br-r:last-child .bub`)}).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1;`);
  const lit = await app.evaluate(`const rows = document.querySelectorAll(${JSON.stringify(`${br} > .br-r`)}); return { cls: [...rows].map((r) => [r.classList.contains('lit'), r.classList.contains('thru')]), ring: document.querySelector(${JSON.stringify(card)}).classList.contains('reply-on'), color: getComputedStyle(${lastEl}).borderLeftColor };`);
  assert.deepEqual(lit.cls, [[false, true], [true, false]]);
  assert.equal(lit.ring, true);
  assert.notEqual(lit.color, lines.color, 'the lit elbow is blue');
  await app.evaluate(`document.querySelector('#chat-thread').dispatchEvent(new MouseEvent('mouseleave')); return 1;`);
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .lit, #chat-thread .thru, #chat-thread .reply-on').length"), 0);
  // A click on the line goes back to the card, which flashes once.
  await app.evaluate(`document.querySelector(${JSON.stringify(`${br} .br-go`)}).click(); return 1;`);
  await app.until(`document.querySelector(${JSON.stringify(card)}).classList.contains('flash')`, 'the card flashed');

  // Another talk, then a reply to the report again: it keeps its place in time, on a branch from a tag naming the report.
  await app.say('Something else\n@fake say Something else answered.');
  const bline = "[...document.querySelectorAll('#chat-thread > .bline')].find((b) => b.innerText.includes('Something else answered.'))";
  await app.until(`!!${bline}`, 'the plain answer');
  await app.click(link);
  await send('Any more?\n@fake say Not now.');
  const lastLate = "[...document.querySelectorAll('#chat-thread > .br.late')].pop()";
  await app.until(`${lastLate}?.innerText.includes('Not now.')`, 'the late branch');
  const late = await app.evaluate(`const b = ${lastLate}; return { tag: b.firstElementChild.matches('.otag') && b.querySelector('.otag .q').textContent, last: !b.nextElementSibling?.matches('.bub, .bline, .attach, .br'), sides: [...b.querySelectorAll('.br-r')].map((r) => r.classList[1]) };`);
  assert.deepEqual(late, { tag: 'Write the notes', last: true, sides: ['me', 'ai'] });
  // The tag is a button: the keyboard reaches it, its focus lights the way, and pressing it goes back to the card.
  await app.evaluate(`document.querySelector(${JSON.stringify(card)}).classList.remove('flash'); ${lastLate}.querySelector('.otag').focus(); return 1;`);
  // The test window is not the focused one, so focus() fires no focus events: send the one a real focus sends.
  await app.evaluate(`document.activeElement.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); return 1;`);
  assert.equal(await app.evaluate(`document.querySelector(${JSON.stringify(card)}).classList.contains('reply-on')`), true, 'focus lights the way too');
  await app.evaluate(`document.activeElement.click(); return 1;`);
  await app.until(`document.querySelector(${JSON.stringify(card)}).classList.contains('flash')`, 'the tag went back');
  const filed = (await app.state()).chat.filter((c) => c.replyTo).map((c) => [c.kind, c.replyTo]);
  assert.deepEqual(filed, [['user', 'T-0001'], ['dispatcher', 'T-0001'], ['user', 'T-0001'], ['dispatcher', 'T-0001']]);

  // R on a Dispatcher message starts a reply to it; the answer goes on a branch from a tag that names the Dispatcher.
  await app.evaluate(`const b = ${bline}; b.tabIndex = -1; b.focus(); return 1;`);
  await app.key('KeyR', 'r', 82);
  await app.until("!document.querySelector('#chat-reply').hidden && document.activeElement?.id === 'chat-input'", 'R opened the reply');
  assert.equal(await app.evaluate("document.querySelector('#chat-reply b').textContent"), 'Dispatcher');
  await send('Thanks\n@fake say Any time.');
  await app.until(`${lastLate}?.innerText.includes('Any time.')`, 'the branch of the Dispatcher message');
  assert.equal(await app.evaluate(`${lastLate}.querySelector('.otag b').textContent`), 'Dispatcher');
  const root = (await app.state()).chat.find((c) => c.text === 'Something else answered.').id;
  assert.deepEqual((await app.state()).chat.filter((c) => c.replyTo === root).map((c) => c.kind), ['user', 'dispatcher']);
  // R on the user's own reply answers what its branch answers.
  await app.evaluate("const r = [...document.querySelectorAll('#chat-thread .br-r.me')].find((x) => x.innerText.includes('Why so short?')); r.tabIndex = -1; r.focus(); return 1;");
  await app.key('KeyR', 'r', 82);
  await app.until("!document.querySelector('#chat-reply').hidden && document.querySelector('#chat-reply span').textContent.includes('Write the notes')", 'R on my reply answers the report');
  await app.click('#chat-reply [data-action="reply-cancel"]');

  // Light and dark: the line is opaque in both, and differs between them.
  const colorIn = async (theme) => {
    await app.evaluate(`document.documentElement.dataset.theme = '${theme}'; return 1;`);
    return app.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${br} > .br-r > .el`)})).borderLeftColor`);
  };
  const dark = await colorIn('dark'), light = await colorIn('light');
  assert.notEqual(dark, light);
  for (const c of [dark, light]) assert.match(c, /^rgb\(/, `${c} is opaque`);
  await app.evaluate("document.documentElement.dataset.theme = 'dark'; return 1;");
});

flow('starting a new conversation asks first, and the context menu opens only with something in it', {}, async (app) => {
  // No context and nothing spent: the meter has no menu to open.
  assert.equal(await app.evaluate("document.querySelector('#chat-ctx').disabled"), true);
  await app.say('Remember the pineapple rule\n@fake tokens 60000\n@fake say Noted.');
  // The answer is over and the row the meter stands in has come to rest: the menu is placed once, as it opens.
  await app.until("const b = document.querySelector('#chat-ctx'), at = b.getBoundingClientRect().right, was = window.__meter; window.__meter = at; return !b.disabled && document.querySelector('#chat-dstat').hidden && document.querySelector('#chat-thread').innerText.includes('Noted.') && at === was;", 'the meter with a context, at rest');
  const openMenu = async () => {
    await app.click('#chat-ctx');
    await app.until("!document.querySelector('#ctxmenu').hidden", 'the context menu');
  };
  await openMenu();
  const menu = await app.evaluate("const m = document.querySelector('#ctxmenu'); const r = m.getBoundingClientRect(); const b = document.querySelector('#chat-ctx').getBoundingClientRect(); return { roles: [...m.querySelectorAll('button')].map((x) => x.getAttribute('role')), off: m.querySelectorAll('button:disabled').length, left: r.left, top: r.top, right: r.right, bottom: r.bottom, meterTop: b.top, meterRight: b.right, vw: innerWidth, focus: document.activeElement?.dataset.action ?? '' };");
  assert.deepEqual(menu.roles, ['menuitem', 'menuitem']);
  assert.equal(menu.off, 0);
  assert.equal(menu.focus, 'ctx-compact');
  // Placed from its measured size: above the meter, right edges together, inside the window.
  assert.ok(menu.bottom <= menu.meterTop && menu.top >= 8, 'above the meter');
  assert.ok(Math.abs(menu.right - menu.meterRight) <= 1 && menu.left >= 8 && menu.right <= menu.vw - 8, 'at the meter, inside the window');
  // "Start new conversation" asks, with what is lost and what goes on; Cancel leaves the context as it is.
  await app.click('#ctxmenu [data-action="ctx-clear"]');
  await app.until("!!document.querySelector('#dlg .dlg')", 'the question');
  assert.equal(await app.evaluate("document.querySelector('#ctxmenu').hidden"), true);
  assert.match(await app.evaluate("document.querySelector('#dlg .dlg').innerText"), /Messages stay · tasks keep running/);
  assert.equal(await app.evaluate("document.querySelector('#dlg .btn-danger-fill').dataset.action"), 'confirm-ok');
  await app.click('#dlg .dlg-btns [data-action="confirm-dismiss"]');
  await app.until("document.querySelector('#dlg').hidden", 'the question closed');
  assert.equal((await app.state()).dispatcher.contextTokens, 60000);
  // Confirmed, the Dispatcher starts again and the chat on screen stays.
  await openMenu();
  await app.click('#ctxmenu [data-action="ctx-clear"]');
  await app.until("!!document.querySelector('#dlg .dlg')", 'the question again');
  await app.click('#dlg [data-action="confirm-ok"]');
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.ev?.k === 'cleared');", 'the new conversation');
  assert.equal((await app.state()).dispatcher.contextTokens, 0);
  await app.until("document.querySelector('#chat-ctx').disabled", 'the meter closed again');
  assert.equal(await app.evaluate("document.querySelector('#chat-thread').innerText.includes('Remember the pineapple rule')"), true);
  // The history keeps the record; the thread, drawn with the meter, leaves it out (T-0694).
  assert.equal(await app.evaluate("document.querySelector('#chat-thread').textContent.includes('Started a new Dispatcher conversation')"), false);
});

flow('a menu closes on Escape with the keyboard back on its button, on a press outside and on a resize, not on a press inside', {}, async (app) => {
  await app.say('Remember the pineapple rule\n@fake tokens 60000\n@fake say Noted.');
  await app.until("!document.querySelector('#chat-ctx').disabled", 'the meter with a context');
  const shown = "!document.querySelector('#ctxmenu').hidden";
  const openMenu = async () => {
    await app.evaluate("document.querySelector('#chat-ctx').focus(); return 1;");
    await app.click('#chat-ctx');
    await app.until(shown, 'the context menu');
  };
  await openMenu();
  // Each row leads with its icon.
  assert.equal(await app.evaluate("return [...document.querySelectorAll('#ctxmenu .menu-item')].every((b) => b.firstElementChild.matches('.mi'));"), true);
  await app.key('Escape', 'Escape', 27);
  await app.until(`!(${shown}) && document.activeElement.id === 'chat-ctx'`, 'the menu closed and the keyboard on the meter');
  await openMenu();
  await app.evaluate("document.querySelector('#ctxmenu').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 1;");
  assert.equal(await app.evaluate(shown), true, 'a press inside leaves it open');
  await app.press('#chat-thread');
  await app.until(`!(${shown})`, 'the menu closed by a press outside');
  await openMenu();
  await app.size(1180, 820);
  await app.until(`!(${shown})`, 'the menu closed by the resize');
});

flow('without an account the empty chat lists the steps to get started, and the composer waits for one', { env: { OMA_E2E_NO_ACCOUNT: '1' } }, async (app) => {
  // The first start is the steps in the chat; Settings stays closed (T-0651). The checks run a moment after the start.
  await app.until("document.querySelectorAll('#chat-thread .setup-step').length === 3 && !!document.querySelector('.setup-step.done')", 'the three steps, the checks run');
  assert.equal(await app.evaluate("return document.getElementById('sheet').hidden;"), true, 'Settings does not open by itself');
  const steps = await app.evaluate("[...document.querySelectorAll('.setup-step')].map((s) => s.className.replace('setup-step', '').trim() + ': ' + s.innerText.replace(/\\s+/g, ' ').trim())");
  // git and gh are fine here; the account is the step to take, with the primary button; the repository comes after.
  assert.deepEqual(steps, ['done: Check git and gh OK', 'cur: 2 Add a Claude account Add an account', ': 3 Add a repository Add repository']);
  assert.equal(await app.evaluate("document.querySelector('.setup-step.cur .btn').classList.contains('btn-primary')"), true);
  assert.deepEqual(await app.evaluate("const i = document.querySelector('#chat-input'); return [i.disabled, i.placeholder];"), [true, 'No account']);
  // The account step opens Settings on Accounts: the add form right under the empty list, the caret in its token.
  await app.click('.setup-step.cur [data-action="open-settings"]');
  await app.until("document.querySelector('.snav-i.on')?.dataset.id === 'accounts' && document.activeElement?.id === 'acc-token'", 'the Accounts pane with the caret in the token');
  await app.click('[data-action="close-settings"]');
  // The repository step opens the add form in the Repositories view; each field has its name above it.
  await app.click('[data-action="setup-repo"]');
  await app.until("document.activeElement?.id === 'repo-add-url'", 'the address field');
  assert.deepEqual(await app.evaluate("['repo-add-url', 'repo-add-desc'].map((id) => document.querySelector('label[for=\"' + id + '\"]')?.textContent)"), ['Address', 'Description (optional)']);
});

flow('a failed check is the first step of a first start, and its button opens what failed (T-0651)', { env: { OMA_E2E_NO_ACCOUNT: '1' }, gh: { signedOut: ['github.com'] } }, async (app) => {
  await app.until("!!document.querySelector('.setup-step.cur [data-action=\"setup-tools\"].btn-primary')", 'the checks as the step to take');
  await app.click('.setup-step [data-action="setup-tools"]');
  await app.until("document.querySelector('.snav-i.on')?.dataset.id === 'about' && !!document.querySelector('#pre-rows .sdet')", 'the failed check open on About');
});

flow('a start with nothing to set up has no steps to get started (T-0651)', {}, async (app) => {
  await app.until("!!document.querySelector('#chat-thread .starts')", 'the empty chat');
  assert.deepEqual(await app.evaluate("return [document.querySelectorAll('.setup-step').length, document.getElementById('sheet').hidden];"), [0, true]);
});

flow('attached files with long names stay one-line chips that keep their extension', {}, async (app) => {
  // Not images: those are thumbnails (T-0152).
  const names = ['KakaoTalk_20261126_154210123_attachment_button_wrap.pdf', '첨부버튼_두줄_깨짐_재현_화면_2026-11-26_오후_3시42분.pdf', 'Screenshot 2026-11-26 at 15.42.17 (2).pdf'];
  // Real files: a message keeps only attachments that exist.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-att-'));
  const files = names.map((n) => { const f = path.join(dir, n); fs.writeFileSync(f, 'x'); return f; });
  await app.evaluate(`await window.ide.call('chat:send', 'Three screens', ${JSON.stringify(files)}); return 1;`);
  await app.until("document.querySelectorAll('#chat-thread .bub.me .sent-files .fchip').length === 3", 'the three file chips');
  const chips = JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('#chat-thread .bub.me .sent-files .fchip')].map((c) => {
    const fn = c.querySelector('.fn'), lh = parseFloat(getComputedStyle(fn).lineHeight);
    return { h: c.getBoundingClientRect().height, w: c.getBoundingClientRect().width, oneLine: fn.getBoundingClientRect().height < lh * 1.5, text: fn.textContent, tip: c.dataset.tip, icon: !!c.querySelector('svg.sym'),
      cut: fn.querySelector('.nh').scrollWidth > fn.querySelector('.nh').clientWidth, endIn: !!fn.querySelector('.nt') && fn.querySelector('.nt').getBoundingClientRect().right <= c.getBoundingClientRect().right };
  }));`));
  const one = chips[0].h;
  chips.forEach((c, i) => {
    assert.equal(c.oneLine, true, `chip ${i} wraps: ${c.text}`);
    assert.equal(c.h, one, `chip ${i} is ${c.h}px high, not ${one}px`);
    assert.ok(c.w <= 240, `chip ${i} is ${c.w}px wide`);
    assert.ok(c.text.endsWith('.pdf'), `chip ${i} lost its extension: ${c.text}`);
    assert.equal(c.tip, files[i]);
    assert.equal(c.icon, true);
  });
  // The layout cuts the long name's start (T-0238); its end and extension stay in the chip.
  assert.deepEqual([chips[0].text, chips[0].cut, chips[0].endIn], [names[0], true, true]);
});

flow('many attachments stay in one row that scrolls sideways by wheel, keys and its buttons', {}, async (app) => {
  // T-0241: 14 files and 3 images, in the composer and in the message they are sent with.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-row-'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const files = [...Array.from({ length: 14 }, (_, i) => `notes-${String(i + 1).padStart(2, '0')}-${'long-name-'.repeat(i % 3)}.md`), 'a.png', 'b.png', 'c.png']
    .map((n) => { const f = path.join(dir, n); fs.writeFileSync(f, n.endsWith('.png') ? png : 'x'); return f; });
  const row = (sel) => app.evaluate(`const t = document.querySelector(${JSON.stringify(sel)}), hs = t.parentElement, kids = [...t.children];
    return { tops: new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top))).size, n: kids.length, left: Math.round(t.scrollLeft), over: t.scrollWidth > t.clientWidth + 1,
      inside: t.getBoundingClientRect().right <= document.documentElement.clientWidth, l: hs.hasAttribute('data-l'), r: hs.hasAttribute('data-r') };`);
  const TRACK = '#chat-files .hs-track';

  // The composer: one row, scrolled to the files just added.
  await app.cdp('Page.enable');
  await app.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  await app.evaluate("document.querySelector('#chat-att').focus(); return 1;");
  const chooser = app.nextEvent('Page.fileChooserOpened', 'the file dialog');
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  const { backendNodeId } = await chooser;
  // The side columns still slide in as the window opens: the row would end short of its end in a narrower composer.
  await app.until("!document.querySelector('#win').getAnimations({ subtree: true }).some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)", 'the columns settled');
  await app.cdp('DOM.setFileInputFiles', { files, backendNodeId });
  await app.until(`document.querySelectorAll('${TRACK} > .fchip').length === ${files.length}`, 'every file in the composer');
  await app.until(`document.querySelector('#chat-files .hs').hasAttribute('data-l')`, 'the row scrolled to its end');
  let r = await row(TRACK);
  assert.deepEqual([r.tops, r.over, r.inside, r.l, r.r], [1, true, true, true, false], JSON.stringify(r));
  assert.ok(await app.evaluate("document.querySelector('#chat-files').getBoundingClientRect().height < 40"), 'the composer grew past one row of chips');

  // An upright wheel turn over the row moves it back; the hover shows the ‹ › buttons, labelled.
  const at = await app.evaluate(`const b = document.querySelector('${TRACK}').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };`);
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: -300 });
  await app.until(`document.querySelector('#chat-files .hs').hasAttribute('data-r')`, 'the row moved back by the wheel');
  const btns = JSON.parse(await app.evaluate(`return JSON.stringify([...document.querySelectorAll('#chat-files .hs-b')].map((b) => [getComputedStyle(b).display, b.getAttribute('aria-label'), b.dataset.tip]));`));
  assert.deepEqual(btns, [['grid', 'Previous', 'Previous'], ['grid', 'Next', 'Next']]);

  // A removed file leaves the row where it was.
  const before = (await row(TRACK)).left;
  await app.evaluate(`document.querySelectorAll('${TRACK} > .fchip')[8].querySelector('[data-action="unattach"]').click(); return 1;`);
  await app.until(`document.querySelectorAll('${TRACK} > .fchip').length === ${files.length - 1}`, 'one file removed');
  assert.ok(Math.abs((await row(TRACK)).left - before) <= 2, 'the row jumped when a file was removed');

  // The keys: Home goes to the first file, End to the last, each brought into sight.
  await app.evaluate(`document.querySelectorAll('${TRACK} > .fchip')[5].querySelector('[data-action="unattach"]').focus(); return 1;`);
  const key = async (k) => { await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k }); await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k }); };
  await key('Home');
  await app.until(`document.activeElement === document.querySelector('${TRACK} > .fchip :is(button)')`, 'the first file focused');
  await app.until(`document.querySelector('${TRACK}').scrollLeft === 0 && !document.querySelector('#chat-files .hs').hasAttribute('data-l')`, 'the row at its start');
  await key('End');
  await app.until(`document.querySelector('${TRACK} > .fchip:last-child').contains(document.activeElement)`, 'the last file focused');
  await app.until(`!document.querySelector('#chat-files .hs').hasAttribute('data-r')`, 'the row at its end');
  await key('ArrowLeft');
  await app.until(`document.querySelector('${TRACK} > .fchip:nth-last-child(2)').contains(document.activeElement)`, 'the file before it focused');
  // The ‹ button moves the row back by most of its width.
  const end = (await row(TRACK)).left;
  await app.evaluate("document.querySelector('#chat-files .hs-b[data-dir=\"-1\"]').click(); return 1;");
  await app.until(`document.querySelector('${TRACK}').scrollLeft < ${end} - 100`, 'the row stepped back');

  // The message: its images in one row, its files in another, each one line high.
  await app.evaluate(`await window.ide.call('chat:send', 'Many files', ${JSON.stringify(files)}); return 1;`);
  await app.until("document.querySelectorAll('#chat-thread .bub.me .sent-files > .fchip').length === 14 && document.querySelectorAll('#chat-thread .bub.me .shots .shot').length === 3", 'the sent files');
  await app.until("document.querySelector('#chat-thread .bub.me .sent-files').parentElement.hasAttribute('data-r')", 'the fade at the end of the sent files');
  const shots = await row('#chat-thread .bub.me .hs-track.shots'), chips = await row('#chat-thread .bub.me .hs-track.sent-files');
  assert.deepEqual([shots.tops, chips.tops, chips.over, chips.l], [1, 1, true, false], JSON.stringify({ shots, chips }));
  // An upright wheel over a message's row stays the thread's; the arrow keys walk its chips.
  const sent = await app.evaluate("const b = document.querySelector('#chat-thread .bub.me .sent-files').getBoundingClientRect(); return { x: Math.round(b.left + 40), y: Math.round(b.top + b.height / 2) };");
  await app.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: sent.x, y: sent.y, deltaX: 0, deltaY: 200 });
  assert.equal((await row('#chat-thread .bub.me .hs-track.sent-files')).left, 0);
  await app.evaluate("document.querySelector('#chat-thread .bub.me .sent-files > .fchip').focus(); return 1;");
  await key('End');
  await app.until("document.activeElement === document.querySelector('#chat-thread .bub.me .sent-files > .fchip:last-child')", 'the last sent file focused');
  await app.until("!document.querySelector('#chat-thread .bub.me .sent-files').parentElement.hasAttribute('data-r')", 'the sent row at its end');
  assert.ok(await app.evaluate("[...document.querySelectorAll('#chat-thread .bub.me')].at(-1).getBoundingClientRect().height < 260"), 'the message is taller than its two rows');
});

flow('an attached file shows in its folder or copies its path from its menu; nothing else opens', {}, async (app) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-reveal-'));
  const [sent, draft, gone, other, img] = ['sent.txt', 'draft.md', 'gone.log', 'other.txt', 'screen.png'].map((n) => { const f = path.join(dir, n); fs.writeFileSync(f, 'x'); return f; });
  await app.evaluate("window.__copied = []; navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }; return 1;");
  const revealed = async () => JSON.parse(await app.evaluate("return (async () => JSON.stringify((await window.ide.call('e2e:opened')).filter(([c]) => c === 'attach:reveal').map(([, p]) => p)))();"));
  const menuOn = (sel) => app.evaluate(`const el = document.querySelector(${JSON.stringify(sel)}), r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 8 })); return 1;`);
  const items = () => app.evaluate("return JSON.stringify([...document.querySelectorAll('#ctxmenu:not([hidden]) .menu-item')].map((b) => [b.dataset.action, b.textContent.trim()]));").then(JSON.parse);
  const reveal = process.platform === 'darwin' ? 'Show in Finder' : process.platform === 'win32' ? 'Show in Explorer' : 'Show in Files';

  // A sent file: a click shows it in its folder; its menu shows it or copies its path.
  await app.evaluate(`await window.ide.call('chat:send', 'Two files', ${JSON.stringify([sent, img])}); return 1;`);
  const chip = '#chat-thread .bub.me .sent-files .fchip';
  await app.until(`!!document.querySelector('${chip}')`, 'the sent chip');
  await app.click(chip);
  await app.until(`return (async () => (await window.ide.call('e2e:opened')).some(([c]) => c === 'attach:reveal'))()`, 'the sent file revealed');
  await menuOn(chip);
  assert.deepEqual(await items(), [['att-reveal', reveal], ['copy-url', 'Copy path']]);
  await app.click('#ctxmenu [data-action="copy-url"]');
  await app.until(`window.__copied.length === 1`, 'the path copied');
  assert.deepEqual(await app.evaluate('return window.__copied;'), [sent]);
  // A sent image is a thumbnail, with the same menu.
  await app.until("!!document.querySelector('#chat-thread .bub.me .shot[data-path]')", 'the sent thumbnail');
  await menuOn('#chat-thread .bub.me .shot[data-path]');
  assert.deepEqual((await items()).map(([a]) => a), ['att-reveal', 'copy-url']);
  await app.click('#ctxmenu [data-action="att-reveal"]');
  await app.until(`return (async () => (await window.ide.call('e2e:opened')).filter(([c]) => c === 'attach:reveal').length === 2)()`, 'the image revealed');

  // Files in the composer, before they are sent: the same menu.
  await app.cdp('Page.enable');
  await app.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  await app.evaluate("document.querySelector('#chat-att').focus(); return 1;");
  const chooser = app.nextEvent('Page.fileChooserOpened', 'the file dialog');
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  const opened = await chooser;
  await app.cdp('DOM.setFileInputFiles', { files: [draft, gone], backendNodeId: opened.backendNodeId });
  await app.until("document.querySelectorAll('#chat-files .fchip').length === 2", 'two composer chips');
  await menuOn('#chat-files .fchip[data-path$="draft.md"]');
  assert.deepEqual((await items()).map(([a]) => a), ['att-reveal', 'copy-url']);
  await app.click('#ctxmenu [data-action="att-reveal"]');
  await app.until(`return (async () => (await window.ide.call('e2e:opened')).filter(([c]) => c === 'attach:reveal').length === 3)()`, 'the draft revealed');

  // A file deleted since it was attached: a short error, nothing opens.
  fs.rmSync(gone);
  await menuOn('#chat-files .fchip[data-path$="gone.log"]');
  await app.click('#ctxmenu [data-action="att-reveal"]');
  await app.until("[...document.querySelectorAll('#toasts .toast.err')].some((t) => t.textContent.includes('File not found.'))", 'the missing-file error');

  // A path that was never attached is refused by the main process.
  const refused = await app.evaluate(`return window.ide.call('attach:reveal', ${JSON.stringify(other)}).then(() => 'opened', (e) => String(e.message ?? e));`);
  assert.match(refused, /Not an attached file/);
  assert.deepEqual(await revealed(), [sent, img, draft]);
});

flow('the + at the left of the composer picks files with the system dialog and attaches them, in the chat and a Worker', {}, async (app) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-pick-'));
  const [a, b, c] = ['notes.md', 'login.log', 'plan.txt'].map((n) => { const f = path.join(dir, n); fs.writeFileSync(f, 'x'); return f; });
  // The dialog comes to the flow instead of the screen.
  await app.cdp('Page.enable');
  await app.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  const chips = (box) => `[...document.querySelectorAll('#${box}-files .fchip .fn')].map((n) => n.textContent).join()`;
  // An icon-only button with its name, first in the bar: left of the field, the send button still last.
  const bar = await app.evaluate(`const att = document.querySelector('#chat-att'), r = att.getBoundingClientRect(), f = document.querySelector('#chat-form').getBoundingClientRect();
    return { name: att.getAttribute('aria-label'), text: att.textContent.trim(), key: att.dataset.tipKey, left: r.left - f.left, beforeField: r.right <= document.querySelector('#chat-input').getBoundingClientRect().left, sendLast: document.querySelector('#chat-send').getBoundingClientRect().right > document.querySelector('#chat-ctx').getBoundingClientRect().right };`);
  assert.deepEqual({ ...bar, left: undefined }, { name: 'Attach files', text: '', key: process.platform === 'darwin' ? '⌘U' : 'Ctrl+U', left: undefined, beforeField: true, sendLast: true });
  assert.ok(bar.left > 0 && bar.left < 12, `the + is ${bar.left}px from the bar's edge`);

  // Enter on the focused button opens the dialog; the picked files are chips and the field has the focus back.
  await app.evaluate("document.querySelector('#chat-att').focus(); return 1;");
  let chooser = app.nextEvent('Page.fileChooserOpened', 'the file dialog from Enter');
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13 });
  let opened = await chooser;
  assert.equal(opened.mode, 'selectMultiple');
  await app.cdp('DOM.setFileInputFiles', { files: [a, b], backendNodeId: opened.backendNodeId });
  await app.until(`${chips('chat')} === 'notes.md,login.log' && document.activeElement?.id === 'chat-input'`, 'two chips and the focus in the field');
  // Ctrl/Cmd+U does the same; a file attached already stays once.
  chooser = app.nextEvent('Page.fileChooserOpened', 'the file dialog from Ctrl/Cmd+U');
  await app.key('KeyU', 'u', 85, process.platform === 'darwin' ? 4 : 2);
  opened = await chooser;
  await app.cdp('DOM.setFileInputFiles', { files: [a, c], backendNodeId: opened.backendNodeId });
  await app.until(`${chips('chat')} === 'notes.md,login.log,plan.txt'`, 'the third chip only');

  // A Worker's composer has its own +, and the files go to its chips.
  await app.say('@fake task - Check the build\n@@fake result Done.');
  await app.until("(document.querySelectorAll('#chat-ins .res').length >= 1)", 'the task done');
  const wid = (await app.state()).workers[0].id;
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('#today-main .tref[data-worker="${wid}"]')`, 'the task in the Today view');
  await app.click(`#today-main .tref[data-worker="${wid}"]`);
  await app.until("!!document.querySelector('#ws-form').offsetParent", 'the Worker conversation');
  chooser = app.nextEvent('Page.fileChooserOpened', "the file dialog from the Worker's +");
  // Space activates it too (a script's click has no user gesture, and the dialog would not open).
  await app.evaluate("document.querySelector('#ws-att').focus(); return 1;");
  await app.key('Space', ' ', 32);
  opened = await chooser;
  await app.cdp('DOM.setFileInputFiles', { files: [b], backendNodeId: opened.backendNodeId });
  await app.until(`${chips('ws')} === 'login.log' && document.activeElement?.id === 'ws-input'`, "the chip on the Worker's composer");
  assert.equal(await app.evaluate(chips('chat')), 'notes.md,login.log,plan.txt');
});

flow('Up in an empty composer lists the prompts sent from it, narrows as typed and fills the composer', {}, async (app) => {
  const set = (box, v) => app.evaluate(`const i = document.querySelector('#${box}-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const send = async (v) => { await set('chat', v); await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;"); };
  await send('Write the release notes');
  await app.until("return (await window.ide.call('history:list', 'chat')).length === 1", 'the first prompt kept');
  await send('Run the tests again');
  await app.until("return (await window.ide.call('history:list', 'chat')).length === 2", 'both prompts kept');
  const rows = () => app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-it')].map((r) => (r.classList.contains('on') ? '*' : '') + r.querySelector('span').textContent)");
  await set('chat', '');
  await app.key('ArrowUp', 'ArrowUp', 38);
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 2", 'the history open');
  assert.deepEqual(await rows(), ['Write the release notes', '*Run the tests again']);
  assert.equal(await app.evaluate("document.querySelector('#chat-input').getAttribute('aria-activedescendant')"), 'cpop-chat-1');
  // Up goes up the list to the older prompt and stops there, Down back; past the newest the list closes and the draft is as it was.
  await app.key('ArrowUp', 'ArrowUp', 38);
  assert.deepEqual(await rows(), ['*Write the release notes', 'Run the tests again']);
  await app.key('ArrowUp', 'ArrowUp', 38);
  assert.deepEqual(await rows(), ['*Write the release notes', 'Run the tests again']);
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.until("!document.querySelector('#cpop-chat')", 'the list closed past the newest');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), '');
  // Typing narrows it and marks the match; Enter fills the composer and sends nothing.
  await app.key('ArrowUp', 'ArrowUp', 38);
  await app.until("!!document.querySelector('#cpop-chat')", 'the history open again');
  await set('chat', 'notes');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 1", 'one prompt left');
  assert.equal(await app.evaluate("document.querySelector('#cpop-chat .cpop-it .hl').textContent"), 'notes');
  await app.key('Enter', 'Enter', 13);
  await app.until("!document.querySelector('#cpop-chat') && document.querySelector('#chat-input').value === 'Write the release notes'", 'the composer filled');
  assert.equal((await app.state()).chat.filter((c) => c.kind === 'user').length, 2);
  // Esc closes it and keeps the draft; with text in the composer Up is the caret's.
  await set('chat', '');
  await app.key('ArrowUp', 'ArrowUp', 38);
  await app.until("!!document.querySelector('#cpop-chat')", 'the history open for Esc');
  await set('chat', 'Run');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('#cpop-chat')", 'closed by Esc');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), 'Run');
  await app.key('ArrowUp', 'ArrowUp', 38);
  assert.equal(await app.evaluate("!!document.querySelector('#cpop-chat')"), false);
  // A Worker's composer has its own history.
  await app.say('@fake task - Check the build\n@@fake result Done.');
  await app.until("(document.querySelectorAll('#chat-ins .res').length >= 1)", 'the task done');
  const wid = (await app.state()).workers[0].id;
  await app.click('#side [data-action="open-today"]');
  await app.until(`!!document.querySelector('#today-main .tref[data-worker="${wid}"]')`, 'the task in the Today view');
  await app.click(`#today-main .tref[data-worker="${wid}"]`);
  await app.until("!!document.querySelector('#ws-form').offsetParent", 'the Worker conversation');
  await set('ws', '');
  await app.key('ArrowUp', 'ArrowUp', 38);
  await app.until("!!document.querySelector('#cpop-ws .cpop-none')", 'an empty history for the Worker');
});

flow('"/" at the start of a line lists the commands, narrows as typed and sends a "/word" nothing matches', {}, async (app) => {
  const set = (v) => app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.setSelectionRange(i.value.length, i.value.length); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const rows = () => app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-it')].map((r) => (r.classList.contains('on') ? '*' : '') + r.querySelector('span').textContent)");
  // The commands, under their heading, the first chosen; no saved prompts and no "save" row (T-0331).
  await set('/');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 5", 'the commands');
  assert.deepEqual(await rows(), ['*Compact conversation', 'New session', 'Tidy memory', 'Compact records', 'Work status']);
  assert.deepEqual(await app.evaluate("return [...document.querySelectorAll('#cpop-chat .cpop-h')].map((h) => h.textContent)"), ['Commands']);
  // "/n" narrows; "a /n" opens nothing.
  await set('/n');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 1", 'one command for /n');
  await set('a /n');
  await app.until("!document.querySelector('#cpop-chat')", 'closed after a space');
  // Nothing matches, so no row is chosen and Enter sends the "/word" as it is.
  await set('/xyz');
  await app.until("!!document.querySelector('#cpop-chat .cpop-none')", 'no match');
  assert.equal(await app.evaluate("document.querySelectorAll('#cpop-chat .cpop-it').length"), 0);
  await app.key('Enter', 'Enter', 13);
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.kind === 'user' && c.text === '/xyz')", 'the /xyz message sent');
  assert.equal(await app.evaluate("!document.querySelector('#cpop-chat') && document.querySelector('#chat-input').value === ''"), true);
  // /new takes the "/new" out of the text and asks before the context goes.
  await set('/new');
  await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length === 1", 'the list for /new');
  await app.key('Enter', 'Enter', 13);
  await app.until("!document.querySelector('#dlg').hidden && !!document.querySelector('#dlg [data-action=\"confirm-ok\"]')", 'the clear asked');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), '');
  await app.click('#dlg [data-action="confirm-dismiss"]');
  assert.equal('prompts' in (await app.state()), false);
});

flow('"@" after a space lists repositories and files, and the picked ones go as chips that Backspace removes', { repos: ['demo'] }, async (app) => {
  const set = (v) => app.evaluate(`const i = document.querySelector('#chat-input'); i.focus(); i.value = ${JSON.stringify(v)}; i.setSelectionRange(i.value.length, i.value.length); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  const chips = () => app.evaluate("return [...document.querySelectorAll('#chat-preset .mchip')].map((c) => (c.classList.contains('on') ? '*' : '') + c.querySelector('.fn').textContent)");
  const repo = (await app.state()).repos[0].path;
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'settings.ts'), 'export {};\n');
  // Nothing typed: the repository, and no files yet.
  await set('@');
  await app.until("document.querySelector('#cpop-chat')?.dataset.kind === 'mentions' && document.querySelector('#cpop-chat .cpop-it')?.textContent.includes('demo')", 'the repository listed');
  assert.equal(await app.evaluate("[...document.querySelectorAll('#cpop-chat .cpop-h')].some((h) => h.textContent === 'Files')"), false);
  // Inside a word it does not open.
  await set('mail@sett');
  await app.until("!document.querySelector('#cpop-chat')", 'no list inside a word');
  // A file by its name, with its folder beside it; Enter makes it a chip and takes "@sett" out of the text.
  await set('look at @sett');
  await app.until("[...document.querySelectorAll('#cpop-chat .cpop-it')].some((r) => r.textContent.includes('settings.ts'))", 'the file listed');
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelectorAll('#chat-preset .mchip').length === 1", 'the file chip');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), 'look at ');
  assert.equal(await app.evaluate("!document.querySelector('#cpop-chat')"), true);
  // Tab picks too; the same one twice is one chip.
  await set('look at @dem');
  await app.until("document.querySelector('#cpop-chat .cpop-it.on')?.textContent.includes('demo')", 'the repository chosen');
  await app.key('Tab', 'Tab', 9);
  await app.until("document.querySelectorAll('#chat-preset .mchip').length === 2", 'the repository chip');
  // Backspace at the start chooses the last chip (a ring), and again removes it.
  await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.setSelectionRange(0, 0); return 1;");
  await app.key('Backspace', 'Backspace', 8);
  assert.deepEqual(await chips(), ['settings.ts', '*demo']);
  await app.key('Backspace', 'Backspace', 8);
  await app.until("document.querySelectorAll('#chat-preset .mchip').length === 1", 'the chip removed');
  assert.equal(await app.evaluate("document.querySelector('#chat-input').value"), 'look at ');
  // Sent: the agent reads a "[Mentioned]" block; the thread shows it as chips over the bubble.
  await app.evaluate("document.querySelector('#chat-form').requestSubmit(); return 1;");
  await app.until("return (await window.ide.call('state')).chat.some((c) => c.kind === 'user' && c.text.includes('[Mentioned]'))", 'the message sent');
  const sent = (await app.state()).chat.find((c) => c.kind === 'user' && c.text.includes('[Mentioned]'));
  assert.equal(sent.text, 'look at\n\n[Mentioned]\n- file src/settings.ts — demo');
  await app.until("document.querySelector('#chat-thread .sent-chips .mchip')?.textContent === 'settings.ts'", 'the chip over the sent message');
  assert.equal(await app.evaluate("[...document.querySelectorAll('#chat-thread .bub.me')].some((b) => b.textContent.includes('[Mentioned]'))"), false);
  assert.equal(await app.evaluate("document.querySelector('#chat-preset').hidden"), true);
});

flow('a reported .diff opens in its result card file by file, and a diff block in a reply is drawn as diff lines', {}, async (app) => {
  // A lockfile first (too big to draw until asked), then ten small files: the card draws eight and a "+N" row.
  const lock = ['diff --git a/package-lock.json b/package-lock.json', '--- a/package-lock.json', '+++ b/package-lock.json', '@@ -1,3 +1,3 @@', ' {', '-  "v": 1', '+  "v": 2', ' }'];
  const small = Array.from({ length: 10 }, (_, i) => [`diff --git a/src/f${i}.ts b/src/f${i}.ts`, `--- a/src/f${i}.ts`, `+++ b/src/f${i}.ts`, `@@ -1,2 +1,3 @@`, ' const a = 1;', `-const b = ${i};`, `+const b = ${i + 1};`, '+const c = 3;']).flat();
  const file = path.join(app.home, 'out', 'deps.diff');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [...lock, ...small].join('\n') + '\n');
  await app.say(['@fake task - Upgrade deps', '@@fake result Upgraded; patch attached.', `@@fake file ${file}`].join('\n'));
  const card = '#chat-thread .attach[data-task]';
  await app.until(`document.querySelector('${card} .dsum .n')?.textContent === '+21 −11'`, 'the patch counts after its chip');
  const fold = `${card} .dsum [data-action="cdiff"]`;
  assert.equal(await app.evaluate(`document.querySelector('${fold}').getAttribute('aria-label')`), 'Show diff');
  assert.equal(await app.evaluate(`document.querySelector('${card} .cdiff').innerHTML`), '');
  await app.click(fold);
  await app.until(`document.querySelectorAll('${card} .cdiff .df').length === 9`, 'eight files and the "+N" row');
  const st = await app.evaluate(`const c = document.querySelector('${card}');
    const b = c.querySelector('.dsum [data-action="cdiff"]');
    return { exp: b.getAttribute('aria-expanded'), focus: document.activeElement === b, open: c.querySelectorAll('.cdiff .df.open').length,
      big: c.querySelector('.cdiff .df.open .df-big')?.textContent, more: c.querySelector('.cdiff .dmore span').textContent,
      comment: !!c.querySelector('.cdiff [data-action="diff-comment"], .cdiff .df-seen, .cdiff .dr.can') };`);
  assert.deepEqual(st, { exp: 'true', focus: true, open: 1, big: st.big, more: '+3 files', comment: false });
  assert.match(st.big, /not shown/);
  // The lockfile is drawn on Expand; the second file opens by its fold.
  await app.click(`${card} .cdiff [data-action="cdiff-big"]`);
  await app.until(`!!document.querySelector('${card} .cdiff .df.open .df-b.u .dr.add')`, 'the lockfile lines');
  await app.click(`${card} .cdiff [data-action="cdiff-file"][data-i="1"]`);
  await app.until(`document.querySelectorAll('${card} .cdiff .df.open').length === 2`, 'the second file open');
  assert.equal(await app.evaluate(`document.activeElement?.matches('${card} .cdiff [data-action="cdiff-file"][data-i="1"]')`), true);
  assert.equal(await app.evaluate(`getComputedStyle(document.querySelector('${card} .cdiff .df-b.u')).maxHeight`), '320px');
  await app.click(`${card} .cdiff [data-action="cdiff-all"]`);
  await app.until(`document.querySelectorAll('${card} .cdiff .df').length === 11 && !document.querySelector('${card} .cdiff .dmore')`, 'every file');
  // A narrow window: the open card does not scroll sideways.
  await app.size(900, 800);
  const wide = (sel) => `document.querySelector('${sel}').scrollWidth > document.querySelector('${sel}').clientWidth + 1`;
  await app.until(`!(${wide(card)}) && !(${wide('#chat-thread')}) && window.innerWidth === 900`, 'no sideways scroll at 900');
  await app.click(fold);
  await app.until(`document.querySelector('${card} .cdiff').innerHTML === '' && document.querySelector('${fold}').getAttribute('aria-expanded') === 'false'`, 'the patch closed');

  // A diff block in a reply: counts on its bar, its lines coloured and numbered; a long one starts folded.
  // The fake Dispatcher's lines step reads a written "\n" as a line break.
  const reply = (text) => app.say(`@fake lines ${text.replace(/\n/g, '\\n')}`);
  const hunk = ['@@ -1,2 +1,2 @@', ' a', '-b', '+c'];
  await reply(`Patch:\n\`\`\`diff\n--- a/x.ts\n+++ b/x.ts\n${hunk.join('\n')}\n\`\`\``);
  const code = "[...document.querySelectorAll('#chat-thread .bub.ai .code.dcode')]";
  await app.until(`${code}.length === 1`, 'the diff block');
  const one = await app.evaluate(`const c = ${code}[0];
    return { n: c.querySelector('.code-h .n').textContent, shut: c.matches('.shut'), fold: !!c.querySelector('[data-action="code-fold"]'),
      rows: [...c.querySelectorAll('.df-b .dr')].map((r) => [r.className, r.querySelector('.ln:nth-child(2)')?.textContent ?? '']), pre: c.querySelector('pre[hidden]').textContent };`);
  assert.deepEqual(one.rows, [['dr h', ''], ['dr h', ''], ['dr', '1'], ['dr del', ''], ['dr add', '2']]);
  assert.deepEqual([one.n, one.shut, one.fold], ['+1 −1', false, false]);
  assert.equal(one.pre, `--- a/x.ts\n+++ b/x.ts\n${hunk.join('\n')}`);
  const long = ['@@ -1,45 +1,45 @@', ...Array.from({ length: 45 }, (_, i) => `-old ${i}\n+new ${i}`)];
  await reply(`Long:\n\`\`\`diff\n${long.join('\n')}\n\`\`\``);
  await app.until(`${code}.length === 2`, 'the long diff block');
  const last = `${code}[1]`;
  assert.deepEqual(await app.evaluate(`[${last}.matches('.shut'), getComputedStyle(${last}.querySelector('.df-b')).display, ${last}.querySelector('.code-h .n').textContent]`), [true, 'none', '+45 −45']);
  await app.evaluate(`${last}.querySelector('[data-action="code-fold"]').click()`);
  await app.until(`!${last}.matches('.shut') && ${last}.querySelector('[data-action="code-fold"]').getAttribute('aria-expanded') === 'true'`, 'the long block open');
});

flow('a short request hears its likely targets, and the scope the Dispatcher pins shows in one line and leads the Worker prompt (T-0423)', { repos: ['demo'] }, async (app) => {
  const said = (has) => `window.ide.call('state').then((s) => s.chat.some((c) => c.kind === 'dispatcher' && c.text.includes(${JSON.stringify(has)})))`;
  await app.say('@fake task demo scope=the_top_bar|a_memory_figure_in_the_resource_chip Show memory in the resource chip\n@@fake result Done.');
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.id === 'T-0001' && x.status === 'done'))", 'the chip task done');
  // 12-17 "margin, padding 엉망", typed in the chat: the chip just shipped comes first, then the open screen.
  await app.evaluate(`const i = document.querySelector('#chat-input'); i.value = ${JSON.stringify('margin, padding 엉망\n@fake echo last result:\n@fake echo open screen:\n@fake task demo scope=the_resource_chip|its_margin_and_padding|other_screens Fix the chip spacing\n@@fake echo Scope:\n@@fake result Done.')}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#chat-form').requestSubmit(); return 1;`);
  await app.until(said('- last result: T-0001 "Show memory in the resource chip" (done, W-01, demo)'), 'the last result as a target');
  await app.until(said('- open screen: the chat view'), 'the open screen as a target');
  await app.until(said('Target the resource chip · Change its margin and padding · Keep other screens'), 'the scope line');
  const s = await app.state();
  const line = s.chat.findIndex((c) => c.text.startsWith('Target the resource chip'));
  assert.ok(line >= 0 && s.chat.slice(line + 1).some((c) => c.ref === 'T-0002'), 'the scope line comes before the handout');
  // Kept apart from the prompt, which the queue and a rerun show; the Worker reads it at the top of its task message.
  const t2 = s.tasks.find((x) => x.id === 'T-0002');
  assert.deepEqual(t2.scope, { target: 'the resource chip', change: 'its margin and padding', keep: 'other screens' });
  assert.doesNotMatch(t2.prompt, /^Scope:|Leave as it is/m);
  await app.until("window.ide.call('worker:log', 'W-01').then((l) => l.items.some((x) => x.text.includes('Scope: the resource chip. Change: its margin and padding. Leave as it is: other screens.')))", 'the scope in the task message');
  // The first task made W-01: its scope line came before the "Created" line too.
  const first = s.chat.findIndex((c) => c.text === 'Target the top bar · Change a memory figure in the resource chip');
  assert.ok(first >= 0 && first < s.chat.findIndex((c) => c.text.startsWith('Created W-01')), 'the scope line before the new Worker');
  // 12-17 "worker 사이드바에 안 보여", sent from a Worker's conversation: that screen is one of the targets.
  await app.evaluate(`await window.ide.call('chat:send', ${JSON.stringify('worker 사이드바에 안 보여\n@fake echo open screen:')}, [], null, null, { view: 'worker', worker: 'W-01' }); return 1;`);
  await app.until(said('- open screen: the W-01 conversation'), 'the Worker screen as a target');
  // 12-17 "memory 정보 빠짐": two targets about equally likely, so a card with a pick instead of a guess.
  await app.until("window.ide.call('state').then((s) => s.tasks.some((x) => x.id === 'T-0002' && x.status === 'done'))", 'the spacing task done');
  await app.say('memory 정보 빠짐\n@fake echo recent task:\n@fake ask Which memory info is missing? | *The resource chip | The Memory view');
  await app.until(said('- recent task: T-0001 "Show memory in the resource chip"'), 'recent tasks as targets');
  await app.until("window.ide.call('state').then((s) => s.decisions.some((d) => d.title === 'Which memory info is missing?' && d.options[0].label === 'The resource chip'))", 'the card, its pick first');
  // A request that says enough hears no targets.
  await app.say('Add a setting under General that chooses how many Workers run at once, from one to eight, with the current value as default.\n@fake echo [Request target]');
  await app.until(said('(none)'), 'no targets for a clear request');
});

flow('in a wide window a bubble is at most 720px wide (T-0644) and a decision card fills its tray (T-0722)', {}, async (app) => {
  await app.size(2200, 1000);
  await app.say(`@fake say ${'a long answer that would fill the line. '.repeat(20)}\n@fake task - Pick\n@@fake permission npm run build`);
  await app.until("!!document.querySelector('#chat-tray.open .dec') && !!document.querySelector('#chat-thread .bub.ai')", 'the answer and the card');
  const w = await app.evaluate("const of = (q) => Math.max(...[...document.querySelectorAll(q)].map((x) => x.getBoundingClientRect().width)); return { bub: of('#chat-thread .bub'), dec: of('#chat-tray .dec'), list: of('#chat-tray .ins-list'), tray: of('#chat-tray'), thread: of('#chat-thread') };");
  assert.ok(w.thread > 1200, JSON.stringify(w));
  assert.ok(w.bub <= 720.5 && w.bub > 600, JSON.stringify(w));
  assert.ok(Math.abs(w.dec - w.list) < 1 && w.tray - w.dec < 48, JSON.stringify(w));
});

flow('a message from an automation is a line of its own with its name, not a bubble of the user, whose own message stays one', {}, async (app) => {
  await app.say('@fake say Hello.');
  await app.evaluate("await window.ide.call('auto:add', 'List the open PRs.', { kind: 'merged' }); return 1;");
  await app.evaluate("await window.ide.call('auto:run', (await window.ide.call('state')).automations[0].id); return 1;");
  const line = await app.until("return (() => { const l = document.querySelector('#chat-thread .sender'); return l && [l.querySelector('b').textContent, l.querySelector('.sender-t').textContent].join('|'); })();", 'the line of the automation');
  assert.equal(line, 'Automation|List the open PRs.');
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .bub.me').length"), 1);
  assert.equal(await app.evaluate("document.querySelectorAll('#chat-thread .who').length"), 0);
  // The Dispatcher heard it with its header, which the chat leaves out.
  assert.ok((await app.state()).chat.some((c) => c.kind === 'user' && c.by?.kind === 'auto' && c.text.startsWith('[Automation: List the open PRs.]')));
});
