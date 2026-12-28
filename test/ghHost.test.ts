import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghHostEnv } from '../src/shared/ghHost';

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

test('ghHost: the rest of the environment is kept and the given one is not changed', () => {
  const parent = { PATH: '/bin', GH_HOST: COMPANY };
  assert.deepEqual(ghHostEnv(parent, on('https://github.com/o/r'), ''), { PATH: '/bin', GH_HOST: 'github.com' });
  assert.deepEqual(parent, { PATH: '/bin', GH_HOST: COMPANY });
});
