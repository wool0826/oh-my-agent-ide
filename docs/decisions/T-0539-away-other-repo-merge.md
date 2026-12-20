# T-0539: Away merges of another repository

1. **Every repository option of a `gh pr merge` must be the task's own, in every form gh reads.**
   - Read: `-R o/r`, `-Ro/r`, `-R=o/r`, `--repo o/r`, `--repo=o/r`, and `-R` inside a group of one-letter options
     (`-dRo/r`, `-dR o/r`). Values may be `o/r`, `github.com/o/r` or a `https://github.com/o/r[.git]` URL.
   - Fail closed: a value that cannot be read, another host or a missing value gets a card. When the option is given
     more than once, every value must be the task's own.
   - Follows T-0518. Before this, only `-R x`, `--repo x` and `--repo=x` were read, and any other form skipped the check.
2. **A line that names any `GH_*` or `GIT_*` variable anywhere is not auto-allowed.** The exceptions are a few that
   change only prompts and output (`GIT_TERMINAL_PROMPT`, `GH_PROMPT_DISABLED`, `GH_PAGER`, …).
   - Covered: the repository and host (`GH_REPO`, `GH_HOST`, `GIT_DIR`), and git config set through the environment
     (`GIT_CONFIG_KEY_0=remote.origin.pushurl`), which can send a push elsewhere.
   - The check reads the line's text, not the parsed commands, because the shell reader drops `NAME=value` prefixes. It
     catches `VAR=x cmd`, `env VAR=x`, `export VAR=x && …` and PowerShell's `$env:VAR = …` alike. Quotes, `\` and
     backticks are taken out first, so a split name (`GH_RE""PO`) still counts.
   - For that line, both the merge of the task's PR and the push of its own branch get a card.
   - Rejected: parsing each assignment. A false hit (`echo $GH_REPO`, or the name inside a commit message such as
     `-m 'GH_REPO'`) only means a card, as before T-0518.
4. **A group of one-letter options is read as gh reads it.** The first letter that takes a value takes the rest of
   the group. So `-tR 13` sets the subject to "R" and merges PR 13, while in `-dR o/r` the `-R` takes the next word.
3. **`gh … --hostname` is never a merge of the task's PR.** The PR URL is always on github.com.
