// "Save as a skill?" in the inspector (T-0875): the card for a kind of work the user asked for several times, and the
// draft SKILL.md they read, change and save (main: ipc/skillSuggest.ts; rules: shared/skillSuggest.ts).
import { skillName, skillPath } from '../../shared/skillPr';
import type { SkillOffer } from '../../shared/types';
import { openPop } from './controls';
import { $, S, ddTrigger, esc, iconButton, spinner, sym, t, toast, tryCall, when } from './core';
import { closeDlg, dlgHead, dlgOpen, drawDlg, openDlg, tile } from './popup';

export function skillOffersHtml(offers: readonly SkillOffer[]): string {
  if (!offers.length) return '';
  return `<div class="sect" id="sec-sks"><div class="ins-h"><b role="heading" aria-level="2">${t(offers.every((o) => o.use) ? 'ins.skillUse' : 'ins.skill')}</b></div><div class="group">${offers.map(offerHtml).join('')}</div></div>`;
}

function offerHtml(o: SkillOffer) {
  const asks = o.asks.map((a) => `<li><time datetime="${esc(a.at)}">${esc(when(a.at))}</time><span>${esc(a.text)}</span></li>`).join('');
  const id = ` data-id="${esc(o.id)}"`;
  return `<div class="dec sks">
    <div class="src">${sym('s-sparkle', 'c-review')}<span>${esc(t('sks.times', { n: o.msgs.length }))}</span>${o.use ? `${iconButton('sks-no', 's-x', t('close'), { attrs: id })}` : ''}</div>
    <div class="q">${esc(o.use ? t('sks.use', { name: o.name }) : `/${o.name}`)}</div>
    <div class="d">${esc(o.desc)}</div>
    <details class="sks-asks"><summary>${esc(t('sks.asks', { n: o.asks.length }))}</summary><ul>${asks}</ul></details>
    ${o.use ? '' : `<div class="btns"><button type="button" class="btn" data-action="sks-no"${id}>${t('sks.no')}</button><button type="button" class="btn btn-primary" data-action="sks-draft"${id}>${t('sks.draft')}</button></div>`}
  </div>`;
}

/** `repo` '': the user's own skills. */
interface Draft { id: string; name: string; md: string; repo: string; busy: boolean }
let draft: Draft | null = null;

export function openDraft(id: string) {
  const o = S?.skillOffers.find((x) => x.id === id);
  if (!o || dlgOpen()) return;
  draft = { id, name: o.name, md: o.md, repo: '', busy: false };
  openDlg({ key: 'sks', html: draftHtml(draft), focus: '#sks-md', close: closeDraft });
}

/** Not while it is being saved: how that ended still has to be told. */
export function closeDraft() {
  if (draft?.busy) return;
  draft = null;
  closeDlg('sks');
}

const ready = (d: Draft) => !d.busy && !!skillName(d.name) && !!d.md.trim();
const whereName = (repo: string) => repo || t('sks.mine');

function footHtml(d: Draft) {
  const go = t(d.repo ? 'mem.skillGo' : 'save');
  return `<code class="skp">${esc(`${d.repo ? `${d.repo}/` : '~/'}${skillPath(skillName(d.name) || '…')}`)}</code>
    <footer class="pp-ft dlg-btns pub-btns"><button type="button" class="btn" data-action="sks-close">${t('cancel')}</button><button type="button" class="btn btn-primary${d.busy ? ' busy' : ''}" data-action="sks-save"${ready(d) ? '' : ' disabled'}${d.busy ? ' aria-busy="true"' : ''}>${d.busy ? spinner() : ''}<span>${go}</span></button></footer>`;
}

function draftHtml(d: Draft) {
  const off = d.busy ? ' disabled' : '';
  return `<div class="dlg-back" data-action="sks-close"></div>
  <div class="dlg pub sks-dlg" role="dialog" aria-modal="true" aria-labelledby="sks-t">
    ${dlgHead({ id: 'sks-t', title: t('sks.title'), lead: tile('s-sparkle', 'acc'), close: 'sks-close' })}
    <div class="pp-bd">
      <div class="sks-top"><label class="skf"><span>${t('mem.skillName')}</span><input class="inp" id="sks-name" value="${esc(d.name)}" maxlength="80" spellcheck="false" autocomplete="off"${off}></label>
      <div class="skf"><span>${t('sks.where')}</span>${ddTrigger(`<span>${esc(whereName(d.repo))}</span>`, t('sks.where'), { attrs: ` data-action="sks-where"${off}` })}</div></div>
      <label class="skf"><span>SKILL.md</span><textarea class="inp sks-md" id="sks-md" spellcheck="false"${off}>${esc(d.md)}</textarea></label>
    </div>
    <div class="skfoot">${footHtml(d)}</div>
  </div>`;
}

function drawFoot() {
  const foot = $('#dlg').querySelector('.sks-dlg .skfoot');
  if (foot && draft) foot.innerHTML = footHtml(draft);
}

/** The name or the text was typed: the path and the button follow, the field keeps its caret. */
export function draftTyped(field: string, v: string) {
  if (!draft) return;
  if (field === 'sks-name') draft.name = v; else draft.md = v;
  drawFoot();
}

export function pickWhere(btn: HTMLElement) {
  if (!draft || !S) return;
  openPop(btn, [{ value: '', label: whereName('') }, ...S.repos.map((r, i) => ({ value: r.name, label: r.name, sep: i === 0 }))], draft.repo, (v) => {
    if (!draft) return;
    draft.repo = v;
    btn.querySelector('span')!.textContent = whereName(v);
    drawFoot();
  }, 200);
}

export async function saveDraft() {
  const d = draft;
  if (!d || !ready(d)) return;
  d.busy = true;
  drawDlg('sks', draftHtml(d));
  const r = await tryCall<{ name: string; task: string | null }>('skillOffer:save', d.id, d.name, d.md, d.repo);
  d.busy = false;
  if (!r.ok) {
    // Not saved: the draft stays as it was typed.
    drawDlg('sks', draftHtml(d));
    $('#dlg').querySelector<HTMLElement>('[data-action="sks-save"]')?.focus();
    toast(r.error, true);
    return;
  }
  closeDraft();
  toast(r.v.task ? t('toast.promoted', { id: r.v.task }) : t('toast.skillSaved', { name: r.v.name }));
}
