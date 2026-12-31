// The window's click, change and input listeners: controls are found by their data attributes and ids, wherever
// they were drawn.
import { normalizeQuickKey } from '../../shared/quickKey';
import { cleanTime, typedTime } from '../../shared/notifyRules';
import { hostOnly } from '../../shared/settingsRow';
import { renderChatInspector } from './chat';
import { askReady, setNightly as setMemNightly, setMcpTool } from './botTabs';
import { botNameTyped } from './bots';
import { closePop, markFont, openFontPicker, pop, stepValue, syncStep } from './controls';
import { $, call, markBad, S, t, toast, tryCall, ui, worker } from './core';
import { renderPalette } from './palette';
import { afterMergeLimit } from './afterMerge';
import { loopFieldLeft, loopFieldTyped } from './loopCard';
import { setJira, setRepoSkill, syncPorts } from './repos';
import { openMascotPicker } from './mascotSettings';
import { pickSeg } from './segments';
import { accAddError, filterPanes, markQuiet, openModelPicker, openSettings, openThemeList, openWorkspacePicker, previewFont, saveSettingsNow, saveSoon, syncAccRows, syncSlider, syncSoundRows, themeModeChanged } from './settings';
import { ollamaForget } from './ollama';
import { syncNeeds } from './settingsRows';
import { telegramChange } from './telegram';
import { setSeen } from './diffView';
import { exportPartChanged } from './exportMd';
import { skillNameTyped, skillPicked } from './skillPr';
import { draftTyped } from './skillSuggest';
import { endSure } from './sure';
import { renderDiff } from './workers';
import { act } from './act';
import { switchAway } from './goto';
import { CTX_OWNERS, menuGone } from './ctxmenu';
import { autosize } from './composer';

export function windowClick(e: MouseEvent) {
  const tgt = e.target as HTMLElement;
  const segBtn = tgt.closest<HTMLButtonElement>('[data-segc]');
  if (segBtn) { pickSeg(segBtn); return; }
  const dd = tgt.closest<HTMLElement>('[data-dd]');
  if (dd) { if (dd.dataset.pick === 'theme') openThemeList(dd); else if (dd.dataset.pick === 'mascot') openMascotPicker(dd); else if (dd.dataset.pick) openWorkspacePicker(dd); else openModelPicker(dd); return; }
  const combo = tgt.closest<HTMLElement>('[data-combo]');
  if (combo) {
    const inp = document.getElementById(combo.dataset.combo!) as HTMLInputElement;
    if (pop.owner === inp) closePop(); else { inp.focus(); void openFontPicker(inp, false); }
    return;
  }
  if (tgt.id === 'set-font' && pop.owner !== tgt) { void openFontPicker(tgt as HTMLInputElement, false); return; }
  const step = tgt.closest<HTMLElement>('[data-step]');
  if (step) { stepValue(step.dataset.for!, Number(step.dataset.step)); return; }
  if (pop.el && !pop.el.contains(tgt) && !pop.owner?.contains(tgt)) closePop();
  // A press anywhere but on the asking button takes a two-step ask back (C2).
  if (!tgt.closest('.sure')) endSure();
  const el = tgt.closest<HTMLElement>('[data-action]');
  if (el) void act(el, e);
  if (!(e.target as HTMLElement).closest(`#ctxmenu, ${CTX_OWNERS}`) || el?.hasAttribute('data-close')) { $('#ctxmenu').hidden = true; menuGone(); }
}

export async function windowChange(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (el.id === 'repo-step') syncPorts();
  if (el.id === 'am-limit') { await afterMergeLimit(el as unknown as HTMLInputElement); return; }
  if (el.dataset.loopCard) { loopFieldLeft(el as unknown as HTMLInputElement); return; }
  if (el.dataset.change === 'sound-kind') syncSoundRows();
  if (el.dataset.change === 'away-on') { await switchAway((el as unknown as HTMLInputElement).checked); return; }
  if (el.dataset.change === 'theme-mode') { themeModeChanged((el as unknown as HTMLInputElement).value); return; }
  if (el.dataset.change === 'export-part') { exportPartChanged(); return; }
  if (el.dataset.change === 'skill-pick') { skillPicked(el as unknown as HTMLInputElement); return; }
  if (el.dataset.change === 'diff-seen') {
    const w = worker(ui.wSel);
    if (w && el.dataset.id) { setSeen(w, el.dataset.id, (el as unknown as HTMLInputElement).checked); renderDiff(w); }
    return;
  }
  if (el.classList?.contains('step-v')) syncStep(el as unknown as HTMLInputElement, true);
  // The Jira token goes to the main process by itself and is cleared from the field: it is never part of the page's state.
  if (el.id?.startsWith('tg-') && await telegramChange(el as unknown as HTMLInputElement, () => openSettings())) return;
  if (el.id === 'set-jtok') {
    const tok = (el as unknown as HTMLInputElement).value.trim();
    if (!tok) return;
    (el as unknown as HTMLInputElement).value = '';
    const r = await tryCall('jira:token', tok);
    if (!r.ok) {
      // Not saved: the token goes back into its field, unless another is being typed there.
      const now = document.getElementById('set-jtok') as HTMLInputElement | null;
      if (now && !now.value) now.value = tok;
      toast(r.error, true);
      return;
    }
    setJira(undefined);
    S!.settings.jiraTokenSet = true;
    openSettings();
    toast(t('set.jiraSaved'));
    return;
  }
  if (el.dataset.change === 'bot-mem-nightly') { void setMemNightly(el.dataset.id ?? '', (el as unknown as HTMLInputElement).checked); return; }
  if (el.dataset.change === 'bot-mcp-tool') { void setMcpTool(el.dataset.id ?? '', el.dataset.v, el.dataset.tool, (el as unknown as HTMLInputElement).checked); return; }
  if (el.dataset.change === 'repo-skill') { void setRepoSkill(el.dataset.id ?? '', el.dataset.v ?? '', (el as unknown as HTMLInputElement).checked); return; }
  if (el.dataset.change === 'acc-kind') { ui.accKind = el.value as typeof ui.accKind; accAddError(''); syncAccRows(); }
  if (el.dataset.change === 'acc-assign') { void call('account:assign', el.dataset.id, el.value); return; }
  if (el.id === 'set-gh') el.value = hostOnly(el.value);
  // A time that does not read as one gives way to the one in use, which is what stays saved.
  if ((el.id === 'set-qfrom' || el.id === 'set-qto') && S) { el.value = typedTime(el.value, el.id === 'set-qfrom' ? S.settings.quietFrom : S.settings.quietTo); markBad(el, false); markQuiet(); }
  if (el.closest?.('#sheet')) { syncNeeds(); void saveSettingsNow(); }
}

export function windowInput(e: Event) {
  const el = e.target as HTMLInputElement;
  if (el.id === 'cmdk-q') { renderPalette(el.value); return; }
  if (el.id === 'skill-name') { skillNameTyped(el.value); return; }
  if (el.id === 'sks-name' || el.id === 'sks-md') { draftTyped(el.id, el.value); return; }
  if (el.id === 'set-qkey') markBad(el, normalizeQuickKey(el.value) === null);
  if (el.id === 'repo-port') syncPorts();
  if (el.id === 'set-qfrom' || el.id === 'set-qto') markBad(el, !!el.value.trim() && !cleanTime(el.value));
  if (el.id === 'acc-token' || el.id === 'acc-label') accAddError('');
  if (el.id === 'acc-ollama-url' || el.id === 'acc-ollama-key') ollamaForget();
  if (el.id === 'set-vol') syncSlider(el);
  if (el.classList.contains('step-v')) syncStep(el, false);
  if (el.dataset.loopCard) { loopFieldTyped(el); return; }
  if (el.id === 'set-fsize') previewFont();
  if (el.id === 'dnote-in') { const d = ui.diffDraft.get(el.dataset.wid ?? ''); if (d) d.text = el.value; }
  if (el.id === 'bh-ask') { autosize(el as unknown as HTMLTextAreaElement); askReady(el as unknown as HTMLTextAreaElement); }
  if (el.id === 'bd-name') botNameTyped(el.value);
  if (el.id === 'set-font') { markFont(el); previewFont(); void openFontPicker(el, false); }
  if (el.id === 'set-q') { ui.setQ = el.value; filterPanes(); return; }
  if (el.id === 'files-q') { ui.filesQ = el.value; ui.pages.delete('files'); ui.fileFolds.clear(); renderChatInspector(); return; }
  if (el.id === 'marks-q') { ui.marksQ = el.value; ui.pages.delete('marks'); renderChatInspector(); return; }
  if (el.closest('#sheet') && el.id !== 'set-home') saveSoon(el.matches('.step-v, .slider') ? 300 : 600);
}
