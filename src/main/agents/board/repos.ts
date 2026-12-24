// The Dispatcher's board tools for repositories: list, register, git status, local branches, overlaps (split from dispatcher.ts, T-0523).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { registerRepo } from '../../repos';
import { remoteRefusal } from '../../../shared/remoteChat';
import { t } from '../../i18n';
import { forecastOverlaps, forecastQuery, forecastText, repoRelative } from '../../../shared/overlapForecast';
import { repoStatus } from '../../repoStatus';
import { cleanLocalBranches } from '../../localBranches';
import { repoSkillsLine } from '../../../shared/skills';
import { repoSkills } from '../../skills';
import { ok, fail } from './reply';
import { repoLine } from '../dispatcher/prompt';
import type { Dispatcher } from '../dispatcher';

export function reposTools(d: Dispatcher) {
  return [
    tool('list_repos', 'List registered repositories and their descriptions.', {}, async () => {
      const rs = store.data.repos;
      // With each repository's skills, so a fitting one can go in create_task's skills (decision 357).
      return ok(rs.length ? rs.map((r) => repoLine(r) + repoSkillsLine(repoSkills(r.name), r.skills)).join('\n') : 'No repositories are registered.');
    }),
    tool('register_repo', 'Clone and register a repository. url is a git URL, "org/name" (company GitHub), or an existing local folder (a git repository with at least one commit; one with no remote is registered as local only).', {
      url: z.string(),
      name: z.string().optional().describe('Short name. Derived from the URL if omitted.'),
      description: z.string().optional().describe('What the repository is responsible for. Used to route tasks.'),
    }, async (a) => {
      const no = remoteRefusal('register_repo', d.remoteTurn);
      if (no) return fail(no);
      try {
        store.event(t('ev.cloning', { name: a.name ?? a.url }), { k: 'cloning', title: a.name ?? a.url });
        const r = await registerRepo(a);
        store.event(t(r.local ? 'ev.registeredLocal' : 'ev.registered', { name: r.name, path: r.path }), { k: 'registered', title: r.name, alt: !!r.local });
        return ok(`Registered: ${repoLine(r)}\nPath: ${r.path}`);
      } catch (e) {
        return fail(`Registration failed: ${(e as Error).message}`);
      }
    }),
    tool('repo_status', 'Where a registered repository stands, read from git just now: its default branch head (hash, subject, date) and latest commits, the task branches (agent/* and the names Workers gave them) not merged into it with their tasks and commits ahead and behind, whether its main checkout is clean, and open PRs (GitHub). Works for local-only repositories too. Use it to confirm a merge landed, or before handing out work on a branch.', {
      repo: z.string().describe('Repository name'),
    }, async (a) => {
      const r = store.repo(a.repo);
      if (!r) return fail(`No registered repository named "${a.repo}". Registered: ${store.data.repos.map((x) => x.name).join(', ') || 'none'}.`);
      try {
        return ok(await repoStatus(r, store.data.tasks));
      } catch (e) {
        return fail(`Could not read ${r.name}: ${(e as Error).message}`);
      }
    }),
    tool('merge_local_branches', 'Clean up a local-only repository (no remote): list its task branches (agent/* and those recorded for a task, never a branch the user made), and delete the ones whose work is all on the default branch (every commit there, or the whole change landed as one squash commit). A dry run unless apply is true. Never deletes a branch with any change not on the default branch, one checked out in a worktree or the main checkout, or one whose task is still open: those are listed as kept, with why. Does nothing while the main checkout has uncommitted changes.', {
      repo: z.string().describe('Repository name'),
      apply: z.boolean().optional().describe('true deletes the merged branches; left out, only lists what would be deleted and kept'),
    }, async (a) => {
      const r = store.repo(a.repo);
      if (!r) return fail(`No registered repository named "${a.repo}". Registered: ${store.data.repos.map((x) => x.name).join(', ') || 'none'}.`);
      try {
        const text = await cleanLocalBranches(r, store.data.tasks, a.apply === true);
        if (a.apply) d.acted();
        return ok(text);
      } catch (e) {
        return fail(`Could not read ${r.name}: ${(e as Error).message}`);
      }
    }),
    tool('predict_overlap', 'Before handing out work on a repository, see which of its running or waiting tasks touch, or are likely to touch, the same files or parts of the look: from their branches\' changes so far, the files their prompt and scope name, and the UI parts their branches change. Ends with a suggestion: run in parallel, or chain with after_task_id. Pass files, a task_id (a queued task to check), or a description of the work; any mix.', {
      repo: z.string().describe('Repository name'),
      files: z.array(z.string()).optional().describe('Repository paths or file names the work will change'),
      task_id: z.string().optional().describe('A task to check against the others, such as one still queued'),
      description: z.string().optional().describe('The work in words, with the files and areas it names'),
    }, async (a) => {
      if (!store.repo(a.repo)) return fail(`No registered repository named "${a.repo}". Registered: ${store.data.repos.map((x) => x.name).join(', ') || 'none'}.`);
      const task = a.task_id ? store.task(a.task_id) : null;
      if (a.task_id && !task) return fail(`No such task: ${a.task_id}`);
      if (task && task.repo !== a.repo) return fail(`${task.id} is a task of ${task.repo ?? 'no repository'}, not ${a.repo}.`);
      // Absolute paths in the repository or a Worker's worktree of it count as its paths.
      const roots = [store.repo(a.repo)!.path, ...store.data.workers.filter((w) => w.repo === a.repo).map((w) => w.cwd)];
      const files = a.files?.map((f) => repoRelative(f, roots));
      const q = forecastQuery(a.repo, { files, description: a.description, task });
      return ok(forecastText(q, forecastOverlaps(q, store.data.tasks), store.data.tasks));
    }),
  ];
}
