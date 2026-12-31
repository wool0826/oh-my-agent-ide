---
name: targeted-tests
description: Use when running tests or builds. Run the tests for what you changed, and the full suite only when nothing after you runs it.
---

# Narrow tests; the full suite only when it is yours

1. First run only the tests closest to the files you changed (name the file, class, or test).
2. On failure, rerun just that failure while fixing it. Don't run everything each time.
3. Before opening the PR, run the type check, lint and the related tests. The "Checks" line of your task message says whether the full checks are yours too: where the merge queue runs them, don't; otherwise run them once at the end.
4. Read mostly the failure summary: `--quiet`, `-q`, `--reporter=dot`, `| tail -50`.
5. Start a long run in the background and wait once for the notice that it ended. Don't read its output, poll or sleep before then.
6. Run slow integration tests only when they relate to the task; if you skipped them, say so in the PR body.
