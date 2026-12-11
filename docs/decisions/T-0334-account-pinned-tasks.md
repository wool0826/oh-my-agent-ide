# T-0334: Account-pinned tasks and moving off a switched-off account

1. **create_task takes `account` (a label from list_accounts) and pins the task to that account; it never moves to another one** (follows 21, 72).
   - Stored as `Task.account` (the account id). Matched by label, then id, ignoring case and surrounding spaces (`shared/accountPin.ts matchAccount`), so "team-a" finds "TEAM-A" and a rename in Settings does not unpin a waiting task.
   - Refused before the task is made, so nothing is left behind: an unknown name (the error lists the accounts) and an account whose provider cannot run the task's model.
   - Routing: an idle Worker is reused only when its session is on that account (`rankWorkers`, `rerunWorker`); otherwise a new Worker opens on it (`openOn`).
   - Waiting: while the pinned account is off, off for an hour or at its usage limit, the task waits in the queue (`queueReason: 'limit'`), and the queue row, the Worker status and its log name that account (`ql.pinOff`, `q.pinOffWhy`, `log.pinOffWait`, …). `lateBind`, `startLate` and `retryQueued` check only that account.
   - A pinned limit or switch-off mid-turn never fails over (`failover` and `accountStep` skip the pick). A removed pinned account fails the task (`err.pinGone`) instead of waiting for ever.
   - Rejected: falling back to another account when the named one is busy (the task asks never to switch silently); matching a prefix or a fuzzy name (a near miss would pin the wrong account).

2. **create_task takes `model_id`, an exact id from list_accounts; list_accounts lists the accounts and the model ids.**
   - "opus 5.5" is mapped by the Dispatcher with the list (`claude-opus-5-5`), not by a parser in the app: the model list changes with each release, and the Dispatcher already maps names.
   - `model_id` was already used by presets and compare_task; it is now in the tool schema too, checked against the model list once it is read (`knownModel`).
   - list_accounts: label, provider, on / off / limit with its time, 5h and 7d use, the Workers whose session is on it, then the model ids and the defaults behind `opus` and `fable` (`accountListText`).
   - Effort keeps the `effortPerTask` rule: with it off, the result says the effort was not applied.
   - compare_task gets no `account`: its two attempts usually run on two providers, which one account cannot carry.

3. **Switching an account off moves the turns running on it now: each is stopped and resumed on another account that is on, the way a usage limit fails over** (changes 254).
   - 254 let a running turn finish on an off account; a Worker's task is usually one long turn, so the switch did not act until the task ended.
   - `accounts.setAssign` emits `switchedOff`; `workers.accountOff` calls each busy session's `relocate()`: an interrupt, then on the stopped turn's result the existing `failover()` resumes the same session (same Worker, worktree, branch and task) on `accounts.pick` with a "continue where you left off" message.
   - No account on, a pinned task, or a Codex thread: the session goes idle and the task waits (`onLimited` → `pause`); switching one on runs the existing `resumed` retry, and the reset message now covers both cases.
   - Between turns, `sessionAccountStep` now waits instead of keeping an off account for begun work when no other is on; "Switch accounts before the limit" keeps its old rule (follows T-0180).
   - Switching it on again does not move Workers back: their sessions are on the new account and only waiting work resumes.
   - Edge cases left as they are: a compaction in progress is not interrupted (it moves with the next turn); a pinned task's limit retry waits for the 2-minute backstop timer.

4. **Every account move is a line in the Worker's log: "Account A → B · why"** (follows 355).
   - Reasons: switched off, near its usage limit, usage limit, task account. Before, a move was only in the app log.
   - No new screen element: the task card's account chip changes the card's structure, so it is left to a mock-up task.

5. **Codex threads do not move between accounts.**
   - Only one ChatGPT account can be registered, and a thread stays with its account; switched off, a Codex turn is interrupted and its task waits for an account to be on.
