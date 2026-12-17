// The bot builder's approval card (T-0315, mock-up 1): what the package sets side by side with the version it
// replaces, each file's diff, its secrets, a dry run, and Approve or Reject. Rules are in shared/botBuild.ts.

import { esc, sym, t, tryCall } from './core';
import { diffCount, diffHunks, fileDiff, settingLabel, shownValue } from '../../shared/botBuild';
import type { Decision } from '../../shared/types';

/** What a dry run from the card or the Script tab gave (main/botWatch.ts TrialRun), or its error, or that it runs. */
export type Trial ='running' | { error: string } | { exit: number | null; timedOut: boolean; ms: number; bytes: number; truncated: boolean; spawnError: string | null; stdout: string; stderr: string; missing: string[]; cli?: string[] };

/** The file each card shows, by decision id. */
const fileSel = new Map<string, string>();
const trials = new Map<string, Trial>();

/** The card's file: the one picked, else the first changed one, else the first. */
function shownFile(d: Decision): string {
  const files = d.bot?.files ?? [];
  const picked = fileSel.get(d.id);
  if (picked && files.some((f) => f.name === picked)) return picked;
  return (files.find((f) => f.before !== f.after) ?? files[0])?.name ?? '';
}

const icon = (action: string, ic: string, label: string, id: string, extra = '') =>
  `<button type="button" class="btn btn-icon btn-ghost" data-action="${action}" data-id="${esc(id)}" aria-label="${esc(label)}" data-tip="${esc(label)}"${extra}>${sym(ic)}</button>`;

export function diffHtml(before: string | null, after: string): string {
  return diffHunks(fileDiff(before, after)).map((l) => ('gap' in l
    ? `<span class="bc-gap">${sym('s-more')}${l.gap}</span>`
    : `<span class="bc-l${l.k === '+' ? ' add' : l.k === '-' ? ' del' : ''}"><i>${l.k === ' ' ? '' : l.k}</i>${esc(l.t) || ' '}</span>`)).join('');
}

/** "sentry-cli · Not found" (T-0340): a program the package requires that is not on the PATH. */
const cliPill = (name: string) => `<span class="pill" data-tone="warning">${sym('s-term')}${esc(t('bot.cliMissing', { name }))}</span>`;

export function trialHtml(r: Trial | undefined): string {
  if (!r) return '';
  if (r === 'running') return `<div class="bc-trial"><div class="bc-pills"><span class="pill" aria-busy="true">${sym('s-play')}${esc(t('bot.trial'))} …</span></div></div>`;
  if ('error' in r) return `<div class="bc-trial"><span class="pill" data-tone="danger">${sym('s-alert')}${esc(r.error)}</span></div>`;
  const ok = !r.timedOut && r.exit === 0 && !r.spawnError;
  const state = r.timedOut ? t('bot.timedOut') : t('bot.exit', { code: r.exit ?? '–' });
  const pills = [
    `<span class="pill" data-tone="${ok ? 'success' : 'danger'}">${sym(ok ? 's-check' : 's-alert')}${esc(state)}</span>`,
    `<span class="pill">${(r.ms / 1000).toFixed(1)}s</span>`,
    `<span class="pill">${r.bytes < 1024 ? `${r.bytes} B` : `${(r.bytes / 1024).toFixed(1)} KB`}</span>`,
    ...r.missing.map((n) => `<span class="pill" data-tone="warning">${sym('s-key')}${esc(n)}</span>`),
    ...(r.cli ?? []).map(cliPill),
  ].join('');
  const out = r.spawnError || r.stdout || r.stderr;
  return `<div class="bc-trial"><div class="bc-pills">${pills}</div>${out ? `<pre class="bc-out">${esc(r.spawnError ?? (r.stdout || r.stderr))}</pre>` : ''}</div>`;
}

/**
 * The card. `p` carries the parts every decision card shares (chat.ts decisionHtml): its classes, id, attributes,
 * head, the slot clock, the Approve and Reject buttons and the reason field.
 */
export function botCardHtml(d: Decision, p: { cls: string; id: string; card: string; head: string; hold: string; approve: string; reject: string; reply: string; custom: string }): string {
  const b = d.bot!;
  // A bot with no script yet (a template one the builder fixes) is not a new bot (T-0321).
  const ver = b.from ? `v${b.from} → v${b.version}` : b.botId ? `v${b.version}` : `${t('bot.newBot')} · v${b.version}`;
  const head = `<div class="bc-h">${sym('s-bot')}<b>${esc(b.name)}</b><span class="pill" data-tone="accent">${esc(ver)}</span><span class="pill">${sym('s-lock')}${esc(t('bot.desktopOnly'))}</span></div>`;
  const cols = b.from ? `<th>v${b.from}</th><th>v${b.version}</th>` : `<th>v${b.version}</th>`;
  const rows = b.rows.map((r) => {
    const after = esc(shownValue(t, r.key, r.after));
    const cells = b.from ? `<td>${esc(shownValue(t, r.key, r.before))}</td><td>${after}</td>` : `<td>${after}</td>`;
    return `<tr${r.changed ? ' class="chg"' : ''}><th scope="row">${esc(settingLabel(t, r.key))}</th>${cells}</tr>`;
  }).join('');
  const table = `<div class="bc-tbl"><table><thead><tr><th>${esc(t('bot.item'))}</th>${cols}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const pills = [
    ...b.secrets.map((s) => `<span class="pill"${s.set ? '' : ' data-tone="warning"'}>${sym('s-key')}${esc(s.name)}${s.set ? '' : ` · ${esc(t('bot.noValue'))}`}</span>`),
    ...(b.cli ?? []).map(cliPill),
  ];
  const secrets = pills.length ? `<div class="bc-pills">${pills.join('')}</div>` : '';
  const cur = shownFile(d);
  const seg = `<span class="seg bc-files" role="radiogroup" aria-label="${esc(t('bot.k.script'))}">${b.files.map((f) => {
    const n = diffCount(fileDiff(f.before, f.after));
    const on = f.name === cur;
    const counts = f.before === f.after ? '' : `<small class="add">+${n.add}</small><small class="del">−${n.del}</small>`;
    return `<button type="button" role="radio" data-action="bot-card-file" data-id="${esc(d.id)}" data-v="${esc(f.name)}" aria-checked="${on}" tabindex="${on ? 0 : -1}">${esc(f.name)}${counts}</button>`;
  }).join('')}</span>`;
  const f = b.files.find((x) => x.name === cur);
  const code = f ? `<pre class="bc-diff">${diffHtml(f.before, f.after)}</pre>` : '';
  const tools = `${icon('bot-card-trial', 's-term', t('bot.trial'), d.id, trials.get(d.id) === 'running' ? ' disabled' : '')}${icon('bot-card-files', 's-folder', t('bot.openFiles'), d.id)}`;
  return `<div class="dec botp${p.cls}" id="${p.id}"${p.card}>
    ${p.head}
    ${head}
    <div class="bc-body">
      ${d.detail ? `<div class="bc-job clamp">${esc(d.detail)}</div>` : ''}
      ${table}
      ${secrets}
      ${seg}
      ${code}
      ${trialHtml(trials.get(d.id))}
    </div>
    ${p.hold}
    <div class="btns bc-btns">${p.approve}${p.reject}<span class="gap"></span>${tools}${p.reply}</div>
    ${p.custom}
  </div>`;
}

/** The card shows another of its files. */
export function pickCardFile(id: string, name: string | undefined) {
  if (name) fileSel.set(id, name);
}

/** A dry run of the proposed files from the card; `redraw` shows it running and then its result. */
export async function trialFromCard(id: string, redraw: () => void) {
  if (trials.get(id) === 'running') return;
  trials.set(id, 'running');
  redraw();
  const r = await tryCall<Trial>('bot:proposalTrial', id);
  trials.set(id, r.ok ? r.v : { error: r.error });
  redraw();
}

/** The proposed files in the file manager. */
export async function openCardFiles(id: string) {
  const dir = await tryCall<string>('bot:proposalDir', id);
  if (dir.ok && dir.v) await tryCall('open:path', dir.v);
}
