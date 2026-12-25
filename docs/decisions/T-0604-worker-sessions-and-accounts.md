# T-0604: Worker sessions and accounts (bugs 8, 9, 10, 29 and 34 of the T-0595 audit)

1. **A message moves a shell command that has run for 30 seconds to the background; a shorter one is given until then.**
   - The user chose the move itself. The limit is `LONG_COMMAND_MS` in `src/shared/longCommand.ts`. A command still
     running at 30 seconds is moved then, so a message waits half a minute at most.
   - A move costs the Worker an extra turn when the command ends, too much for a quick test or a `git push`.
   - Rejected: looking only when the message is sent. A run of ten minutes that is 20 seconds old would hold it to the end.
2. **Time spent waiting for approval, or for another command, is not running time.**
   - The time counts from Claude Code's `task_started`, which comes about 3 seconds after the command starts.
3. **Only shell commands the Worker itself waits for are moved.**
   - Subagents, a subagent's commands and other tools stay in front, and Ollama and Codex sessions work as before.
     The app's own messages (review comments, a failed merge) and "!" results still wait for the command.
   - Rejected: `backgroundTasks()` with no id, which moves everything, a running subagent too.
4. **When Claude Code does not move the command, the Dispatcher is told that the message waits for it.**
   - It refuses when `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` is set. No answer in 5 seconds counts as a refusal.
   - A command moved later, at 30 seconds, is announced as such; a refusal then only goes to the log.
   - A command in the background still outlives a session that changes account, as one the Worker started there does.
5. **Stop and pause end every background command of the Worker, not only a moved one.**
   - Interrupting a turn does not stop a command in the background, and on Windows closing the process does not either
     (tried with Claude Code 2.1.329). Each one is stopped by its id first.
   - This includes one the Worker started in the background itself, such as a dev server.
6. **A process that ends without an error during a compaction counts as a failed compaction.**
   - What waited for the compaction starts the next process at once, as after any failed compaction.
7. **An account that is removed counts as switched off (follows T-0334).**
   - Its work moves to another account or waits for one. An id that is not in the list is an account that is off.
     With no account left the Worker says that it waits for one to be added.
   - Codex keeps one sign-in, so a ChatGPT account that is removed and added again is taken up under its new id.
8. **The check of a Worker's question waits for its helper 20 seconds at most, and ends with a Stop.**
   - Then the card is shown without the helper's advice, as when the helper fails.
