// End-to-end flows: the top strip. It runs across the window, both sidebars and the main column start below it, and
// it is the only row the window's own buttons lie over: the traffic lights at its start on macOS, the caption buttons
// at its end elsewhere (T-0159, styles.css: --strip-start / --strip-end). Run with `npm run e2e`.
import assert from 'node:assert/strict';
import { flow } from './harness.mjs';

// In the page: what differs from the layout for `want`, or '' when nothing does.
//   start, end   the strip's padding (px) on each side; null leaves that side to the window's own report
//   lights, caps how far the window's buttons reach in from the left and from the right (px)
//   mid          the strip's middle line, which its controls sit on (px from its top; half the strip if left out)
const PROBE = `window.__strip = (want) => {
  const bad = [];
  const near = (what, got, to) => { if (!(Math.abs(got - to) < 0.5)) bad.push(what + ' ' + got + ' ≠ ' + to); };
  const box = (e) => e.getBoundingClientRect();
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const settings = document.querySelector('#sheet:not([hidden])');
  const bar = document.querySelector('.toolbar'), strip = settings ? settings.querySelector('.stopbar') : bar;
  const h = parseFloat(getComputedStyle(document.body).getPropertyValue('--toolbar-h'));
  const s = box(strip), pad = getComputedStyle(bar), mid = want.mid ?? h / 2;
  near('strip left', s.left, 0); near('strip top', s.top, 0); near('strip right', s.right, innerWidth); near('strip height', s.height, h);
  // No line under it and no fill of its own, in Settings as on the main screen (T-0169, T-0174).
  const look = getComputedStyle(strip);
  if (look.borderBottomStyle !== 'none' || look.backgroundColor !== 'rgba(0, 0, 0, 0)') bad.push('the strip has a line or a fill: ' + look.borderBottom + ' / ' + look.backgroundColor);
  if (want.start != null) near('strip start', parseFloat(pad.paddingLeft), want.start);
  if (want.end != null) near('strip end', parseFloat(pad.paddingRight), want.end);
  const from = parseFloat(pad.paddingLeft), to = innerWidth - parseFloat(pad.paddingRight);
  if (settings) {
    near('back button left', box(settings.querySelector('.sback')).left, from);
    near('settings nav top', box(settings.querySelector('.snav')).top, s.bottom);
    near('settings panes top', box(settings.querySelector('.spanes')).top, s.bottom);
    // Back and the title on the strip's middle line, the one the window's own buttons are centred on (T-0174).
    for (const e of [settings.querySelector('.sback'), settings.querySelector('.stopbar h1')]) { const r = box(e); near((e.className || e.tagName) + ' middle', (r.top + r.bottom) / 2, s.top + mid); }
  } else {
    // The panels and the main column: right below the strip, never beside it (T-0159, T-0171).
    const main = document.querySelector('.content.view:not([hidden])'), ins = document.querySelector('.inspector.view:not([hidden])'), side = document.querySelector('.sidebar');
    near('left sidebar top', box(side).top, s.bottom); near('main column top', box(main).top, s.bottom); near('right sidebar top', box(ins).top, s.bottom);
    const toggle = box(document.querySelector('#side-toggle')), gear = box(document.querySelector('.side-foot [data-action="open-settings"]'));
    if (document.querySelector('#win').classList.contains('side-min')) near('rail right', box(side).right, 52);
    // The sidebar's button is in its foot, not the strip (T-0235): in the corner, the gear right above it, one column.
    if (document.querySelector('#side-toggle').closest('.toolbar')) bad.push('the sidebar button is in the strip');
    near('sidebar button left', toggle.left, gear.left);
    if (toggle.top < gear.bottom || toggle.top - gear.bottom > 8) bad.push('the gear is not right above the sidebar button');
    if (toggle.bottom > box(side).bottom || box(side).bottom - toggle.bottom > 12) bad.push('the sidebar button is not at the sidebar foot');
    // On the line of the right rail's button, the other corner's (T-0229).
    const right = document.querySelector('#rail-toggle');
    if (document.querySelector('#win').classList.contains('rail-on')) near('sidebar button middle', (toggle.top + toggle.bottom) / 2, (box(right).top + box(right).bottom) / 2);
    // What the strip holds: in order, apart, and between its two ends.
    const kids = [...bar.children].filter(shown);
    if (!kids.length || kids[0].id !== 'views') bad.push('the view tabs are not first in the strip');
    kids.forEach((e, i) => {
      const r = box(e), name = e.id || e.className;
      if (r.left < from - 0.5) bad.push(name + ' starts at ' + r.left + ', before ' + from);
      if (r.right > to + 0.5) bad.push(name + ' ends at ' + r.right + ', after ' + to);
      if (r.top < -0.5 || r.bottom > s.bottom + 0.5) bad.push(name + ' leaves the strip: ' + r.top + '–' + r.bottom);
      if (i && r.left < box(kids[i - 1]).right - 0.5) bad.push(name + ' overlaps ' + (kids[i - 1].id || kids[i - 1].className));
      // On the strip's middle line, the line the window's own buttons are centred on (T-0171, T-0217), at both ends.
      near(name + ' middle', (r.top + r.bottom) / 2, s.top + mid);
    });
    // The view tabs start on the main column's line, or at the strip's start where that is further right; a strip too
    // short for them there, all else folded, starts them at its start (T-0470, its last step), with nothing cut.
    // The usage rings' pill is as tall as the buttons beside it.
    const pill = document.querySelector('.toolbar > .usage');
    if (pill) near('usage pill height', box(pill).height, box(document.querySelector('#cmdk-btn')).height);
    near('view tabs left', box(document.querySelector('#views')).left, bar.classList.contains('fold-start') ? from : Math.max(box(main).left + 12, from));
  }
  // Under the window's own buttons there is the strip and nothing in it.
  const plain = (e) => e === document.documentElement || e === document.body || e.id === 'win' || e.id === 'sheet' || e === bar || e.classList.contains('stopbar');
  const under = (x0, x1, whose) => {
    const hit = new Set();
    for (let x = x0 + 1; x < x1; x += 5) for (let y = 1; y < h; y += 5) for (const e of document.elementsFromPoint(x, y)) if (!plain(e)) hit.add(e.id || e.className || e.tagName);
    if (hit.size) bad.push([...hit].join(', ') + ' under the ' + whose);
  };
  under(0, want.lights ?? 0, 'traffic lights'); under(innerWidth - (want.caps ?? 0), innerWidth, 'caption buttons');
  if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
  return bad.join('; ');
}; 1`;

/** Waits until the layout is the one for `want` (the grid animates, the window reports its box late), and fails with what differs. */
async function settle(app, want, what) {
  const js = `window.__strip(${typeof want === 'string' ? want : JSON.stringify(want)})`;
  await app.until(`return (() => { const r = ${js}; window.__stripLast = r; return !r; })()`, what, 10_000).catch(async (e) => {
    throw new Error(`${e.message}\nDiffers: ${await app.evaluate('return window.__stripLast')}`);
  });
  assert.equal(await app.evaluate(`return ${js} || 'ok'`), 'ok', what);
}

const WIDTHS = [1400, 1000, 900, 760];

/** The layout for `want` at every width: wide, the right sidebar as a drawer, the left one as a rail, the narrowest window. Settings at both ends. */
async function everyWidth(app, want, what) {
  for (const w of WIDTHS) {
    await app.size(w, 860);
    await settle(app, want, `${what} at ${w}px`);
    if (w !== WIDTHS[0] && w !== WIDTHS.at(-1)) continue;
    await app.click('[data-action="open-settings"]');
    await app.until("return !!document.querySelector('#sheet:not([hidden]) .sback')", 'Settings open');
    await settle(app, want, `${what} at ${w}px in Settings`);
    await app.click('[data-action="close-settings"]');
    await app.until("return !document.querySelector('#sheet:not([hidden])')", 'Settings closed');
  }
}

const system = (app, name) => app.evaluate(`document.body.classList.remove('platform-darwin', 'platform-win32', 'platform-linux', 'fullscreen'); document.body.classList.add(${JSON.stringify(name)}); for (const v of ['--strip-start', '--strip-end', '--win-box-x', '--win-box-h']) document.body.style.removeProperty(v); 1`);

flow("the top strip crosses the window, the panels start below it, and nothing in it is under the window's own buttons", {}, async (app) => {
  await app.evaluate(PROBE);
  const mac = await app.evaluate("return document.body.classList.contains('platform-darwin')");

  // This system, with the box its window reports (the same numbers env(titlebar-area-*) gives styles.css).
  if (mac) {
    const box = await app.until("return (() => { const o = navigator.windowControlsOverlay; if (!o?.visible) return ''; const r = o.getTitlebarAreaRect(); return r.x > 0 && r.height > 0 ? r.x + '×' + r.height : ''; })()", "the window reporting the traffic lights' box");
    console.log(`traffic lights box on this Mac: ${box}`);
    const [x, bh] = box.split('×').map(Number);
    // At lightsPosition (21, 21) on the strip's middle line (shared/theme.ts): the frames' 14 plus that margin above
    // and below, and their 60 plus it on both sides. On another macOS the page follows whatever it reports.
    assert.ok(Math.abs(bh - 56) <= 1 && x - 2 * 21 >= 50 && x - 2 * 21 <= 70, box);
    await everyWidth(app, { start: x - Math.min(8, (bh - 14) / 2), end: 12, lights: x - 21, mid: (56 + Math.max(-12, Math.min(12, bh - 56))) / 2 }, 'this Mac');
  } else {
    // The page's width is set by the test and the window's is not, so the reported box is read in the page each time.
    const real = "(() => { const o = navigator.windowControlsOverlay, r = o?.visible ? o.getTitlebarAreaRect() : null; const caps = r && r.width > 0 ? innerWidth - r.x - r.width : 0; const end = Math.max(150, caps + 12); return { start: 12, end, caps: end - 12 }; })()";
    await everyWidth(app, real, 'this system');
  }

  // macOS with stand-in boxes (width × height, and the lights' margin inside it): the system's own place on macOS 26,
  // ours, wider lights, and boxes shorter and taller than the strip, whose middle line the controls then follow
  // (as far as 12 from the strip's).
  await system(app, 'platform-darwin');
  for (const [w, bh, margin] of [[78, 56, 9], [102, 56, 21], [124, 56, 21], [102, 50, 18], [102, 62, 24], [102, 90, 21], [102, 20, 3]]) {
    await app.evaluate(`document.body.style.setProperty('--win-box-x', '${w}px'); document.body.style.setProperty('--win-box-h', '${bh}px'); 1`);
    await everyWidth(app, { start: w - Math.min(8, Math.max(0, (bh - 14) / 2)), end: 12, lights: w - margin, mid: (56 + Math.max(-12, Math.min(12, bh - 56))) / 2 }, `macOS, lights box ${w}×${bh}`);
  }
  // Full screen hides the lights: the strip starts at the window's edge.
  await system(app, 'platform-darwin');
  await app.evaluate("document.body.classList.add('fullscreen'); 1");
  await everyWidth(app, { start: 12, end: 12 }, 'macOS in full screen');

  // Windows with stand-in boxes: the caption buttons at 100%, and wider ones (a zoomed-out page).
  await system(app, 'platform-win32');
  for (const caps of [138, 230]) {
    await app.evaluate(`document.body.style.setProperty('--strip-end', '${caps + 12}px'); 1`);
    await everyWidth(app, { start: 12, end: caps + 12, caps }, `Windows, caption buttons ${caps}px wide`);
  }
});
