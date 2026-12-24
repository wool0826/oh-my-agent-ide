# T-0571: a failed update check shows as failed

1. **A check answers found, none or failed with a reason, in one shared type.**
   - `shared/checkResult.ts`: `Check<T>` with `found`, `none`, `failed(reason, cause, status)`, and the helpers
     `mapCheck`, `checkValue` and `checkText` (one line for a tool's answer or a report). It names nothing of the update,
     so the diff panel, repo_status, the Today summaries and PR comments can return it (the next task).
   - `updateCheckOf` (T-0566) now returns `Check<MainAhead>` instead of its own behind/current/failed type.
   - A failure carries a `cause` (`offline`, `http` with its status, `git`, `other`) beside the English reason: the
     window words the cause in its own language, and the reason stays whole for logs, tools and the tooltip.
   - Rejected: `null` for "failed" or throwing. Both are what let a 404 read as "up to date".

2. **The window shows a failed check only while nothing else is on the row.**
   - `shared/update.ts checkFailed`: the state is idle and a problem is recorded. Main known to be ahead, a build, a
     download or a ready update stays as it is (follows T-0566, item 2: a failed check keeps what was known).
   - No new update state: `UpdateView.problem` is added and cleared by the next check that answers, by a source change,
     and never outlives a successful check.
   - Chip: the alert icon in the danger tone, as a failed build has; its tooltip and label say "Check failed · GitHub 404".
     A press opens Settings > About like the chip's other states, where Check again is.
   - Row: "Check failed · <cause>" with the whole reason as its tooltip, and an icon-only Check again button
     (`aria-label` and tooltip). The button shows only in this state.
   - Rejected: the whole reason on the row. It is an English sentence written for the Dispatcher and too long for the
     row at narrow widths.

3. **Releases are asked without an account first, then through gh when GitHub refuses.**
   - `main/githubApi.ts askGitHub`: the anonymous request stays first, so nothing about the user is sent for a public
     repository. On 401, 403, 404 or 429 the same path is asked with `gh api` on github.com, which the app already uses
     for PRs. The app's repository is private, so the anonymous request always got 404 and a new release was never seen.
   - Without gh, or with gh signed out, the anonymous failure stands and is shown.
   - A 404 that remains is a failure ("private, or it has no release"), not "up to date": the two cannot be told apart.
   - The reading of main from GitHub uses the same helper. Changes T-0566, item 1, which rejected `gh api` there: the
     helper exists now, and a build whose commit is not in the clone had no other way to an answer.

4. **A failed check is tried again after 5, 15 and 60 minutes.**
   - `retryMinutes`: the timed check runs every six hours, so a short network drop would have stayed on screen that
     long. After three failed tries the usual timer takes over, so a lasting failure does not use up GitHub's
     anonymous limit of 60 requests an hour.

5. **Fake mode never asks GitHub for a release.**
   - With `OMA_FAKE_MAIN` and releases as the source, the e2e flow reached the real API; its 404 used to read as "Up to
     date" and now would read as failed. Fake mode answers "nothing newer", or fails the first n checks with
     `OMA_FAKE_CHECK_FAILS=<n>`.
