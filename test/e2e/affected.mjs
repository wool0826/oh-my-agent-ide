// Runs the e2e files a change calls for (T-0570, rules in test/e2e/areas.mjs): `npm run e2e:affected`. The merge queue
// runs it on what would merge, after the tests and the build; a Worker can run it before the full `npm run e2e`.
//   --base <ref>   what the change is measured from (default: OMA_E2E_BASE, then origin/main); uncommitted and staged
//                  changes count too
//   --list         print the files only
// The merge queue's run goes first on the PC's e2e slots, and a run cut off before its end (the queue's time limit) is
// carried on by the next run of the same tree: the files that passed are not run again (rules in test/e2e/pool.mjs).
// Ends with 0 when they passed or there is nothing to run, 1 when a flow failed, and 3 when it could not run them
// (git gave no list, the build failed): the queue hands a 1 to the PR's Worker and holds the PR on anything else.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { affected } from './areas.mjs';
import { LEFT_OUT } from './pool.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const argv = process.argv.slice(2);
const i = argv.indexOf('--base');
const base = (i >= 0 ? argv[i + 1] : process.env.OMA_E2E_BASE) || 'origin/main';
// The reason is the last line said: the queue's card shows that line.
const cannot = (why, more = '') => { if (more.trim()) console.error(more.trim()); console.error(`e2e:affected could not run: ${why}`); process.exit(3); };
// A fault of this script is not a failed flow.
process.on('uncaughtException', (e) => cannot(String(e?.message ?? e).split('\n')[0], e?.stack ?? ''));

// Paths as they are (no quoting of other alphabets), and a moved file under both its names: its old area still runs.
const git = (...args) => spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, encoding: 'utf8' });
const from = git('merge-base', base, 'HEAD');
if (from.status !== 0 || !from.stdout.trim()) cannot(`no common commit with ${base}`);
// Committed since the base, staged, changed in place, and new files not yet added.
const lists = [git('diff', '--name-only', '--no-renames', from.stdout.trim(), 'HEAD'), git('diff', '--name-only', '--no-renames', 'HEAD'), git('diff', '--name-only', '--no-renames', '--cached'), git('ls-files', '--others', '--exclude-standard')];
if (lists.some((l) => l.status !== 0)) cannot('git did not list the changed files');
const changed = [...new Set(lists.flatMap((l) => l.stdout.split(/\r?\n/)).map((s) => s.trim()).filter(Boolean))];

const all = fs.readdirSync(here).filter((f) => f.endsWith('.e2e.mjs') && !LEFT_OUT.includes(f)).map((f) => f.slice(0, -'.e2e.mjs'.length)).sort();
const pick = affected(changed, all);
console.log(`e2e:affected: ${changed.length} changed files since ${base} -> ${pick.all ? `all ${pick.files.length} e2e files` : pick.files.length ? pick.files.join(', ') : 'no e2e file'}`);
if (argv.includes('--list') || !pick.files.length) process.exit(0);

const build = spawnSync(process.execPath, [path.join(root, 'build.mjs')], { cwd: root, encoding: 'utf8' });
if (build.status !== 0) cannot('the build failed', (build.stderr || build.stdout || '').slice(-2000));
const jobs = i >= 0 ? argv.filter((_, n) => n !== i && n !== i + 1) : argv;
// The merge queue's run (it sets CI and the base, main/mergeTests.ts) goes before the Workers' own runs on this PC: every
// merge waits for it, and it has a time limit (T-0699).
const first = process.env.CI === '1' && !!process.env.OMA_E2E_BASE;
// A checkout with nothing uncommitted is one tree: what passed in a run of it that was cut off is not run again.
const tree = lists.slice(1).every((l) => !l.stdout.trim()) ? git('rev-parse', 'HEAD^{tree}').stdout.trim() : '';
const more = [...(first ? ['--first'] : []), ...(/^[0-9a-f]{40,64}$/.test(tree) ? [`--carry=${tree}`] : [])];
const run = spawnSync(process.execPath, [path.join(here, 'run.mjs'), ...more, ...jobs.filter((a) => a.startsWith('--') || /^\d+$/.test(a)), ...(pick.all ? [] : pick.files)], { cwd: root, stdio: 'inherit' });
process.exit(run.status === 0 ? 0 : run.status === 1 ? 1 : 3);
