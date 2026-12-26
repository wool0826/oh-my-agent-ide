// The bot builder's approval card (T-0315, mock-up 1): what the package sets side by side with the version it
// replaces, each file's diff, its secrets, a dry run, and Approve or Reject. Rules are in shared/botBuild.ts.

import { segHtml } from '../../shared/segments';
import { esc, iconButton, sym, t, tryCall } from './core';
import { diffCount, diffHunks, fileDiff, settingLabel, shownValue } from '../../shared/botBuild';
import { byteSize, runSecs } from '../../shared/botRuns';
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
  iconButton(action, ic, label, { ghost: true, attrs: ` data-id="${esc(id)}"${extra}` });

export function diffHtml(before: string | null, after: string): string {
  return diffHunks(fileDiff(before, after)).map((l) => ('gap' in l
    ? `<span class="bc-gap">${sym('s-more')}${l.gap}</span>`
    : `<span class="bc-l${l.k === '+' ? ' add' : l.k === '-' ? ' del' : ''}"><i>${l.k === ' ' ? '' : l.k}</i>${esc(l.t) || ' '}</span>`)).join('');
}

/** "sentry-cli · Not found" (T-0340): a program the package requires that is not on the PATH. */
const cliPill = (name: string) => `<span class="pill" data-tone="warning">${sym('s-term')}${esc(t('bot.cliMissing', { name }))}</span>`;

/** How the dry run went, as a pill: running, its error, or its exit. */
function trialPill(r: Trial): string {
  if (r === 'running') return `<span class="pill" aria-busy="true">${sym('s-play')}${esc(t('bot.trial'))} …</span>`;
  if ('error' in r) return `<span class="pill" data-tone="danger">${sym('s-alert')}${esc(r.error)}</span>`;
  const ok = !r.timedOut && r.exit === 0 && !r.spawnError;
  const state = r.timedOut ? t('bot.timedOut') : t('bot.exit', { code: r.exit ?? '–' });
  return `<span class="pill" data-tone="${ok ? 'success' : 'danger'}">${sym(ok ? 's-check' : 's-alert')}${esc(state)}</span>`;
}

export function trialHtml(r: Trial | undefined): string {
  if (!r) return '';
  if (r === 'running' || 'error' in r) return `<div class="bc-trial"><div class="bc-pills">${trialPill(r)}</div></div>`;
  const pills = [
    trialPill(r),
    `<span class="pill">${runSecs(r.ms)}</span>`,
    `<span class="pill">${byteSize(r.bytes)}</span>`,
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
  const seg = segHtml({ label: t('bot.k.script'), action: 'bot-card-file', attrs: ` data-id="${esc(d.id)}"`, cur, cls: 'bc-files', opts: b.files.map((f) => {
    const n = diffCount(fileDiff(f.before, f.after));
    const counts = f.before === f.after ? '' : `<small class="add">+${n.add}</small><small class="del">−${n.del}</small>`;
    return { v: f.name, html: `${esc(f.name)}${counts}` };
  }) });
  const f = b.files.find((x) => x.name === cur);
  const code = f ? `<pre class="bc-diff">${diffHtml(f.before, f.after)}</pre>` : '';
  const tools = `${icon('bot-card-trial', 's-term', t('bot.trial'), d.id, trials.get(d.id) === 'running' ? ' disabled' : '')}${icon('bot-card-files', 's-folder', t('bot.openFiles'), d.id)}`;
  const trial = trials.get(d.id);
  // The answer row stays in view while the card scrolls, so the dry run's outcome is there too (T-0647).
  const outcome = trial ? `<span class="bc-sum">${trialPill(trial)}</span>` : '';
  return `<div class="dec botp${p.cls}" id="${p.id}"${p.card}>
    ${p.head}
    ${head}
    <div class="bc-body">
      ${d.detail ? `<div class="bc-job clamp">${esc(d.detail)}</div>` : ''}
      ${table}
      ${secrets}
      ${seg}
      ${code}
      ${trialHtml(trial)}
    </div>
    ${p.hold}
    <div class="btns bc-btns">${p.approve}${p.reject}<span class="gap"></span>${outcome}${tools}${p.reply}</div>
    ${p.custom}
  </div>`;
}

/** The card shows another of its files. */
export function pickCardFile(id: string, name: string | undefined) {
  if (name) fileSel.set(id, name);
}

/** A dry run of the proposed files from the card; `redraw` shows it running and then its result, which comes into view. */
export async function trialFromCard(id: string, redraw: () => void) {
  if (trials.get(id) === 'running') return;
  trials.set(id, 'running');
  redraw();
  const r = await tryCall<Trial>('bot:proposalTrial', id);
  trials.set(id, r.ok ? r.v : { error: r.error });
  redraw();
  for (const b of document.querySelectorAll<HTMLElement>('.dec.botp [data-action="bot-card-trial"]')) {
    if (b.dataset.id === id) b.closest('.dec')!.querySelector('.bc-trial')?.scrollIntoView({ block: 'nearest' });
  }
}

/** The proposed files in the file manager. */
export async function openCardFiles(id: string) {
  const dir = await tryCall<string>('bot:proposalDir', id);
  if (dir.ok && dir.v) await tryCall('open:path', dir.v);
}
