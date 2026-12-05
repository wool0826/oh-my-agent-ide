// "PR to a skill" from a repository's notes in the Memory view (T-0200): the user picks saved lessons and a name, and a
// Worker opens the PR that adds .claude/skills/<name>/SKILL.md (main: memory:skill; text: shared/skillPr.ts).
import { defaultSkillName, repoLessons, skillName, skillPath, type Lesson } from '../../shared/skillPr';
import { layerClose, layerOpen } from './layer';
import { $, call, esc, t, toast, tryCall } from './core';
import { dlgHead, tile } from './popup';

interface SkillPr { repo: string; lessons: Lesson[]; picked: Set<number>; name: string; busy: boolean }
let sk: SkillPr | null = null;

export function skillPrOpen() {
  const root = $('#dlg');
  return !root.hidden && root.dataset.key === 'skill';
}

/** Lessons are read from the saved file, so the lines picked are the ones main reads again. */
export async function openSkillPr(repo: string) {
  const root = $('#dlg');
  if (!root.hidden) return;
  const lessons = repoLessons((await call<string>('memory:read', `repos/${repo}.md`)) ?? '');
  if (!root.hidden) return;
  if (!lessons.length) { toast(t('err.skillPick'), true); return; }
  sk = { repo, lessons, picked: new Set(lessons.map((l) => l.line)), name: defaultSkillName(repo), busy: false };
  layerOpen('skill');
  root.dataset.key = 'skill';
  root.classList.add('opening');
  root.hidden = false;
  renderSkillPr();
  root.querySelector<HTMLElement>('#skill-name')?.focus();
}

/** Not while the request is on its way: its task id still has to be told. */
export function closeSkillPr() {
  if (!skillPrOpen() || sk?.busy) return;
  sk = null;
  const root = $('#dlg');
  root.hidden = true;
  root.innerHTML = '';
  root.dataset.key = '';
  layerClose('skill');
}

const tick = `<svg class="xck-t" aria-hidden="true"><use href="#s-tick"/></svg>`;
const ready = (s: SkillPr) => !s.busy && !!skillName(s.name) && s.picked.size > 0;

function footHtml(s: SkillPr) {
  return `<code class="skp">${esc(skillPath(skillName(s.name) || '…'))}</code>
    <footer class="pp-ft dlg-btns pub-btns"><button type="button" class="btn" data-action="skill-close">${t('cancel')}</button><button type="button" class="btn btn-primary${s.busy ? ' busy' : ''}" data-action="skill-go"${ready(s) ? '' : ' disabled'}${s.busy ? ' aria-busy="true"' : ''}>${s.busy ? '<span class="sq-spin" aria-hidden="true"></span>' : ''}<span>${t('mem.skillGo')}</span></button></footer>`;
}

function renderSkillPr() {
  const s = sk;
  if (!s || !skillPrOpen()) return;
  const rows = s.lessons.map((l) => `<label class="xrow"><span class="xck-w"><input type="checkbox" class="xck" data-change="skill-pick" value="${l.line}"${s.picked.has(l.line) ? ' checked' : ''}${s.busy ? ' disabled' : ''}>${tick}</span><span class="xrow-l" data-tip="${esc(l.text)}">${esc(l.text)}</span><small>${esc(l.date)}</small></label>`).join('');
  $('#dlg').innerHTML = `<div class="dlg-back" data-action="skill-close"></div>
  <div class="dlg pub skill" role="dialog" aria-modal="true" aria-labelledby="skill-t">
    ${dlgHead({ id: 'skill-t', title: t('mem.skill'), lead: tile('s-pr', 'acc'), close: 'skill-close' })}
    <div class="pp-bd"><label class="skf"><span>${t('mem.skillName')}</span><input class="inp" id="skill-name" value="${esc(s.name)}" maxlength="80" spellcheck="false" autocomplete="off"${s.busy ? ' disabled' : ''}></label>
    <div class="xrows skrows">${rows}</div></div>
    <div class="skfoot">${footHtml(s)}</div>
  </div>`;
}

/** The name was typed: the path and the button follow, the field keeps its caret. */
export function skillNameTyped(v: string) {
  if (!sk) return;
  sk.name = v;
  const foot = $('#dlg').querySelector('.skfoot');
  if (foot) foot.innerHTML = footHtml(sk);
}

/** A lesson was ticked or cleared. */
export function skillPicked(el: HTMLInputElement) {
  if (!sk || sk.busy) return;
  const line = Number(el.value);
  if (el.checked) sk.picked.add(line); else sk.picked.delete(line);
  const foot = $('#dlg').querySelector('.skfoot');
  if (foot) foot.innerHTML = footHtml(sk);
}

export async function skillGo() {
  const s = sk;
  if (!s || !ready(s)) return;
  s.busy = true;
  // Drawn again in place: the dialog does not play its opening again.
  $('#dlg').classList.remove('opening');
  renderSkillPr();
  const texts = s.lessons.filter((l) => s.picked.has(l.line)).map((l) => l.text);
  const r = await tryCall<string>('memory:skill', s.repo, s.name, texts);
  s.busy = false;
  if (!r.ok) {
    if (sk === s) { renderSkillPr(); $('#dlg').querySelector<HTMLElement>('[data-action="skill-go"]')?.focus(); }
    toast(r.error, true);
    return;
  }
  closeSkillPr();
  toast(t('toast.promoted', { id: r.v }));
}
