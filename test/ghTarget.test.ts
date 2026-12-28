import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ghVars } from '../src/main/botWatch';
import { ghTarget, listIssues } from '../src/main/repos';
import { loadSettings } from '../src/main/settings';
import { store } from '../src/main/store';
import type { Repo } from '../src/shared/types';

/**
 * Runs `fn` with a repository on `url`, another host in Settings and a gh stand-in: `repo view` answers with a repository
 * on `real` (fails when that is null), anything else with an empty list. `calls` are GH_HOST and the arguments of each.
 */
async function withRepo(url: string, real: string | null, fn: (repo: Repo, calls: () => string[]) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-target-'));
  const log = path.join(dir, 'calls.txt');
  const stub = path.join(dir, 'gh.mjs');
  fs.writeFileSync(stub, [
    "import fs from 'node:fs';",
    `fs.appendFileSync(${JSON.stringify(log)}, [process.env.GH_HOST ?? '-', ...process.argv.slice(2, 6)].join(' ') + '\\n');`,
    "if (process.argv[2] !== 'repo') process.stdout.write('[]');",
    ...(real ? [`else process.stdout.write(${JSON.stringify(JSON.stringify({ url: `https://${real}/o/r` }))});`] : ["else { process.stderr.write('no route to host'); process.exit(1); }"]),
  ].join('\n'));
  const repo = { name: 'target', url, path: dir, description: '', defaultBranch: 'main', addedAt: '' } as Repo;
  const was = { gh: process.env.OMA_GH_STUB, host: loadSettings().githubHost };
  process.env.OMA_GH_STUB = stub;
  loadSettings().githubHost = 'other.example.com';
  store.data.repos.push(repo);
  try {
    await fn(repo, () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []));
  } finally {
    if (was.gh === undefined) delete process.env.OMA_GH_STUB; else process.env.OMA_GH_STUB = was.gh;
    loadSettings().githubHost = was.host;
    store.data.repos = store.data.repos.filter((r) => r !== repo);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

test('ghTarget: a remote that names its host needs no gh call', async () => {
  await withRepo('ssh://git@ghe.example.com:2222/o/r.git', null, async (repo, calls) => {
    assert.deepEqual(await ghTarget(repo), { host: 'ghe.example.com', slug: 'o/r' });
    assert.deepEqual(calls(), []);
  });
});

test('ghTarget: for an ssh alias gh says the host once, and the issues are read there', async () => {
  await withRepo('git@ghe-work:o/r.git', 'ghe.example.com', async (_repo, calls) => {
    assert.deepEqual(await listIssues('target'), []);
    assert.deepEqual(await listIssues('target'), []);
    assert.deepEqual(calls(), ['- repo view --json url', 'ghe.example.com issue list -R ghe.example.com/o/r', 'ghe.example.com issue list -R ghe.example.com/o/r']);
  });
});

test('ghTarget: an alias gh cannot resolve is an error in its words, not a call to the alias', async () => {
  await withRepo('git@lost-work:o/r.git', null, async (_repo, calls) => {
    await assert.rejects(listIssues('target'), /no route to host/);
    assert.deepEqual(calls(), ['- repo view --json url']);
  });
});

test('ghVars: a bot\'s script gets its repository\'s host, none for an ssh alias, and the one in Settings without a repository', async () => {
  await withRepo('https://github.com/o/r', null, async () => assert.deepEqual(ghVars({ repo: 'target' }), { GH_HOST: 'github.com' }));
  await withRepo('git@github-work:o/r', null, async () => {
    assert.deepEqual(ghVars({ repo: 'target' }), {});
    assert.deepEqual(ghVars(), { GH_HOST: 'other.example.com' });
  });
});
