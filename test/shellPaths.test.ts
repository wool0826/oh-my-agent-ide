import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandPaths, hidesOption, pathsOf, searchPatterns, searchRuns, sedEditsOnly, sedReaches, steers, unsaidOption } from '../src/shared/shellPaths';
import { readShell, type Shell, type ShellPath } from '../src/shared/shellWords';

// What a command names, one function at a time (T-0603). What the rules make of whole lines is in shellReads.test.ts.

const raw = String.raw;
/** A path as `x`, or `x?` when the line does not say which. */
const show = (paths: ShellPath[]) => paths.map((p) => `${p.path}${p.live ? '?' : ''}`);
const word = (path: string, shell: Shell = 'bash') => show(pathsOf({ path, live: false }, shell));
/** What the last command of the line names. */
const named = (line: string, shell: Shell = 'bash') => show(commandPaths(readShell(line, shell).cmds.at(-1)!, shell));
const last = (line: string) => readShell(line, 'bash').cmds.at(-1)!;

test('shell paths: one word may name several files', () => {
  assert.deepEqual(word('src/a.ts'), ['src/a.ts']);
  assert.deepEqual(word('{a,../b}/c'), ['a/c', '../b/c']);
  assert.deepEqual([...new Set(word('{a,{b,c}}'))], ['a', 'b', 'c']);
  // More names than are worked out, and one the line already does not say.
  assert.deepEqual(word('{a,b}'.repeat(8)), [`${'{a,b}'.repeat(8)}?`]);
  assert.deepEqual(show(pathsOf({ path: '$D/x', live: true }, 'bash')), ['$D/x?']);
  assert.deepEqual(word('a, ../b', 'powershell'), ['a', '../b']);
});

test('shell paths: a wildcard that starts with a dot may stand for the parent or a guarded folder', () => {
  assert.ok(word('.*/x').includes('../x'));
  assert.ok(word('.g*').includes('.git'));
  assert.ok(word('sub/.?').includes('sub/..'));
  assert.deepEqual(word('src/*.ts'), ['src/*.ts']);
  assert.deepEqual(word('.eslintrc*'), ['.eslintrc*']);
});

test('shell paths: drives and providers', () => {
  assert.deepEqual(word('$PWD/a'), ['./a']);
  assert.deepEqual(word('C:x'), ['C:x?']);
  assert.deepEqual(word('C:/x'), ['C:/x']);
  assert.deepEqual(word('Temp:/x', 'powershell'), ['Temp:/x?']);
  assert.deepEqual(word(raw`Microsoft.PowerShell.Core\FileSystem::C:\x`, 'powershell'), [raw`C:\x`]);
});

test('shell paths: a sed script that only edits is told from one that writes, reads or runs', () => {
  for (const s of ['s/a/b/', 's/a/b/g', 's|a|w x|g', 's/w x/e/2p', '1,20p', '/^a/,/b$/d', '$d', 'y/ab/cd/', '/x/!d;s/a/b/', '/a/{s/b/c/;p}', '2q', 's/a\\/b/c/', '# w x\np', '1i w x', ':a;N;$!ba;s/\\n/ /g', ':a N;ba', '/a/{s/b/c/;t end};d;:end'])
    assert.equal(sedEditsOnly(s), true, s);
  for (const s of ['w x', '1w ../x', 's/a/b/w ../x', 's/a/b/gw ../x', '/a/w x', 'r x', '1e rm x', 's/a/b/e', 'p;w x', '/a/{w x\n}', 's/a/b', 'W x', '/a', ':x w y', 'bx w y', 't x e id', ': x\te id'])
    assert.equal(sedEditsOnly(s), false, s);
  assert.equal(sedReaches(last('sed -i "s/a/$B/" f')), true);
  assert.equal(sedReaches(last('sed -f x.sed f')), true);
  assert.equal(sedReaches(last("sed --exp='w ../x' f")), true);
  assert.equal(sedReaches(last("sed -i 's/a/b/' f")), false);
  assert.equal(sedReaches(last("sed --quiet 's/a/b/p' f")), false);
  assert.equal(sedReaches(last('grep w f')), false);
});

test('shell paths: a search\'s patterns are not its files', () => {
  assert.deepEqual(searchPatterns(last('grep -rn "a/../b" src')), [1]);
  assert.deepEqual(searchPatterns(last('rg -e A -e B f')), [1, 3]);
  assert.deepEqual(searchPatterns(last('rg -g "*.ts" PAT src')), [2]);
  assert.deepEqual(searchPatterns(last('grep -- -x f')), [1]);
  assert.deepEqual(searchPatterns(last('git grep -n PAT')), [2]);
  assert.deepEqual(searchPatterns(last('cat a b')), []);
  assert.deepEqual(named('grep -rn "../x" src ../y'), ['src', '../y']);
  assert.deepEqual(named('grep -f ../pats src'), ['../pats', 'src']);
  assert.deepEqual(named('rg --ignore-file=../x PAT src'), ['../x', 'src']);
  // The pattern given by an option: the first plain word is a file.
  assert.deepEqual(named('grep -ePAT ../y'), ['../y']);
  assert.deepEqual(named('grep ../x -e PAT'), ['../x']);
  assert.deepEqual(named('grep --regexp=PAT ../y'), ['../y']);
  assert.deepEqual(named('grep --reg PAT ../y'), ['../y']);
  assert.deepEqual(named('grep -rnf ../pats ../y'), ['../pats', '../y']);
  assert.deepEqual(named('grep -f../pats src'), ['../pats', 'src']);
  assert.deepEqual(named('grep --file=../pats src'), ['../pats', 'src']);
  assert.deepEqual(named('rg --files ../y'), ['../y']);
  // A letter that takes a value in one program and none in another.
  assert.deepEqual(named('grep -T PAT ../y'), ['../y']);
  assert.deepEqual(named('rg -nA3 -g "!../x" PAT ../y'), ['../y']);
  assert.deepEqual(named('grep -rn PAT -- ../y'), ['../y']);
  assert.deepEqual(named('git grep -f ../pats'), ['../pats']);
  assert.deepEqual(named('git grep -nf../pats x'), ['../pats']);
  assert.deepEqual(named('git grep -F "../x"'), []);
  assert.deepEqual(named('grep "$PAT" src'), ['src']);
  assert.equal(searchRuns(last('rg --pre ./x.sh PAT')), true);
  assert.equal(searchRuns(last('rg --pretty PAT')), false);
});

test('shell paths: the files among a command\'s arguments and in its options', () => {
  const rows: [string, string[]][] = [
    ['cp a ../b', ['a', '../b']], ['cp -t ../b a', ['../b', 'a']], ['cp -t../b a', ['../b', 'a']], ['cp --target-directory=../b a', ['../b', 'a']], ['cp a "$D"', ['a', '$D?']],
    ['cat $F', ['$F?']], ['echo ../x "$Y"', []], ['printf "%s" /etc/x', []], ['head -n 5 f', ['f']], ['head -n "$N" f', ['f']], ['mkdir -m 755 d', ['d']],
    // Options that take a value on one system and none on another.
    ['ls -T ../x', ['../x']], ['stat -f ../x', ['../x']], ['cp -S ../x a', ['../x', 'a']],
    ['find ../x -name "*.ts"', ['../x']], ['find . -newer ../y', ['.', '../y']], ['find . -fprint ../out', ['.', '../out']], ['find . -name "$N"', ['.']],
    ["sed -i 's/a/b/' ../f", ['../f']], ["sed -i -e 's/a/b/' f g", ['f', 'g']],
    ['git log --output=../x', ['../x']], ['git log --output ../x', ['../x']], ['git commit -F ../msg', ['../msg']], ['git commit -F -', []], ['git diff --no-index a ../b', ['a', '../b']],
    ['git commit -m "$MSG"', []], ['git show main:src/a.ts', []], ['git log ../x', []],
  ];
  for (const [line, want] of rows) assert.deepEqual(named(line), want, line);
  const ps: [string, string[]][] = [
    [raw`Copy-Item a ..\b`, ['a', raw`..\b`]], [raw`Copy-Item -Path a -Destination ..\b`, ['a', raw`..\b`]], [raw`Copy-Item a -Destination:..\b`, ['a', raw`..\b`]],
    [raw`Set-Content -Path f -Value ..\x`, ['f']], [raw`Set-Content f ..\x`, ['f']], [raw`Get-Content $f`, ['$f?']], [raw`Select-String 'a\..\b' f`, ['f']],
    [raw`Get-ChildItem -Recurse -Filter *.ts src`, ['src']], [raw`Get-ChildItem -ReadOnly ..\x`, [raw`..\x`]], [raw`Remove-Item a, ..\b`, ['a', raw`..\b`]],
  ];
  for (const [line, want] of ps) assert.deepEqual(named(line, 'powershell'), want, line);
});

test('shell paths: variables that turn a line to another repository or another program', () => {
  const at = (line: string, shell: Shell = 'bash') => steers(readShell(line, shell));
  for (const line of ['GIT_DIR=../o/.git git status', 'export GIT_WORK_TREE=../o; git status', 'GH_REPO=o/r gh pr view 1', 'GIT_CONFIG_COUNT=1 git status', 'env GIT_DIR=x git status']) assert.equal(at(line), 'repo', line);
  for (const line of ['PATH=./bin:$PATH git status', 'PAGER=./x.sh git log', 'LD_PRELOAD=./x.so cat f', 'LESSOPEN="|./x %s" less f']) assert.equal(at(line), 'program', line);
  for (const line of ['git status', 'CI=1 npm test', 'GIT_PAGER=cat git log', 'PAGER= git log', 'GIT_EDITOR=true git rebase --continue', 'GIT_AUTHOR_DATE=now git commit -m x', 'GH_PROMPT_DISABLED=1 gh pr view 1']) assert.equal(at(line), null, line);
  assert.equal(at('$env:GIT_DIR = "../o/.git"; git status', 'powershell'), 'repo');
});

test('shell paths: an option kept in a variable', () => {
  const at = (line: string) => hidesOption(readShell(line, 'bash'));
  assert.equal(at('O=--output=../x; git log $O'), true);
  assert.equal(at('O=--output=../x; git log'), false);
  assert.equal(at('B=main; git log $B'), false);
  assert.equal(at("X='HEAD --output=../x'; git log $X"), true);
  assert.equal(at('git log $(printf %s --output=../x)'), true);
  assert.equal(at('git log $(git merge-base a b)'), false);
  // A text that only mentions one, and a message.
  assert.equal(at('echo "--- $f"; git show $f'), false);
  assert.equal(at('M="use --x"; git commit -m "$M"'), false);
  assert.equal(at('B=$(git merge-base HEAD origin/main); echo "== git diff --stat =="; git diff --stat $B'), false);
  // An option that takes a text in one command takes none in another: here it is `-b`, `-m` and then the variable.
  for (const line of ['O=--output=../x; git diff -b $O', 'O=--output=../x; git log -m $O']) assert.equal(at(line), true, line);
  // What a here-document prints, or a list handed to xargs.
  for (const line of ['git log $(cat <<E\n--output=../x\nE\n)', 'git log $(cat <<< --output=../x)', 'echo --output=../x | xargs git log', 'xargs git log <<< --output=../x', 'for o in --output=../x; do git log $o; done'])
    assert.equal(at(line), true, line);
  for (const line of ['echo "a --b"; ls | xargs git log', 'echo a.txt | xargs git log', 'printf "%s\\n" "--- $f"; cat $f']) assert.equal(at(line), false, line);
});

test('shell paths: an option whose name the line does not say', () => {
  assert.equal(unsaidOption('--$X', true), true);
  assert.equal(unsaidOption('--out$X', true), true);
  assert.equal(unsaidOption('--{output=x,stat}', false), true);
  assert.equal(unsaidOption('{--output=x,stat}', false), true);
  // Only its value is left open, or nothing is.
  assert.equal(unsaidOption('--format=$X', true), false);
  assert.equal(unsaidOption('--include=*.{ts,tsx}', false), false);
  assert.equal(unsaidOption('--$X', false), false);
  assert.equal(unsaidOption('{a,b}', false), false);
  assert.equal(unsaidOption('$X', true), false);
  // One letter: a number as a rule (`git log -$N`), unless the caller says which letters take a value.
  assert.equal(unsaidOption('-$N', true), false);
  assert.equal(unsaidOption('-$N', true, 'tb'), true);
  assert.equal(unsaidOption('-st$N', true, 'tb'), false);
  assert.equal(unsaidOption('-i{X,Y}', false, 'tb'), true);
  assert.equal(unsaidOption('-{o../x,p}', false), true);
  // A pattern, a glob or a filter against its option.
  for (const a of ['-g*.{ts,tsx}', '-{3,}', '-{2,}x', '-Ga{1,3}', '--{2,}', '!{dist,out}/**']) assert.equal(unsaidOption(a, false), false, a);
  assert.equal(unsaidOption('-q.[]|{number,title}', false, 'Xq'), false);
  assert.equal(unsaidOption('-t{a,b}', false, 'tb'), false);
});
