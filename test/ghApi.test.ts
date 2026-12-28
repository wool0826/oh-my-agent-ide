import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ghApi, methodIn } from '../src/shared/ghApi';
import { hidesOption } from '../src/shared/shellPaths';
import { readShell } from '../src/shared/shellWords';

const api = (line: string) => {
  const l = readShell(line, 'bash');
  return ghApi(l.cmds.at(-1)!, hidesOption(l));
};
/** Method and endpoint as one text; `?` for a method the line does not say. */
const call = (line: string) => { const a = api(line); return a && `${methodIn(a) ? '?' : a.method} ${a.path}`; };

test('gh api: the method and the endpoint, wherever the options stand', () => {
  for (const [line, want] of [
    ['gh api repos/o/r', 'GET repos/o/r'],
    ['gh api /repos/o/r/?per_page=5 --paginate --jq ".[].name"', 'GET repos/o/r'],
    ['gh api https://api.github.com/repos/o/r', 'GET repos/o/r'],
    ['gh api -X PUT x', 'PUT x'], ['gh api -XPUT x', 'PUT x'], ['gh api -X=put x', 'PUT x'], ['gh api x --method=PUT', 'PUT x'], ['gh api x --method PUT', 'PUT x'],
    // `-i` takes no value, so another option may follow it in the same word.
    ['gh api -iX PUT x', 'PUT x'], ['gh api -iXPUT x', 'PUT x'], ['gh api -iX=PUT x', 'PUT x'],
    ['gh api -if a=b x', 'POST x'], ['gh api -fa=b x', 'POST x'], ['gh api --input body.json x', 'POST x'],
    // A value that looks like an option or an endpoint is neither.
    ['gh api -H "X-Y: -X PUT" x', 'GET x'], ['gh api -q .a x', 'GET x'], ['gh api -iq -XPUT x', 'GET x'],
    ['gh api {-XPUT,x}', 'PUT x'], ["gh api x -q'.[]|{number,title}'", 'GET x'], ["gh api x -q '{-1,a}'", 'GET x'],
  ]) assert.equal(call(line), want, line);
  assert.equal(api('gh pr view 7'), null);
  assert.equal(api('git api x'), null);
});

test('gh api: a method the line does not say is not taken for a read', () => {
  for (const line of ['gh api -X "$M" x', 'gh api --$O x', 'gh api -$O x', 'gh api $O x', 'gh api x $O', 'gh api x $(cat args)', 'gh api --{method=PUT,silent} x', 'echo -XPUT | xargs gh api x']) assert.equal(call(line), '? x', line);
  assert.equal(call('A="-X PUT x"; gh api $A'), '? $A');
  // xargs puts its input in the place of any word it is told, and only there.
  for (const line of ['ls | xargs -I% gh api % x', 'ls | xargs -IN gh api N x', 'ls | xargs --replace=N gh api x N', 'ls | xargs -i gh api {} x', 'ls | xargs -I% gh api -X % x']) assert.equal(call(line), '? x', line);
  assert.equal(call('ls | xargs -I% gh api repos/o/r/pulls/%'), 'GET repos/o/r/pulls/%');
  assert.equal(call('ls | xargs -IN gh api repos/o/r/pulls/N/files'), 'GET repos/o/r/pulls/N/files');
  // An endpoint in a variable, a filter or a header says nothing about the method.
  for (const line of ['gh api "$URL"', 'gh api "repos/$R/pulls" --jq "$Q"', 'gh api x -H "$H"', 'T="a --b"; gh api "repos/$R/pulls"', 'ls | xargs -I{} gh api repos/o/r/{}']) assert.match(call(line) ?? '', /^GET /, line);
});

test('gh api: the host it names, and the endpoint without a company server\'s prefix (T-0728)', () => {
  for (const [line, host, path] of [
    ['gh api repos/o/r', null, 'repos/o/r'],
    ['gh api https://api.github.com/repos/o/r', 'github.com', 'repos/o/r'],
    ['gh api https://api.github.com/graphql', 'github.com', 'graphql'],
    ['gh api https://git.example.com/api/v3/repos/o/r?a=b', 'git.example.com', 'repos/o/r'],
    ['gh api https://GIT.example.com/api/graphql', 'git.example.com', 'graphql'],
    // Another port may be another server.
    ['gh api https://git.example.com:8443/api/graphql', '?', 'graphql'],
    ['gh api https://api.acme.ghe.com/repos/o/r', 'acme.ghe.com', 'repos/o/r'],
    ['gh api https://api.example.com/api/v3/repos/o/r', 'api.example.com', 'repos/o/r'],
    ['gh api --hostname git.example.com repos/o/r', 'git.example.com', 'repos/o/r'],
    ['gh api --hostname=git.example.com repos/o/r', 'git.example.com', 'repos/o/r'],
    // A name in front of `@` is a user, not the host; a host in a variable is none that can be read.
    ['gh api https://github.com@git.example.com/api/v3/repos/o/r', 'git.example.com', 'repos/o/r'],
    ['gh api "https://$H/api/v3/repos/o/r"', '?', 'repos/o/r'],
    ['gh api --hostname "$H" repos/o/r', '?', 'repos/o/r'],
  ] as const) {
    const a = api(line);
    assert.deepEqual([a?.host, a?.path], [host, path], line);
  }
});

test('gh api: what it sends is open when the line keeps part of it elsewhere', () => {
  const open = (line: string) => api(line)?.open;
  assert.equal(open('gh api graphql -f query="{ viewer { login } }"'), false);
  assert.equal(open('gh api graphql -f query="$Q"'), true);
  assert.equal(open('gh api graphql -F query=@q.graphql'), true);
  assert.equal(open('gh api graphql --input body.json'), true);
  assert.deepEqual(api('gh api x -f a=b --raw-field=c=d -Fe=f')?.fields, ['a=b', 'c=d', 'e=f']);
});
