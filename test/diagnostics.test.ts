import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticsText, hiddenHosts, redact, tailLines, redactCommand } from '../src/shared/diagnostics';

test('credentials are taken out, whatever shape they have', () => {
  const cases: [string, RegExp][] = [
    ['token sk-ant-oat01-abcdefghijklmnop in use', /sk-ant-\*\*\*/],
    ['GH_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123', /"\*\*\*"|ghp_\*\*\*/],
    ['Authorization: Bearer abc.def-ghi_jkl123', /\*\*\*/],
    ['authorization: Basic bWVAY29tcGFueS5jb206dG9r', /\*\*\*/],
    ['{"tokenEnc":"enc:AAAA////bbbb"}', /"tokenEnc":"\*\*\*"/],
    ['clone https://me:hunter2secret@github.company.com/x/y.git', /https:\/\/\*\*\*@github/],
    ['jira ATATT3xFfGF0abcdefghijklmnop=1234', /ATATT\*\*\*/],
  ];
  for (const [text, want] of cases) {
    const out = redact(text);
    assert.match(out, want, text);
    assert.doesNotMatch(out, /abcdefghijklmnop|hunter2secret|bWVAY29tcGFueS5jb206dG9r|AAAA\/\/\/\/bbbb|abc\.def-ghi_jkl123/, text);
  }
  assert.equal(redact('a plain line with a path C:\\Users\\me'), 'a plain line with a path C:\\Users\\me');
});

test('a command loses the credentials it holds, however it holds them, and nothing else (T-0646)', () => {
  const masked: [string, string][] = [
    ['npm publish --token npm_x', 'npm publish --token ***'],
    ['tool --client-secret=abc --name x', 'tool --client-secret=*** --name x'],
    ['AWS_SECRET_ACCESS_KEY=abc/d+1 aws s3 ls', 'AWS_SECRET_ACCESS_KEY=*** aws s3 ls'],
    ["MYSQL_PWD='a b' mysql", 'MYSQL_PWD=*** mysql'],
    ['$env:DB_PASSWORD = "x y"; npm start', '$env:DB_PASSWORD = ***; npm start'],
    ['mysql -u root -pS3cret db', 'mysql -u root -p*** db'],
    ['sshpass -p "a b" ssh me@host', 'sshpass -p *** ssh me@host'],
    ['docker login -u me -p hunter2 ghcr.io', 'docker login -u me -p *** ghcr.io'],
    ['echo hunter2 | docker login --password-stdin', 'echo *** | docker login --password-stdin'],
    ['curl -u me:pw https://a.example/c', 'curl -u me:*** https://a.example/c'],
    ['curl -H "Authorization: token abc def" https://x?token=zz&u=1', 'curl -H "Authorization: ***" https://x?token=***&u=1'],
    ['curl -d "{\\"password\\":\\"x y\\"}" u', 'curl -d "{\\"password\\":\\"***\\"}" u'],
    ['psql postgres://u:p@ss@db/x', 'psql postgres://***@db/x'],
    ['aws configure set aws_secret_access_key wJalrX', 'aws configure set aws_secret_access_key ***'],
    ['gh secret set FOO --body "abc"', 'gh secret set FOO --body ***'],
    ['tool AKIAABCDEFGHIJKLMNOP', 'tool ***'],
    ['tool --password "never closed', 'tool --password ***'],
  ];
  masked.push(
    ['curl -sSu admin:pw1 https://a', 'curl -sSu admin:*** https://a'],
    ['curl -sH "Cookie: session=abc" https://a', 'curl -sH "Cookie: ***" https://a'],
    ['curl "https://a?x=1&y=2" --cookie sid=abc', 'curl "https://a?x=1&y=2" --cookie ***'],
    [`curl -d '{"user":"a","pass":"it's","secret_key": "b"}' https://a`, `curl -d '{"user":"a","pass":***,"secret_key": ***}' https://a`],
    ['SECRET_KEY_BASE=abc rails s', 'SECRET_KEY_BASE=*** rails s'],
    ['docker run -e DB_PASSWORDS=abc -e TOKEN1=x -e GITHUB_PAT=y img', 'docker run -e DB_PASSWORDS=*** -e TOKEN1=*** -e GITHUB_PAT=*** img'],
    ['mongosh -u root -p pw1', 'mongosh -u root -p ***'],
    ['ConvertTo-SecureString "pw1" -AsPlainText -Force', 'ConvertTo-SecureString *** -AsPlainText -Force'],
    ['echo "bob:pw1" | chpasswd', 'echo *** | chpasswd'],
    ["echo 'a|b' | docker login --password-stdin", 'echo *** | docker login --password-stdin'],
  );
  for (const [cmd, shown] of masked) assert.equal(redactCommand(cmd), shown);
  for (const cmd of ['npx playwright test login -p chromium', 'sort -u C:/a/b.txt', 'echo start; npm test; cat pw | docker login --password-stdin', 'curl -b cookies.txt https://a', 'npm run build -- --max-tokens 5 && git push -u origin main', 'npm test -- --passWithNoTests src/a.ts', 'docker run -p 80:80 img', 'echo hi | tee out.txt', 'npm install @scope/x@1.2.3']) assert.equal(redactCommand(cmd), cmd);
});

test('the report leaves out what identifies the company and keeps what explains a failure', () => {
  const text = diagnosticsText({
    app: { version: '0.5.0', platform: 'win32', arch: 'x64', electron: '45', node: '22', fake: false },
    settings: { language: 'ko', maxWorkers: 3, githubHost: 'github.company.com', jiraUrl: 'https://company.atlassian.net', jiraEmail: 'me@company.com', memoryRemote: '', jiraTokenSet: true },
    accounts: [{ label: 'Work main', kind: 'token', provider: 'claude', plan: 'team', limited: true, lastError: null }],
    checks: [{ id: 'git', ok: true, detail: 'git version 2.47' }, { id: 'ghAuth', host: 'github.company.com', ok: false, detail: 'not logged in' }],
    counts: { workers: { idle: 2 }, tasks: { done: 5, failed: 1 }, decisionsPending: 0, repos: 2, automations: 1 },
    log: '2026-11-22 INFO boot C:/Users/jdoe/oh-my-agent-ide\n2026-11-22 WARN pr view failed https://GitHub.Company.com/pay/api/pull/3\n2026-11-22 ERROR pr view failed with token ghp_abcdefghijklmnopqrstuvwxyz0123',
    now: '2026-11-22T10:00:00.000Z',
    hide: [{ text: 'github.company.com', as: '<company-github>' }, { text: 'jdoe', as: '<user>' }, { text: 'ab', as: '<short>' }],
  });
  assert.doesNotMatch(text, /company\.com|atlassian|me@|Work main|abcdefghijklmnop/);
  assert.match(text, /version: 0\.5\.0/);
  assert.match(text, /FAIL ghAuth \(company host\): not logged in/);
  assert.match(text, /1\. claude token team limited/);
  assert.match(text, /githubHost set: true/);
  assert.match(text, /memoryRemote set: false/);
  assert.match(text, /tasks: \{"done":5,"failed":1\}/);
  assert.match(text, /ERROR pr view failed/);
  // Words that name the user or the company are replaced wherever they are, the log included; a word too short to be one is not.
  assert.match(text, /boot C:\/Users\/<user>\/oh-my-agent-ide/);
  assert.match(text, /https:\/\/<company-github>\/pay\/api\/pull\/3/);
  assert.doesNotMatch(text, /jdoe|<short>/);
});

/** The log as the report shows it, with the hosts of these repositories hidden. */
const logOf = (log: string, urls: (string | null)[], more: { text: string; as: string }[] = []) => diagnosticsText({
  app: { version: '0', platform: 'win32', arch: 'x64', electron: '', node: '', fake: false }, settings: {}, accounts: [], checks: [],
  counts: { workers: {}, tasks: {}, decisionsPending: 0, repos: 0, automations: 0 }, log, now: '', hide: [...more, ...hiddenHosts(urls)],
});

test('the report hides the hosts of registered repositories, except github.com (T-0728)', () => {
  const text = logOf('clone https://Git.Example.com/o/a and git@ssh.example.org:o/b and https://github.com/o/c', ['https://git.example.com/o/a.git', 'git@ssh.example.org:o/b.git', 'https://github.com/o/c', 'C:/work/local', '', null]);
  assert.match(text, /clone https:\/\/<repo-host>\/o\/a and git@<repo-host>:o\/b and https:\/\/github\.com\/o\/c/);
  assert.doesNotMatch(text, /example/i);
});

test('the report hides an ssh alias where it is a host, and not the same word elsewhere (T-0728)', () => {
  const text = logOf('git@work:o/r.git: Could not resolve hostname work: no such host; the work goes on', ['git@work:o/r.git']);
  assert.match(text, /git@<repo-host>:o\/r\.git: Could not resolve hostname <repo-host>: no such host; the work goes on/);
});

test('the report hides a server name without a dot in what git, ssh and the app\'s log say (T-0728)', () => {
  const lines = ['ssh: connect to host gitsrv port 22: refused', 'fatal: Could not resolve host: gitsrv', 'WARN pr states failed gitsrv HTTP 502', 'error connecting to gitsrv', 'https://gitsrv/o/r'];
  assert.doesNotMatch(logOf(lines.join('\n'), ['https://gitsrv/o/r.git']), /gitsrv/);
});

test('the report leaves no part of a longer host when a shorter one is inside it (T-0728)', () => {
  const text = logOf('https://git.example.com/o/a https://example.com/o/b', ['https://example.com/o/b', 'https://git.example.com/o/a']);
  assert.match(text, /https:\/\/<repo-host>\/o\/a https:\/\/<repo-host>\/o\/b/);
});

test('only the end of the log goes in', () => {
  assert.equal(tailLines('a\nb\nc\nd', 2), 'c\nd');
  assert.equal(tailLines('a', 5), 'a');
});
