import { handle } from './handle';
import { assignedEvent, createTask } from '../agents/dispatcher/tasks';
import { closeOffer, offerToSave, writeOwnSkill } from '../agents/skillSuggest';
import { t } from '../i18n';
import { store } from '../store';
import { madeSkillPrompt, skillPath } from '../../shared/skillPr';
import { repoSkills } from '../skills';

/** The answers to a "Save as a skill?" card (T-0875). */
export function registerSkillSuggestIpc() {
  handle('skillOffer:dismiss', (id: string) => closeOffer(String(id), 'dismissed'));
  // `repo` '': the user's own skills, written here. A repository's goes in by a Worker's PR, whose task id is given back.
  handle('skillOffer:save', async (id: string, rawName: string, text: string, repoName: string) => {
    const { name, md } = offerToSave(String(id), String(rawName ?? ''), String(text ?? ''));
    if (!repoName) {
      writeOwnSkill(name, md);
      closeOffer(id, 'saved');
      return { name, task: null };
    }
    const repo = store.repo(repoName);
    if (!repo) throw new Error(t('err.noRepo', { name: repoName }));
    if (repoSkills(repo.name).some((s) => s.path.replace(/\\/g, '/').endsWith(`/${skillPath(name)}`))) throw new Error(t('err.skillThere', { name }));
    const { task, worker, reused } = await createTask({
      title: t('task.newSkill', { name: repo.name, skill: name }),
      kind: 'code', repo: repo.name,
      prompt: madeSkillPrompt(repo.name, name, md),
    });
    store.handout(assignedEvent(task, worker, !!reused), task.id);
    closeOffer(id, 'saved');
    return { name, task: task.id };
  });
}
