// The rows of the Settings screen (T-0639): their markup, the controls, and the rows that come from the settings table
// (shared/settingsTable.ts), drawn from it here and read back by it. The panes and what is special are in settings.ts.
import type { SettingsView } from '../../shared/types';
import type { Words, Section, SettingRow } from '../../shared/settingsRow';
import type { Key } from '../../shared/i18n';
import { SETTINGS, SHOWN, rowsOf, typedValue, type SettingKey } from '../../shared/settingsTable';
import { stepNum } from './controls';
import { ddTrigger, esc, ide, iconButton, modelLabel, S, switchHtml, sym, t } from './core';
import { segc } from './segments';

/* ---------- A row, a group and their controls ---------- */

// `id=` as its own attribute, not the end of data-id; the id itself matched literally.
const idAttr = (forId: string) => `(?<![\\w-])id="${forId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`;
const labelable = (forId: string, control: string) => new RegExp(`<(?:input|textarea|select|button)\\b[^>]*${idAttr(forId)}`).test(control);
// A custom control with a role (a radio group, a list box) takes the label as its own name as well.
const named = (forId: string, control: string) => control.replace(new RegExp(`(<[a-z]+\\b(?=[^>]*${idAttr(forId)})(?=[^>]*(?<![\\w-])role=")(?![^>]*\\baria-label))`), `$1 aria-labelledby="${forId}-l"`);

/** A value that is no form control (a path, a status) cannot take a <label>: its label names the row as a group (X5). */
export const row = (label: string, forId: string, control: string, cls = '') => !labelable(forId, control)
  ? `<div class="srow${cls ? ` ${cls}` : ''}" role="group" aria-labelledby="${forId}-l"><span class="lbl" id="${forId}-l">${label}</span>${named(forId, control)}</div>`
  : `<div class="srow${cls ? ` ${cls}` : ''}"><label class="lbl" for="${forId}">${label}</label>${control}</div>`;

export const grp = (rows: string, cap = '', attrs = '') => `<div class="sgrp-wrap"${attrs}>${cap ? `<h3 class="scap">${cap}</h3>` : ''}<div class="sgrp">${rows}</div></div>`;

/** A row's own action as an icon (T-0397); its label is the tooltip and the name. */
export const iconBtn = (action: string, glyph: string, label: string) => iconButton(action, glyph, label, { place: 'set' });

/** A button that opens a model list, backed by a hidden input like segc. */
function modelPicker(id: string, value: string, label: string) {
  return `<span class="dd"><input type="hidden" id="${id}" value="${esc(value)}">${ddTrigger(`<span>${esc(modelLabel(value))}</span>`, label, { attrs: ` data-dd="${id}"` })}</span>`;
}

/**
 * A number with - and +. `unit` goes beside the number ("min", "days"), and 0 then reads "Never" (G1): the label
 * names the setting only.
 */
function stepper(id: string, value: number, min: number, max: number, label: string, unit?: Key, zero: Key = 'set.never') {
  const never = !!unit && value === 0;
  const extra = unit ? ` data-never="${esc(t(zero))}" aria-describedby="${id}-u"` : '';
  const u = unit ? `<span class="step-u" id="${id}-u"${never ? ' hidden' : ''}>${t(unit)}</span>` : '';
  return `<span class="step${unit ? ' unit' : ''}" role="group" aria-label="${esc(label)}"><button type="button" data-step="-1" data-for="${id}" aria-label="${t('set.stepDown')}" data-tip="${t('set.stepDown')}">${sym('s-minus')}</button><input id="${id}" class="step-v${never ? ' never' : ''}" inputmode="numeric" value="${never ? esc(t(zero)) : value}" data-min="${min}" data-max="${max}"${extra} aria-label="${esc(label)}">${u}<button type="button" data-step="1" data-for="${id}" aria-label="${t('set.stepUp')}" data-tip="${t('set.stepUp')}">${sym('s-plus')}</button></span>`;
}

function slider(id: string, value: number, label: string) {
  return `<span class="slider-wrap">${sym('s-speaker', 'slider-ic')}<input id="${id}" class="slider" type="range" min="0" max="100" step="5" value="${value}" style="--val:${value}%" aria-label="${esc(label)}"><output class="slider-out" for="${id}">${value}</output></span>`;
}

/* ---------- The rows of the settings table ---------- */

const words = (w: Words) => (typeof w === 'string' ? t(w) : w.text);

function control(r: SettingRow<unknown>, value: unknown): string {
  const name = words(r.name ?? r.label);
  switch (r.control) {
    case 'switch': return switchHtml(value === true, ` id="${r.id}"`);
    case 'seg': return segc(r.id, String(value), r.options.map((o) => ({ value: o.value, label: words(o.label) })), name, r.change ? `data-change="${r.change}"` : '');
    case 'step': return stepper(r.id, Number(value), r.min, r.max, name, r.unit, r.zero);
    case 'slider': return slider(r.id, Number(value), name);
    case 'model': return modelPicker(r.id, String(value), name);
    case 'text': return `<input class="inp w" id="${r.id}" value="${esc(String(value))}"${r.placeholder ? ` placeholder="${esc(words(r.placeholder))}"` : ''}${r.code ? ' spellcheck="false" autocomplete="off"' : ''}>`;
    case 'own': return '';
  }
}

/** Marks a row that counts only while a switch is on (`needs` of the settings table), a row drawn by hand too. */
export const needing = (key: string, html: string) => html.replace(/<div class="srow[^"]*"/, (tag) => `${tag} data-needs="${SETTINGS[key as SettingKey].row!.id}"`);

/** The marked rows follow their switches: while one is off, its rows are dimmed and their controls do not answer. */
export function syncNeeds() {
  document.querySelectorAll<HTMLElement>('#sheet [data-needs]').forEach((el) => {
    const off = (document.getElementById(el.dataset.needs!) as HTMLInputElement | null)?.checked === false;
    // A row that is on keeps what its own drawing disabled.
    if (!off && !el.classList.contains('off')) return;
    el.classList.toggle('off', off);
    el.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach((c) => { c.disabled = off; });
  });
}

/** What a pane adds by hand to a setting's row. */
export interface ByHand {
  /** The control with what stands beside it in the row (a "Choose…" button); an 'own' row's whole control. */
  control?: (html: string) => string;
  /** The whole row: something after it, an attribute on it; nothing for a field that another row holds. */
  row?: (html: string) => string;
}

/** The rows of a section, in the order of the table. */
export function sectionRows(section: Section, st: SettingsView, by: Partial<Record<SettingKey, ByHand>> = {}): string {
  return rowsOf(section).map(({ key, row: r }) => {
    const { control: beside, row: whole } = by[key] ?? {};
    const c = control(r, st[key]);
    const plain = row(t(r.label), r.id, beside ? beside(c) : c, r.cls);
    const html = r.needs ? needing(r.needs, plain) : plain;
    return whole ? whole(html) : html;
  }).join('');
}

/** What the fields in the page ask for. A setting whose field is not drawn now (the update source, a command) is left out. */
export function readRows(): Partial<SettingsView> {
  const saved = S!.settings;
  return Object.fromEntries(SHOWN.flatMap(({ key, row: r }) => {
    const el = document.getElementById(r.id) as HTMLInputElement | null;
    if (!el) return [];
    // A stepper that can read "Never" says 0 with it.
    const typed = r.control === 'switch' ? el.checked : r.control === 'step' && r.unit ? String(stepNum(el)) : el.value.trim();
    return [[key, typedValue(key, typed, saved, ide.platform)]];
  }));
}
