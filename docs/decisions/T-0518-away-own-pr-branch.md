# T-0518: Away knows the task's own PR and branch mid-turn

1. **While away, a merge whose PR is not on record yet is looked up before it goes to the user.**
   - A PR made in the same turn is recorded only when the turn ends, so `gh pr merge N` used to wait for `pr` (9 cards on 12-19, up to 2h42m).
   - When the merge waits for `pr` or `ci`, main runs `gh pr view <what the line names>` in the worktree. If that PR is open, in the task's repository, from the task's own branch and not from a fork (`branchPrOwned`), the merge goes by its checks now: passing or none merges, anything else still waits.
   - The decision shows as being decided (`away.judging`) while the lookup runs, and goes to the user if the lookup fails, as a Dispatcher judge does.
   - The PR is not written into the task mid-turn: the report still records it at the end, so nothing else (PR monitor, status) changes during the turn.
   - Rejected: reading the URL from `gh pr create` output. It misses a PR made in an earlier turn that the report did not name, and it still knows no checks.

2. **The task's own branch is its `agent/…` branch, never the default one.**
   - `gh pr merge <that branch>`, and `gh pr merge` with no PR named while that branch is checked out, count as merging its own PR. Any other branch or number does not.
   - Main reads the branch checked out at the moment of the call (one `git rev-parse`, only for lines that push or merge).
   - The branch checked out counts only in a line of one command: in `git switch x && gh pr merge` the first command may change it.
   - A line with a git option before the subcommand (`git -C ../other`, `--git-dir`) works on another checkout, so it has no own branch at all.

3. **A `--force-with-lease` push of the own branch to origin goes ahead while away; every other force push still waits.**
   - It is allowed as `git push [-u] [--force-with-lease[=B[:sha]]] [--force-if-includes] origin <B | HEAD:B | B:B | refs/heads/B>`.
   - The branch must be named. With none, the repository's push settings (`push.default`, push refspecs) decide which branches go.
   - A plain `--force` or `-f`, `+B`, another branch or remote, several branches, `--mirror`, a delete, `--no-verify` or any other option still waits. A lease cannot overwrite work that it has not fetched, and the branch is the Worker's own.
   - The force-push rule stays locked in Settings, and outside Away the card still comes as before. The bug was only that Away could not tell the branch was the task's own.
