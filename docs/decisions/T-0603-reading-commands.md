# T-0603: Reading a Worker's commands, and the card that asks about them

Bugs 4, 5, 12, 13, 14 and 43 of the T-0595 audit. The user decided one point: a command run with the Monitor tool goes
by the same approval rules as Bash, and its card shows the command.

1. **A path the line does not say is asked about, never guessed.**
   - A path with a variable, a substitution, another drive or too many braces counts as outside the worktree while the
     user is away (`cp a "$D/x"`, `echo hi > $F`, `cat < "$F"`). Follows T-0518 and T-0539: Away lets through only what
     it can read.
   - Rejected: working out variables set on the same line (`D=src; cp a "$D/x"`). It would be a second shell to keep
     right, and of about 51,400 command lines Workers ran in this repository only 71 are asked for that alone.
   - A variable in a text (`echo "$x"`, `git commit -m "$msg"`, a search pattern) names no file and does not ask.
2. **The paths of a command come from one module, `src/shared/shellPaths.ts`.**
   - Away, report-only tasks and the local model's "safe" level each had a list of its own, with different gaps.
   - It reads the options that name a file too (`cp -t`, `git log --output`, `grep -f`, `find -fprint`), the folder a
     command runs in (`git -C`, `env -C`), and the redirects of the whole line.
   - An option known on one system and not on another (`ls -T`, `stat -f`) counts as taking no value, so the word after
     it is still read as a path.
3. **Redirects are found by the reader of the line, not by a pattern over its text.**
   - `shellWords.ts` lists what a line writes and reads. A `>` in quotes, a here-document, `[[ … ]]` or `$(( … ))` is
     no redirect; one inside `bash -c`, `$(…)` or after a quoted line break is. The `)` of a `case` pattern ends no `$(…)`.
   - This also ends false alarms: 35 of the past lines that only read are now let through in a report-only task, and
     none is newly refused there.
   - A quote, a here-document or a `$(` that never ends counts as not read, so it asks (`ask.unread`): the shell would
     run none of the line, or the reader lost its place in it. So does a here-document that outlives its `$(…)`, whose
     text one version of bash takes for commands and another does not. 6 of the 51,500 past lines are such, all broken.
4. **A variable that turns a command to another repository or program asks.**
   - `GIT_DIR=…`, `GH_REPO=…`, `PATH=…`, `PAGER=./x.sh` and an option kept in a variable (`O=--output=../x; git log $O`).
     Those that change only names, dates, prompts or a harmless pager (`GIT_PAGER=cat`) do not.
   - An option whose name is not in the line counts the same: `--$X`, `--{output=x,stat}`, one the line prints inside `$(…)`
     or into `xargs`. What it prints for the reader (`echo "== git diff --stat =="`) does not count. A variable after one
     dash is taken for a number (`git log -$N`), but for `gh pr merge` and `gh api`.
   - `git -C .` and `git -C "$PWD"` no longer wait: only git's `-c` can run a program.
5. **A PR merge that does not name its PR is refused for a Worker whose task the merge queue can take.**
   - `gh pr merge "$PR"` may be its own PR. The refusal says to write the number in the command to merge another one.
     Follows T-0537, which refuses the merge of the own PR whatever the merge rule's switch says.
   - Rejected: a card. The user cannot tell from `$PR` which PR it is either.
   - `gh api` calls are read in one place, `src/shared/ghApi.ts`, as gh reads them (`-iX PUT` is a PUT). A method the
     line does not say counts as any method, also when `xargs -I` puts it there. A GraphQL query kept elsewhere is looked for in the whole line.
   - A `gh api` merge with only the repository in a variable still names its PR by number and goes by that number.
   - While away, such a merge waits also when the task's own PR is ready.
6. **The card shows a command whole, however long.**
   - Rejected: a higher limit with "N characters left out". The card already folds a long command to three lines with a
     button that opens it in a box that scrolls, and the end of a line is often what matters.
   - Only the record of an action that a grant let through is cut, at 1200 characters with a visible `…`: it was never
     on a card.
7. **The shell line Codex reports is unquoted as that shell would.**
   - Only `shell [-l] [-NoProfile] -c "…"` with one quoted word is taken off; any other shape is read whole, so nothing
     beside it is hidden.
8. **Known limits.**
   - What is put together only as it runs is not seen: a subcommand in a variable (`gh pr $X 7`), an alias, what a
     script does, what a file holds (`git log $(cat f)`, `gh api --input f`). Away sends those that run code to
     the judge as before.
   - `date`, `jq`, `sed -n`, `sort`, `diff` and `git fetch` still wait while away, as before this task: letting them
     through is a new rule, not a fix.
