// What the repository view and the Dispatcher's repo_settings may change of a repository (T-0881), cleaned the same way.
import { redactCommand } from './diagnostics';
import { parseBasePort, portStep } from './runEnv';
import type { Repo } from './types';

/** The fields as they were typed or sent; one left out stays as it is. */
export interface RepoEdit { description?: string; setup?: string; run?: string; /** '' for none. */ basePort?: string; portStep?: number }

type RepoPatch = Partial<Pick<Repo, 'description' | 'setup' | 'run' | 'basePort' | 'portStep'>>;

/** The change to store, or 'badPort' when the base port is no usable port (runEnv.ts). */
export function repoPatch(e: RepoEdit): RepoPatch | 'badPort' {
  const base = e.basePort === undefined ? undefined : parseBasePort(e.basePort);
  if (base === 'bad') return 'badPort';
  return {
    ...(e.description === undefined ? {} : { description: e.description }),
    ...(e.setup === undefined ? {} : { setup: e.setup.trim() }),
    ...(e.run === undefined ? {} : { run: e.run.trim() }),
    ...(base === undefined ? {} : { basePort: base ?? undefined }),
    ...(e.portStep === undefined ? {} : { portStep: portStep({ portStep: e.portStep }) }),
  };
}

type Shown = Pick<Repo, 'name' | 'description' | 'setup' | 'run' | 'basePort' | 'portStep' | 'skills'>;

/** A command under its field, with anything that looks like a credential hidden. */
const cmd = (s: string | undefined) => (s?.trim() ? `\n${redactCommand(s.trim()).split('\n').map((l) => `    ${l}`).join('\n')}` : ' (none)');

/** A repository's settings as repo_settings lists them. */
export function repoSettingsText(r: Shown): string {
  return [
    `- ${r.name}`,
    `  description: ${r.description || '(none)'}`,
    `  setup:${cmd(r.setup)}`,
    `  run:${cmd(r.run)}`,
    `  base_port: ${r.basePort ?? '(none)'}, port_step: ${portStep(r)}`,
    `  default_skills: ${r.skills?.join(', ') || '(none)'}`,
  ].join('\n');
}
