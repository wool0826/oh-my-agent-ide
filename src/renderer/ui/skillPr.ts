// "PR to a skill" from a repository's notes in the Memory view (T-0200): the user picks saved lessons and a name, and a
// Worker opens the PR that adds .claude/skills/<name>/SKILL.md (main: memory:skill; text: shared/skillPr.ts).
import { defaultSkillName, repoLessons, skillName, skillPath, type Lesson } from '../../shared/skillPr';
import { $, call, esc, spinner, t, toast, tryCall, checkHtml } from './core';
import { closeDlg, dlgHead, dlgOpen, drawDlg, openDlg, tile } from './popup';

interface SkillPr { repo: string; lessons: Lesson[]; picked: Set<number>; name: string; busy: boolean }
let sk: SkillPr | null = null;

/** Lessons are read from the saved file, so the lines picked are the ones main reads again. */
export async function openSkillPr(repo: string) {
  if (dlgOpen()) return;
  const text = await call<string>('memory:read', `repos/${repo}.md`);
  // Not read (call() said why): that is not "no lessons".
  if (text === undefined || dlgOpen()) return;
  const lessons = repoLessons(text);
  if (!lessons.length) { toast(t('err.skillPick'), true); return; }
  sk = { repo, lessons, picked: new Set(lessons.map((l) => l.line)), name: defaultSkillName(repo), busy: false };
  openDlg({ key: 'skill', html: skillHtml(sk), focus: '#skill-name', close: closeSkillPr });
}

/** Not while the request is on its way: its task id still has to be told. */
export function closeSkillPr() {
  if (sk?.busy) return;
  sk = null;
  closeDlg('skill');
}

const ready = (s: SkillPr) => !s.busy && !!skillName(s.name) && s.picked.size > 0;

function footHtml(s: SkillPr) {
  return `<code class="skp">${esc(skillPath(skillName(s.name) || '…'))}</code>
    <footer class="pp-ft dlg-btns pub-btns"><button type="button" class="btn" data-action="skill-close">${t('cancel')}</button><button type="button" class="btn btn-primary${s.busy ? ' busy' : ''}" data-action="skill-go"${ready(s) ? '' : ' disabled'}${s.busy ? ' aria-busy="true"' : ''}>${s.busy ? spinner() : ''}<span>${t('mem.skillGo')}</span></button></footer>`;
}

const renderSkillPr = () => { if (sk) drawDlg('skill', skillHtml(sk)); };

function skillHtml(s: SkillPr) {
  const rows = s.lessons.map((l) => `<label class="xrow">${checkHtml(s.picked.has(l.line), ` data-change="skill-pick" value="${l.line}"${s.busy ? ' disabled' : ''}`)}<span class="xrow-l" data-tip="${esc(l.text)}">${esc(l.text)}</span><small>${esc(l.date)}</small></label>`).join('');
  return `<div class="dlg-back" data-action="skill-close"></div>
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
