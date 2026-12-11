23. **Child process environment.** Started from a Claude Code terminal, the app inherits variables such as `CLAUDECODE` and `CLAUDE_CODE_*`, which confuse child sessions. They are stripped.
