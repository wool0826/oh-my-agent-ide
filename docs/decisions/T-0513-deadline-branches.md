# T-0513: Decision deadlines and merge_local_branches

Dispatcher tools, follows T-0486 (update_decision) and T-0514 (local merges by patch-id).

1. **A deadline settles the card with its default option and tells the Dispatcher as a "[Decision answer]".**
   - `request_decision` / `update_decision` take `deadline_minutes` (1 to 7 days) or `deadline_at`, and `default_option`
     (`recommended` by default). Kept on `Decision.deadline` (`option` null: the recommended one); `hit` once it settled.
   - Refused when `needs_user` is not false (left out counts as true, as for Away), on a run_script card, with no
     recommended option to fall back on, or with an option the card lacks. Checked before the card is posted, since
     Away may settle it the moment it is.
   - A card with several questions settles with its recommendations only, and only when every question has one (as Away);
     answers the user already picked stay, and the Dispatcher is told the rest were not theirs.
   - `update_decision` with only `default_option` keeps the time; one whose new options drop the default is refused.
     If an option still goes missing, the deadline is dropped at settle time and the card waits for the user.
   - The Dispatcher hears `[Decision answer] … (auto: deadline …; it is not the user's own answer.)` in a turn of its
     own (`pushUpdate` with wake, as Away's late answers). The chat line is "Deadline · question → answer"; the phone's
     settled message adds "auto: deadline" to the answer.
   - Rejected: settling through Away's `settle()` (it writes an Away run entry and needs Away on).
2. **The clock lives in main and survives restarts.**
   - `main/decisionDeadlines.ts` looks at least every 30 s and arms a timer for the next deadline; a store change with a
     sooner one re-arms it. At launch, after the PR monitor starts, a deadline that passed while the app was closed
     settles at once.
3. **The card shows a clock and the time left, nothing else.**
   - `e-clock` with "12m", "1h 30m", "5h", "2d" in the card's head, before its age; the tooltip and label give the
     clock time and the option. Ticks with the age (15 s).
   - Telegram shows "⏰ 14:30 → Alpha" in the message's meta line: a clock time, since a sent message does not tick.
4. **merge_local_branches deletes only agent/* branches whose work is all on the default branch.**
   - Deleted: no commit ahead, every commit ahead equal to one on the default branch (`git cherry`), or the branch's
     whole diff equal to one default-branch commit (patch-id, a squash merge, as T-0514 finds them). A squash-merged
     branch holds commits whose sha is not on main, but none of its changes are missing; local-only repositories are
     merged by squash, so a sha-only rule would keep every branch.
   - Kept, with why: commits not on the default branch, checked out in the main checkout or any worktree, any task on
     it still open (queued, running, waiting, paused, blocked, PR open), or git could not count its commits. A failed
     read of the worktrees or branches deletes nothing; worktrees and tasks are read again just before deleting.
   - Dry run unless `apply: true`. Nothing is deleted while the main checkout has uncommitted changes. Each delete is
     `git update-ref -d refs/heads/<branch> <sha read>`, so a branch that moved since it was read stays.
   - Refused for a repository with a remote (its branches go with their PRs).
