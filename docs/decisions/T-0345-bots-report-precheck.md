# T-0345: Bot permission Report only and the trigger Precheck (option 3, PR 2)

1. **A Report only bot's tasks are read-only, enforced in two places, deny by default.**
   - Follows 363, which turned down "report only" because no Worker mode backed it. This PR adds that mode, so `BotPermission` is now `auto | plan | report`.
   - The gate is a PreToolUse deny hook (`readOnlyHook`), which beats the `auto` and bypass modes. The same check runs first in `permissionHandler`, which is the path the fake e2e agent takes. Grants and Away mode come after it and cannot open it.
   - Tools that read, ask or report pass: Read, Glob, Grep, LS, WebSearch, WebFetch, TodoWrite, ToolSearch, AskUserQuestion, Task/Agent, Skill and the output readers. `mcp__oma__*` passes, except `bot_dry_run` and `propose_bot`. A bot server's tool (`mcp__bot-*`) passes only when it is switched on and its server marks it read-only (follows T-0344).
   - Everything else is refused, including a tool nobody listed, so a new Claude Code tool never slips through as a write.
   - Rejected: an allow-list of write tools to block. It fails open on every new tool.
2. **A shell line passes only when every command in it is a known read.**
   - Uses the existing parser (`readShell`, which looks inside pipes, `$( )` and `bash -c`) and `written()` for `>` targets. A line it cannot fully read is refused.
   - Read programs: `ls`, `cat`, `grep`, `rg`, `find` without `-delete`/`-exec`, `sort` without `-o`, their PowerShell names, and the like.
   - git: read subcommands only. `branch`, `tag`, `remote`, `stash` and `config` pass only in their listing forms, and `--output` or `-O` is refused.
   - gh: `view`, `list`, `diff`, `checks` and `status`; `search`; `gh api` GET only, with no fields, input or graphql.
   - Flags that write or run a program are refused even on a read program: `sort -o` (also in a cluster like `-uo`), `rg --pre`/`--hostname-bin`, `uniq IN OUT`, `file -C`, `date -s`.
   - A line the parser marks opaque is refused: wrappers (`sudo`, `xargs`, `Start-Process`), text run as a command, and git's `-c`/`--exec-path`, which can make a read subcommand run a program.
   - Rejected: blocking only `git commit`/`push`. Any program can write files.
3. **A report task has no branch, no PR and no plan step, and runs on Claude.**
   - It gets `readOnly: true`, `kind: 'other'` and `planFirst: false`, and its task message has a `Report only:` line instead of the output folder.
   - With no Worker named, it runs on the Claude helper model. A named Codex Worker is refused, as plan-first does: a Codex thread's sandbox is fixed per thread.
   - The rule is read from the Worker's current task, so a turn between tasks keeps the last task's rule.
   - A bot switched from Report only to Auto changes only its new tasks.
   - Builder tasks for a report bot are not read-only; they write the bot's package.
   - A read-only command still asks on a card when the Worker's mode would ask; Report only narrows, it never widens.
4. **A precheck is one shell line, run before scheduled and event runs only.**
   - Follows G7 of the T-0338 change table. Up to 500 characters, newlines folded to spaces, an empty value clears it.
   - It runs in the platform shell, as a repository's setup command does: `powershell -NoProfile -NonInteractive -Command` on Windows, `$SHELL -lc` elsewhere. It uses the repository as cwd, a script's environment (no app sign-in) plus `GH_HOST`, a 60 s limit and a 16 KB output cap.
   - Exit 0 lets the run go on. Any other exit, a timeout or a start failure skips it. The next run time moves at once, so a tick cannot fire it twice while the check runs, and a skipped run does not count toward `maxPerDay`.
   - One precheck per automation at a time: an event that comes while it runs is dropped. When it passes, the run goes on only if the automation is still on, not paused and under its day's limit.
   - A bot whose repository is gone skips the run instead of running the command elsewhere.
   - Run now and Rerun skip the precheck: they are the user's own click.
   - The command and its output never go to the log.
   - Rejected: a precheck for script watches, which are already a model-free check. Also rejected: feeding the output into the turn, which is out of scope for this PR.
5. **A skipped run is a run of its own kind, never a failure.**
   - `BotRun.skipped = { exit, tail }` holds the last two non-empty output lines, up to 300 characters.
   - The Runs table shows `Skipped · exit N` with the tail as its tip, and the last-run chip says Skipped.
   - The filters count a skipped run only under All.
   - Task rows show a `Report only` badge next to the `Plan` badge.
