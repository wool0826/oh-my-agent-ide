// The document viewer (T-0267, option C of the T-0264 mock-up): a Worker's .md or .html result, opened with
// Ctrl/⌘+click on its chip, beside a narrower chat with a list of the open files. In a window too narrow for both it
// takes the chat's place. The rules (what may be read, the HTML frame, the layout) are in shared/viewer.ts; main reads
// the file (main/viewer.ts).
import {
  VIEWER_CHAT, closeDoc, findRanges, openDoc, viewerKind, viewerLayout, type ViewerDoc,
} from '../../shared/viewer';
import { KEY_STEP } from '../../shared/panelWidth';
import { $, S, base, call, esc, isMac, md, sym, t, toast, ui } from './core';
import { revealLabel } from './openWith';
import { setTip } from './tip';
import { applyNarrow } from './sidebar';
import { applyWidths } from './resize';

type Read =
  | { ok: true; kind: 'md' | 'html'; text: string; frame?: string; blocked?: { scripts: number; requests: number } }
  | { ok: false; why: 'kind' | 'unknown' | 'missing' | 'big' };

const CHAT_KEY = 'oma.viewChatW';
const st = {
  docs: [] as ViewerDoc[],
  active: '',
  /** Shown as source rather than rendered, by path. */
  source: new Set<string>(),
  read: new Map<string, Read>(),
  wrap: true,
  list: true,
  /** In a narrow window, the chat was asked for instead (its button); the next Ctrl+click shows the viewer again. */
  back: false,
  menu: '' as '' | 'dd' | 'more',
  find: { open: false, q: '', i: 0, n: 0 },
};

function readNum(key: string) {
  try { const v = localStorage.getItem(key); return v == null ? NaN : Number(v); } catch { return NaN; }
}
let chatW = readNum(CHAT_KEY);
try { st.wrap = localStorage.getItem('oma.viewWrap') !== '0'; st.list = localStorage.getItem('oma.viewList') !== '0'; } catch { /* defaults */ }
const keep = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* not kept */ } };

const modKey = () => (isMac ? '⌘' : 'Ctrl');
/** Whether a click or key press asks for the viewer: Ctrl on Windows and Linux, ⌘ on the Mac. */
export const viewerClick = (e: Event) => !!(isMac ? (e as MouseEvent).metaKey : (e as MouseEvent).ctrlKey);

const winW = () => $('#win').clientWidth || window.innerWidth;
const layoutNow = () => viewerLayout(winW(), chatW);

/** Open, on a view with a chat (the chat and the Workers), and not put away for the chat in a narrow window. */
export function viewerShown() {
  return st.docs.length > 0 && !st.back && (ui.view === 'chat' || ui.view === 'worker');
}

const taskOf = (p: string) => S?.tasks.find((x) => x.files.includes(p))?.id ?? '';
const kindIcon = (p: string) => (viewerKind(p) === 'html' ? 's-html' : 's-doc');
/** The folder a file is in, by its last two names (W-14/T-0264), as the mock-up shows it. */
const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).slice(-3, -1).join('/');

/** Opens a reported .md or .html file in the viewer, or shows it if it is open already. */
export async function viewerOpen(path: string) {
  if (!viewerKind(path)) return;
  st.docs = openDoc(st.docs, { path, task: taskOf(path) });
  st.read = new Map([...st.read].filter(([p]) => st.docs.some((d) => d.path === p)));
  st.back = false;
  await show(path);
}

/** Shows an open file, read again from the disk so an edit since shows. */
async function show(path: string) {
  st.active = path;
  st.menu = '';
  st.find = { ...st.find, i: 0, n: 0 };
  render();
  syncViewer();
  const r = await call<Read>('viewer:read', path);
  if (!r) return;
  st.read.set(path, r);
  if (st.active === path) { render(); runFind(); }
}

function closeFile(path: string) {
  const next = closeDoc(st.docs, path, st.active);
  st.docs = next.list;
  st.read.delete(path);
  st.source.delete(path);
  if (!st.docs.length) { closeViewer(); return; }
  if (next.active !== st.active) void show(next.active);
  else { render(); syncViewer(); }
}

export function closeViewer() {
  st.docs = [];
  st.active = '';
  st.read.clear();
  st.menu = '';
  st.find = { open: false, q: '', i: 0, n: 0 };
  render();
  syncViewer();
}

/** Puts the window's columns in place for the viewer, open or not; called on open, close, a view change and resize. */
export function syncViewer() {
  const win = $('#win');
  const on = viewerShown();
  const l = layoutNow();
  win.classList.toggle('viewer-on', on);
  win.classList.toggle('viewer-solo', on && l.solo);
  win.style.setProperty('--viewer-chat-w', `${l.chatW}px`);
  const v = $('#viewer'), rz = $('#rz-viewer');
  v.hidden = !on;
  rz.hidden = !on || l.solo;
  rz.setAttribute('aria-valuenow', String(l.chatW));
  v.classList.toggle('solo', l.solo);
  if (on && v.dataset.solo !== String(l.solo)) render();
  if (!applyNarrow()) applyWidths();
  markOpen();
}

/* ---------- drawing ---------- */

const btn = (vw: string, icon: string, label: string, extra = '') =>
  `<button type="button" class="btn btn-icon btn-sm btn-ghost" data-vw="${vw}" aria-label="${esc(label)}" data-tip="${esc(label)}"${extra}>${sym(icon)}</button>`;

function head(solo: boolean, r: Read | undefined) {
  const p = st.active, name = base(p);
  const src = st.source.has(p);
  const html = r?.ok && r.kind === 'html';
  const i = st.docs.findIndex((d) => d.path === p);
  const lead = solo
    ? btn('chat', 's-chat', t('viewer.toChat'))
      + `<button type="button" class="vw-dd" data-vw="dd" aria-haspopup="menu" aria-expanded="${st.menu === 'dd'}" data-tip="${esc(p)}">${sym(kindIcon(p))}<span class="nm">${esc(name)}</span><span class="n">${i + 1}/${st.docs.length}</span>${sym('s-chev', 'chev')}</button><span class="gap"></span>`
    : btn('list', 's-side-l', t('viewer.list'), ` aria-pressed="${st.list}"`)
      + `<b class="vw-name" data-tip="${esc(p)}">${esc(name)}</b><span class="vw-path">${esc(folder(p))}</span>`;
  const sand = html && r.blocked
    ? `<span class="pill vw-sand" data-tone="neutral" tabindex="0" data-tip="${esc(t('viewer.blocked', { s: r.blocked.scripts, r: r.blocked.requests }))}">${sym('s-shield')}${esc(t('viewer.sandbox'))}</span>`
    : '';
  const seg = `<div class="seg vw-seg" role="group">`
    + `<button type="button" data-vw="mode" data-v="r" aria-pressed="${!src}" aria-label="${esc(t('viewer.rendered'))}" data-tip="${esc(t('viewer.rendered'))}">${sym('s-eye')}</button>`
    + `<button type="button" data-vw="mode" data-v="s" aria-pressed="${src}" aria-label="${esc(t('viewer.source'))}" data-tip="${esc(t('viewer.source'))}">${sym('s-code')}</button></div>`;
  const find = html && !src ? '' : btn('find', 's-search', t('viewer.find'), ` aria-pressed="${st.find.open}"`);
  const tools = solo
    ? `${find}${btn('more', 's-more', t('viewer.more'), ` aria-haspopup="menu" aria-expanded="${st.menu === 'more'}"`)}`
    : `<span class="vw-sep"></span>${src ? btn('wrap', 's-wrap', t('viewer.wrap'), ` aria-pressed="${st.wrap}"`) : ''}${btn('copy', 's-copy', t('viewer.copy'))}${find}${btn('app', 's-open', t('viewer.openApp'))}${btn('reveal', 's-folder', revealLabel())}`;
  return `<div class="vw-head">${lead}${sand}${seg}${tools}<span class="vw-sep"></span>${btn('close', 's-x', t('viewer.close'))}</div>`;
}

function listHtml() {
  const rows = st.docs.map((d) => {
    const on = d.path === st.active;
    return `<div class="vw-row${on ? ' on' : ''}"><button type="button" class="vw-pick" data-vw="pick" data-path="${esc(d.path)}" aria-current="${on}" data-tip="${esc(d.path)}">${sym(kindIcon(d.path))}<span class="tx"><b>${esc(base(d.path))}</b>${d.task ? `<small>${esc(d.task)}</small>` : ''}</span></button>`
      + `<button type="button" class="vw-x" data-vw="closeFile" data-path="${esc(d.path)}" aria-label="${esc(t('viewer.closeFile'))}" data-tip="${esc(t('viewer.closeFile'))}">${sym('s-x')}</button></div>`;
  }).join('');
  return `<nav class="vw-list" aria-label="${esc(t('viewer.files'))}"><h6><span>${esc(t('viewer.files'))}</span><span>${st.docs.length}</span></h6>${rows}</nav>`;
}

function bodyHtml(r: Read | undefined) {
  const p = st.active;
  if (!r) return '<div class="vw-doc"></div>';
  if (!r.ok) {
    return `<div class="vw-doc"><div class="vw-err" role="alert">${sym('s-alert')}<b>${esc(t(`viewer.${r.why}` as 'viewer.missing'))}</b>`
      + `${r.why !== 'missing' ? `<button type="button" class="btn btn-sm" data-vw="app">${sym('s-open')}<span>${esc(t('viewer.openApp'))}</span></button>` : ''}</div></div>`;
  }
  if (st.source.has(p)) {
    const lines = r.text.replace(/\r\n?/g, '\n').split('\n');
    return `<div class="vw-doc"><div class="vw-src${st.wrap ? ' wrap' : ''}">${lines.map((l, i) => `<div class="vw-ln"><i aria-hidden="true">${i + 1}</i><span>${esc(l)}</span></div>`).join('')}</div></div>`;
  }
  if (r.kind === 'html') {
    // No scripts (the sandbox, and the CSP of shared/viewer.ts frameDoc), forms, popups or navigation. The same origin
    // only lets this page take the frame's link clicks (frameLinks): with no script in the frame, nothing else uses it.
    return `<div class="vw-doc frame"><iframe class="vw-frame" sandbox="allow-same-origin" referrerpolicy="no-referrer" aria-label="${esc(base(p))}" srcdoc="${esc(r.frame ?? '')}"></iframe></div>`;
  }
  return `<div class="vw-doc"><article class="vw-md">${md(r.text)}</article></div>`;
}

function menuHtml() {
  if (st.menu === 'dd') {
    return `<div class="menu vw-menu" role="menu">${st.docs.map((d) => `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${d.path === st.active}" data-vw="pick" data-path="${esc(d.path)}">${sym(kindIcon(d.path))}<span>${esc(base(d.path))}</span>${d.task ? `<small>${esc(d.task)}</small>` : ''}</button>`).join('')}</div>`;
  }
  if (st.menu === 'more') {
    const item = (vw: string, icon: string, label: string, extra = '') => `<button type="button" class="menu-item" role="menuitem" data-vw="${vw}"${extra}>${sym(icon)}<span>${esc(label)}</span></button>`;
    return `<div class="menu vw-menu end" role="menu">${st.source.has(st.active) ? item('wrap', 's-wrap', t('viewer.wrap'), ` aria-checked="${st.wrap}"`) : ''}${item('copy', 's-copy', t('viewer.copy'))}${item('app', 's-open', t('viewer.openApp'))}${item('reveal', 's-folder', revealLabel())}</div>`;
  }
  return '';
}

function findHtml() {
  // The HTML frame's page is not searched: find is for markdown and source.
  if (!st.find.open || (viewerKind(st.active) === 'html' && !st.source.has(st.active))) return '';
  return `<div class="vw-find"><label class="searchbar">${sym('s-search')}<input id="vw-q" type="search" aria-label="${esc(t('viewer.find'))}" value="${esc(st.find.q)}" spellcheck="false" autocomplete="off"></label>`
    + `<span class="n" id="vw-n">${st.find.n ? `${st.find.i + 1}/${st.find.n}` : '0/0'}</span>${btn('findPrev', 's-up', t('viewer.prev'))}${btn('findNext', 's-down', t('viewer.next'))}${btn('findClose', 's-x', t('viewer.closeFile'))}</div>`;
}

function render() {
  const v = $('#viewer');
  if (!st.active) { v.innerHTML = ''; return; }
  const solo = layoutNow().solo;
  const r = st.read.get(st.active);
  v.dataset.solo = String(solo);
  v.dataset.kind = viewerKind(st.active) ?? '';
  v.innerHTML = `${head(solo, r)}${findHtml()}<div class="vw-main">${!solo && st.list ? listHtml() : ''}${bodyHtml(r)}</div>${menuHtml()}`;
  const f = v.querySelector<HTMLIFrameElement>('iframe.vw-frame');
  if (f) f.addEventListener('load', () => frameLinks(f), { once: true });
}

/** A link in the HTML frame never navigates it: a web link opens in the browser, any other does nothing. */
function frameLinks(f: HTMLIFrameElement) {
  const doc = f.contentDocument;
  if (!doc) return;
  const go = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.('a[href], area[href]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    if ((e.type === 'click' || e.button === 1) && /^https?:\/\//i.test(a.href)) void call('open:external', a.href);
  };
  doc.addEventListener('click', go, true);
  doc.addEventListener('auxclick', go, true);
}

/* ---------- find ---------- */

type HL = { set(name: string, h: unknown): void; delete(name: string): void };
const highlights = () => (globalThis.CSS as unknown as { highlights?: HL })?.highlights;
const Highlight = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;

/** Marks the matches in the document shown (rendered markdown or source); the current one is scrolled to. */
function runFind() {
  const hl = highlights();
  hl?.delete('vw-find');
  hl?.delete('vw-find-on');
  const root = document.querySelector<HTMLElement>('#viewer .vw-md, #viewer .vw-src');
  if (!st.find.open || !st.find.q || !root || !hl || !Highlight) { st.find.n = 0; count(); return; }
  const nodes: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.vw-ln > i') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n as Text);
  const starts: number[] = [];
  let all = '';
  for (const n of nodes) { starts.push(all.length); all += n.data; }
  const at = (off: number): [Text, number] => {
    let k = 0;
    while (k + 1 < nodes.length && starts[k + 1] <= off) k++;
    return [nodes[k], off - starts[k]];
  };
  const ranges = findRanges(all, st.find.q).map((s) => {
    const r = document.createRange();
    const [a, ao] = at(s), [b, bo] = at(s + st.find.q.length - 1);
    r.setStart(a, ao); r.setEnd(b, bo + 1);
    return r;
  });
  st.find.n = ranges.length;
  if (st.find.i >= ranges.length) st.find.i = 0;
  if (ranges.length) {
    hl.set('vw-find', new Highlight(...ranges));
    const cur = ranges[st.find.i];
    hl.set('vw-find-on', new Highlight(cur));
    const doc = root.closest<HTMLElement>('.vw-doc')!;
    const box = cur.getBoundingClientRect(), view = doc.getBoundingClientRect();
    if (box.top < view.top || box.bottom > view.bottom) doc.scrollTop += box.top - view.top - view.height / 3;
  }
  count();
}
function count() {
  const n = document.getElementById('vw-n');
  if (n) n.textContent = st.find.n ? `${st.find.i + 1}/${st.find.n}` : '0/0';
}
function step(by: number) {
  if (!st.find.n) return;
  st.find.i = (st.find.i + by + st.find.n) % st.find.n;
  runFind();
}

/* ---------- chips ---------- */

/** The chips of the files open in the viewer carry a dot (data-vw-open); chips are drawn again often, so after each draw. */
let marking = 0;
function markOpen() {
  cancelAnimationFrame(marking);
  marking = requestAnimationFrame(() => {
    const open = new Set(viewerShown() || st.back ? st.docs.map((d) => d.path) : []);
    document.querySelectorAll<HTMLElement>('[data-action="open-file"][data-path]').forEach((el) => {
      el.toggleAttribute('data-vw-open', open.has(el.dataset.path ?? ''));
    });
  });
}

let hovered: HTMLElement | null = null;
let held = false;
const viewable = (el: HTMLElement | null) => !!el?.matches('[data-action="open-file"]') && !!viewerKind(el.dataset.path);

/** A viewable chip under the pointer says its Ctrl+click; with Ctrl held it is armed: ring, panel icon, "Open in viewer". */
function arm(el: HTMLElement | null) {
  if (!el || !viewable(el)) return;
  // Its own tip (a chip's is its path) comes back after; a row with none says its path.
  if (el.dataset.vwTip == null) el.dataset.vwTip = el.dataset.tip ?? '';
  const on = held && el.matches(':hover');
  const use = el.querySelector('svg use');
  el.classList.toggle('vw-arm', on);
  if (on) {
    if (use && !el.dataset.vwIcon) { el.dataset.vwIcon = use.getAttribute('href') ?? ''; use.setAttribute('href', '#s-viewer'); }
    setTip(el, t('viewer.open'), modKey());
  } else {
    if (use && el.dataset.vwIcon) { use.setAttribute('href', el.dataset.vwIcon); delete el.dataset.vwIcon; }
    setTip(el, el.dataset.vwTip || (el.dataset.path ?? ''), t('viewer.clickKey', { mod: modKey() }));
  }
}
function hold(on: boolean) {
  if (held === on) return;
  held = on;
  document.body.classList.toggle('mod-held', on);
  arm(hovered);
}

/* ---------- events ---------- */

async function onClick(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-vw]');
  if (!el) { if (st.menu && !(e.target as HTMLElement).closest('.vw-menu')) { st.menu = ''; render(); } return; }
  const p = st.active;
  const r = st.read.get(p);
  switch (el.dataset.vw) {
    case 'close': closeViewer(); return;
    case 'closeFile': closeFile(el.dataset.path ?? ''); return;
    case 'pick': if (el.dataset.path && el.dataset.path !== p) await show(el.dataset.path); else { st.menu = ''; render(); } return;
    case 'list': st.list = !st.list; keep('oma.viewList', st.list ? '1' : '0'); break;
    case 'mode': if (el.dataset.v === 's') st.source.add(p); else st.source.delete(p); break;
    case 'wrap': st.wrap = !st.wrap; keep('oma.viewWrap', st.wrap ? '1' : '0'); st.menu = ''; break;
    case 'copy':
      st.menu = '';
      if (r?.ok) await navigator.clipboard.writeText(r.text).then(() => toast(t('sel.copied')), () => toast(t('copy.failed'), true));
      break;
    case 'app': st.menu = ''; await call('open:path', p); break;
    case 'reveal': st.menu = ''; await call('reveal:path', p); break;
    case 'chat': st.back = true; syncViewer(); return;
    case 'dd': case 'more': st.menu = st.menu === el.dataset.vw ? '' : el.dataset.vw as 'dd' | 'more'; break;
    case 'find': st.find.open = !st.find.open; break;
    case 'findClose': st.find.open = false; break;
    case 'findPrev': step(-1); return;
    case 'findNext': step(1); return;
    default: return;
  }
  render();
  runFind();
  if (el.dataset.vw === 'find' && st.find.open) document.getElementById('vw-q')?.focus();
  else document.querySelector<HTMLElement>(`#viewer [data-vw="${el.dataset.vw}"]`)?.focus({ preventScroll: true });
}

/** The handle between the chat and the viewer: drag, arrow keys or a double-click (back to 430). */
function initHandle() {
  const h = $('#rz-viewer');
  const set = (w: number) => { chatW = viewerLayout(winW(), w).chatW; keep(CHAT_KEY, String(chatW)); syncViewer(); };
  h.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    h.setPointerCapture(e.pointerId);
    h.classList.add('active');
    const win = $('#win');
    win.classList.add('rz-drag', 'rz-still');
    const left = (document.querySelector<HTMLElement>('main.content.view:not([hidden])')?.getBoundingClientRect().left) ?? 0;
    const move = (ev: PointerEvent) => set(ev.clientX - left);
    const end = () => {
      h.classList.remove('active');
      win.classList.remove('rz-drag', 'rz-still');
      h.removeEventListener('pointermove', move);
      h.removeEventListener('pointerup', end);
      h.removeEventListener('lostpointercapture', end);
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', end);
    h.addEventListener('lostpointercapture', end);
  });
  h.addEventListener('dblclick', () => set(VIEWER_CHAT.def));
  h.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!d || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    set(layoutNow().chatW + d * KEY_STEP * (e.shiftKey ? 4 : 1));
  });
}

export function initViewer() {
  const v = $('#viewer');
  v.addEventListener('click', (e) => { void onClick(e); });
  v.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).id !== 'vw-q') return;
    st.find.q = (e.target as HTMLInputElement).value;
    st.find.i = 0;
    runFind();
  });
  v.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).id === 'vw-q') {
      if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); st.find.open = false; render(); runFind(); v.querySelector<HTMLElement>('[data-vw="find"]')?.focus(); }
      return;
    }
    if (e.key === 'Escape' && st.menu) { e.preventDefault(); e.stopPropagation(); st.menu = ''; render(); }
  });
  document.addEventListener('click', (e) => { if (st.menu && !v.contains(e.target as Node)) { st.menu = ''; render(); } });
  initHandle();
  document.addEventListener('mouseover', (e) => {
    const el = (e.target as HTMLElement).closest?.<HTMLElement>('[data-action="open-file"]') ?? null;
    if (el === hovered) return;
    const was = hovered;
    hovered = el;
    if (was) arm(was);
    arm(el);
  }, true);
  const mod = (e: KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey);
  document.addEventListener('keydown', (e) => hold(mod(e)), true);
  document.addEventListener('keyup', (e) => hold(mod(e)), true);
  window.addEventListener('blur', () => hold(false));
  window.addEventListener('resize', () => { if (st.docs.length) syncViewer(); });
  // Chips are drawn again with each state update: the dots follow.
  new MutationObserver(() => { if (st.docs.length) markOpen(); }).observe(document.body, { childList: true, subtree: true });
}
