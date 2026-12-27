import { store } from './store';
import { shell } from './shell';
import { t } from './i18n';
import { loadSettings } from './settings';
import { nowIso, uid } from './util';
import { cleanScript, type ScriptInput } from '../shared/scripts';
import type { Decision, ShellRun, ShellScript } from '../shared/types';
import { scriptAnswer } from '../shared/boardAsks';

/** Saved shell scripts (shared/scripts.ts), kept with the rest of the state. */
function clean(input: Partial<ScriptInput>) {
  const r = cleanScript(input ?? {});
  if (!r.ok) throw new Error(t(r.error));
  if (r.value.repo && !store.repo(r.value.repo)) throw new Error(t('shell.err.noRepo', { name: r.value.repo }));
  return r.value;
}

export function addScript(input: Partial<ScriptInput>): string {
  const v = clean(input);
  const at = nowIso();
  const s: ShellScript = { id: uid(), ...v, createdAt: at, updatedAt: at, lastRunAt: null };
  (store.data.scripts ??= []).push(s);
  store.changed();
  return s.id;
}

export function updateScript(id: string, input: Partial<ScriptInput>) {
  const s = store.data.scripts?.find((x) => x.id === id);
  if (!s) throw new Error(t('script.err.gone'));
  const v = clean(input);
  // What the script did before says nothing about its new command.
  if (v.cmd !== s.cmd || v.repo !== s.repo) delete s.lastOkAt;
  if (v.name !== s.name || v.cmd !== s.cmd || v.repo !== s.repo) Object.assign(s, v, { updatedAt: nowIso() });
  store.changed();
}

export function removeScript(id: string) {
  if (!store.data.scripts?.some((x) => x.id === id)) return;
  store.data.scripts = store.data.scripts.filter((x) => x.id !== id);
  store.changed();
}

/**
 * A run of a saved script ended, by hand or after a merge: the last one that went well is what tells whether a merge is
 * deployed (shared/taskLine.ts). Its start counts, as a merge during the run may not be in it.
 */
export function scriptEnded(id: string, run: Pick<ShellRun, 'cmd' | 'repo' | 'code' | 'stopped' | 'startedAt'>) {
  const s = store.data.scripts?.find((x) => x.id === id);
  if (!s || run.code !== 0 || run.stopped || run.cmd !== s.cmd.trim() || run.repo !== s.repo) return;
  s.lastOkAt = run.startedAt;
  store.changed();
}

/**
 * Runs a saved script as it is stored, never a command the window sends with it: what runs is what the card shows.
 * Returns the chat item of the run.
 */
export function runScript(id: string, ask = loadSettings().shellAsk): string {
  const s = store.data.scripts?.find((x) => x.id === id);
  if (!s) throw new Error(t('script.err.gone'));
  const chatId = shell.run(s.cmd, s.repo || null, { script: s.name, ask, onEnd: (run) => scriptEnded(id, run) });
  s.lastRunAt = nowIso();
  store.changed();
  return chatId;
}

/**
 * The user answered a run_script card (T-0486): on its run option the script runs as the card showed it, and its
 * output goes to the Dispatcher as a [Shell run]; a script changed or removed since does not run.
 */
export function answerScriptCard(d: Decision, answer: string): 'run' | 'declined' | 'changed' {
  if (!d.script) return 'declined';
  const now = store.data.scripts?.find((x) => x.id === d.script!.id);
  const v = scriptAnswer(d.script, answer, d.options[0]?.label ?? '', now);
  if (v !== 'run') return v;
  try { runScript(now!.id, true); } catch { return 'changed'; }
  return v;
}
