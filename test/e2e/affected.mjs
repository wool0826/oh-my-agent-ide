// Runs the e2e files a change calls for (T-0570, rules in test/e2e/areas.mjs): `npm run e2e:affected`. The merge queue
// runs it on what would merge, after the tests and the build; a Worker can run it before the full `npm run e2e`.
//   --base <ref>   what the change is measured from (default: OMA_E2E_BASE, then origin/main); uncommitted and staged
//                  changes count too
//   --list         print the files only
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
const cannot = (why) => { console.error(`e2e:affected could not run: ${why}`); process.exit(3); };

const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const from = git('merge-base', base, 'HEAD');
if (from.status !== 0 || !from.stdout.trim()) cannot(`no common commit with ${base}`);
// Committed since the base, staged, changed in place, and new files not yet added.
const lists = [git('diff', '--name-only', from.stdout.trim(), 'HEAD'), git('diff', '--name-only', 'HEAD'), git('diff', '--name-only', '--cached'), git('ls-files', '--others', '--exclude-standard')];
if (lists.some((l) => l.status !== 0)) cannot('git did not list the changed files');
const changed = [...new Set(lists.flatMap((l) => l.stdout.split(/\r?\n/)).map((s) => s.trim()).filter(Boolean))];

const all = fs.readdirSync(here).filter((f) => f.endsWith('.e2e.mjs') && !LEFT_OUT.includes(f)).map((f) => f.slice(0, -'.e2e.mjs'.length)).sort();
const pick = affected(changed, all);
console.log(`e2e:affected: ${changed.length} changed files since ${base} -> ${pick.all ? `all ${pick.files.length} e2e files` : pick.files.length ? pick.files.join(', ') : 'no e2e file'}`);
if (argv.includes('--list') || !pick.files.length) process.exit(0);

const build = spawnSync(process.execPath, [path.join(root, 'build.mjs')], { cwd: root, encoding: 'utf8' });
if (build.status !== 0) cannot(`the build failed\n${(build.stderr || build.stdout || '').slice(-2000)}`);
const jobs = i >= 0 ? argv.filter((_, n) => n !== i && n !== i + 1) : argv;
const run = spawnSync(process.execPath, [path.join(here, 'run.mjs'), ...jobs.filter((a) => a.startsWith('--') || /^\d+$/.test(a)), ...(pick.all ? [] : pick.files)], { cwd: root, stdio: 'inherit' });
process.exit(run.status === 0 ? 0 : run.status === 1 ? 1 : 3);
