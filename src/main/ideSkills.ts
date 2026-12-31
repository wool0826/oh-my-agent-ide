import { IDE_SKILLS, ideSkillNote, ideSkillOf } from '../shared/ideSkills';
import { t } from './i18n';
import { log } from './log';
import { backupMemory } from './memoryBackup';
import { paths } from './paths';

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
  return ideSkillNote(name, { memory: paths().memory, backup });
}
