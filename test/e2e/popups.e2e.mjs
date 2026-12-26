// End-to-end flows: the room inside popups (T-0417). Menus, lists, popovers, dialogs and the tooltip take their
// paddings, row heights, least width and distance from what opened them from the --pop-* tokens, and still fit the
// window. Each flow starts the built app on its own empty profile with fake agents. Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

const MOD = process.platform === 'darwin' ? 4 : 2;
const acct = (id, label) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: null, fiveHour: null, sevenDay: null });
/** Paddings, size and place of the first element each selector finds, and whether the page scrolls sideways; read
 * once the popups' opening motion (a 2px slide, a .98 scale) has ended. */
const look = async (app, sels) => {
  await app.until("document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity)", 'the opening motion ended');
  return measure(app, sels);
};
const measure = (app, sels) => app.evaluate(`
  const o = { vw: innerWidth, vh: innerHeight, side: document.scrollingElement.scrollWidth > innerWidth };
  for (const s of ${JSON.stringify(sels)}) {
    const e = document.querySelector(s);
    if (!e) { o[s] = null; continue; }
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    o[s] = { pad: c.padding, minH: c.minHeight, h: r.height, w: r.width, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  return o;`);
const inside = (o, s, what) => {
  const b = o[s];
  assert.ok(b, `${what}: ${s} is there`);
  assert.ok(b.left >= 0 && b.top >= 0 && b.right <= o.vw && b.bottom <= o.vh, `${what}: ${s} inside the ${o.vw}×${o.vh} window (${JSON.stringify(b)})`);
  assert.equal(o.side, false, `${what}: nothing scrolls sideways`);
};

flow('menus and lists keep their rows off the edge, 32px high, at least 200px wide and 8px from their owner (T-0417)', { repos: ['web-app'], settings: { accounts: [acct('a', 'Team A')] } }, async (app) => {
  for (const [w, h] of [[1280, 800], [1440, 900], [900, 700]]) {
    await app.size(w, h);
    // The palette's list.
    await app.key('KeyK', 'k', 75, MOD);
    await app.until("document.activeElement?.id === 'cmdk-q' && !!document.querySelector('.cmdk-it')", 'the palette');
    let o = await look(app, ['.cmdk', '.cmdk-in', '.cmdk-list', '.cmdk-it', '.cmdk-g']);
    assert.equal(o['.cmdk-list'].pad, '8px', `the palette's list at ${w}`);
    assert.equal(o['.cmdk-it'].pad, '0px 10px', `a palette row at ${w}`);
    assert.ok(o['.cmdk-it'].h >= 32, `a palette row at least 32px high at ${w} (${o['.cmdk-it'].h})`);
    assert.equal(o['.cmdk-g'].pad, '8px 10px 4px', `a palette group's name at ${w}`);
    assert.equal(o['.cmdk-in'].pad, '0px 20px', `the palette's field at ${w}`);
    inside(o, '.cmdk', `the palette at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.activeElement?.closest('#cmdk')", 'the palette closed');

    // A dropdown's list (controls.ts openPop): short rows still get the least width.
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="display"]');
    // Opened once the pane has come in: the list is placed by its button where the button is then.
    await app.until("document.getAnimations().every((a) => a.playState !== 'running')", 'the pane in place');
    await app.click('[data-dd="set-theme-dd"]');
    await app.until("!!document.querySelector('.menu.pop .menu-item')", 'the theme list');
    o = await look(app, ['.menu.pop', '.menu.pop .menu-item', '[data-dd="set-theme-dd"]']);
    assert.equal(o['.menu.pop'].pad, '8px', `the list's edge at ${w}`);
    assert.equal(o['.menu.pop .menu-item'].pad, '0px 10px', `a list row at ${w}`);
    assert.ok(o['.menu.pop .menu-item'].h >= 32, `a list row at least 32px high at ${w}`);
    assert.ok(o['.menu.pop'].w >= 200, `the list at least 200px wide at ${w} (${o['.menu.pop'].w})`);
    const owner = o['[data-dd="set-theme-dd"]'], list = o['.menu.pop'];
    assert.equal(Math.round(list.top > owner.top ? list.top - owner.bottom : owner.top - list.bottom), 8, `the list 8px from its button at ${w}`);
    inside(o, '.menu.pop', `the theme list at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('.menu.pop')", 'the list closed');

    // An account's menu: a short one is no narrower than the least width either.
    await app.click('[data-action="pane"][data-id="accounts"]');
    await app.click('#sheet [data-action="acc-menu"][data-id="a"]');
    await app.until("!!document.querySelector('#sheet .acc-more .menu')", "the account's menu");
    o = await look(app, ['#sheet .acc-more .menu', '#sheet .acc-more .menu .menu-item']);
    assert.ok(o['#sheet .acc-more .menu'].w >= 200, `the account's menu at least 200px wide at ${w}`);
    assert.ok(o['#sheet .acc-more .menu .menu-item'].h >= 32, `an account menu row at least 32px high at ${w}`);
    inside(o, '#sheet .acc-more .menu', `the account's menu at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('#sheet .acc-more .menu')", 'the menu closed');
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('#sheet .snav-i')", 'Settings closed');
  }
});

flow('popovers and dialogs keep 20px at their sides and fit the window (T-0417)', { repos: ['web-app'], settings: { accounts: [acct('a', 'Team A')] } }, async (app) => {
  for (const [w, h] of [[1280, 800], [1440, 900], [900, 700]]) {
    await app.size(w, h);
    // Away's popover, 8px under its button.
    await app.click('#away-btn');
    await app.until("!document.getElementById('away-pop').hidden", "Away's popover");
    let o = await look(app, ['#away-pop', '#away-pop .pp-hd', '#away-pop .pp-bd', '#away-pop .ap-r', '#away-btn']);
    assert.equal(o['#away-pop .pp-hd'].pad, '8px 16px 8px 20px', `Away's header at ${w}`);
    assert.equal(o['#away-pop .pp-bd'].pad, '0px 20px 20px', `Away's body at ${w}`);
    assert.ok(o['#away-pop .ap-r'].h >= 32, `an Away row at least 32px high at ${w} (${o['#away-pop .ap-r'].h})`);
    assert.equal(await app.evaluate("return getComputedStyle(document.querySelector('#away-pop .pp-bd')).rowGap"), '12px', `Away's sections 12px apart at ${w}`);
    assert.equal(Math.round(o['#away-pop'].top - o['#away-btn'].bottom), 8, `Away's popover 8px under its button at ${w}`);
    inside(o, '#away-pop', `Away's popover at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("document.getElementById('away-pop').hidden", 'Away closed');

    // The resource popover, its blocks 20px in.
    await app.until("!document.getElementById('res-btn').hidden", 'the resource chip');
    await app.click('#res-btn');
    await app.until("document.getElementById('res-pop').classList.contains('on')", 'the resource popover');
    o = await look(app, ['#res-pop', '#res-pop .ua', '#res-btn']);
    assert.equal(o['#res-pop .ua'].pad, '16px 20px', `a resource block at ${w}`);
    assert.equal(Math.round(o['#res-pop'].top - o['#res-btn'].bottom), 8, `the resource popover 8px under its chip at ${w}`);
    inside(o, '#res-pop', `the resource popover at ${w}`);
    await app.click('#res-btn');
    await app.until("!document.getElementById('res-pop').classList.contains('on')", 'the resource popover closed');

    // A dialog with a foot: the list of keys has none, removing an account has one.
    await app.key('Slash', '/', 191, MOD);
    await app.until("document.activeElement?.dataset.action === 'keys-close'", 'the list of keys');
    o = await look(app, ['#dlg .dlg', '#dlg .pp-hd', '#dlg .pp-bd']);
    assert.equal(o['#dlg .pp-hd'].pad, '8px 16px 8px 20px', `a dialog's header at ${w}`);
    assert.equal(o['#dlg .pp-bd'].pad, '0px 20px 20px', `a dialog's body at ${w}`);
    inside(o, '#dlg .dlg', `the list of keys at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("document.querySelector('#dlg').hidden", 'the list of keys closed');
    await app.click('[data-action="open-settings"]');
    await app.click('[data-action="pane"][data-id="accounts"]');
    await app.click('#sheet [data-action="acc-menu"][data-id="a"]');
    await app.until("!!document.querySelector('#sheet .acc-more [data-action=\"acc-remove\"]')", "the account's menu");
    await app.click('#sheet .acc-more [data-action="acc-remove"]');
    await app.until("!!document.querySelector('.dlg .pp-ft')", 'the remove dialog');
    o = await look(app, ['.dlg', '.dlg .pp-ft']);
    assert.equal(o['.dlg .pp-ft'].pad, '12px 16px 12px 20px', `a dialog's foot at ${w}`);
    inside(o, '.dlg', `the remove dialog at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('.dlg .pp-ft')", 'the remove dialog closed');
    await app.key('Escape', 'Escape', 27);
    await app.until("!document.querySelector('#sheet .snav-i')", 'Settings closed');
  }
});

flow('the chat\'s "/" list and the context meter\'s menu keep the list rules and their 8px gap (T-0420)', { repos: ['web-app'] }, async (app) => {
  await app.say('Remember the pineapple rule\n@fake tokens 60000\n@fake say Noted.');
  await app.until("!document.querySelector('#chat-ctx').disabled", 'the meter with a context');
  for (const [w, h] of [[1280, 800], [1440, 900], [900, 700]]) {
    await app.size(w, h);
    // The "/" list over the composer.
    await app.evaluate("const i = document.querySelector('#chat-input'); i.focus(); i.value = '/'; i.setSelectionRange(1, 1); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
    await app.until("document.querySelectorAll('#cpop-chat .cpop-it').length >= 2", 'the commands');
    let o = await look(app, ['#cpop-chat', '#cpop-chat .cpop-it', '#cpop-chat .cpop-h', '#chat-form']);
    assert.equal(o['#cpop-chat'].pad, '8px', `the "/" list's edge at ${w}`);
    assert.equal(o['#cpop-chat .cpop-it'].pad, '0px 10px', `a "/" row at ${w}`);
    assert.ok(o['#cpop-chat .cpop-it'].h >= 32, `a "/" row at least 32px high at ${w}`);
    assert.equal(o['#cpop-chat .cpop-h'].pad, '8px 10px 4px', `the "/" list's group name at ${w}`);
    assert.ok(o['#cpop-chat'].w >= 200, `the "/" list at least 200px wide at ${w}`);
    assert.equal(Math.round(o['#chat-form'].top - o['#cpop-chat'].bottom), 8, `the "/" list 8px over the composer at ${w}`);
    inside(o, '#cpop-chat', `the "/" list at ${w}`);
    await app.evaluate("const i = document.querySelector('#chat-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
    await app.until("!document.querySelector('#cpop-chat .cpop-it')", 'the "/" list closed');

    // The context meter's menu (Compact, Start new conversation), 8px over the composer the meter is in.
    await app.click('#chat-ctx');
    await app.until("!document.querySelector('#ctxmenu').hidden", 'the context menu');
    o = await look(app, ['#ctxmenu', '#ctxmenu .menu-item', '#chat-form']);
    assert.equal(o['#ctxmenu'].pad, '8px', `the context menu's edge at ${w}`);
    assert.equal(o['#ctxmenu .menu-item'].pad, '0px 10px', `a context menu row at ${w}`);
    assert.ok(o['#ctxmenu .menu-item'].h >= 32, `a context menu row at least 32px high at ${w}`);
    assert.ok(o['#ctxmenu'].w >= 200, `the context menu at least 200px wide at ${w}`);
    assert.equal(Math.round(o['#chat-form'].top - o['#ctxmenu'].bottom), 8, `the context menu 8px over the composer at ${w}`);
    inside(o, '#ctxmenu', `the context menu at ${w}`);
    await app.key('Escape', 'Escape', 27);
    await app.until("document.querySelector('#ctxmenu').hidden", 'the context menu closed');
  }
  // With a decision tray up over the composer, the menu opens over the tray, not on it.
  await app.size(1280, 800);
  await app.say(['@fake task - Pick one', '@@fake ask Which side? | Left | Right', '@@fake result Picked.'].join('\n'));
  await app.until("!!document.querySelector('.dtray.open .dec')", 'the tray', 30_000);
  // Opened once the tray has grown and its height is known to the column (tray.ts floatTray, a resize observer that
  // waits for a frame; with no motion a hidden window may draw none for a while): the menu is placed from there.
  await look(app, []);
  await app.until("const f = document.querySelector('#chat-form'); return parseFloat(f.parentElement.style.getPropertyValue('--tray-at')) === Math.round(f.getBoundingClientRect().top - document.querySelector('#chat-tray').getBoundingClientRect().top);", "the tray's height on the column");
  await app.click('#chat-ctx');
  await app.until("!document.querySelector('#ctxmenu').hidden", 'the context menu over the tray');
  const o = await look(app, ['#ctxmenu', '#chat-tray']);
  assert.equal(Math.round(o['#chat-tray'].top - o['#ctxmenu'].bottom), 8, 'the context menu 8px over the tray');
  inside(o, '#ctxmenu', 'the context menu over the tray');
});

const shown = (id) => `!document.getElementById('${id}').hidden && document.getElementById('${id}').classList.contains('on')`;
const usageKey = (app) => app.key('KeyU', 'U', 85, MOD | 8);

flow('a resize moves the usage popover with its rings and closes the other popups (T-0637)', { repos: ['web-app'], settings: { accounts: [acct('a', 'Team A'), acct('b', 'Team B')] } }, async (app) => {
  await app.size(1280, 800);
  await app.until("document.querySelectorAll('#usage .uacct').length === 2", 'the rings');
  await usageKey(app);
  await app.until(`${shown('usage-pop')} && !!document.activeElement?.closest('#usage-pop')`, 'the usage popover with the focus in it');
  // Under the rings, the right edges in line. The strip fits its parts over a few frames, so this is waited for.
  const atRings = "const p = document.getElementById('usage-pop').getBoundingClientRect(), r = document.getElementById('usage').getBoundingClientRect(); return Math.abs(p.right - r.right) <= 1 && Math.abs(p.top - r.bottom - 8) <= 1;";
  let left = (await look(app, ['#usage-pop']))['#usage-pop'].left;
  for (const [w, h] of [[1100, 760], [900, 700], [1440, 900]]) {
    await app.size(w, h);
    await app.until(atRings, `the popover under its rings at ${w}`);
    assert.equal(await app.evaluate(`return ${shown('usage-pop')} && !!document.activeElement?.closest('#usage-pop');`), true, `open at ${w}, the focus still in it`);
    const o = await look(app, ['#usage-pop']);
    inside(o, '#usage-pop', `the usage popover at ${w}`);
    assert.notEqual(o['#usage-pop'].left, left, `moved at ${w}`);
    left = o['#usage-pop'].left;
  }
  // The interval's list closes on a resize; the focus goes back to its chip and the popover goes on.
  await app.click('#usage-pop .uevery');
  await app.until("!!document.querySelector('.menu.pop')", "the interval's list");
  await app.size(1100, 760);
  await app.until("!document.querySelector('.menu.pop') && !!document.activeElement?.matches('#usage-pop .uevery')", "the interval's list closed, the focus on its chip");
  await app.until(`return ${shown('usage-pop')} && (() => { ${atRings} })()`, 'the popover still open under its rings');
  await app.key('Escape', 'Escape', 27);
  await app.until(`!(${shown('usage-pop')}) && document.activeElement?.id === 'usage'`, 'closed by Escape, the focus on the rings');

  await app.click('#away-btn');
  await app.until(shown('away-pop'), "Away's popover");
  await app.size(1280, 800);
  await app.until("document.getElementById('away-pop').hidden", "Away's popover closed by the resize");
  await app.size(1440, 900); // wide enough for the chip, which a narrower strip leaves out
  await app.until("document.getElementById('res-btn').getClientRects().length > 0", 'the resource chip in the strip');
  await app.click('#res-btn');
  await app.until(shown('res-pop'), 'the resource popover');
  await app.size(1440, 860);
  await app.until("document.getElementById('res-pop').hidden", 'the resource popover closed by the resize');
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="accounts"]');
  await app.click('#sheet [data-action="acc-menu"][data-id="a"]');
  await app.until("!!document.querySelector('#sheet .acc-more .menu')", "the account's menu");
  await app.size(1280, 800);
  await app.until("!document.querySelector('#sheet .acc-more .menu') && !!document.querySelector('#sheet .snav-i')", "the account's menu closed by the resize, Settings open");
});

flow("Away's popover stays inside a narrow window and moves in and out like the others (T-0637)", { repos: ['web-app'] }, async (app) => {
  for (const [w, h] of [[900, 700], [500, 420]]) { // the least window, zoomed in
    await app.size(w, h);
    await app.click('#away-btn');
    await app.until(shown('away-pop'), `Away's popover at ${w}`);
    const o = await look(app, ['#away-pop']);
    // The page itself may be wider than so narrow a window: only the popover is looked at.
    const b = o['#away-pop'];
    assert.ok(b.left >= 8 && b.right <= o.vw - 8 && b.bottom <= o.vh, `inside the ${o.vw}×${o.vh} window (${JSON.stringify(b)})`);
    const [moves, rule] = await app.evaluate("return ['away-pop', 'res-pop'].map((id) => { const c = getComputedStyle(document.getElementById(id)); return [c.transitionProperty, c.transitionDuration, c.animationName].join('|'); });");
    assert.equal(moves, rule, 'the same motion as the resource popover');
    await app.key('Escape', 'Escape', 27);
    await app.until("document.getElementById('away-pop').hidden && document.activeElement?.id === 'away-btn'", 'closed by Escape, the focus on its button');
  }
});

flow('a popup closed by Escape gives the focus back to its button; a redraw keeps an open account menu (T-0637)', { repos: ['web-app'], settings: { accounts: [acct('a', 'Team A')] } }, async (app) => {
  await app.size(900, 700);
  await app.until("document.getElementById('res-btn').getClientRects().length > 0", 'the resource chip in the strip');
  await app.click('#res-btn');
  await app.until(`${shown('res-pop')} && !!document.activeElement?.closest('#res-pop')`, 'the resource popover, opened by the keyboard');
  await app.key('Escape', 'Escape', 27);
  await app.until("document.getElementById('res-pop').hidden && document.activeElement?.id === 'res-btn'", 'the focus on the chip');
  await app.click('[data-action="open-settings"]');
  await app.click('[data-action="pane"][data-id="display"]');
  await app.until("document.getAnimations().every((a) => a.playState !== 'running')", 'the pane in place');
  await app.click('[data-dd="set-theme-dd"]');
  await app.until("!!document.querySelector('.menu.pop') && document.querySelector('[data-dd=\"set-theme-dd\"]').getAttribute('aria-expanded') === 'true'", 'the theme list');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('.menu.pop') && document.activeElement?.dataset.dd === 'set-theme-dd' && document.activeElement.getAttribute('aria-expanded') === 'false'", 'the focus on the list\'s button');
  await app.click('[data-action="pane"][data-id="accounts"]');
  await app.click('#sheet [data-action="acc-menu"][data-id="a"]');
  await app.until("!!document.activeElement?.closest('#sheet .acc-more .menu')", "the account's menu with the focus in it");
  // A redraw of Settings puts a new menu in the page: it goes on, and still closes as before.
  await app.evaluate("window.__menu = document.querySelector('#sheet .acc-more .menu'); await window.ide.call('account:rename', 'a', 'Team Z'); return 1;");
  await app.until("const m = document.querySelector('#sheet .acc-more .menu'); return !!m && m !== window.__menu && m.contains(document.activeElement) && document.querySelector('#sheet .acc-card').textContent.includes('Team Z');", 'the menu goes on in the redrawn Settings, the focus in it');
  await app.key('Escape', 'Escape', 27);
  await app.until("!document.querySelector('#sheet .acc-more .menu') && document.activeElement?.dataset.action === 'acc-menu' && !!document.querySelector('#sheet .snav-i')", 'the menu closed, the focus on its button, Settings open');
});

flow('a text field has Cut, Copy and Paste by the right button, and keeps its focus and selection; a dialog opens with no hint (T-0653)', { repos: ['web-app'] }, async (app) => {
  const rows = "[...document.querySelectorAll('#ctxmenu:not([hidden]) .menu-item')].map((b) => b.dataset.v + (b.disabled ? ' off' : '')).join()";
  const right = "const e = document.querySelector('#chat-input'), r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 })); return 1;";
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.cdp('Input.insertText', { text: 'some words' });
  await app.evaluate(right);
  await app.until(`${rows} === 'cut off,copy off,paste'`, 'the menu with nothing selected', undefined, rows);
  await app.key('Escape', 'Escape', 27);
  await app.evaluate("document.querySelector('#chat-input').select(); return 1;");
  await app.evaluate(right);
  await app.until(`${rows} === 'cut,copy,paste'`, 'the menu with the text selected', undefined, rows);
  assert.deepEqual(await app.evaluate("const e = document.querySelector('#chat-input'); return [document.activeElement === e, e.selectionEnd - e.selectionStart];"), [true, 10]);
  // The arrows mark an item and Enter picks it, the focus still in the field: nothing is sent.
  const at = "(document.querySelector('#ctxmenu .menu-item[data-at]')?.dataset.v ?? '')";
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.key('ArrowDown', 'ArrowDown', 40);
  await app.until(`${at} === 'copy' && document.activeElement.id === 'chat-input'`, 'Copy marked', undefined, at);
  await app.key('Tab', 'Tab', 9);
  await app.until("document.querySelector('#ctxmenu').hidden && document.activeElement.id === 'chat-input'", 'Tab closes only the menu');
  await app.evaluate(right);
  await app.key('Enter', 'Enter', 13);
  await app.until("document.querySelector('#ctxmenu').hidden", 'Enter with nothing marked closes the menu');
  assert.equal(await app.evaluate("return document.querySelector('#chat-input').value;"), 'some words');
  // Typing on closes it.
  await app.evaluate(right);
  await app.cdp('Input.insertText', { text: 'x' });
  await app.until("document.querySelector('#ctxmenu').hidden", 'the menu closed');
  // The shortcuts, opened by their key: the first button has the focus, and no hint covers the title.
  await app.key('Slash', '/', 191, process.platform === 'darwin' ? 4 : 2);
  await app.until("!document.getElementById('dlg').hidden && document.getElementById('dlg').contains(document.activeElement)", 'the shortcuts');
  assert.equal(await app.evaluate("!!document.querySelector('.tip')?.classList.contains('on')"), false);
});

flow('the tooltip and the decision tray have room around their text (T-0417)', { repos: ['web-app'] }, async (app) => {
  await app.size(1280, 800);
  await app.hover('#cmdk-btn');
  await app.until("document.querySelector('.tip')?.classList.contains('on')", 'the tooltip');
  let o = await look(app, ['.tip']);
  assert.equal(o['.tip'].pad, '6px 10px', 'the tooltip');
  inside(o, '.tip', 'the tooltip');
  await app.say(['@fake task - Pick one', '@@fake ask Which side? | Left | Right', '@@fake result Picked.'].join('\n'));
  await app.until("!!document.querySelector('.dtray.open .dec')", 'the tray', 30_000);
  o = await look(app, ['.dtray-box']);
  assert.equal(o['.dtray-box'].pad, '12px', 'the tray around its cards');
});
