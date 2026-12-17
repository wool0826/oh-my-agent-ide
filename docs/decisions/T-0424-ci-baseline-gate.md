# T-0424: CI against main's own, and the merge policy

1. **A failed check holds the merge only when main does not fail it the same way (`shared/ciBaseline.ts`).**
   - Same way: every failing test in the PR's check (node:test `✖` and TAP `not ok` lines of `gh run view --log-failed`)
     also failed on main, in the same check without its shard (`e2e (windows-latest, 2/4)` = `… 3/4`: flows move
     between shards). A job cancelled before any step (no runner) matches main's `cancelled`.
   - When unsure, it holds: no baseline, a log not read, or a failed step with no test names (build, lint, typecheck).
     Rejected: comparing failed step names, which would let any new e2e failure through while main's e2e is red.
   - Main's baseline is what its last two finished runs (pass or fail, per workflow) both failed, so a flaky failure
     seen once is not main's. Main just broke (the run before passed): nothing is main's yet, every failure holds.
   - Rejected: the latest run only (a flaky main failure would let the same flaky PR failure through).
2. **The merge gate reads one rule, `gateCi`, everywhere: the Merge button, "Merge N", the queue's step and its rows.**
   - A failed check not compared yet (its run still going) waits instead of failing; other checks still running wait.
   - Failures main has too are not sent to the Worker to fix: the repair task is.
3. **GitHub is read at a bounded pace (`main/ciGate.ts`).**
   - Main's run list: once per repository every 3 minutes, and only while a PR is failing or on a full PR round.
   - Each finished run's jobs and failed log once (kept by run and attempt, or by the PR check's job, 200 at most):
     "Re-run failed jobs" keeps the run id. A log GitHub does not give yet is read again on the next round.
   - A green PR costs no call. The merge queue keeps its 15 s tick.
4. **Main red: one repair task offered per red spell, by a Dispatcher card (recommended: create).**
   - Red: a workflow's newest finished run failed. The cause is the first failing run after the last pass (`≤` when
     no pass was in the 20 runs read). The card lists the failing flows; the Dispatcher is told what to create on
     "Create repair task".
   - No duplicates (`repairOffer`): the repository's spell is kept in the saved state with its first commit and
     whether that was its real start. A new card comes after a passing run ends it, or when another known start shows
     main was green in between unseen. A start out of the 20 runs read moves as the list slides, so it stays the same
     spell. Rejected: keying on the cause commit alone.
   - The card lists what the newest red run fails, not main's two-run baseline, which is empty when main just broke.
   - A Dispatcher card (not a Worker question), so Away settles it with the recommended option (T-0335).
   - Checked on full PR rounds for repositories with an open PR the app watches. Rejected: the automations'
     `ciFailed` watch, whose panel is being removed (T-0421), and which starts a turn per failed run.
5. **The spoken "ignore CI" becomes state: a waiver for one task's PR (until it is merged, 7 days at most) or for
   every PR until the end of today (`shared/mergePolicy.ts`).**
   - Set by the Dispatcher's `set_merge_policy` on the user's word only (the same check as `start_task`); taken off
     by the user's ✕ on the merge queue line, where each waiver shows as a chip, or by the Dispatcher.
   - Workers read it in a `Merge policy:` line of each code task message, which overrides CI wording in the prompt;
     the Dispatcher sees `[Merge policy]` under each turn while a waiver is on. No prompt rule was added (enhancement 1
     edits the prompt in parallel); the tool's description carries the rule.
   - A waiver never lets a conflict or a requested change through. A waived PR's failures are not sent to its
     Worker to fix.
   - Rejected: enforcing the policy on a Worker's own `gh pr merge` in the permission check; left for a follow-up.
6. **Badges: `Failing on main too` (warning) beside or instead of `CI failed`, and `CI waived`; each lists the checks
   in its tip.**
