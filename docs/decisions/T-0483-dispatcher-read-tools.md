# T-0483: Dispatcher read tools (read_result, repo_status, predict_overlap)

1. **read_result reads the report from the Worker's log, not from the task.**
   - A task keeps only its RESULT line (`summary`); the whole report is the Worker's message in its log. It is the
     last Worker message with a RESULT line between the "[Task T-xxxx]" message that handed the task over and one for
     another task, so review and CI rounds count and the latest wins (shared/taskReport.ts).
   - The log is read back 500 lines at a time, at most 20 pages, until the report is found.
   - Pages of 12 000 characters, ended at a line end when one is near; the FILE:/LINK: lines are on every page.
   - Rejected: storing the full report on the task (a state field for every task, for a rare read).

2. **repo_status fetches origin first and reads the default branch from origin/<default>.**
   - Merges happen on GitHub, so the local default branch can be behind; it is shown only when it differs.
     Local-only repositories read the local default branch. A failed fetch is said, and the old refs are used.
   - agent/* branches whose task's PR is merged are left out without a git call: a squash merge leaves their commits
     "ahead". Branches with no commits ahead are left out. At most 60 are counted with git; the rest are counted only.
   - Open PRs come from `gh pr list` only for GitHub remotes; a gh failure is one line, not an error.

3. **predict_overlap ranks overlaps as files, likely or area, and suggests a chain only for files.**
   - files: the other task's branch already changes them, or the same UI parts (shared/uiOverlap.ts);
     likely: its prompt or scope names them; area: the same folder or two shared target words.
   - Follows T-0427 and the create_task overlap note (shared/overlap.ts), which see only changed files; this also
     reads queued tasks' prompts. Nothing is blocked; the Dispatcher prompt's rule 19 says when to call it.
   - Rejected: keyword-only matching as a reason to chain (too noisy in a repository where most work is in src/shared).
