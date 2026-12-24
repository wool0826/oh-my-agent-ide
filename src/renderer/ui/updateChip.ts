// The update chip in the top strip (T-0550) and the update's status text, which the chip and Settings > About share.

import { type Key } from '../../shared/i18n';
import { BUILD_STEPS } from '../../shared/selfBuild';
import { checkFailed, type UpdateProblem, type UpdateView } from '../../shared/update';
import { updateChip } from '../../shared/updateChip';
import { esc, S, sym, t } from './core';
import { setTip } from './tip';

const stepName = (n?: number) => (n && BUILD_STEPS[n - 1] ? t(`upd.step.${BUILD_STEPS[n - 1]}` as Key) : '');

/** Why a check failed, in a word or two: "GitHub 404", "No connection", "git fetch"; none for any other reason. */
function whyText(p: UpdateProblem): string {
  if (p.cause === 'http' && p.status) return t('upd.why.http', { n: p.status });
  if (p.cause === 'offline') return t('upd.why.offline');
  return p.cause === 'git' ? t('upd.why.git') : '';
}

/** The update's status as its row in Settings says it, and the build step's name; also the top strip's chip (T-0550). */
export function updateStatus(u: UpdateView): { text: string; tip: string } {
  const v = u.version ?? '';
  if (u.state === 'checking') return { text: t('upd.checking'), tip: '' };
  if (u.state === 'behind') return { text: u.commits != null ? t('upd.behind', { n: u.commits }) : t('upd.behindSha', { v }), tip: '' };
  if (u.state === 'building') return { text: t('upd.building', { s: u.step ?? 1, n: BUILD_STEPS.length }), tip: stepName(u.step) };
  if (u.state === 'buildFailed') return { text: t('upd.buildFailed', { s: stepName(u.step) }), tip: '' };
  if (u.state === 'downloading') return { text: t('upd.downloading', { v, p: u.percent }), tip: '' };
  if (u.state === 'link') return { text: t('upd.available', { v }), tip: '' };
  if (u.state === 'failed' && (v || (u.source === 'main' && !u.url))) return { text: t('upd.failed', { v }), tip: '' };
  if (u.state === 'ready') return { text: t(u.armed ? 'upd.armed' : 'upd.ready', { v }), tip: '' };
  // A check that failed is said, with why in short; the whole reason is the tooltip (T-0571).
  if (checkFailed(u) && u.problem) {
    const why = whyText(u.problem);
    return { text: why ? t('upd.checkFailedWhy', { why }) : t('upd.checkFailed'), tip: u.problem.reason };
  }
  return { text: t('upd.idle'), tip: '' };
}

/**
 * The top strip's update chip (T-0550): the update at a glance, in place of the gear's dot. A press restarts into a
 * ready update while nothing works, else opens Settings > About, where its rows are.
 */
export function drawUpdateChip() {
  const el = document.getElementById('upd-btn');
  if (!el) return;
  const u = S?.update;
  const c = u ? updateChip(u) : null;
  el.hidden = !c;
  if (!u || !c) return;
  const text = updateStatus(u).text;
  const label = c.apply ? `${text} · ${t('upd.apply')}` : text;
  const html = `${sym(c.icon)}${c.label ? `<span class="ut">${esc(c.label)}</span>` : ''}`;
  if (el.innerHTML !== html) el.innerHTML = html;
  el.dataset.tone = c.tone;
  el.dataset.action = c.apply ? 'update-apply' : 'open-settings';
  if (c.apply) delete el.dataset.v; else el.dataset.v = 'about';
  el.setAttribute('aria-label', label);
  setTip(el, label);
}
