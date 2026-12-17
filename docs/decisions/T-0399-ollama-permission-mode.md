# T-0399: Permission mode on an Ollama server

1. **On an Ollama account, a session runs `auto` as `acceptEdits`, with auto mode switched off (`disableAutoMode`).**
   - Why: auto mode's safety check runs on Anthropic's server. Through an Ollama base URL it never gives a verdict, and
     Claude Code refuses every call that needs it ("Auto mode is unavailable: its safety check does not run for this
     session") without asking the app's `canUseTool`. Plan mode uses the same check underneath (`useAutoModeDuringPlan`),
     so a plan-first Worker could not run a command while investigating either. Reproduced with Claude Code against a
     local Anthropic-compatible stand-in: `auto` and `plan` refused `node -e 1`; `acceptEdits`, and `plan` with auto
     mode off, asked `canUseTool`.
   - `acceptEdits` is what auto mode lets through without its check (reads, file edits in the session's folders). Every
     other call reaches the app's permission handler: a Worker's call becomes a permission card (allow-for-this-task
     grants and Away mode apply as usual), the Dispatcher's read-only tools are allowed as before.
   - The mapping is at the boundary to Claude Code (session start, `setMode`, and a plan approval's switch to `auto`),
     so the app keeps asking for `auto` and `plan` as before. Claude accounts are unchanged and keep the safety check.
   - A card on an Ollama Worker gives "No auto mode on Ollama" as its reason, not "Auto mode unsure".
   - Rejected: `bypassPermissions` (no check at all), `default` (every file edit would need a card, more than auto mode
     asks), and `CLAUDE_CODE_AUTO_MODE_SERVER=0` (Claude Code has no local check to fall back on, so auto mode stays
     unusable).
