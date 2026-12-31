import { IDE_SKILLS, ideCardText, ideSkillNote, ideSkillOf, isIdeSkill } from '../shared/ideSkills';
import { boardLines } from '../shared/ideSkills/status';
import type { Decision } from '../shared/types';
import { decisionName } from '../shared/workerState';
import { t } from './i18n';
import { log } from './log';
import { backupMemory, newestBackup } from './memoryBackup';
import { paths } from './paths';
import { store } from './store';

/**
 * The instructions of the app's command a message runs (shared/ideSkills.ts), its copy of the memory folder made; '' for
 * another message. Throws when the copy fails: the command must not start then.
 */
export function startIdeSkill(text: string): string {
  const name = ideSkillOf(text);
  if (!name) return '';
  let backup = '';
  if (IDE_SKILLS[name].backsUp) {
    try { backup = backupMemory(); } catch (e) {
      log.warn('memory backup', (e as Error).message);
      throw new Error(t('mem.err.backup', { msg: (e as Error).message }), { cause: e });
    }
  }
  const board = name === 'status' ? boardLines(store.data.decisions, store.data.mergeQueue ?? [], decisionName) : [];
  return ideSkillNote(name, { memory: paths().memory, backup, board });
}

/** What a card posted for a command keeps (`ide_command` of request_decision): its name and the copy made for it. */
export function ideCardOf(name: string | undefined): Decision['ideCommand'] {
  return name && isIdeSkill(name) ? { name, backup: newestBackup() } : null;
}

/** Said with the answer to a command's card; '' for any other card. */
export function ideCardNote(d: Pick<Decision, 'ideCommand' | 'detail'>): string {
  const c = d.ideCommand;
  return c && isIdeSkill(c.name) ? ideCardText(c.name, { memory: paths().memory, backup: c.backup, board: [] }, d.detail) : '';
}
