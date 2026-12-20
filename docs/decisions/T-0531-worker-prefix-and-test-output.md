# T-0531: a smaller Worker prefix per task kind, compact test output and one wait

From the T-0527 token report (candidates 4 and 5, approved by the user).

1. **A Worker has the Artifact tools only for a task that asks for them** (`needsArtifacts` in `src/shared/workerTools.ts`, follows T-0064).
   - Their definition is about 24K characters (about 6K tokens), sent with every request of every Worker while `claudeConnectors` is on. Code tasks never publish unasked.
   - A task wants them when its title or message speaks of artifacts, a claude.ai artifact link, publishing, 게시 or 아티팩트. The claude.ai connectors stay on either way: Claude Code defers their tools and sends only the names.
   - The set changes only where the prompt cache is mostly rewritten anyway (`artifactSwitch`): on as soon as a task needs them (the process ends between turns and the task message resumes it), off only at the first message after a compaction. Dropping 6K from a large cached context would cost more than the tool does over the rest of a task.
   - A process started only to compact keeps the setting of the last one, so the compaction reads the large context from the cache.
   - Between tasks (a question, a note) the latest task decides; with none, the process keeps what it has.
   - Not switched while the process runs background work (a test run the Worker waits for), nor after Claude Code's own compaction in the middle of a turn: only after the app's.
   - Trade-off: once a later task compacts and drops the tools, comments on an artifact the Worker published earlier cannot be answered with `ArtifactComments` by it. The compaction has already reduced that task to a summary, and the Dispatcher still has the tools.
   - Rejected: off for every new process regardless of the cache, and a Worker prompt per task kind. Both would change the cached prefix in the middle of a session.
2. **On Windows with Git Bash, a Worker has no PowerShell tool** (`workerDisallowedTools`, follows decision 88).
   - Its definition is about 7K characters (about 1.7K tokens). In the T-0527 data Workers called Bash 4,307 times and PowerShell 181 times; Bash runs npm, git, gh and node, and can still call `powershell -c`.
   - Without Git Bash (looked up as Claude Code does: `CLAUDE_CODE_GIT_BASH_PATH`, the Git for Windows on PATH, the default install), PowerShell may be Claude Code's only shell, so it stays.
3. **`npm test`, `npm run e2e` and `npm run e2e:visual` print failures and one summary line** (`test/reporter.mjs`).
   - The spec reporter printed a line per test: 326,634 characters for the unit tests, now 685. An agent that runs them reads the output again on every later step.
   - A failure keeps its whole message (an assertion's diff), the test's own stack frames and the last 40 lines its file printed (for e2e, where the flow's logs were kept). `--test-reporter=spec` still gives the full listing.
   - The e2e shard line names the number of files, not each file.
4. **Workers start a long run in the background and wait once for its end** (`WAIT_ONCE_RULE` in the Worker prompt, and the `targeted-tests` skill).
   - Each look at a running suite's output, or a sleep between looks, is one more step that reads the whole context again. After a failure only what failed is run again.
