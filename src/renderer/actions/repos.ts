// What the Repositories view does: adding and saving a repository, issues, runs, the after-merge script, and Merge
// with the merge queue.
import { parseBasePort } from '../../shared/runEnv';
import { MERGE_SENT_MS, readyToQueue } from '../../shared/mergeQueue';
import { issueMessage } from '../../shared/issues';
import { jiraMessage } from '../../shared/jira';
import { $, call, S, t, toast, tryCall, ui } from '../ui/core';
import { go } from '../ui/history';
import { afterMergeAct, pickAfterMerge } from '../ui/afterMerge';
import { addRepo, jira, loadJira, loadPreflight, refreshRepoSkills, renderRepos } from '../ui/repos';
import { copyStatus, toggleStatus } from '../ui/status';
import { armSure, settleSure } from '../ui/sure';
import { togglePanel } from '../ui/sidebar';
import { askRepoRemove } from '../ui/workers';
import { renderAll } from '../ui/draw';

/**
 * A Merge button asks before it merges, in place: a redraw that is not forced, so a thread the user scrolled up in
 * stays where it is and the button stays under the pointer for the second click.
 */
function askMerge(key: string | null) {
  // The shared two-step ask (ui/sure.ts): it lapses, and Escape or a press elsewhere takes it back.
  if (key) armSure('merge', () => ui.mergeAsk === key, () => askMerge(null)); else settleSure('merge');
  ui.mergeAsk = key;
  renderAll();
}

/**
 * A confirmed Merge: the tasks' buttons say "In line" from now until the queue shows them (`mergeGoing`), and go back
 * to what they wait for if it refuses them or never shows them.
 */
async function sendMerge(ids: string[]) {
  const at = Date.now();
  for (const id of ids) ui.mergeSent.set(id, at);
  const done = () => { for (const id of ids) if (ui.mergeSent.get(id) === at) ui.mergeSent.delete(id); renderAll(); };
  setTimeout(done, MERGE_SENT_MS);
  askMerge(null);
  const r = await tryCall('mq:add', ids);
  if (!r.ok) { toast(r.error, true); done(); }
}

export async function reposAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    // The repository's after-merge script (ui/afterMerge.ts); "am-review" is the way there from a block in the thread.
    case 'am-pick': if (id) pickAfterMerge(el, id, renderRepos); break;
    case 'am-approve': case 'am-resume': case 'am-off': case 'am-cancel': await afterMergeAct(a, id ?? '', () => { if (ui.view === 'repo') renderRepos(); }); break;
    case 'am-review': if (id) { ui.repoAdd = false; go({ view: 'repo', repoSel: id }); renderRepos(); document.getElementById('repo-am')?.scrollIntoView({ block: 'nearest' }); } break;
    case 'issues-refresh': if (id) { ui.issues.delete(id); renderRepos(); } break;
    case 'repo-skills-refresh': if (id) refreshRepoSkills(id); break;
    case 'issue-assign': {
      const list = id ? ui.issues.get(id) : undefined;
      const issue = Array.isArray(list) ? list.find((i) => i.number === Number(el.dataset.n)) : undefined;
      if (!id || !issue) break;
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('chat:send', issueMessage(id, issue), []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); break; }
      toast(t('issue.sent', { n: issue.number }));
      go({ view: 'chat' });
      break;
    }
    case 'preflight-run': void loadPreflight(); break;
    case 'status-fold': toggleStatus(el.dataset.v ?? ''); break;
    case 'status-copy': copyStatus(el); break;
    case 'jira-refresh': void loadJira(); renderRepos(); break;
    case 'jira-assign': {
      const issue = Array.isArray(jira) ? jira.find((i) => i.key === id) : undefined;
      if (!issue) break;
      (el as HTMLButtonElement).disabled = true;
      const r = await tryCall('chat:send', jiraMessage(issue), []);
      if (!r.ok) { (el as HTMLButtonElement).disabled = false; toast(r.error, true); break; }
      toast(t('jira.sent', { key: issue.key }));
      go({ view: 'chat' });
      break;
    }
    case 'run-start': await call('run:start', id); break;
    case 'run-stop': await call('run:stop', id); break;
    case 'run-clear': await call('run:clear', id); break;
    case 'pr-merge': {
      if (!id) break;
      if (ui.mergeAsk !== id) { askMerge(id); break; }
      // Into the merge queue: with nothing ahead of it and the base in its branch, it is merged at once.
      await sendMerge([id]);
      break;
    }
    case 'pr-merge-all': {
      if (ui.mergeAsk !== '*') { askMerge('*'); break; }
      // One after another, each on the base the one before it left (shared/mergeQueue.ts).
      await sendMerge(readyToQueue(S!.tasks, S!.mergeQueue).map((x) => x.id));
      break;
    }
    case 'mq-remove': if (id) await call('mq:remove', id); break;
    case 'mq-again': if (id) await call('mq:add', [id]); break;
    case 'mq-unwaive': await call('mq:unwaive', el.dataset.v ?? 'today', id || undefined); break;
    case 'repo-select': if (!ui.repoAdding) ui.repoAdd = false; go({ repoSel: id }); renderRepos(); break;
    case 'repo-add-open': ui.repoAdd = true; ui.repoAddError = ''; renderRepos(); $('#repo-add-url').focus(); break;
    // The first-run step: the Repositories view with its add form open, in a right sidebar that shows.
    case 'setup-repo':
      ui.repoAdd = true; ui.repoAddError = '';
      go({ view: 'repo' });
      if (ui.insMin) togglePanel('ins');
      renderRepos(); $('#repo-add-url').focus(); break;
    case 'repo-add-cancel':
      // During a clone, Cancel stops it; the form stays with what was typed.
      if (ui.repoAdding) { await call('repo:addCancel'); break; }
      ui.repoAdd = false; renderRepos(); break;
    case 'repo-add-pick': {
      const p = await call<string | null>('repo:pickFolder');
      if (p) { $<HTMLInputElement>('#repo-add-url').value = p; $<HTMLInputElement>('#repo-add-url').focus(); }
      break;
    }
    case 'repo-add': await addRepo(); break;
    case 'repo-save': {
      const port = $<HTMLInputElement>('#repo-port');
      if (parseBasePort(port.value) === 'bad') { port.focus(); break; }
      const r = await tryCall('repo:update', id, $<HTMLTextAreaElement>('#repo-desc').value, $<HTMLTextAreaElement>('#repo-setup').value, $<HTMLTextAreaElement>('#repo-run').value, { basePort: port.value, portStep: Number($<HTMLInputElement>('#repo-step').value) });
      toast(r.ok ? t('toast.descSaved') : r.error, !r.ok);
      break;
    }
    case 'repo-remove': askRepoRemove(id); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}
