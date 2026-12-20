# T-0529: Batched file reads for Workers

1. **Workers get a `read_files` tool: up to 12 files, line ranges or pattern matches in one call.**
   - Each item is a path with an optional `offset`/`limit`, or a `pattern` (regular expression) with `context` lines and `ignore_case`; the rule is `shared/multiRead.ts`, the file access `main/agents/readFiles.ts`. Claude and Codex Workers both have it.
   - Why: the T-0527 token report found 82% of a Worker's calls use one tool and shell reads take 26% of its context; every call re-reads the whole context, so one call for several reads saves the calls in between.
   - Rejected: changing Claude Code's own Read or Grep (not ours), and a shell wrapper (the shell's output limit and description rule still apply to each call).

2. **The answer is bounded: 400 lines an item, 400 characters a line, 40,000 characters in all.**
   - A read with no limit stops at 400 lines and names the offset to go on with; matches past 400 shown lines are counted, not shown. Past the total, the item being written is cut at a line with its next offset, and later items are named as left out.
   - Why: a batched read must not cost more context than the single reads it replaces; 40,000 characters is about 10K tokens, below the 12,000-character shell output per item times a few calls.

3. **It reads only inside the Worker's worktree and its output folder.**
   - The app answers `mcp__oma__*` tools without a permission prompt, so this one reads no further than the Worker may write; anything else (an attached file, another checkout) goes through Read and its prompt. The check runs on the real path too, so a link or junction in the worktree that points out of it is outside.
   - Folders, other non-regular files, binary files and files over 2 MB are refused per item. A pattern is matched against the first 2,000 characters of each line, so a minified file or a runaway pattern cannot hold the main process long.
   - Report-only tasks may use it: it changes nothing (`readOnly.ts` allows the app's tools other than the bot builder's).

4. **The Worker instructions ask for batching.**
   - No file reads with shell commands; several files, ranges or matches go in one `read_files` call; independent Grep, Glob or Read calls go in one message.
