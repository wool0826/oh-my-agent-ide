import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghHostEnv, noGitHubRemote, onGitHub, sessionHosts, signedInHosts } from '../src/shared/ghHost';

const COMPANY = 'github.company.com';
const on = (url: string, local = false) => ({ url, local });
/** GH_HOST for work in the repository: with the host in Settings, and the one the app was started with. */
const host = (repo: Parameters<typeof ghHostEnv>[1], settings = '', ambient?: string) =>
  ghHostEnv(ambient === undefined ? {} : { GH_HOST: ambient }, repo, settings).GH_HOST;

test('ghHost: a github.com repository goes to github.com with a company host in Settings', () => {
  assert.equal(host(on('https://github.com/o/r.git'), COMPANY), 'github.com');
});

test('ghHost: a company repository goes to the company host with github.com in Settings', () => {
  assert.equal(host(on(`https://${COMPANY}/o/r.git`), 'github.com'), COMPANY);
});

test('ghHost: with no host in Settings each repository still goes to its own', () => {
  assert.equal(host(on('https://github.com/o/r')), 'github.com');
  assert.equal(host(on(`git@${COMPANY}:o/r.git`)), COMPANY);
});

test('ghHost: a GH_HOST the app was started with does not win over the repository\'s host', () => {
  assert.equal(host(on('https://github.com/o/r'), '', COMPANY), 'github.com');
  assert.equal(host(on(`https://${COMPANY}/o/r`), '', 'github.com'), COMPANY);
});

test('ghHost: https and ssh remotes with a user, a port or an odd case name the same host', () => {
  for (const url of [
    `https://${COMPANY}/o/r`, `https://${COMPANY}/o/r.git/`, `https://user@${COMPANY}/o/r.git`, `https://${COMPANY}:8443/o/r.git`, 'https://GitHub.Company.com/o/r',
    `git@${COMPANY}:o/r.git`, `${COMPANY}:o/r.git`, `ssh://git@${COMPANY}/o/r.git`, `ssh://git@${COMPANY}:2222/o/r`,
  ]) assert.equal(host(on(url), 'github.com'), COMPANY, url);
  assert.equal(host(on('ssh://git@ssh.github.com:443/o/r.git'), COMPANY), 'github.com');
  assert.equal(host(on('https://www.github.com/o/r.git'), COMPANY), 'github.com', 'gh drops www. from a remote');
  assert.equal(host(on('https://ghe/o/r.git'), 'github.com'), 'ghe', 'an intranet name in https is a host');
});

test('ghHost: for an ssh alias or a remote it cannot read GH_HOST is left out, so gh finds the host itself', () => {
  for (const url of ['git@github-work:o/r.git', 'git@github.com-work:o/r.git', 'ssh://git@work/o/r.git', 'file:///srv/git/r', '']) {
    assert.equal('GH_HOST' in ghHostEnv({ GH_HOST: 'github.com' }, on(url), COMPANY), false, url);
  }
});

test('ghHost: with no repository, or a local-only one, the host in Settings is used, else the one the app was started with', () => {
  for (const repo of [null, undefined, on('', true)]) {
    assert.equal(host(repo, ` ${COMPANY} `, 'github.com'), COMPANY);
    assert.equal(host(repo, '', 'github.com'), 'github.com');
    assert.equal(host(repo), undefined);
  }
});

test('onGitHub: a company host without "github" in its name counts by Settings or by a gh sign-in, in every remote form', () => {
  for (const url of ['https://git.example.com/o/r.git', 'https://user@git.example.com:8443/o/r', 'git@git.example.com:o/r.git', 'ssh://git@git.example.com:2222/o/r.git']) {
    assert.equal(onGitHub(on(url), ' Git.Example.com '), true, url);
    assert.equal(onGitHub(on(url), '', ['github.com', 'git.example.com']), true, url);
    assert.equal(onGitHub(on(url), '', ['github.com']), false, url);
  }
});

test('onGitHub: github.com and a host with "github" in its name count with Settings empty or on another host', () => {
  for (const settings of ['', 'git.example.com']) {
    assert.equal(onGitHub(on('https://github.com/o/r'), settings), true);
    assert.equal(onGitHub(on('git@github.example.com:o/r.git'), settings), true);
  }
});

test('onGitHub: GitLab does not count, also with "github" in the repository\'s name, nor does a folder', () => {
  for (const url of ['https://gitlab.com/o/r.git', 'git@gitlab.com:o/github-tools.git', 'https://gitlab.com/group/sub/github-tools.git', 'git@gitlab.com:group/sub/github-tools.git',
    'C:/GitHub/r', 'C:\\GitHub\\r.git', '/srv/github/r.git', 'file:///srv/github/r', '']) {
    assert.equal(onGitHub(on(url), 'git.example.com', ['github.com']), false, url);
  }
  assert.equal(onGitHub(on('https://github.com/o/r', true), ''), false, 'local only');
});

test('onGitHub: an ssh alias is left to gh, one that names GitHub counts', () => {
  assert.equal(onGitHub(on('git@work:o/r.git'), 'git.example.com', ['github.com']), null);
  assert.equal(onGitHub(on('git@github-work:o/r.git'), ''), true);
});

test('signedInHosts: the hosts of gh auth status alone, nothing of the accounts', () => {
  const out = 'github.com\n  ✓ Logged in to github.com account someone (keyring)\n  - Active account: true\n  - Token: gho_****\n\ngit.example.com\r\n  X Failed to log in to git.example.com\n';
  assert.deepEqual(signedInHosts(out), ['github.com', 'git.example.com']);
  assert.deepEqual(signedInHosts('You are not logged into any GitHub hosts. To log in, run: gh auth login'), []);
});

test('noGitHubRemote: gh knows no GitHub among the remotes, unlike a call that failed', () => {
  assert.equal(noGitHubRemote('none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`'), true);
  assert.equal(noGitHubRemote('error connecting to git.example.com'), false);
});

test('ghHost: the hosts of a session are its GH_HOST, and unknown without one (T-0728)', () => {
  assert.deepEqual(sessionHosts('GitHub.com'), { named: 'github.com', folder: 'github.com' });
  assert.deepEqual(sessionHosts(' git.example.com '), { named: 'git.example.com', folder: 'git.example.com' });
  for (const none of [undefined, null, '', ' ']) assert.deepEqual(sessionHosts(none), { named: null, folder: null });
});

test('ghHost: the rest of the environment is kept and the given one is not changed', () => {
  const parent = { PATH: '/bin', GH_HOST: COMPANY };
  assert.deepEqual(ghHostEnv(parent, on('https://github.com/o/r'), ''), { PATH: '/bin', GH_HOST: 'github.com' });
  assert.deepEqual(parent, { PATH: '/bin', GH_HOST: COMPANY });
});
