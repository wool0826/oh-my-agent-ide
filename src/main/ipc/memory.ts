import { handle } from './handle';
import { store } from '../store';
import { listMemory, readMemory, repoMemory, writeMemory, searchMemoryPage, syncMemory } from '../memory';
import { dispatcher } from '../agents/dispatcher';
import { createTask, assignedEvent } from '../agents/dispatcher/tasks';
import { t } from '../i18n';
import { nowIso, uid } from '../util';
import { cleanMemo } from '../../shared/memos';
import { proposeFileTidy } from '../memoryTidy';
import { PAGE } from '../../shared/paging';
import { pickLessons, repoLessons, skillMd, skillName, skillPrPrompt } from '../../shared/skillPr';

/** IDE memory and memos. */
export function registerMemoryIpc() {
  handle('memory:list', () => listMemory());
  handle('memory:read', (p: string) => readMemory(p));
  // Everything saved of a repository, for the lessons of a skill PR (T-0670).
  handle('memory:repo', (repo: string) => repoMemory(repo));
  // The Dispatcher hears of a change to its core rules or index with its next message (dispatcher/memory.ts).
  handle('memory:write', (p: string, c: string, base?: string) => writeMemory(p, c, typeof base === 'string' ? base : undefined));
  // Tidy on the Memory view (T-0393): a shorter preferences or repository note file, put in the editor to save or undo.
  handle('memory:tidy', (p: string) => proposeFileTidy(p));
  // Memos. A change to what is shared reaches the Dispatcher with its next message.
  handle('memo:add', (text: string) => {
    const clean = cleanMemo(text);
    if (!clean) return null;
    const at = nowIso();
    const memo = { id: uid(), text: clean, shared: false, createdAt: at, updatedAt: at };
    (store.data.memos ??= []).push(memo);
    store.changed();
    return memo.id;
  });
  handle('memo:update', (id: string, patch: { text?: string; shared?: boolean }) => {
    const memo = store.data.memos?.find((m) => m.id === id);
    if (!memo) return;
    const wasShared = memo.shared;
    if (patch.text !== undefined) {
      const clean = cleanMemo(patch.text);
      if (clean && clean !== memo.text) { memo.text = clean; memo.updatedAt = nowIso(); }
    }
    if (patch.shared !== undefined) memo.shared = !!patch.shared;
    store.changed();
    if (wasShared || memo.shared) dispatcher.refreshContext();
  });
  handle('memo:remove', (id: string) => {
    const memo = store.data.memos?.find((m) => m.id === id);
    if (!memo) return;
    store.data.memos = store.data.memos!.filter((m) => m.id !== id);
    store.changed();
    if (memo.shared) dispatcher.refreshContext();
  });
  handle('memory:sync', () => syncMemory());
  handle('memory:search', (q: string, offset?: number) => searchMemoryPage(q, Math.max(0, offset ?? 0), PAGE.memHits));
  handle('memory:promote', async (repoName: string) => {
    const repo = store.repo(repoName);
    if (!repo) throw new Error(t('err.noRepo', { name: repoName }));
    const notes = repoMemory(repo.name);
    // Goes to an idle Worker that knows the repository (src/shared/routing.ts), or a new one.
    const { task, worker, reused } = await createTask({
      title: t('task.promote', { name: repo.name }),
      kind: 'code',
      repo: repo.name,
      prompt: [
        `Below are notes about the ${repo.name} repository collected in IDE memory. Pick only the rules and conventions useful to anyone working in this repository and open a PR adding them to its CLAUDE.md.`,
        'Leave out personal preferences, one-off records, and anything already in CLAUDE.md. Follow the structure and tone of the existing CLAUDE.md; create one if it does not exist.',
        '',
        notes,
      ].join('\n'),
    });
    store.handout(assignedEvent(task, worker, !!reused), task.id);
    return task.id;
  });
  // The lessons the user picked go into a repository skill by the same kind of Worker task. They are matched by their
  // text in the saved notes, so a card saved or a line edited while the dialog was open cannot swap one for another.
  handle('memory:skill', async (repoName: string, rawName: string, texts: string[]) => {
    const repo = store.repo(repoName);
    if (!repo) throw new Error(t('err.noRepo', { name: repoName }));
    const name = skillName(rawName);
    const picked = pickLessons(repoLessons(repoMemory(repo.name)), texts);
    if (!name || !picked.length) throw new Error(t('err.skillPick'));
    if (picked.length < new Set(texts).size) throw new Error(t('err.skillGone'));
    const { task, worker, reused } = await createTask({
      title: t('task.skill', { name: repo.name, skill: name }),
      kind: 'code',
      repo: repo.name,
      prompt: skillPrPrompt(repo.name, name, skillMd(name, repo.name, picked)),
    });
    store.handout(assignedEvent(task, worker, !!reused), task.id);
    return task.id;
  });
}
