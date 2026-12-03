// Colour themes in the window (T-0244): the theme in effect on the page, and its rows in Settings › Display.
import type { SettingsView } from '../../shared/types';
import { type Key } from '../../shared/i18n';
import { BUILTIN_IDS, BUILTIN_THEMES, findTheme, lookOf, paletteCss, pickThemeId, resolveTheme, themeSwatch, type Look, type Resolved, type ThemeDef } from '../../shared/themes';
import { setPalette } from '../palette';
import { closePop, openPop, pop, type Opt } from './controls';
import { esc, S, sym, t } from './core';
import { segc } from './settings';
import { openThemeEditor } from './themeEdit';

type ThemeSettings = Pick<SettingsView, 'theme' | 'themeLight' | 'themeDark'>;
/** The list item that opens the import instead of picking a theme. */
const IMPORT = '__import';

const systemDark = matchMedia('(prefers-color-scheme: dark)');
/** The theme a list shows while the pointer or the focus is on it; null when none is. */
let preview: string | null = null;
const resolved = new Map<string, Resolved>();
let resolvedFor: unknown = null;

/** The custom themes in settings. */
export const customs = () => S?.settings.customThemes ?? [];

/** A theme's tokens, worked out once per theme (again when the custom themes change). */
export function themeOf(id: string): Resolved {
  const list = customs();
  if (list !== resolvedFor) { resolved.clear(); resolvedFor = list; }
  let r = resolved.get(id);
  if (!r) { const d = findTheme(id, list); r = resolveTheme(d, d); resolved.set(id, r); }
  return r;
}

/** The id of the theme in effect now (under `system`, the slot of the OS's look). */
export const activeId = (st: ThemeSettings | undefined = S?.settings) => (st ? pickThemeId(st, systemDark.matches) : 'dark');

/** Puts the chosen theme on the page (or the one a theme list shows): its base look and its palette over it. */
export function applyTheme(st: ThemeSettings | undefined = S?.settings) {
  if (!st) return;
  const r = themeOf(preview ?? activeId(st));
  if (document.documentElement.dataset.theme !== r.look) document.documentElement.dataset.theme = r.look;
  setPalette(paletteCss(r), r.id);
}

systemDark.addEventListener('change', () => applyTheme());

const NAME_KEY: Record<string, Key> = {
  dark: 'theme.dark', light: 'theme.light', 'dark-modern': 'theme.darkModern', 'light-modern': 'theme.lightModern',
  'hc-dark': 'theme.hcDark', 'hc-light': 'theme.hcLight', sand: 'theme.sand', ocean: 'theme.ocean', dusk: 'theme.dusk',
};

export const themeName = (d: ThemeDef) => (NAME_KEY[d.id] ? t(NAME_KEY[d.id]) : d.name);

/** A theme's colours in a row of dots: canvas, text, accent, terminal. */
export function swatch(id: string) {
  return `<span class="tsw" aria-hidden="true">${themeSwatch(themeOf(id)).map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</span>`;
}

function themeFace(id: string) {
  return `${swatch(id)}<span>${esc(themeName(findTheme(id, customs())))}</span>`;
}

/** The themes a picker offers (all of them, or for a system slot those of its look), the custom ones last, then the import. */
function themeOpts(slot: Look | null): Opt[] {
  return [
    ...[...BUILTIN_THEMES, ...customs()].filter((d) => !slot || lookOf(d.type) === slot)
      .map((d): Opt => ({ value: d.id, label: themeName(d), html: swatch(d.id), group: BUILTIN_IDS.includes(d.id) ? undefined : t('theme.custom') })),
    { value: IMPORT, label: t('theme.import'), icon: 's-import', sep: true },
  ];
}

function themeDd(id: string, value: string, label: string, slot: Look | null) {
  return `<span class="dd"><input type="hidden" id="${id}" value="${esc(value)}"><button type="button" class="dd-btn tdd" data-dd="${id}" data-pick="theme" data-slot="${slot ?? ''}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${themeFace(value)}${sym('s-updown')}</button></span>`;
}

type Row = (label: string, forId: string, control: string, cls?: string) => string;

/** Settings › Display: one theme, or the OS's look with a theme for light and one for dark. */
export function themeRows(row: Row, st: ThemeSettings) {
  const sys = st.theme === 'system';
  const mode = segc('set-tmode', sys ? 'system' : 'fixed', [{ value: 'fixed', label: t('theme.fixed') }, { value: 'system', label: t('theme.system') }], t('set.theme'), 'data-change="theme-mode"');
  const slots = `<input type="hidden" id="set-theme" value="${esc(st.theme)}"><input type="hidden" id="set-tlight" value="${esc(st.themeLight)}"><input type="hidden" id="set-tdark" value="${esc(st.themeDark)}">`;
  if (!sys) return `${row(t('set.theme'), 'set-tmode', mode + slots)}${row(t('set.themePick'), 'set-theme-dd', themeDd('set-theme-dd', st.theme, t('set.themePick'), null))}`;
  const slot = (look: Look) => row(`${sym(look === 'light' ? 's-sun' : 's-moon', 'lbl-ic')}${esc(t(look === 'light' ? 'theme.slotLight' : 'theme.slotDark'))}`, `set-t${look}-dd`,
    themeDd(`set-t${look}-dd`, look === 'light' ? st.themeLight : st.themeDark, t(look === 'light' ? 'theme.slotLight' : 'theme.slotDark'), look), 'tslot');
  return `${row(t('set.theme'), 'set-tmode', mode + slots)}${slot('light')}${slot('dark')}`;
}

/** The value a picker writes into: the theme itself, or a system slot. */
const target = (btn: HTMLElement) => document.getElementById(btn.dataset.slot === 'light' ? 'set-tlight' : btn.dataset.slot === 'dark' ? 'set-tdark' : 'set-theme') as HTMLInputElement | null;

/** A theme list; the theme under the pointer or the focus shows on the whole window until the list closes. */
export function openThemePicker(btn: HTMLElement, save: () => void) {
  if (pop.owner === btn) { closePop(); return; }
  const inp = target(btn);
  if (!inp) return;
  const slot = (btn.dataset.slot || null) as Look | null;
  openPop(btn, themeOpts(slot), inp.value, (v) => {
    if (v === IMPORT) { openThemeEditor(); return; }
    if (v === inp.value) return;
    inp.value = v;
    save();
  }, 240, true, (h) => {
    const v = h === IMPORT ? null : h;
    if (preview === v) return;
    preview = v;
    applyTheme();
  });
}

/** One theme or the OS's: switching keeps the theme in effect now as the one theme, or puts it in its slot. */
export function pickThemeMode(mode: string, save: () => void) {
  const inp = document.getElementById('set-theme') as HTMLInputElement | null;
  if (!inp || !S || (mode === 'system') === (inp.value === 'system')) return;
  const st = S.settings;
  if (mode === 'system') {
    const cur = findTheme(st.theme, customs());
    const slot = document.getElementById(lookOf(cur.type) === 'light' ? 'set-tlight' : 'set-tdark') as HTMLInputElement | null;
    if (slot) slot.value = cur.id;
    inp.value = 'system';
  } else inp.value = pickThemeId(st, systemDark.matches);
  save();
}
