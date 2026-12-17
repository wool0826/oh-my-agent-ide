# T-0403: What an agent on an Ollama server runs without a permission card

1. **Each Ollama account has a permission setting: Ask (default), Safe commands or Allow all (`shared/ollamaPermit.ts`).**
   - Ask keeps T-0399's behaviour (`acceptEdits`, a card for every other call). Safe commands lets reads (Read, Glob,
     Grep, WebSearch, ...) and shell lines through when every command in them reads (the report-only rules of T-0345,
     `shared/readOnly.ts`) or runs a project's tests, lint or build, and nothing writes a file with `>`. Allow all lets
     every call through.
   - The check list for Safe commands: `npm test`, `npm|pnpm|yarn|bun run <test|lint|typecheck|check|build|e2e>[:x]`,
     `yarn|pnpm <same>`, `npx tsc|eslint|vitest|jest|mocha|prettier|biome` (not with `-y`/`--package`), `node --test`,
     `pytest`, `python -m pytest|unittest`, `go test|vet|build`, `cargo test|check|build|clippy|fmt`,
     `dotnet test|build`, `mvn test|verify|compile`, `gradle(w) test|check|build`, `make test|check|lint`,
     `deno test|check|lint`; none with a flag that rewrites sources, writes where it is told or loads another program
     (`--fix`, `--write`, `-o`, `-exec`, `--outDir`, `--junitxml`, `-p`, `--config`, `--require`, ...). A project's own
     test or build script is the project's code: Safe trusts the repository. Shell reads (`cat`, `rg`) are not limited
     to the worktree, as for report-only tasks.
   - Under Safe, Read/Glob/Grep outside the session's folders and WebFetch still ask: Claude Code already runs reads
     inside them without asking, and a fetched address can carry data out. Allow all also covers writes outside the
     worktree and to protected paths (`.git`, `.claude`).
   - Stored on the account as `ollamaPermit`, beside `ollama` (not inside it: a model refresh replaces `ollama`), and
     kept by `fixAccount`. Claude and ChatGPT accounts never carry it.
   - Rejected: Claude Code's `bypassPermissions` for Allow all (it needs `allowDangerouslySkipPermissions` and would
     skip the app's handler, so questions and plan reviews could not reach the user); a per-provider setting (servers
     differ: a local box and a shared one).
2. **The rule sits in the Worker's permission handler, after the gates and before the card.**
   - So a report-only task and a bot's tool switches still refuse first, questions and plan reviews still go to the
     user, and an always-ask rule (Settings › Permissions) or a kind of action locked while Away still raises a card
     in every setting. With no session to read the mode from, it asks.
   - Only outside plan mode: a plan-first task still plans read-only.
3. **`create_task` takes `permission` (ask | safe | all), kept on the task as `ollamaPermit`; it wins over the account's.**
   - Ignored on Claude and ChatGPT accounts. `list_accounts` shows each server's setting. The Worker inspector's task
     row shows Safe commands or Allow all when that is what the task runs with (Ask, the default, shows nothing).
4. **The Dispatcher on an Ollama server needs no change.**
   - Its tools are only reads and its board tools, and its handler already allows them, which every setting allows.
5. **The choice is in the Ollama card's menu, like a Claude account's plan; Allow all is a red item and a warning pill.**
   - Safe commands shows as a plain pill on the card; Ask, the default, shows nothing.
   - Rejected: a second segmented control on the card (crowds it at 900px next to On / 1 hour / Off).
