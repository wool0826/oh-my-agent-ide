import { dialog } from 'electron';
import { handle, handleUser, type IpcContext } from './handle';
import { afterMerge } from '../afterMerge';
import { store } from '../store';
import { registerRepo, updateRepo, listIssues, cancelAddRepo } from '../repos';
import { takeOffRepo } from '../repoRemove';
import { dispatcher } from '../agents/dispatcher';
import { automations } from '../automations';
import { pollAutomationEvents } from '../prmonitor';
import { listJiraIssues, setJiraToken } from '../jira';
import { t } from '../i18n';
import { PORT_MAX, PORT_MIN } from '../../shared/runEnv';
import { repoPatch } from '../../shared/repoEdit';
import { cleanRepoSkills } from '../../shared/skills';
import { listSkills, repoSkills } from '../skills';
import type { AutoTrigger } from '../../shared/types';

/** Repositories, their issues and Jira's, and automations. */
export function registerRepoIpc(ctx: IpcContext) {
  handle('repo:issues', (name: string) => listIssues(name));
  handle('jira:issues', () => listJiraIssues());
  handle('jira:token', (token: string) => { setJiraToken(String(token ?? '')); ctx.pushState(); });
  // A new or changed event automation takes note of what is on GitHub now, so only what comes after sets it off.
  handle('auto:add', (prompt: string, trigger: AutoTrigger, maxPerDay?: number | null) => { automations.add({ prompt, trigger, maxPerDay }); void pollAutomationEvents(); });
  handle('auto:update', (id: string, prompt: string, trigger: AutoTrigger, maxPerDay?: number | null) => { automations.update(id, { prompt, trigger, maxPerDay }); void pollAutomationEvents(); });
  handle('auto:run', (id: string) => { automations.runNow(id); });
  handle('auto:toggle', (id: string, on: boolean) => { automations.setEnabled(id, on); if (on) void pollAutomationEvents(); });
  handle('repo:add', (url: string, name?: string, description?: string) => registerRepo({ url, name, description }).then((r) => { dispatcher.refreshContext(); return r; }));
  handle('repo:addCancel', () => cancelAddRepo());
  handle('repo:remove', async (name: string) => {
    const kept = await takeOffRepo(name);
    dispatcher.refreshContext();
    return kept;
  });
  handle('repo:update', (name: string, description: string, setup?: string, run?: string, ports?: { basePort: string; portStep: number }) => {
    // A base port out of range is refused here too, not only in the field (13A).
    const patch = repoPatch({ description, setup, run, ...ports });
    if (patch === 'badPort') throw new Error(t('repo.portRange', { min: PORT_MIN, max: PORT_MAX }));
    updateRepo(name, patch);
    dispatcher.refreshContext();
  });
  // Skills (T-0315): every repository's and the user's own for the composer's "/", and a repository's defaults, which
  // keep only its own skills.
  handle('skills:list', () => listSkills());
  handle('repo:skills', (name: string, skills: unknown) => {
    if (!store.repo(String(name))) return;
    updateRepo(String(name), { skills: cleanRepoSkills(skills, repoSkills(String(name))) });
    dispatcher.refreshContext();
  });
  // The after-merge script (T-0580): only the user's press in the window approves, resumes, changes or drops it.
  handleUser('afterMerge:approve', (press, repo: string, scriptId: string, shown: { cmd?: unknown; folder?: unknown }, limit: unknown) => afterMerge.approve(press, String(repo ?? ''), String(scriptId ?? ''), shown ?? {}, limit));
  handleUser('afterMerge:resume', (press, repo: string) => afterMerge.resume(press, String(repo ?? '')));
  handleUser('afterMerge:limit', (press, repo: string, limit: unknown) => afterMerge.setLimit(press, String(repo ?? ''), limit));
  handleUser('afterMerge:off', (press, repo: string) => afterMerge.off(press, String(repo ?? '')));
  handle('repo:pickFolder', async () => {
    const r = await dialog.showOpenDialog(ctx.win()!, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
}
