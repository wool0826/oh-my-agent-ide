// The README's pictures (docs/images/*.webp), drawn with fake agents and made-up data at 1280×800 in the dark theme.
// Not a test: nothing is compared, and `npm run e2e` leaves this file out (it is not *.e2e.mjs). Run it with
// `npm run readme:shots` after a change that the README's pictures should show, look at each picture, and commit them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flow } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', '..', 'docs', 'images');
const W = 1280, H = 800;
const MOD = process.platform === 'darwin' ? 4 : 2;

// Nothing moves (animations, transitions, the caret), and the version in Settings is not drawn.
const STILL = `(() => {
  const css = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; } #ver-n, #set-ver-v { visibility: hidden; } #fake-badge { display: none !important; }';
  const add = () => { const s = document.createElement('style'); s.id = 'e2e-still'; s.textContent = css; document.head.append(s); };
  if (document.head) add(); else document.addEventListener('DOMContentLoaded', add, { once: true });
})();`;

const at = (mins) => new Date(Date.now() + mins * 60_000).toISOString();
const win = (utilization, resetsAt) => ({ utilization, resetsAt });
const acc = (id, label, x) => ({ id, label, kind: 'token', plan: 'team', provider: 'claude', tokenEnc: '', planLabel: null, windowMins: null, usageSource: 'probe', limitedUntil: null, lastAssignedAt: null, lastError: null, usageBackoffUntil: null, usageUpdatedAt: at(-2), ...x });
const accounts = [
  acc('a', 'Team A', { fiveHour: win(64, at(95)), sevenDay: win(38, at(4300)) }),
  acc('b', 'Team B', { fiveHour: win(22, at(170)), sevenDay: win(71, at(2100)) }),
];

const notes = `# web-app

- Run \`npm run lint\` before a commit; CI runs the same. _(2026-11-20)_
- E2e flows wait with the harness helpers, never with fixed sleeps. _(2026-11-22)_
- The API client is generated: change \`openapi.yaml\` and run \`npm run gen\`, never edit \`src/api/\` by hand. _(2026-11-24)_
- Release branches are cut from main on Mondays. _(2026-11-26)_
`;
const prefs = `# Preferences

- Answer in English; code and identifiers stay as they are. _(2026-11-18)_
- PR titles in imperative mood, one line. _(2026-11-19)_
- Ask before adding a new dependency. _(2026-11-21)_
`;

const base = (more = {}) => ({
  repos: ['web-app', 'billing'],
  ...more,
  settings: { theme: 'dark', accounts, ...more.settings },
  files: { 'memory/repos/web-app.md': notes, 'memory/preferences.md': prefs, ...more.files },
  // As visual.e2e.mjs: one pixel per point, grey text smoothing, and a window off the screen drawn as if in view.
  args: ['--force-device-scale-factor=1', '--disable-lcd-text', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion', ...(more.args ?? [])],
});

async function still(app) {
  await app.cdp('Page.enable');
  await app.cdp('Page.addScriptToEvaluateOnNewDocument', { source: STILL });
  await app.cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await app.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await app.size(W, H);
  await app.cdp('Page.reload', { ignoreCache: true });
  await app.until(`!!document.querySelector('#ins-tab-inbox') && !!document.getElementById('e2e-still') && innerWidth === ${W}`, `the still window at ${W}×${H}`);
}

// What only the fake agents need is not drawn: the "@fake" lines of a message (with their paths on this computer)
// and the toolbar's "Fake agents" chip. A message is left with the words a person would have typed.
const TIDY = `document.getElementById('fake-badge')?.setAttribute('hidden', '');
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), gone = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!/@@?fake\\b/i.test(n.nodeValue)) continue;
    const kept = n.nodeValue.split('\\n').filter((l) => !/^\\s*@@?fake\\b/i.test(l)).map((l) => l.replace(/\\s*@@?fake\\b.*$/i, '')).join('\\n');
    if (kept.trim()) { n.nodeValue = kept; continue; }
    gone.push(n);
    let b = n.nextSibling;
    while (b && (b.nodeName === 'BR' || (b.nodeType === 3 && !b.nodeValue.trim()))) { const x = b; b = b.nextSibling; gone.push(x); }
  }
  for (const n of gone) {
    const p = n.parentElement;
    n.remove();
    if (p && p.matches('p, li, a, span') && !p.textContent.trim()) p.remove();
  }`;

/** Saves what the page shows (or the element `clip` names, with `pad` around it) as docs/images/<name>.webp. */
async function save(app, name, clip = null, pad = 0) {
  const area = await app.evaluate(`await document.fonts.ready; await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 300); });
    ${TIDY}
    const r = ${clip ? `document.querySelector(${JSON.stringify(clip)}).getBoundingClientRect()` : 'null'};
    return r && { x: Math.max(0, Math.round(r.left - ${pad})), y: Math.max(0, Math.round(r.top - ${pad})), width: Math.round(r.width + 2 * ${pad}), height: Math.round(r.height + 2 * ${pad}), scale: 1 };`);
  // The harness's capture changes the page for two frames, so a window with nothing new to draw still makes one.
  const m = await app.capture({ format: 'webp', quality: 86, ...(area ? { clip: area } : {}) });
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name}.webp`);
  fs.writeFileSync(file, Buffer.from(m.result.data, 'base64'));
  console.log(`${path.relative(process.cwd(), file)} ${Math.round(fs.statSync(file).size / 1024)} KB`);
}

const done = (n) => `document.querySelectorAll('#chat-ins .res').length >= ${n}`;

flow('README: the main window, the Workers side by side, the board and the palette', base(), async (app) => {
  await still(app);
  await app.say([
    'Ship the settings search fix and refresh the docs.',
    '@fake say Two tasks: the fix in web-app and the docs in billing. I will bring you the decisions.',
    '@fake task web-app Fix the settings search',
    '@@fake steps Find the cause | Fix the match | Add a test | Open the PR',
    '@@fake step 1', '@@fake step 2', '@@fake step 3', '@@fake step 4',
    '@@fake write src/search.ts export const match = (q: string, s: string) => s.toLowerCase().includes(q.trim().toLowerCase());',
    '@@fake commit Fix the settings search',
    '@@fake result Settings search matches words with spaces and mixed case; added a unit test.',
    '@@fake pr https://github.com/o/web-app/pull/42',
    '@fake task billing Refresh the API docs',
    '@@fake write docs/api.md # API\\n\\nUpdated for v2.',
    '@@fake result Updated docs/api.md for the v2 endpoints.',
  ].join('\n'));
  await app.until(done(2), 'two tasks done');
  await app.say([
    'Also bump the date library and rename the invoice export.',
    '@fake task web-app Bump the date library',
    '@@fake steps Update package.json | Run the tests | Open the PR',
    '@@fake step 1',
    '@@fake permission npm install date-fns@4.1.0',
    '@fake task billing Rename the invoice export',
    '@@fake plan WHAT: rename exportInvoices to exportInvoiceCsv\\nHOW: rename the uses, keep the old name as a deprecated alias\\nRISK: callers outside the repo\\nOUTPUT: one PR\\n\\n## Steps\\n### 1. Rename the function\\n- Files: src/export.ts, src/api.ts\\n- Change: exportInvoiceCsv, old name as an alias\\n- Test: export.test.ts\\n- Size: +40 -12\\n### 2. Note it\\n- Files: CHANGELOG.md\\n- Change: deprecation line\\n- Size: +3\\n## Open questions\\n- None',
  ].join('\n'));
  await app.until("document.querySelectorAll('#chat-tray .dec').length >= 2", 'two decisions waiting').catch(async (e) => {
    console.log(`${e.message.split('\n')[0]}; the main screen goes with what waits`);
    await app.until("document.querySelectorAll('#chat-tray .dec').length >= 1", 'a decision waiting');
  });
  await app.click('#ins-rail [data-action="ins-tab"][data-v="inbox"]');
  await app.until("document.querySelectorAll('#chat-thread .attach[data-task]').length >= 1", 'the result cards');
  await save(app, 'main-screen');

  // Two Workers side by side.
  await app.click('#side [data-action="done-toggle"]');
  await app.until("document.querySelectorAll('#side [data-action=\"open-worker\"]').length >= 2", 'the Workers in the sidebar');
  const [a, b] = (await app.state()).workers.map((w) => w.id);
  await app.click(`#side [data-action="open-worker"][data-id="${b}"]`);
  await app.until(`document.querySelector('#ws-title').textContent.startsWith('${b} ')`, 'one Worker');
  await app.click(`#side [data-action="open-worker"][data-id="${a}"]`);
  await app.until(`document.querySelector('#ws-title').textContent.startsWith('${a} ')`, 'the other Worker');
  await app.key('Backslash', '\\', 220, MOD);
  await app.until("!document.querySelector('#wk-pair').hidden", 'the second pane');
  await save(app, 'workers-side-by-side');

  // The board.
  await app.key('Digit6', '6', 54, MOD);
  await app.until("!document.getElementById('board-main').hidden && document.querySelectorAll('#board-main .bcard').length >= 4", 'the board');
  await save(app, 'task-board');
  await app.click('button[data-v="chat"]');

  // The palette.
  await app.key('KeyK', 'k', 75, MOD);
  await app.until("document.activeElement?.id === 'cmdk-q'", 'the palette');
  await app.evaluate("const q = document.getElementById('cmdk-q'); q.value = 'bump'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1;");
  await app.until("document.querySelectorAll('#cmdk-list [id^=\"cmdk-\"]').length >= 4 && [...document.querySelectorAll('#cmdk-list [id^=\"cmdk-\"]')].some((r) => r.textContent.includes('[Task'))", 'the palette with what was said');
  await save(app, 'palette');
});

flow('README: a result card with before/after shots and the zoomed viewer', base(), async (app) => {
  await still(app);
  const dir = path.join(app.home, 'shots');
  fs.mkdirSync(dir);
  // The window itself, light and dark, as the "before" and "after" of a theme change.
  const grab = async () => Buffer.from((await app.capture()).result.data, 'base64');
  fs.writeFileSync(path.join(dir, 'chat-before.png'), await grab());
  await app.evaluate("await window.ide.call('settings:save', { theme: 'light' }); return 1;");
  await app.until("document.documentElement.dataset.theme === 'light' || getComputedStyle(document.body).backgroundColor !== 'rgb(0, 0, 0)'", 'the light theme');
  fs.writeFileSync(path.join(dir, 'chat-after.png'), await grab());
  await app.evaluate("await window.ide.call('settings:save', { theme: 'dark' }); return 1;");
  await app.say(['Give the chat a light theme.', '@fake task web-app Add the light theme',
    '@@fake result Added the light theme; the chat follows the system setting.',
    `@@fake file ${path.join(dir, 'chat-before.png')}`, `@@fake file ${path.join(dir, 'chat-after.png')}`,
    '@@fake pr https://github.com/o/web-app/pull/57'].join('\n'));
  await app.until(done(1), 'the task done');
  await app.click('button[data-v="worker"]');
  await app.until("!!document.querySelector('#wk-list .wrow [data-action=\"select-worker\"]')", 'the Workers list');
  await app.click('#wk-list .wrow [data-action="select-worker"]');
  const SHOT = '#ws-thread .bub.wk .shots .shot';
  await app.until(`[...document.querySelectorAll('${SHOT} img')].filter((i) => i.complete && i.naturalWidth > 0).length === 2`, 'both thumbnails');
  await app.evaluate(`document.querySelector('${SHOT}').scrollIntoView({ block: 'center' }); return 1;`);
  await save(app, 'result-shots');
  await app.click(`${SHOT}[data-path$="chat-after.png"]`);
  const DLG = '#dlg:not([hidden]) .shot-view';
  await app.until(`!!document.querySelector('${DLG} .shot-img img') && document.querySelector('${DLG} .shot-img img').complete && !document.querySelector('#dlg').getAnimations({ subtree: true }).length`, 'the viewer');
  await app.click(`${DLG} [data-action="shot-zoom"][data-d="1"]`);
  await app.click(`${DLG} [data-action="shot-zoom"][data-d="1"]`);
  await app.until(`document.querySelector('${DLG} .shot-pct').textContent !== '100%'`, 'zoomed in');
  await save(app, 'screenshot-viewer');
});

flow('README: memory, automations and the usage popover', base(), async (app) => {
  await still(app);
  await app.click('#views button[data-v="memory"]');
  await app.until("!!document.querySelector('#mem-list [data-id=\"repos/web-app.md\"]')", 'the memory list');
  await app.click('#mem-list [data-id="repos/web-app.md"]');
  await app.until("document.querySelector('#mem-ins')?.innerText.includes('CLAUDE.md')", 'the notes opened');
  await save(app, 'memory');
  await app.click('button[data-v="chat"]');

  await app.evaluate("await window.ide.call('auto:add', 'Check the nightly build\\nand say what broke', { kind: 'daily', time: '09:00', weekdays: true }); return 1;");
  await app.click('#ins-rail [data-action="ins-tab"][data-v="auto"]');
  await app.until("!!document.querySelector('#chat-ins .pk[data-pick]')", 'the automation');
  await app.click('#chat-ins [data-action="pick"][data-tab="auto"][data-id="new"]');
  await app.until("!!document.getElementById('auto-prompt')", 'the form for a new automation');
  await app.evaluate("document.getElementById('auto-prompt').value = 'Fix the failing check and push to the same branch'; return 1;");
  await app.click('#chat-ins [data-action="auto-trig"]');
  await app.until("!!document.querySelector('.menu-item[data-v=\"ciFailed\"]')", 'the trigger menu');
  await save(app, 'automations');
  await app.key('Escape', 'Escape', 27);

  await app.hover('#usage .uacct');
  await app.until("!document.querySelector('#usage-pop').hidden && document.querySelector('#usage-pop').classList.contains('on')", 'the usage popover');
  await save(app, 'usage');
});

flow('README: Settings (accounts, voice, Telegram)', base({ settings: { voiceOn: true, voiceTerms: ['Dispatcher', 'exportInvoiceCsv', 'date-fns'] } }), async (app) => {
  await still(app);
  await app.click('[data-action="open-settings"]');
  await app.until("!!document.getElementById('set-q')?.offsetParent", 'the settings');
  await app.evaluate('document.activeElement?.blur(); return 1;');
  await save(app, 'settings-accounts');
  for (const [id, name] of [['voice', 'settings-voice'], ['integrations', 'settings-telegram']]) {
    await app.click(`.snav-i[data-id="${id}"]`);
    await app.until(`document.querySelector('.snav-i[data-id="${id}"]').getAttribute('aria-current') === 'page' || document.querySelector('.snav-i[data-id="${id}"]').classList.contains('on')`, `the ${id} pane`);
    if (id === 'alerts') await app.evaluate("[...document.querySelectorAll('.set-body h3, .set-body .sgh, .set-body h2')].find((h) => /Telegram/.test(h.textContent))?.scrollIntoView({ block: 'start' }); return 1;");
    await app.evaluate('document.activeElement?.blur(); return 1;');
    await save(app, name);
  }
});

flow('README: the composer recording a voice note', base({ settings: { voiceOn: true }, args: ['--use-fake-device-for-media-stream'] }), async (app) => {
  await still(app);
  await app.evaluate("document.querySelector('#chat-input').focus(); return 1;");
  await app.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'KeyM', key: 'M', windowsVirtualKeyCode: 77, modifiers: MOD | 8 });
  await app.cdp('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyM', key: 'M', windowsVirtualKeyCode: 77, modifiers: MOD | 8 });
  await app.until("!document.querySelector('#chat-vrow').hidden && document.querySelector('#chat-input').value.length > 12", 'the recording row with heard words');
  await save(app, 'voice-input', '#chat-form', 16);
  await app.key('Escape', 'Escape', 27);
});

