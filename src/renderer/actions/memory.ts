// What the Memory view does: its files, tidying, promoting a lesson and the skill PR dialog.
import { $, call, S, t, toast, tryCall, ui } from '../ui/core';
import { go, readMemFile } from '../ui/history';
import { loadMemory, renderMemory, tidyMemFile, undoTidy } from '../ui/memory';
import { closeSkillPr, openSkillPr, skillGo } from '../ui/skillPr';

export async function memoryAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'reveal-memory': await call('open:path', `${S!.settings.home}/memory`); break;
    case 'reveal-claude': if (ui.claude) await call('open:path', ui.claude.home); break;
    // Picking the open file again reads it again (a Worker may have changed it).
    // Edits not saved yet are kept: the file is not read over them.
    case 'mem-select': if (ui.memSel !== id) go({ memSel: id }); else if (!ui.memDirty) void readMemFile(id); break;
    case 'mem-sync': await call('memory:sync'); break;
    case 'mem-tidy': await tidyMemFile(); break;
    case 'mem-untidy': undoTidy(); break;
    case 'mem-save': {
      const path = ui.memSel;
      // Not before the file came: the empty editor is not its text.
      if (!path || !ui.memLoaded) return;
      const saved = ui.memText = $<HTMLTextAreaElement>('#mem-edit').value;
      const r = await tryCall<string>('memory:write', path, saved, ui.memBase);
      // Not saved: what was typed stays an edit, to save again.
      if (!r.ok) { toast(r.error, true); break; }
      if (ui.memSel === path) {
        // The editor shows what was written, with what came into the file meanwhile. What was typed while it was being
        // written stays an edit, of the text it was typed on.
        ui.memBase = ui.memText === saved ? r.v : saved;
        if (ui.memText === saved) { ui.memText = r.v; ui.memDirty = false; ui.memTidy = null; }
        // At once: a key pressed before the editor has the new text would make an edit of the old one.
        renderMemory();
      }
      toast(t('toast.memSaved'));
      void loadMemory();
      break;
    }
    case 'mem-promote': {
      if (!S!.repos.some((r) => r.name === id)) { toast(t('err.noRepo', { name: id }), true); return; }
      const tid = await call<string>('memory:promote', id);
      if (tid) toast(t('toast.promoted', { id: tid }));
      break;
    }
    case 'mem-skill': {
      if (!S!.repos.some((r) => r.name === id)) { toast(t('err.noRepo', { name: id }), true); return; }
      await openSkillPr(id);
      break;
    }
    case 'skill-go': void skillGo(); break;
    case 'skill-close': closeSkillPr(); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}
