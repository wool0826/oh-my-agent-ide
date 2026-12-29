// Custom themes in Settings › Display (T-0244): the list with edit, export and delete, and the editor a VS Code theme
// file is imported into (or a theme started from another one), with the current and the new theme side by side, the
// tokens by group, a colour picker on every swatch, and save or apply.
import { isHex, parseColor, toHex } from '../../shared/contrast';
import { MAX_CUSTOM_THEMES, fixEdits, freeName, fromKeys, newCustomId, originCounts, putCustom, usePatch, withoutTheme, type CustomTheme } from '../../shared/customThemes';
import { type Key } from '../../shared/i18n';
import { KEY_NAMES, KEY_TOKEN, PARTS, cleanFlat, keysFrom, type Flat, type KeyName, type Part, type ThemeKeys } from '../../shared/themeKeys';
import { BUILTIN_THEMES, GROUPS, GROUP_KEY, THEME_TOKENS, contrastIssues, findTheme, paletteVars, resolveTheme, tokenGroup, tokenValue, type Group, type Origin, type Resolved, type ThemeDef, type ThemeType } from '../../shared/themes';
import { THEME_FILE_MAX, exportVsTheme, parseVsTheme, type ParseError } from '../../shared/vsTheme';
import { closeColorPick, openColorPick } from './colorPick';
import { call, esc, iconButton, S, sym, t, toast, tryCall, ui } from './core';
import { focusFirst } from './layer';
import { segc } from './segments';
import { openSettings, syncSlider } from './settings';
import { grp } from './settingsRows';
import { activeId, applyTheme, customs, swatch, themeName, themeOf } from './themes';

interface Draft {
  /** The custom theme it saves into; null until it is saved the first time. */
  id: string | null;
  name: string;
  type: ThemeType;
  colors: Record<string, string>;
  syntax: ThemeDef['syntax'];
  edits: Record<string, string>;
  off: Group[];
  file: string;
  read: number;
  ignored: number;
  /** Set for a key-colour theme: `colors` and `type` follow it. */
  keys?: ThemeKeys;
  flat: Flat;
}

/** The editor's state: open or not, what it opened for, the theme in it (none before a file or a start), the last file's error, the row asking to delete. */
export const te = { open: false, start: 'import' as 'new' | 'import', draft: null as Draft | null, err: '' as '' | ParseError | 'read', del: '' };

const ERR: Record<ParseError | 'read', Key> = { size: 'theme.errSize', json: 'theme.errJson', format: 'theme.errFormat', read: 'theme.errRead' };
const TYPE_KEY: Record<ThemeType, Key> = { dark: 'theme.typeDark', light: 'theme.typeLight', 'hc-dark': 'theme.typeHcDark', 'hc-light': 'theme.typeHcLight' };
const ORIGIN_KEY: Record<Origin, Key> = { file: 'theme.oFile', derived: 'theme.oDerived', base: 'theme.oBase', edit: 'theme.oEdit', key: 'theme.oKey', auto: 'theme.oAuto' };
const KEY_LABEL: Record<KeyName, Key> = { bg: 'theme.kBg', fg: 'theme.kFg', accent: 'theme.kAccent' };
const PART_LABEL: Record<Part, Key> = { grad: 'theme.pGrad', shadow: 'theme.pShadow', line: 'theme.pLine' };
const GROUP_NAME: Record<Group, Key> = { surface: 'theme.gSurface', text: 'theme.gText', accent: 'theme.gAccent', status: 'theme.gStatus', code: 'theme.gCode', terminal: 'theme.gTerminal' };
const TOKENS_OF = Object.fromEntries(GROUPS.map((g) => [g, THEME_TOKENS.filter((x) => tokenGroup(x) === g)])) as Record<Group, string[]>;

const iconBtn = (act: string, icon: string, label: string, attrs = '', cls = '') =>
  iconButton('', icon, label, { ghost: false, cls: cls.trim(), attrs: ` data-te="${act}"${attrs ? ` ${attrs}` : ''}` });

/** A CSS colour as #rrggbb(aa); a value that is not a colour as it is. */
const hexOf = (v: string) => { const c = parseColor(v); return c ? toHex(c) : v; };

const defOf = (d: Draft): ThemeDef => ({ id: d.id ?? 'draft', name: d.name, type: d.type, colors: d.colors, syntax: d.syntax });
const resolvedOf = (d: Draft) => resolveTheme(defOf(d), { edits: d.edits, off: d.off, keys: d.keys, flat: d.flat });
const noFlat = (): Flat => ({ all: 0, own: {} });

/* ---------- The list ---------- */

const addBtn = (act: string, icon: string, label: Key) => `<button type="button" class="btn btn-sm te-imp" data-te="${act}">${sym(icon)}${esc(t(label))}</button>`;

/** Settings › Display: the custom themes, the one in effect ringed. */
export function customGroup() {
  const list = customs();
  const now = activeId();
  const rows = list.map((c) => {
    const acts = te.del === c.id
      ? `<button type="button" class="btn btn-sm btn-danger" data-te="del-yes" data-id="${esc(c.id)}">${sym('s-trash')}${esc(t('theme.delete'))}</button>${iconBtn('del-no', 's-x', t('cancel'))}`
      : `${iconBtn('edit', 's-pencil', t('theme.edit'), `data-id="${esc(c.id)}"`)}${iconBtn('export', 's-export', t('theme.export'), `data-id="${esc(c.id)}"`)}${iconBtn('del', 's-trash', t('theme.delete'), `data-id="${esc(c.id)}"`)}`;
    return `<div class="srow tc-row${c.id === now ? ' on' : ''}" data-id="${esc(c.id)}">${swatch(c.id)}<span class="lbl">${esc(c.name)}</span><span class="pill">${esc(t(TYPE_KEY[c.type]))}</span><span class="tc-act">${acts}</span></div>`;
  }).join('') || `<div class="srow"><span class="lbl muted">${esc(t('theme.none'))}</span></div>`;
  const cap = `${esc(t('theme.custom'))} <small>${list.length} / ${MAX_CUSTOM_THEMES}</small><span class="te-adds">${addBtn('new', 's-plus', 'theme.new')}${addBtn('import', 's-import', 'theme.import')}</span>`;
  return grp(rows, cap, ' id="tc-group"');
}

/* ---------- The editor ---------- */

/** The app in small, drawn with the tokens it is given. */
const MINI = `<div class="m-tb"><b></b></div><div class="m-cols">
  <div class="m-p"><div class="m-row"><b class="m-dot ask"></b><b class="ln hi w7"></b></div><b class="ln w5"></b>
    <div class="m-card"><div class="m-row"><b class="m-dot run"></b><b class="ln hi w6"></b></div><b class="ln w4"></b></div>
    <div class="m-row"><b class="m-dot ok"></b><b class="ln w5"></b></div></div>
  <div class="m-chat"><b class="m-bub"></b><div class="m-card"><div class="m-row"><b class="m-dot ok"></b><b class="ln hi w6"></b></div><b class="ln w9"></b><b class="ln w7"></b></div><b class="m-pill"></b><div class="m-comp"><b></b></div></div>
  <div class="m-p"><div class="m-card"><b class="ln hi w7"></b><b class="ln w5"></b><b class="m-btn"></b></div>
    <div class="m-term"><b class="w5 t-fg"></b><b class="w7 t-green"></b><b class="w4 t-yellow"></b><b class="w3 t-red"></b><b class="w6 t-cyan"></b><b class="w4 t-magenta"></b></div></div>
  <div class="m-p m-rail"><b class="on"></b><b></b><b></b><b></b></div>
</div>`;

function mini(r: Resolved) {
  const style = paletteVars(r).map(([n, v]) => `${n}:${v}`).join(';');
  return `<div class="tmini" data-theme="${r.look}" style="${esc(style)}" aria-hidden="true">${MINI}</div>`;
}

function warnBadge(issues: ReturnType<typeof contrastIssues>, label: string) {
  const tip = issues.map((i) => `--${i.token} ${i.ratio}:1 < ${i.min}:1`).join('\n');
  return `<span class="pill te-warn" data-tone="warning" data-tip="${esc(tip)}">${sym('s-alert')}${esc(label)}</span>`;
}

/** Import: a VS Code theme file. */
function importView() {
  const err = te.err ? `<div class="te-err" role="alert">${sym('s-alert')}<span>${esc(t(ERR[te.err]))}</span></div>` : '';
  return `<div class="te-drop" data-te-drop>${sym('s-import', 'te-big')}<b>${esc(t('theme.dropFile'))}</b><button type="button" class="btn btn-lg" data-te="choose">${esc(t('theme.chooseFile'))}</button><span class="pill mono">.json · .jsonc</span></div>${err}`;
}

/** New: the key colours, or a theme to start from. */
function newView() {
  const keys = `<button type="button" class="srow te-from" data-te="keys">${sym('s-sparkle', 'te-kic')}<span class="lbl">${esc(t('theme.keys'))}</span></button>`;
  const from = keys + [...BUILTIN_THEMES, ...customs()].map((d) => `<button type="button" class="srow te-from" data-te="from" data-id="${esc(d.id)}">${swatch(d.id)}<span class="lbl">${esc(themeName(d))}</span></button>`).join('');
  return `<div class="sgrp-wrap"><h3 class="scap">${esc(t('theme.startFrom'))}</h3><div class="sgrp">${from}</div></div>`;
}

function groupRow(d: Draft, r: Resolved, issues: ReturnType<typeof contrastIssues>, g: Group) {
  const toks = TOKENS_OF[g];
  const mine = issues.filter((i) => toks.includes(i.token));
  const warned = new Set(mine.map((i) => i.token));
  const hasOwn = !d.keys && Object.keys(d.colors).length + Object.keys(d.syntax ?? {}).length > 0;
  const src = hasOwn ? segc(`te-off-${g}`, d.off.includes(g) ? 'base' : 'file', [{ value: 'file', label: t('theme.oFile') }, { value: 'base', label: t('theme.oBase') }], t('theme.source', { group: t(GROUP_NAME[g]) }), `data-te-off="${g}"`, 'seg-s') : '';
  const strip = toks.map((x) => {
    const o = r.origin[x] ?? 'base';
    const tip = `--${x} · ${t(ORIGIN_KEY[o])}${r.key[x] ? ` · ${r.key[x]}` : ''}`;
    return `<button type="button" class="te-sw${warned.has(x) ? ' w' : ''}${o === 'edit' ? ' ed' : ''}" data-te="color" data-tok="${x}" style="background:${esc(tokenValue(r, x))}" data-tip="${esc(tip)}" aria-label="${esc(t('theme.pickColor', { token: `--${x}` }))}"></button>`;
  }).join('');
  const k = GROUP_KEY[g];
  const hex = k ? `<span class="te-hex"><i style="background:${esc(tokenValue(r, k))}"></i><input class="mono" id="te-hex-${g}" data-te-hex="${k}" value="${esc(hexOf(tokenValue(r, k)))}" spellcheck="false" autocomplete="off" aria-label="--${k}"></span>` : '';
  const fix = mine.length ? `${warnBadge(mine, `${mine.length}`)}${iconBtn('fix', 's-sparkle', t('theme.fix'), `data-g="${g}"`)}` : '';
  return `<div class="te-g" data-g="${g}"><div class="te-gl"><span class="te-gn">${esc(t(GROUP_NAME[g]))}</span>${fix}<span class="te-sp"></span>${src}</div><div class="te-gl"><span class="te-strip">${strip}</span><span class="te-sp"></span>${hex}</div></div>`;
}

/** The app's slider, without an icon; `data-te-sl` names what it sets. */
function teSlider(id: string, what: string, value: number, label: string) {
  return `<span class="slider-wrap"><input id="${id}" class="slider" type="range" min="0" max="100" step="1" value="${value}" style="--val:${value}%" data-te-sl="${what}" aria-label="${esc(label)}"><output class="slider-out" for="${id}">${value}</output></span>`;
}

function keysView(k: ThemeKeys) {
  const rows = KEY_NAMES.map((n) => {
    const label = t(KEY_LABEL[n]);
    return `<div class="srow te-key"><button type="button" class="te-sw" data-te="key" data-k="${n}" style="background:${esc(k[n])}" aria-label="${esc(label)}" data-tip="${esc(label)}"></button><label class="lbl" for="te-key-${n}">${esc(label)}</label><span class="te-hex"><input class="mono" id="te-key-${n}" data-te-key="${n}" value="${esc(k[n])}" spellcheck="false" autocomplete="off"></span></div>`;
  }).join('');
  const tune = `<div class="srow te-sl"><label class="lbl" for="te-contrast">${esc(t('theme.contrastLvl'))}</label>${teSlider('te-contrast', 'contrast', k.contrast, t('theme.contrastLvl'))}</div>
    <div class="srow te-sl"><label class="lbl" for="te-step">${esc(t('theme.step'))}</label>${teSlider('te-step', 'step', k.step, t('theme.step'))}</div>`;
  return `<div class="sgrp-wrap"><h3 class="scap">${esc(t('theme.keys'))}</h3><div class="sgrp">${rows}</div></div>
    <div class="sgrp-wrap"><h3 class="scap">${esc(t('theme.tune'))}</h3><div class="sgrp">${tune}</div></div>`;
}

/** A part's flatness tag: auto (it follows the one for all) or set on its own, with the way back. */
const partTag = (f: Flat, p: Part) => (p in f.own
  ? `<span class="pill" data-tone="warning">${esc(t('theme.oEdit'))}</span>${iconBtn('part-auto', 's-undo', t('theme.toAuto'), `data-p="${p}"`)}`
  : `<span class="pill">${esc(t('theme.oAuto'))}</span>`);

function flatView(f: Flat) {
  const parts = PARTS.map((p) => `<div class="srow te-sl te-part"><label class="lbl" for="te-p-${p}">${esc(t(PART_LABEL[p]))}</label>${teSlider(`te-p-${p}`, `p-${p}`, f.own[p] ?? f.all, t(PART_LABEL[p]))}<span class="te-ptag" data-p="${p}">${partTag(f, p)}</span></div>`).join('');
  return `<div class="sgrp-wrap"><h3 class="scap">${esc(t('theme.flat'))}</h3><div class="sgrp">
    <div class="srow te-sl"><label class="lbl" for="te-flat">${esc(t('theme.flatAll'))}</label>${teSlider('te-flat', 'flat', f.all, t('theme.flat'))}<span class="te-ptag"></span></div>${parts}</div></div>`;
}

/** The current theme and the new one side by side; it stays in view while the sliders below it move. */
function baView(d: Draft, r: Resolved) {
  const cur = themeOf(activeId());
  return `<figure>${mini(cur)}<figcaption>${esc(t('theme.current'))} · ${esc(themeName(findTheme(cur.id, customs())))}</figcaption></figure>${sym('s-arrow', 'te-arr')}<figure class="to">${mini(r)}<figcaption>${esc(d.name)}</figcaption></figure>`;
}

const tokensView = (d: Draft, r: Resolved, issues: ReturnType<typeof contrastIssues>) =>
  `<h3 class="scap">${esc(t('theme.tokens'))}</h3><div class="sgrp">${GROUPS.map((g) => groupRow(d, r, issues, g)).join('')}</div>`;

function draftView(d: Draft) {
  const r = resolvedOf(d);
  const issues = contrastIssues(r);
  const n = originCounts(r);
  const chips = ((d.keys ? ['key', 'auto', 'base', 'edit'] : ['file', 'derived', 'auto', 'base', 'edit']) as Origin[]).filter((o) => n[o] || (o !== 'edit' && !(!d.keys && o === 'auto') && !(d.keys && o === 'base')))
    .map((o) => `<span class="och o-${o}">${esc(t(ORIGIN_KEY[o]))} <b>${n[o]}</b></span>`).join('')
    + (d.ignored ? `<span class="och o-ign">${esc(t('theme.oIgnored'))} <b>${d.ignored}</b></span>` : '');
  const warn = issues.length ? `${warnBadge(issues, t('theme.contrast', { n: issues.length }))}${iconBtn('fix', 's-sparkle', t('theme.fix'), 'data-g=""')}` : '';
  const file = d.file
    ? `<div class="srow te-file">${sym('s-doc')}<span class="te-fname mono" data-tip="${esc(d.file)}">${esc(d.file)}</span>${iconBtn('choose', 's-refresh', t('theme.otherFile'))}${iconBtn('unload', 's-x', t('theme.removeFile'))}</div>`
    : '';
  const types = (['dark', 'light', 'hc-dark', 'hc-light'] as ThemeType[]).map((x) => ({ value: x, label: t(TYPE_KEY[x]) }));
  // A key-colour theme's type follows its background.
  const type = d.keys ? `<span class="lbl">${esc(t('theme.type'))}</span><span class="pill" id="te-ktype">${esc(t(TYPE_KEY[d.type]))}</span>`
    : `<label class="lbl" for="te-type">${esc(t('theme.type'))}</label>${segc('te-type', d.type, types, t('theme.type'), 'data-te-type')}`;
  return `<div class="sgrp">${file}
      <div class="srow"><label class="lbl" for="te-name">${esc(t('theme.name'))}</label><input class="inp te-name" id="te-name" value="${esc(d.name)}" maxlength="60" autocomplete="off" spellcheck="false"></div>
      <div class="srow">${type}</div>
      <div class="srow te-legend">${chips}<span class="te-sp"></span>${warn}</div>
    </div>
    <div class="sgrp te-ba" id="te-ba">${baView(d, r)}</div>
    ${d.keys ? keysView(d.keys) : ''}${flatView(d.flat)}
    <div class="sgrp-wrap" id="te-toks">${tokensView(d, r, issues)}</div>
    <div class="te-ftr">${iconBtn('reset', 's-undo', t('theme.reset'))}<span class="te-sp"></span><button type="button" class="btn btn-lg" data-te="save">${esc(t('save'))}</button><button type="button" class="btn btn-lg btn-primary" data-te="apply">${esc(t('theme.apply'))}</button></div>`;
}

function editorBody() {
  const d = te.draft;
  const title = d?.id ? d.name : t(te.start === 'new' ? 'theme.new' : 'theme.import');
  return `<div class="te-hd">${iconBtn('back', 's-back', t('set.display'))}<h3>${esc(title)}</h3></div>${d ? draftView(d) : te.start === 'new' ? newView() : importView()}`;
}

/** Settings › Display while the editor is open; hidden otherwise, so the pane's own rows stay for the form. */
export function themeEditor() {
  return `<div id="te"${te.open ? '' : ' hidden'}>${te.open ? editorBody() : ''}</div>`;
}

/** Draws the editor again where it is, keeping the focus on the same control. */
function redraw() {
  const box = document.getElementById('te');
  if (!box || !te.open) return;
  const a = document.activeElement as HTMLElement | null;
  const sel = !a || !box.contains(a) ? '' : a.id ? `#${CSS.escape(a.id)}`
    : a.dataset.segc ? `[data-segc="${a.dataset.segc}"][data-v="${CSS.escape(a.dataset.v ?? '')}"]`
      : a.dataset.te ? `[data-te="${a.dataset.te}"]${a.dataset.tok ? `[data-tok="${a.dataset.tok}"]` : ''}${a.dataset.g !== undefined ? `[data-g="${a.dataset.g}"]` : ''}` : '';
  box.innerHTML = editorBody();
  if (sel) box.querySelector<HTMLElement>(sel)?.focus();
}

/* ---------- Actions ---------- */

function draftFrom(c: CustomTheme): Draft {
  return { id: c.id, name: c.name, type: c.type, colors: { ...c.colors }, syntax: { ...c.syntax }, edits: { ...c.edits }, off: [...c.off], file: c.file, read: 0, ignored: 0, keys: c.keys && { ...c.keys }, flat: copyFlat(c.flat) };
}

const copyFlat = (f: Flat | undefined): Flat => (f ? { all: f.all, own: { ...f.own } } : noFlat());

/** Opens the editor on Settings › Display: on a custom theme, or empty for a file or (`new`) a theme to start from. */
export function openThemeEditor(id = '', start: typeof te.start = 'import') {
  const c = id ? customs().find((x) => x.id === id) : undefined;
  Object.assign(te, { open: true, start, draft: c ? draftFrom(c) : null, err: '', del: '' });
  closeColorPick();
  ui.pane = 'display';
  openSettings('display');
  document.querySelector<HTMLElement>('#te [data-te="back"]')?.focus();
}

function closeEditor() {
  Object.assign(te, { open: false, draft: null, err: '', del: '' });
  closeColorPick();
  openSettings();
}

/** The list the editor was started from is gone: the focus goes on to its first field. */
function drawStarted() {
  redraw();
  focusFirst('#te [data-te-key]', '#te-name');
}

/** Starts a theme from another one: its colours, its edits, the groups it keeps at the base, its keys and its flatness. */
function startFrom(id: string) {
  const d = findTheme(id, customs()) as ThemeDef & Partial<CustomTheme>;
  const names = customs().map((c) => c.name);
  te.err = '';
  te.draft = { id: null, name: freeName(themeName(d), names), type: d.type, colors: { ...d.colors }, syntax: { ...d.syntax }, edits: { ...d.edits }, off: [...(d.off ?? [])], file: '', read: 0, ignored: 0, keys: d.keys && { ...d.keys }, flat: copyFlat(d.flat) };
  drawStarted();
}

/** Starts a key-colour theme from the colours of the theme in effect. */
function startKeys() {
  const r = themeOf(activeId());
  const keys = keysFrom((x) => tokenValue(r, x));
  te.err = '';
  te.draft = { id: null, name: freeName(t('theme.custom'), customs().map((c) => c.name)), ...fromKeys(keys), edits: {}, off: [], file: '', read: 0, ignored: 0, keys, flat: noFlat() };
  drawStarted();
}

/** A key changed: the theme's colours and type follow. */
function setKeys(d: Draft, k: ThemeKeys) {
  // A key set again wins over a hand edit of its own token.
  for (const n of KEY_NAMES) if (d.keys?.[n] !== k[n]) delete d.edits[KEY_TOKEN[n]];
  d.keys = k;
  Object.assign(d, fromKeys(k));
}

/** Reads a dropped or chosen file as a VS Code theme; never more than THEME_FILE_MAX, and only as text. */
async function readFile(f: File) {
  // With a theme open, a bad file leaves it as it is and says why.
  const fail = (e: ParseError | 'read') => { if (te.draft) { toast(t(ERR[e]), true); return; } te.err = e; redraw(); };
  if (f.size > THEME_FILE_MAX) return fail('size');
  let text: string;
  try { text = await f.text(); } catch { return fail('read'); }
  const p = parseVsTheme(text, f.name);
  if (!p.ok) return fail(p.error);
  const keep = te.draft?.id ? te.draft : null;
  te.err = '';
  te.draft = { id: keep?.id ?? null, name: keep?.name ?? freeName(p.def.name, customs().map((c) => c.name)), type: p.def.type, colors: p.def.colors, syntax: p.def.syntax ?? {}, edits: {}, off: [], file: f.name.replace(/^.*[\\/]/, ''), read: p.read, ignored: p.ignored, flat: copyFlat(keep?.flat) };
  redraw();
}

function chooseFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,.jsonc,application/json';
  inp.addEventListener('change', () => { const f = inp.files?.[0]; if (f) void readFile(f); });
  inp.click();
}

/** Puts settings in the window and in the pane's hidden fields (the form reads them back on its next save). */
export function showSettings(patch: Record<string, unknown>) {
  if (!S) return;
  Object.assign(S.settings, patch);
  const field: Record<string, string> = { theme: 'set-theme', themeLight: 'set-tlight', themeDark: 'set-tdark' };
  for (const [k, id] of Object.entries(field)) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && typeof patch[k] === 'string') el.value = patch[k] as string;
  }
  applyTheme(S.settings);
}

/** Shows and saves settings. Not saved: the window shows what it had, says why, and the answer is false. */
async function saveSettings(patch: Record<string, unknown>) {
  if (!S) return false;
  const now = S.settings as unknown as Record<string, unknown>;
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, now[k]]));
  showSettings(patch);
  const r = await tryCall('settings:save', patch);
  if (!r.ok) { showSettings(before); toast(r.error, true); }
  return r.ok;
}

async function save(use: boolean) {
  const d = te.draft;
  if (!d || !S) return;
  const list = customs();
  const id = d.id ?? newCustomId(list.map((c) => c.id));
  const name = freeName(d.name, list.filter((c) => c.id !== id).map((c) => c.name));
  const c: CustomTheme = { id, name, type: d.type, colors: d.colors, syntax: d.syntax ?? {}, edits: d.edits, off: d.off, file: d.file };
  if (d.keys) c.keys = d.keys;
  const flat = cleanFlat(d.flat);
  if (flat) c.flat = flat;
  const next = putCustom(list, c);
  if (!next) { toast(t('theme.errFull', { max: MAX_CUSTOM_THEMES }), true); return; }
  const was = d.id;
  d.id = id;
  d.name = name;
  // Not saved: the editor stays open with the theme as it was made.
  if (!(await saveSettings({ customThemes: next, ...(use ? usePatch(S.settings, c) : {}) }))) { d.id = was; return; }
  if (use) closeEditor();
  else redraw();
}

async function exportTheme(id: string) {
  const c = customs().find((x) => x.id === id);
  if (!c) return;
  const done = await call<string>('theme:export', c.name, exportVsTheme(c, c.edits));
  if (done) toast(t('theme.exported'));
}

async function remove(id: string) {
  if (!S) return;
  te.del = '';
  await saveSettings(withoutTheme(S.settings, id));
  openSettings();
}

function pickColor(btn: HTMLElement, tok: string) {
  const d = te.draft;
  if (!d) return;
  const now = d.edits[tok] ?? hexOf(tokenValue(resolvedOf(d), tok));
  openColorPick(btn, tok, isHex(now) ? now : '#000000', (hex) => {
    if (te.draft !== d) return;
    d.edits[tok] = hex;
    redraw();
  }, () => {
    delete d.edits[tok];
    redraw();
    return hexOf(tokenValue(resolvedOf(d), tok));
  });
}

/** The picker on a key colour; its reset goes back to the key it had when the picker opened. */
function pickKey(btn: HTMLElement, n: KeyName) {
  const d = te.draft;
  if (!d?.keys) return;
  const was = d.keys[n];
  const put = (hex: string) => { if (te.draft === d && d.keys) { setKeys(d, { ...d.keys, [n]: hex }); redraw(); } };
  openColorPick(btn, t(KEY_LABEL[n]), was, (hex) => put(hex.slice(0, 7)), () => { put(was); return was; });
}

/** Draws again what a slider moves (the before and after, the tokens, the parts that follow), leaving the slider being dragged. */
function live(d: Draft) {
  const r = resolvedOf(d);
  const ba = document.getElementById('te-ba');
  const toks = document.getElementById('te-toks');
  if (ba) ba.innerHTML = baView(d, r);
  if (toks) toks.innerHTML = tokensView(d, r, contrastIssues(r));
  for (const p of PARTS) {
    const inp = document.getElementById(`te-p-${p}`) as HTMLInputElement | null;
    if (inp && document.activeElement !== inp) { inp.value = String(d.flat.own[p] ?? d.flat.all); syncSlider(inp); }
    const tag = document.querySelector<HTMLElement>(`#te .te-ptag[data-p="${p}"]`);
    const own = String(p in d.flat.own);
    if (tag && tag.dataset.own !== own) { tag.dataset.own = own; tag.innerHTML = partTag(d.flat, p); }
  }
}

/** A slider moved: a key's contrast or spacing, the flatness for all, or one part's. */
function slid(d: Draft, el: HTMLInputElement) {
  const v = Math.round(Number(el.value));
  const what = el.dataset.teSl ?? '';
  syncSlider(el);
  if ((what === 'contrast' || what === 'step') && d.keys) setKeys(d, { ...d.keys, [what]: v });
  else if (what === 'flat') d.flat.all = v;
  else if (what.startsWith('p-')) d.flat.own[what.slice(2) as Part] = v;
  else return;
  live(d);
}

function act(el: HTMLElement) {
  const d = te.draft;
  const id = el.dataset.id ?? '';
  switch (el.dataset.te) {
    case 'new': case 'import': openThemeEditor('', el.dataset.te); break;
    case 'back': closeEditor(); break;
    case 'choose': chooseFile(); break;
    case 'unload': te.draft = null; te.err = ''; closeColorPick(); redraw(); break;
    case 'from': startFrom(id); break;
    case 'keys': startKeys(); break;
    case 'key': if (d && el.dataset.k) pickKey(el, el.dataset.k as KeyName); break;
    case 'part-auto': if (d && el.dataset.p) { delete d.flat.own[el.dataset.p as Part]; redraw(); document.getElementById(`te-p-${el.dataset.p}`)?.focus(); } break;
    case 'edit': openThemeEditor(id); break;
    case 'export': void exportTheme(id); break;
    case 'del': te.del = id; openSettings(); document.querySelector<HTMLElement>(`#tc-group [data-te="del-yes"]`)?.focus(); break;
    case 'del-no': te.del = ''; openSettings(); break;
    case 'del-yes': void remove(id); break;
    case 'color': if (d && el.dataset.tok) pickColor(el, el.dataset.tok); break;
    case 'fix': if (d) { const g = el.dataset.g; d.edits = fixEdits(defOf(d), d, g ? (x) => tokenGroup(x) === g : undefined); redraw(); } break;
    case 'reset': if (d) { d.edits = {}; d.off = []; d.flat = noFlat(); closeColorPick(); redraw(); } break;
    case 'save': void save(false); break;
    case 'apply': void save(true); break;
  }
}

/** A hex typed into a group's field: an edit when it is a colour, marked when it is not. */
function typedHex(inp: HTMLInputElement) {
  const d = te.draft;
  if (!d) return;
  const v = inp.value.trim();
  const hex = v.startsWith('#') ? v : `#${v}`;
  if (!isHex(hex)) { inp.closest('.te-hex')?.classList.add('bad'); inp.setAttribute('aria-invalid', 'true'); return; }
  d.edits[inp.dataset.teHex!] = hex.toLowerCase();
  redraw();
}

/** A hex typed into a key's field: the key when it is a colour, marked when it is not. */
function typedKey(inp: HTMLInputElement) {
  const d = te.draft;
  if (!d?.keys) return;
  const v = inp.value.trim();
  const hex = (v.startsWith('#') ? v : `#${v}`).toLowerCase();
  if (!isHex(hex) || (hex.length !== 4 && hex.length !== 7)) { inp.closest('.te-hex')?.classList.add('bad'); inp.setAttribute('aria-invalid', 'true'); return; }
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((x) => x + x).join('')}` : hex;
  setKeys(d, { ...d.keys, [inp.dataset.teKey as KeyName]: full });
  redraw();
}

const dropZone = (e: Event) => (e.target as HTMLElement | null)?.closest?.('[data-te-drop]') as HTMLElement | null;

/** The editor's own clicks, fields and file drop (the rest of Settings is wired in events.ts). */
export function bindThemeEdit() {
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-te]');
    if (el && (el.closest('#te') || el.closest('#tc-group'))) act(el);
  });
  document.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'te-name' && te.draft) {
      te.draft.name = el.value;
      const cap = document.querySelector('#te .te-ba .to figcaption');
      if (cap) cap.textContent = el.value;
    }
    if (el.dataset?.teSl !== undefined && te.draft && el.closest('#te')) slid(te.draft, el);
  });
  document.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const d = te.draft;
    if (!d || !el.closest?.('#te')) return;
    if (el.id === 'te-name') { d.name = el.value; return; }
    // A slider let go: the counts and the contrast warning catch up.
    if (el.dataset.teSl !== undefined) { redraw(); return; }
    if (el.dataset.teHex !== undefined) { typedHex(el); return; }
    if (el.dataset.teKey !== undefined) { typedKey(el); return; }
    if (el.dataset.teType !== undefined) { d.type = el.value as ThemeType; redraw(); return; }
    const g = el.dataset.teOff as Group | undefined;
    if (g) { d.off = el.value === 'base' ? [...new Set([...d.off, g])] : d.off.filter((x) => x !== g); redraw(); }
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLInputElement;
    if (e.key === 'Enter' && el.dataset?.teHex !== undefined) { e.preventDefault(); typedHex(el); }
    if (e.key === 'Enter' && el.dataset?.teKey !== undefined) { e.preventDefault(); typedKey(el); }
  });
  // A theme file dropped here is the editor's, not an attachment for the chat (composer.ts bindDrop).
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop'] as const) {
    document.addEventListener(type, (e) => {
      const zone = dropZone(e);
      if (!zone) return;
      e.preventDefault();
      e.stopPropagation();
      if (type === 'dragover' && e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      zone.classList.toggle('over', type === 'dragenter' || type === 'dragover');
      if (type === 'drop') { const f = e.dataTransfer?.files?.[0]; if (f) void readFile(f); }
    }, true);
  }
}
