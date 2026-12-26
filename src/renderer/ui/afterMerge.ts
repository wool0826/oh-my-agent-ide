// The repository pane's "After merge" section and its pill on the repository row (shared/afterMerge.ts, T-0580).
// Picking a script only makes a draft here; nothing is on until Approve, which sends main what this pane showed.
import { AM_LIMITS, AM_LIMIT_DEFAULT, amChange, amLimit, amOffered, amState, amToday, cmdDiff, type AmState } from '../../shared/afterMerge';
import { sortScripts } from '../../shared/scripts';
import type { AfterMerge, Repo, ShellScript } from '../../shared/types';
import { ddTrigger, esc, S, sym, t, toast, tryCall, when } from './core';
import { openPop, type Opt } from './controls';
import { focusFirst, focusLost } from './layer';
import { segc } from './segments';

/** A script picked and not yet approved, for one repository. */
let draft: { repo: string; scriptId: string; limit: number } | null = null;
/** What the section last showed, which is what Approve stands for. */
let shown: { repo: string; scriptId: string; cmd: string; folder: string } | null = null;

const record = (repo: string): AfterMerge | null => S?.afterMerge?.[repo] ?? null;
const script = (id: string): ShellScript | null => S?.scripts?.find((x) => x.id === id) ?? null;

const TONE: Record<AmState, string> = { set: 'success', changed: 'warning', paused: 'danger' };
const LABEL: Record<AmState, 'am.on' | 'am.changed' | 'am.paused'> = { set: 'am.on', changed: 'am.changed', paused: 'am.paused' };

/** The pill on the repository's row: only what waits for the user. */
export function amRowPill(r: Repo): string {
  const a = record(r.name);
  if (!a || !amOffered(r)) return '';
  const st = amState(a, script(a.scriptId));
  return st === 'set' ? '' : `<span class="pill" data-tone="${TONE[st]}" data-am="${st}">${sym('s-merge')}${t(LABEL[st])}</span>`;
}

const row = (k: string, v: string) => `<span>${k}</span><span class="am-l">${v}</span>`;
const exitPill = (code: number | null) => `<span class="pill" data-tone="${code === 0 ? 'success' : 'danger'}">${t('shell.exit', { n: code ?? '?' })}</span>`;

/** The section, after the run settings: the script, all of its command, its folder, the limit and what state it is in. */
export function afterMergeHtml(r: Repo): string {
  if (!amOffered(r)) return '';
  if (draft && (draft.repo !== r.name || !script(draft.scriptId))) draft = null;
  const a = record(r.name);
  const s = draft ? script(draft.scriptId) : a ? script(a.scriptId) : null;
  const st: AmState | 'need' | null = draft ? 'need' : a ? amState(a, s) : null;
  const pill = !st ? '' : st === 'need' ? `<span class="pill" data-tone="warning">${t('am.need')}</span>` : `<span class="pill" data-tone="${TONE[st]}">${t(LABEL[st])}</span>`;
  const name = draft ? s!.name : a?.name;
  const pick = ddTrigger(name ? `${sym('s-term')}<span>${esc(name)}</span>` : `<span>${t('am.none')}</span>`, t('am.script'), { place: 'row', attrs: ` data-action="am-pick" data-id="${esc(r.name)}"` });
  const head = `<div class="ins-h"><b role="heading" aria-level="2">${t('am.title')}</b>${pill}</div><div class="am-pick">${pick}</div>`;
  shown = s ? { repo: r.name, scriptId: s.id, cmd: s.cmd, folder: s.repo } : null;
  if (!st) return `<div id="repo-am" class="sect">${head}</div>`;

  const change = a && !draft ? amChange(a, s) : null;
  // A changed command: the approved lines that went and the new ones. Otherwise what will run, or what was approved.
  const cmd = change === 'cmd' ? cmdDiff(a!.cmd, s!.cmd).map((l) => (l.mark ? `<span class="am-${l.mark}">${l.mark === 'del' ? '−' : '+'} ${esc(l.text)}</span>` : `${esc(l.text)}\n`)).join('') : esc(s?.cmd ?? a!.cmd);
  const folder = (f: string) => esc(f || t('shell.home'));
  const limit = String(amLimit(draft ? draft.limit : a!.limit));
  const rows = [
    row(t('am.folder'), change === 'folder' && a!.folder !== s!.repo ? `<span class="am-del">− ${folder(a!.folder)}</span><span class="am-add">+ ${folder(s!.repo)}</span>` : folder(s ? s.repo : a!.folder)),
    row(t('am.limit'), segc('am-limit', limit, AM_LIMITS.map((n) => ({ value: String(n), label: String(n) })), t('am.limit'), `data-id="${esc(r.name)}"`)),
  ];
  if (a && !draft) {
    rows.push(row(t('am.approved'), esc(when(a.approvedAt))));
    if (change === 'gone') rows.push(row(t('am.change'), t('am.gone')));
    else if (change === 'unread') rows.push(row(t('am.change'), t('am.unread')));
    else if (change === 'folder' && a.changed) rows.push(row(t('am.change'), esc(when(a.changed.at))));
    else if (change === 'files') rows.push(row(t('am.files'), a.changed!.files.map((f) => `<code>${esc(f)}</code>`).join('')), row(t('am.change'), esc(when(a.changed!.at))));
    else if (change) rows.push(row(t('am.change'), esc(when(s!.updatedAt))));
    else {
      rows.push(row(t('am.today'), `${amToday(a, new Date())} / ${limit}`));
      if (a.last) rows.push(row(t('am.last'), `${esc(when(a.last.at))}${a.last.stopped ? `<span class="pill">${t('shell.stopped')}</span>` : exitPill(a.last.code)}`));
    }
  }
  const id = ` data-id="${esc(r.name)}"`;
  const off = `<button type="button" class="btn" data-action="am-off"${id}>${t('am.off')}</button>`;
  const acts = st === 'need' ? `<button type="button" class="btn" data-action="am-cancel">${t('cancel')}</button><button type="button" class="btn btn-primary" data-action="am-approve"${id}>${t('am.approve')}</button>`
    : st === 'changed' ? `${off}${s ? `<button type="button" class="btn btn-primary" data-action="am-approve"${id}>${t('am.reapprove')}</button>` : ''}`
    : st === 'paused' ? `${off}<button type="button" class="btn btn-primary" data-action="am-resume"${id}>${t('am.resume')}</button>`
    : '';
  return `<div id="repo-am" class="sect" data-state="${st}">${head}<pre class="script-cmd" data-scroll="am-cmd-${esc(r.name)}">${cmd}</pre><div class="group kv">${rows.join('')}</div>${acts ? `<div class="ins-act am-acts">${acts}</div>` : ''}</div>`;
}

const fail = (x: { ok: boolean; error?: string }) => { if (!x.ok) toast(x.error ?? '', true); return x.ok; };

/** The script list: None turns it off; another script is a draft until it is approved. */
export function pickAfterMerge(owner: HTMLElement, repo: string, redraw: () => void) {
  const a = record(repo);
  const items: Opt[] = [{ value: '', label: t('am.none') }, ...sortScripts(S?.scripts ?? []).map((s) => ({ value: s.id, label: s.name, sub: s.repo || t('shell.home'), icon: 's-term' }))];
  openPop(owner, items, draft?.repo === repo ? draft.scriptId : a?.scriptId ?? '', (v) => {
    if (!v) {
      draft = null;
      if (a) void tryCall('afterMerge:off', repo).then(fail);
    } else if (v === a?.scriptId) draft = null;
    else draft = { repo, scriptId: v, limit: a?.limit ?? AM_LIMIT_DEFAULT };
    redraw();
    document.querySelector<HTMLElement>('[data-action="am-pick"]')?.focus();
  }, Math.max(200, owner.offsetWidth));
}

/** Approve, Approve again, Resume, Turn off and Cancel. */
export async function afterMergeAct(action: string, repo: string, redraw: () => void) {
  if (action === 'am-cancel') draft = null;
  else if (action === 'am-approve') {
    if (!shown || shown.repo !== repo) return;
    const limit = Number((document.getElementById('am-limit') as HTMLInputElement | null)?.value) || AM_LIMIT_DEFAULT;
    const done = fail(await tryCall('afterMerge:approve', repo, shown.scriptId, { cmd: shown.cmd, folder: shown.folder }, limit));
    // Another repository may have been selected meanwhile: its own draft stays.
    if (done && draft?.repo === repo) draft = null;
  } else if (action === 'am-resume') fail(await tryCall('afterMerge:resume', repo));
  else if (action === 'am-off') { draft = null; fail(await tryCall('afterMerge:off', repo)); }
  redraw();
  // The button pressed is gone with the row's old state: the script's list is always there.
  if (focusLost() || document.activeElement!.closest('#repo-am')) focusFirst('#repo-am [data-action="am-pick"]');
}

/** Another daily limit: kept in the draft, or set at once for an approved script. */
export async function afterMergeLimit(inp: HTMLInputElement) {
  const repo = inp.dataset.id ?? '';
  if (draft?.repo === repo) draft.limit = amLimit(inp.value);
  else if (record(repo)) fail(await tryCall('afterMerge:limit', repo, Number(inp.value)));
}
