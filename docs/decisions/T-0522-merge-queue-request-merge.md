# T-0522: Workers ask the app's merge queue to merge (request_merge)

1. **A Worker never merges itself: it calls `request_merge`, and its PR joins the merge queue of decision 210.**
   - Chosen: a Worker tool `request_merge` (no arguments). It finds the task's open PR from its branch (`gh pr view <branch>`, owned by the task as `branchPrOwned` says), refuses uncommitted work or a HEAD the PR does not have yet, records the PR on the task, and puts it at the back of the queue. The Worker, Dispatcher, merge-policy, revert and local-only task lines now say to call it instead of `gh pr merge` or `git merge`.
   - Why: on 12-19, 16 approval cards (fetch, rebase, force push, merge) came in 7 minutes as parallel Workers merged, and 25 tasks were chained only to avoid conflicts. One queue in the app merges one at a time with no card.
   - Kept: the user's rule that finished work is squash-merged automatically once tests and build pass, the queue's CI rules (follows T-0424, T-0438) and its screen check (T-0427). Away still lets a Worker's own `gh pr merge` through (T-0518) for tasks written before this.
   - Rejected: a separate queue for Worker requests (two queues could merge at once); a Dispatcher tool to add PRs (the Worker knows when its work is ready).

2. **A merge its Worker asked for waits while that Worker's turn goes on; the ones behind it go first.**
   - The call comes in the middle of the turn, and the report ends it. The entry keeps its place (`requested`), is skipped by `headEntry` while its task is running, waiting, paused, queued or blocked, and has its turn again as soon as the turn ends.
   - Rejected: treating it as "its Worker is working on it" and taking it out (it would leave at once), or holding the whole queue behind it.
   - Asked again while in line it keeps its place; asked again after it left (fixed) it goes to the back.
   - Held by a new turn (a review comment, a direct chat), it goes back to waiting, so the clock of the phase it was in does not run out meanwhile.
   - A turn that fails or is stopped after the call takes its merge out of the queue: the work may not be what it asked to merge.

3. **Before the merge the queue runs the repository's tests and build on what would merge.**
   - Chosen: the `typecheck`, `lint`, `test` and `build` npm scripts the checkout has, in that order, in a scratch worktree at the PR head the queue read (its base is in it once it is not behind), with the main checkout's `node_modules` linked. Each head is tested once; a new head (the base taken in, a fix pushed) is tested again. After the checks pass and before the screen check.
   - A repository whose main checkout has none of those scripts runs nothing (as with no CI, T-0438).
   - e2e is left out: it takes long, and the screen check covers the look.
   - A failure on a head whose `package-lock.json` differs from the main checkout's counts as `testsError`, not as the branch's failure: the linked `node_modules` may not have its dependencies.
   - Each app process has its own scratch folder, and a sweep removes only its own leftovers and those of processes that ended, so a test run inside a scratch worktree or a second app is not cut off.
   - A failure leaves the queue as `tests`, and its Worker gets the command and the last 40 lines of its output as a follow-up message, with "call request_merge again" at the end. A run that cannot start or finish in 20 minutes leaves as `testsError` and is not handed to the Worker (it is the app's environment, not the branch).
   - Rejected: testing only when the queue changed the branch. The Worker's own run cannot be checked, and the merge-policy line says the local tests are the only gate.

4. **A local-only repository's branch is merged into its default branch the same way.**
   - Chosen: the branch is squashed onto the default branch's tip in a scratch worktree (`git merge --squash`). A conflict leaves as `conflict` and goes back to the Worker ("merge the default branch in, do not rebase"). Then the tests and build run there and the squash is committed with the repository's own git identity. Last, the default branch moves to that commit:
     - by `git merge --ff-only` in the checkout that has it, only while that checkout has no uncommitted changes to tracked files;
     - or by `update-ref` from the tested base when no checkout has it.
   - Then the task records the commit as its merge (`mergeCommit`, as T-0514's detection would).
   - If the default branch moved meanwhile, it is squashed and tested again, 3 times at most (`baseMoved`).
   - The squash commit ends with a `Task: T-xxxx` line, so after a restart between the move and the record the queue finds it on the tip and records it.
   - The entry has no PR URL. Its branch names it in the queue rows, and it can be put back from its row like a PR.

5. **The queue shows where PR state already shows; no new screen.**
   - A new phase "Running tests" on the PR's merge button and in the queue rows above the Workers, and two new reasons to leave ("tests failed, sent to its Worker", "tests could not run").
