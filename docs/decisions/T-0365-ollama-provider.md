# T-0365: Ollama servers as accounts

1. **An Ollama server is an account of a third provider, `ollama`, and its sessions run Claude Code against the server's Anthropic-compatible API** (follows T-0334, 103).
   - The environment of the session points Claude Code at the server (`ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` = the API key or `ollama`, empty `ANTHROPIC_API_KEY`) and names the model for every alias Claude Code may call in the background (`ANTHROPIC_DEFAULT_*_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`), since the server has no Claude models (`shared/ollama.ts ollamaEnv`).
   - So `AgentSession` runs unchanged: tools, MCP, plan mode and ExitPlanMode, permissions, compaction, resume and failover. `runsClaudeCode` keeps plan-first and compaction before a task for Ollama models.
   - Rejected: a loop of the app's own on `/api/chat` or the OpenAI-compatible API (a second agent to keep in step with Claude Code's tools, permissions and MCP); one account for all servers (a server's models, address and key are its own).

2. **A model belongs to Ollama when the model list says so; without the list, a `name:tag` id means Ollama** (`providerOf`).
   - Ollama names always carry a tag (`qwen3-coder:30b`, `llama3.1:latest`); Claude ids start with `claude`, Codex ids have no colon.
   - An Ollama model runs only on a server that holds it (`runsModel` in `chooseAccount` and `pinAccount`); an account pinned by the Dispatcher to a server without the model is refused before the task is made.
   - A move between a Claude account and an Ollama server never happens (different providers), so a Claude transcript is never sent to another server and the other way round.

3. **A server is added only after a check: it answers `/api/version`, and `/api/tags` lists a model whose `/api/show` capabilities include `tools`.**
   - Models without `tools` (embeddings, plain chat models) cannot run an agent and are left out; a server that reports no capabilities is trusted.
   - The context length comes from `/api/show` (`<arch>.context_length`) and sets the compaction window (`compactWindow`: the smaller of the app's window and the model's, never below 64k), since Claude Code takes an unknown model for one with a large window.
   - The test also reads `/api/ps`: a loaded model with less than 64k of context is a warning value next to the result. The app does not change the server's context (`OLLAMA_CONTEXT_LENGTH` is the server's setting).
   - Servers are read again with each usage round and on a model list refresh; a failure is the account's error (`Connection error` on its card, the reason in its tooltip and in `list_accounts`).

4. **Errors from the server are named; a 429 or an overloaded server holds the account like a usage limit.**
   - Unreachable, key refused (401/403), credits used up (402) and model missing (404) end the turn with the server and the reason in front of Claude Code's own text, and keep it as the account's error.
   - 429 holds the account 30 minutes, 502/503 two minutes (`holdMs`), through `markLimited`, so the work fails over to another server with the model or waits, as on Claude.
   - No usage meters: Ollama has no usage API for a local server (ollama.com's `/api/usage` is left for later). Cost is 0; tokens are still counted.

5. **The Settings UI is the smallest that works, in its own module.**
   - Settings › Accounts › Sign-in gains `Ollama`: Server, API key, Test connection (icon) and Add. The card shows the address and the model count instead of meters; its menu tests the server again.
   - Everything Ollama adds to the pane is in `src/renderer/ui/ollama.ts` (rows, button, card parts, actions), so the planned Settings redesign moves one file.
   - Ollama servers count towards the 4 accounts and several can be registered. claude.ai connectors and artifacts stay off on Ollama sessions (they need a claude.ai sign-in).
   - Helper calls (`claudeHelperModel`) and side questions stay on Claude; compare_task keeps its provider pair rule.
