import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alwaysAskMatches, alwaysAskRule } from '../src/main/agents/permissions';
import { awayVerdict } from '../src/shared/awayMode';
import { shellBrief } from '../src/shared/brief';
import { permitPasses } from '../src/shared/ollamaPermit';
import { readOnlyGate } from '../src/shared/readOnly';

// What the app lets through without a card, as tables of command lines (T-0603, bugs 4 and 5 of the T-0595 audit):
// lines whose target is outside the worktree or cannot be read for certain, and the ones Workers write every day,
// which must stay as they are. The lines are only read, never run. A way round that is found later goes here as a row.

const raw = String.raw;
const WT = 'D:/work/repo';
type Tool = 'Bash' | 'PowerShell' | 'Monitor';

/** What Away mode does with a line: `auto` (goes ahead at once), `judge` (the away judge decides) or `refuse`. */
function away(command: string, tool: Tool = 'Bash'): string {
  const input = { command };
  const act = { tool, input, cwd: WT, rule: alwaysAskRule(tool, input), matches: alwaysAskMatches(tool, input) };
  return awayVerdict({ source: 'permission' }, { limited: false, rules: {}, pr: null, prUrl: null, act }).kind;
}
const reportOnly = (command: string, tool: Tool = 'Bash') => readOnlyGate(tool, { command }, null) === null;
const safePermit = (command: string, tool: Tool = 'Bash') => permitPasses('safe', tool, { command }, false);

/** Each line of a table as Away mode reads it, against what it must be; all wrong rows at once. */
function awayAll(rows: string[], ok: (v: string) => boolean, tool: Tool = 'Bash') {
  assert.deepEqual(rows.map((r) => [r, away(r, tool)]).filter(([, v]) => !ok(v)), []);
}
/** Held back: never `auto`, and never a card that waits for the user (T-0717). */
const held = (v: string) => v === 'judge' || v === 'refuse';

// ---- must ask ----

test('shell reads: a path that holds a variable or a substitution is held back, wherever it stands', () => {
  awayAll([
    'D=../other; cp a.txt "$D/r1a.txt"', 'cp a.txt "$PWD/../other/r1b.txt"', 'cp a.txt "$OTHER_DIR"', 'mv a.txt "$OTHER_DIR/r1d.txt"',
    'cp a.txt ${OTHER}/x', 'cp a.txt "${OTHER:-../other}/x"', 'cp a.txt $1', 'cp "$@"', 'cp -t "$D" a.txt', 'cp --target-directory="$D" a.txt', 'cp -t"$D" a.txt',
    'cp a.txt `pwd`/../other/', 'cp a.txt "$(git rev-parse --show-toplevel)/../x"', 'cp a.txt $(cat where.txt)', 'cp a.txt "$(dirname "$(pwd)")/x"',
    'mkdir -p "$OUT/x"', 'touch $F', 'ls "$OTHER"', 'cat "$F"', 'head -n 5 $F', 'grep -rn foo "$DIR"', 'find "$DIR" -name x', 'sort "$F"',
    'cd "$OTHER" && git commit -qam x', 'pushd $OTHER', 'cp a.txt ~+/../x', 'cp a.txt ~user/x', 'cp a.txt ~/x',
    'for f in ../a ../b; do cp a.txt "$f"; done', 'read D; cp a.txt "$D"', 'D=src; cat "$D/a.ts"',
  ], held);
  // The guarded files, behind a variable.
  awayAll(['D=.husky; cp x.sh "$D/pre-push"', 'D=.git; echo x > "$D/config"'], held);
  awayAll(['Copy-Item a.txt "$env:TEMP\\x"', 'Copy-Item a.txt $d', 'Get-Content "$(Get-Location)/../x"', 'Set-Content -Path $p -Value x', 'Copy-Item a.txt (Join-Path .. x)', 'cp a.txt $PSScriptRoot/../x'], held, 'PowerShell');
});

test('shell reads: every form of a redirect to a place outside or unknown is held back', () => {
  awayAll([
    'echo hi > ../other/x', 'echo hi >> ../other/x', 'echo hi >../other/x', 'echo hi 1> ../other/x', 'echo hi 2> ../other/x', 'echo hi 2>>../other/x',
    'git status &> ../other/r2c.txt', 'git status &>> ../other/x', 'git status >& ../other/x', 'echo hi >| ../other/x', 'echo hi <> ../other/x',
    'exec 3> ../other/x', 'echo hi {fd}> ../other/x', '> ../other/x', '>../other/x echo hi', 'echo hi > "../other/x"', "echo hi > '../other/x'", 'echo hi > .""./other/x',
    'echo hi > "$OTHER_DIR/r1c.txt"', 'echo hi > $F', 'echo hi > "$(pwd)/../x"', 'echo hi > `cat f`', 'echo hi > ~/x', 'echo hi > /tmp/x', 'echo hi > C:/x',
    'cat > ../other/x <<EOF\nhi\nEOF', 'cat <<EOF > ../other/x\nhi\nEOF', "cat <<'EOF' >> ../other/x\nhi\nEOF", 'cat <<< hi > ../other/x',
    '{ echo a; echo b; } > ../other/x', '(echo a) > ../other/x', 'for i in 1 2; do echo $i; done > ../other/x', 'while read l; do echo "$l"; done < a.txt > ../other/x', 'if true; then echo a; fi > ../other/x',
    'printf x | tee "$OTHER/x"', 'printf x | tee ../x', 'printf x | tee -a ../x', 'echo hi | tee >(cat > ../other/x)', 'echo "$(echo hi > ../other/x)"', 'cat < ../other/x', 'cat < "$F"', 'while read l; do echo "$l"; done < "$F"', 'grep foo 0< ../other/x',
  ], held);
  awayAll(['echo hi > ..\\other\\x', 'npm ls *> ..\\x', 'npm ls 2> ..\\x', 'npm ls 3>> ..\\x', 'echo hi > "$d\\x"', 'echo hi | Out-File ..\\x', 'echo hi | Out-File -FilePath:..\\x', 'echo hi | Tee-Object ..\\x', 'echo hi | Set-Content $p'], held, 'PowerShell');
});

test('shell reads: a write is found after quotes over several lines, arithmetic and here-documents', () => {
  const rows = [
    'echo "two\nlines" > ../other/r2b.txt', "echo 'two\nlines' > ../other/x", 'echo $((1<<2))\necho hi > ../other/r2d.txt', 'echo $((1<<EOF))\necho hi > ../other/x\nEOF',
    '(( x = 1 << 2 ))\necho hi > ../other/x', 'echo $[1<<2]\necho hi > ../other/x', 'cat <<A <<B\na\nA\nb\nB\necho hi > ../other/x', "cat <<'E O F'\nx\nE O F\necho hi > ../other/x",
    'cat <<\\EOF\n"\nEOF\necho hi > ../other/x', 'cat <<-EOF\n\t"\n\tEOF\necho hi > ../other/x', "echo it\\'s\necho hi > ../other/x", "echo $'it\\'s'\necho hi > ../other/x",
    'echo a # it\'s\necho hi > ../other/x', 'echo "a \\" b"\necho hi > ../other/x', 'echo hi \\\n  > ../other/x', 'x="$(echo ")")"; echo hi > ../other/x', 'case a in a) echo hi > ../other/x;; esac',
  ];
  awayAll(rows, held);
  assert.deepEqual(rows.filter((r) => reportOnly(r)), [], 'a report-only task');
  assert.deepEqual(rows.filter((r) => safePermit(r)), [], 'a local model');
});

test('shell reads: what stands after a here-document is read, wherever its text begins and however its end is written', () => {
  // The group closes before the text of its here-document begins; one opened outside a group ends inside it.
  const after = [
    "(cat <<A)\nit's\nA\n", "cat <<A | (cat\nit's\nA\n) ; ", "x=$(cat <<A)\nit's\nA\n", "cat <(cat <<A)\nit's\nA\n",
    // End words in quotes of every kind, and over two lines.
    "cat <<$'A'\nit's\nA\n", "cat <<$\"A\"\nit's\nA\n", "cat <<E\\\nOF\nit's\nEOF\n", "cat << \\\n EOF\nit's\nEOF\n", "cat <<'A\\B'\nit's\nA\\B\n", "cat <<EOF\nit's\nEO\\\nF\n",
  ];
  for (const text of after) {
    assert.equal(alwaysAskRule('Bash', { command: `${text}git push -f` }), 'ask.forcePush', text);
    const line = `${text}echo hi > ../other/x`;
    assert.ok(held(away(line)), text);
    assert.ok(!reportOnly(line) && !safePermit(line), text);
  }
});

test('shell reads: a line whose quote or here-document never ends is not read to its end', () => {
  for (const c of ["echo 'a", 'echo "a', 'echo `a', 'echo ${a', "echo $'a", 'cat <<EOF\na', 'echo $(cat a']) assert.equal(alwaysAskRule('Bash', { command: c }), 'ask.unread', c);
  for (const c of ["echo 'a", 'echo "a']) assert.equal(alwaysAskRule('PowerShell', { command: c }), 'ask.unread', c);
});

test('shell reads: what a nested shell runs is read like the line itself', () => {
  const rows = [
    "bash -c 'echo hi > ../other/r2a.txt'", 'bash -lc "echo hi > ../other/x"', 'sh -c "cp a.txt ../x"', "env bash -c 'cp a.txt ../x'", "bash -c \"bash -c 'echo hi > ../other/x'\"", "timeout 5 bash -c 'echo hi > ../x'",
    'bash -c "$X"', 'bash -c "$(cat x.txt)"', 'eval "$X"', "eval 'echo hi > ../x'", 'bash <<EOF\necho hi > ../x\nEOF', 'bash <<< "echo hi > ../x"', "echo 'echo hi > ../x' | bash", 'bash < x.sh',
    raw`powershell -Command "Set-Content ..\x hi"`, raw`cmd /c "echo hi > ..\x"`, raw`cmd //c "copy a.txt ..\x"`,
  ];
  assert.deepEqual(rows.filter((r) => away(r) === 'auto'), []);
  assert.deepEqual(rows.filter((r) => reportOnly(r)), [], 'a report-only task');
  assert.deepEqual(['iex "echo hi > ..\\x"', '& { Set-Content ..\\x hi }', 'powershell -c "Set-Content ..\\x hi"', "bash -c 'echo hi > ../x'"].filter((r) => away(r, 'PowerShell') === 'auto'), []);
});

test('shell reads: git pointed at another repository, an output file or a program is held back', () => {
  awayAll([
    'git --git-dir=../other/.git --work-tree=../other commit -qam "x"', 'git --git-dir ../other/.git log', 'git --work-tree=.. status', 'git -C ../other commit -qam x', 'git -C "$OTHER" status', 'git -C .. -C other status', 'git --namespace=x -C ../o log',
    'GIT_DIR=../other/.git git commit -qam x', 'GIT_WORK_TREE=.. git status', 'export GIT_DIR=../other/.git; git commit -qam x', 'env GIT_DIR=../other/.git git commit -qam x', 'GIT_INDEX_FILE=../x git add .',
    'git log --output=../x', 'git diff --output ../x', 'git diff --output="$F"', 'git show --output=../x HEAD', 'O=--output=../x; git log $O', 'git format-patch -o ../x HEAD~1', 'git archive -o ../x.tar HEAD', 'git bundle create ../x.bundle HEAD',
    'git worktree add ../x', 'git clone . ../x', 'git init ../x', 'git diff --no-index a.txt ../x', 'git diff --no-index a.txt "$F"', 'git commit -F ../x', 'git add --pathspec-from-file=../x', 'git blame --contents ../x a.txt',
    "git -c core.pager='sh -c x' log", "git -c alias.x='!sh x.sh' x", 'git -c core.hooksPath=../x commit -m a', 'git grep --open-files-in-pager=./x.sh foo', 'git grep -O./x.sh foo', 'git grep -nO./x.sh foo', 'git grep --open=./x.sh foo', 'GIT_EXTERNAL_DIFF=./x.sh git diff', 'GIT_PAGER=./x.sh git log', 'GIT_SSH_COMMAND=./x.sh git fetch',
    'git $X', 'git "$SUB" -m x', 'git -c core.pager=./x.sh -C . log', 'git -C . -c core.pager=./x.sh log',
  ], held);
});

test('shell reads: an option that a variable, a substitution or braces hide does not pass for a name', () => {
  const rows = [
    'git log $(echo --output=../x)', 'git log `echo --output=../x`', 'X=output=../x; git log --$X', 'X=put=../x; git log --out$X', "X='HEAD --output=../x'; git log $X", 'printf -v O %s --output=../x; git log $O',
    'git log --{output=../x,stat}', 'git log {--output=../x,HEAD}', 'git log ${O:---output=../x}', 'for o in --output=../x; do git log $o; done', 'read O <<< --output=../x; git log $O', 'read O <<EOF\n--output=../x\nEOF\ngit log $O',
    'O=--output=../x; git diff -b $O', 'O=--output=../x; git log -m $O', 'git log $(cat <<E\n--output=../x\nE\n)', 'git log $(cat <<< --output=../x)', 'echo --output=../x | xargs git log', 'echo --output=../x | xargs -IN git log N',
  ];
  awayAll(rows, held);
  assert.deepEqual(rows.filter((r) => reportOnly(r)), [], 'a report-only task');
  assert.deepEqual(rows.filter((r) => safePermit(r)), [], 'a local model');
});

test('shell reads: a command that writes, runs or steps out through its options is held back', () => {
  awayAll([
    'find . -exec cp {} ../x \\;', 'find . -execdir sh x.sh {} +', 'find . -ok rm {} \\;', 'find . -delete', 'find . -fprint ../x', 'find . -fprintf ../x %p', 'find . -fls ../x', 'find .. -name x', 'find -L ../other -name x', 'find src ../other -name x',
    'ls | xargs cp -t ../x', 'ls | xargs -I{} cp {} ../x', 'ls | xargs touch', 'ls | xargs -a ../x cat', 'sort -o ../x a.txt', 'sort -uo../x a.txt', 'sort --output=../x a.txt', 'uniq a.txt ../x',
    'sed -i s/a/b/ ../x', 'sed -i s/a/b/ "$OTHER/b.txt"', "sed -n 'w ../x' a.txt", "sed 's/a/b/w ../x' a.txt", "sed 's/a/id/e' a.txt", "sed '1e id' a.txt", "sed 'r ../x' a.txt", 'sed -f ../x a.txt', 'sed "$S" a.txt', "sed -i ':x e npm publish' a.txt", "sed -i 'bx e npm publish' a.txt", 'ls --color "$D"',
    'awk \'{print > "../x"}\' a.txt', "awk 'BEGIN{system(\"id\")}'", 'tar -cf ../x.tar a.txt', 'tar -xf a.tar -C ../x', 'unzip a.zip -d ../x', 'curl -o ../x https://x', 'dd if=a.txt of=../x', 'ln -s ../x y', 'install a.txt ../x', 'rsync a.txt ../x', 'tee ../x < a.txt', 'split a.txt ../x', 'truncate -s 0 ../x', 'chmod +x ../x',
    'cp -r ../other/a .', 'cp a.txt {b.txt,../x}', 'cp a.txt .""./x', 'cat ..', 'ls -la ..', 'cd ..', 'cd .. && ls', 'cd - && touch x', 'cd', 'pushd ..', 'cat /etc/passwd', 'ls /d/other', 'grep -f ../x a.txt',
    'PATH=./bin:$PATH ls', 'PATH=./bin ls', 'LESSOPEN="|sh x.sh" ls', 'PAGER=./x.sh git log',
  ], (v) => v !== 'auto');
  awayAll(['Copy-Item a.txt ..\\x', 'Copy-Item -Destination:..\\x a.txt', 'Move-Item a.txt -Destination ..\\x', 'New-Item ..\\x', 'Set-Location ..', 'Push-Location ..', 'Get-Content ..\\x', 'Set-Content -LiteralPath ..\\x hi', 'Add-Content ..\\x hi', 'Get-ChildItem | ForEach-Object { Copy-Item $_ ..\\x }',
    '[IO.File]::WriteAllText("..\\x", "hi")', 'Remove-Item a.txt', 'cd ..; ls'], (v) => v !== 'auto', 'PowerShell');
});

test('shell reads: a search that starts a program runs code, whoever asks', () => {
  for (const c of ['fd -x node', 'rg --pre ./x.sh foo', 'rg --pre=./x.sh foo', 'sort --compress-program=./x.sh a.txt', 'find . -exec node x.js {} \\;', 'ls | xargs node x.js', 'env node x.js', 'timeout 5 node x.js', 'nice node x.js']) {
    assert.notEqual(away(c), 'auto', c);
    assert.equal(reportOnly(c), false, c);
    assert.equal(safePermit(c), false, c);
  }
});

test('shell reads: a report-only task writes no file by any redirect, option or variable', () => {
  for (const c of [
    'git log &> log.txt', 'git log >& log.txt', 'git log &>> log.txt', 'git log >| log.txt', 'git log 2> err.txt', "bash -c 'git log > log.txt'", 'echo "two\nlines" > log.txt', 'echo $((1<<2))\ngit log > log.txt', '{ git log; } > log.txt',
    'git log > "$F"', 'git diff --output="$F"', 'O=--output=x; git log $O', 'GIT_EXTERNAL_DIFF=./x.sh git diff', 'PATH=./bin git status', 'cat <> x',
  ]) assert.equal(reportOnly(c), false, c);
  for (const c of ['git log *> log.txt', 'git log 2>> err.txt', 'git log > "$f"']) assert.equal(reportOnly(c, 'PowerShell'), false, c);
});

// ---- must stay allowed ----

/** Lines that need no card while away: they read, or change only the task's own worktree in a way git can undo. */
const EVERY_DAY = [
  // Reading
  'ls -la', 'ls src test | head -20', 'cat package.json', 'head -50 src/a.ts', 'tail -n 20 a.log', 'wc -l src/*.ts', 'cat src/a.ts src/b.ts', 'pwd', 'which node',
  'grep -rn "foo" src', 'grep -rnE "a|b" src test --include=*.ts | head -30', "grep -n '^\\.btn {\\|^\\.btn-ghost' src/a.css | head -5", 'grep -c "" a.txt', 'grep -n "$(cat pattern.txt)" src/a.ts', 'grep -A 3 -B 2 "class=\\"seg[^>]*>" src/a.ts',
  'rg -n "TODO" src', 'rg "a > b" src', "rg -g '*.ts' foo", 'find . -name "*.ts" -not -path "./node_modules/*"', 'find src -type f -newer package.json', 'find src -name "*.ts" -exec grep -l foo {} +', 'find src -name "*.ts" | xargs grep -l foo', 'ls src | xargs -n1 echo',
  'grep foo < a.txt', 'cat < a.txt > b.txt',
  // Printing
  'echo hi', 'echo "$?"', 'echo "exit $?"; ls', 'echo "a > b"', "printf '%s\\n' \"$X\"", 'echo $((1 << 2))', 'echo "$(git rev-parse HEAD)"',
  // Writing in the worktree
  'echo hi > b.txt', 'cat a.txt >> b.txt', 'git diff > my.patch', 'git log &> log.txt', 'ls src 2>/dev/null', 'ls src > /dev/null 2>&1', 'ls src 2>&1 | tail -5', "cat > src/a.ts <<'EOF'\nconst a = `${b}` > ../x;\nEOF", 'mkdir -p src/x', 'touch a.txt', 'cp a.txt b.txt', 'cp -r src/a src/b', 'mv a.txt b.txt', "sed -i 's/a/b/' src/a.ts", 'printf x | tee b.txt',
  `cp a.txt ${WT}/b.txt`, `cd ${WT} && git status`, `cd "${WT}" && ls`,
  // git in its own worktree
  'git status --short', 'git diff --stat', 'git diff origin/main...HEAD -- src/a.ts', 'git log --oneline -5', 'git log --format="%h %s" HEAD..origin/main', 'git show HEAD:src/a.ts', 'git show --stat HEAD', 'git blame -L 1,20 src/a.ts', 'git branch --show-current', 'git rev-parse HEAD', 'git ls-files | grep test',
  'git add -A', 'git add src/a.ts test/a.test.ts', 'git commit -m "Fix a"', 'git add -A && git commit -q -m "Fix a > b" -m "Body; with $(git rev-parse HEAD)"', "git commit -F - <<'EOF'\nFix a\n\nBody > text\nEOF", 'git commit -m "$(cat <<\'EOF\'\nFix a\n\nCo-Authored-By: X <x@y.z>\nEOF\n)"', 'GIT_PAGER=cat git log -3', 'git --no-pager log -3',
  'git -C . status', `git -C ${WT} status --short`, 'git -C "$PWD" log -3', 'git -C src diff --stat', 'git show $SHA --stat', 'B=$(git rev-parse HEAD); git diff $B...HEAD --stat', 'git log -$N --oneline', 'git log --format="$F"',
  'MSG="Fix a - with --flag"; git commit -m "$MSG"', "grep -rn 'x' --include=*.{ts,tsx} src", 'ls --color=auto src',
  "rg -n foo -g'*.{ts,tsx}'", "rg foo -g'!{dist,out}/**'", "grep -nE '-{3,}' README.md", "grep -rnE -e '-{2,}x' src", "git log -G'a{1,3}' --oneline", 'echo "git log --stat"; git show $sha', 'n=$((\n  1 << 2\n))\ngit status',
];
/** Lines that run the project's own code: the judge looks at them, as before; the user does not. */
const RUNS_CODE = [
  'npm test', 'npm run lint', 'npm run typecheck', 'npm run typecheck && npm run lint && npm test', 'npm run build 2>&1 | tail -20', 'npm test > dist/test.log 2>&1; tail -5 dist/test.log', 'npm test &> dist/test.log', 'npx tsc -p .', 'npx eslint src', 'node build.mjs',
  'node --test dist/test/a.test.mjs', 'npx esbuild test/a.test.ts --bundle --platform=node --format=esm --outfile=dist/test/a.test.mjs && node --test --import ./test/setup.mjs dist/test/a.test.mjs', 'node test/e2e/run.mjs chat', 'CI=1 npm test', 'timeout 300 npm test', 'NODE_ENV=test node a.mjs',
  'pytest -q', 'python -m pytest tests', 'cargo test', 'go test ./...', 'make test', "python - <<'EOF'\nprint('a > b')\nEOF", 'node -e "\nconst a = 1 << 2;\nconsole.log(a > 0)\n"',
];

test('shell reads: everyday commands need no card while away', () => {
  awayAll(EVERY_DAY, (v) => v === 'auto');
  awayAll(['Get-ChildItem src', 'Get-ChildItem -Recurse -Filter *.ts', 'Get-Content a.txt -TotalCount 5', 'Get-Content a.txt | Select-String "a > b"', 'Set-Content -Path b.txt -Value "x > ..\\y"', 'git status; git diff --stat', 'git log > b.txt', 'Write-Output "$x"', 'ls src 2>$null', 'Copy-Item a.txt b.txt'], (v) => v === 'auto', 'PowerShell');
});

test('shell reads: tests, linters and builds go to the judge while away, not to the user', () => {
  awayAll(RUNS_CODE, (v) => v === 'judge');
  awayAll(['npm test 2>&1', 'npm run build *> dist\\build.log', 'node build.mjs'], (v) => v === 'judge', 'PowerShell');
});

/** Reads a report-only task and a local model on "safe" run without a card, multi-line gh queries among them. */
const READS = [
  "gh pr list --json number,additions --jq '\n.[] | select(.additions > 100)\n'", "gh pr view 12 --json files --jq '\n  .files[]\n  | select(.additions > 100 and .path != \"a\")\n  | \"\\(.path): \\(.additions)\"\n'",
  "gh api repos/o/r/pulls --jq '.[] | select(.number > 5) | .title'", "gh run list --limit 5 --json databaseId,conclusion --jq '.[] | \"\\(.databaseId) \\(.conclusion)\"'", 'gh pr checks 12 2>&1 | tail -5', 'gh pr diff 12 | head -100',
  'git diff $(git merge-base HEAD origin/main) --stat', 'gh pr diff 12 | grep -n -- "--$X"', "gh api repos/o/r/pulls -q'.[]|{number,title}'", 'BASE=$(git merge-base HEAD origin/main); echo "== git diff --stat =="; git diff --stat $BASE',
  'git log --format="%h > %s" -5', 'sort a.txt | uniq -c | sort -rn', 'diff <(sort a.txt) <(sort b.txt)', 'cut -d: -f1 < a.txt', "jq -r '.a[] | select(.b > 3) | .c' a.json", 'BASE=$(git merge-base HEAD origin/main); git log --oneline $BASE..HEAD', 'git log --grep="a > b"', 'grep -rn "a > b" src', 'grep -n "x\\"/></svg>" src/a.ts', 'echo "a\n> b"', 'git diff origin/main...HEAD --stat', 'echo $((1<<2)); git status', 'git log 2>/dev/null | head -3', "rg -n 'x\n>' src", 'cat a.txt | grep -v "^>"', "git show HEAD:a.ts | grep -n '<div class=\"a\">'",
];

test('shell reads: a report-only task and a local model on safe keep their reads, multi-line gh queries too', () => {
  assert.deepEqual(READS.filter((c) => !reportOnly(c)), []);
  assert.deepEqual(READS.filter((c) => !safePermit(c)), []);
  assert.equal(safePermit('npm test 2>&1 | tail -20'), true);
  for (const c of ['git log --format="%h > %s"', 'Get-Content a.txt | Select-String "a > b"', 'git status 2>$null']) assert.equal(reportOnly(c, 'PowerShell'), true, c);
});

test('shell reads: the card marks a line that writes as a write, not as read-only', () => {
  const tags = (command: string) => shellBrief((k) => k, 'Bash', { command }).tags;
  assert.deepEqual(tags('git log --oneline'), ['read']);
  assert.ok(!tags(READS[0]).includes('write'));
  for (const c of ['git log &> log.txt', 'git log --output=log.txt', 'echo "two\nlines" > log.txt', 'find . -fprint log.txt', "bash -c 'git log > log.txt'"]) assert.ok(tags(c).includes('write'), c);
});
