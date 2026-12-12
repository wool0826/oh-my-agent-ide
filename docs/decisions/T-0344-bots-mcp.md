# T-0344: Bot MCP servers and the MCP watch (option 3, PR 1)

1. **A Worker session gets the MCP servers of its current task's bot, and changes them only between turns.**
   - Worker sessions are reused across tasks. On each process start, `AgentSession.start()` adds the servers of the current task's bot as `bot-<name>`, with their secrets filled in. It keeps a hash of that set.
   - When the next task needs a different set, the session ends its process between turns and resumes on the next message, the same way an account move does (`followServers`, `needsRestart`).
   - A task switch while the session is busy keeps the old servers until the turn ends. The gate (5) refuses them, because they are no longer the current task's bot's.
   - This settles the session-tool pinning constraint (379).
   - Rejected: the SDK's live `setMcpServers` swap, which needs a live process and is a second path. Also rejected: a session per bot, for the same reason a session per role was (379).
2. **Server names in a session start with `bot-`.**
   - With the prefix they can never clash with `oma`, `board`, a repository's `.mcp.json` servers or `claude_ai_*` connectors.
   - `oma`, `board` and `ide` are refused as server names in bot.json.
   - A `.mcp.json` server whose name already starts with `bot-` would fall under the bot gate too. Accepted: such a name is unlikely, and the gate denies rather than allows.
3. **Who gets bot servers.**
   - A bot's analysis task and the tasks made for the bot get its servers.
   - The Dispatcher does not, nor do builder tasks (they write code nobody has approved yet), nor Codex Workers. MCP approvals are not wired there.
   - Tasks of a bot with servers run on Claude unless a Worker is named (`claudeHelperModel()`, as plan-first does).
4. **A tool is on by default only when bot.json lists it and its server marks it read-only (`readOnlyHint`). After that the user's switch wins.**
   - Write tools start off even when bot.json lists them: the user's switch on the Tools tab is the consent. Turning a tool off never needs approval.
   - The switches and the listed tools are dropped when a new version changes a server's program, arguments, env values, address or headers as written (`sameEndpoint`). An env value can point the same program elsewhere. A secret's new value keeps them, because `${NAME}` reads the same.
   - Tools whose session names collide (`a.b` and `a_b` are both `mcp__bot-s__a_b`) are dropped from the list. A call could not say which one it means, so a switch could not hold.
5. **Two gates refuse a bot tool that is off or belongs to another bot: a PreToolUse hook (`botToolHook`) and the permission handler.**
   - The hook's deny beats every permission mode, including bypass.
   - The handler denies without a card.
   - An allowed tool goes on through the usual flow: always-ask rules, then the permission card.
6. **An MCP watch calls its tool through the app's own MCP client, with no model, and its tool must be on.**
   - bot.json takes `mcp: {server, tool, args}` in place of `script`, never both.
   - The tool must be listed for that server in bot.json, and switched on in the Tools tab. A write tool therefore never runs on the timer without the user's switch. One that is off fails the run as `MCP error · <tool>: off (Tools)`.
   - The answer is the structured content as JSON when the tool returns some, so `ignore` paths work. Otherwise it is the text parts.
   - Secrets are hidden first, then the answer is capped like script output. After that it takes the script's compare path.
   - The client is one connection per use (`@modelcontextprotocol/sdk`, stdio or Streamable HTTP), closed after use. It is now a direct dependency, kept external like the agent SDK.
7. **Credentials come from the bot's secrets as `${NAME}`. There is no OAuth flow.**
   - Env names and headers that look like credentials must use a secret.
   - Arguments never carry a secret, because other programs can read a process's arguments.
   - Addresses are https, or http only on localhost.
   - A server whose secret has no value shows Needs sign-in. Its Sign in button opens that secret's edit on the Tools tab.
   - Saving a secret lists the servers that use it again.
   - 401 and 403 also read as Needs sign-in; any other failure reads as Can't reach.
8. **A command server is a program listed in `requires`, and it gets only a script's environment.**
   - The `requires` listing means the existing PATH check and the approval card cover it.
   - The app's client starts it with `scriptEnv` plus its env values.
   - A session starts it through `dist/mcpLaunch.cjs`, which runs on the app's executable as Node and starts the real server with a clean environment. The server therefore never sees the account sign-in that Claude Code's environment holds.
   - The session sends server env values and headers to Claude Code in its initialize request (`mcpServersDelivery: 'initialize'`), not on its command line.
   - The session's stderr log hides the bot's secret values.
9. **The approval card lists the servers with their command or address, their env and header values, and their tools. It hides rows that neither side of a change uses.**
   - The env and header values show which secret goes to which program or address, and that is part of what is approved.
   - A script bot's card has no MCP rows, so existing cards look the same. An MCP bot's card has no Script or Runtime row.
   - When a version moves from a script to MCP, the rows it no longer uses show as emptied.
10. **The Script tab's Source seg only shows the source.**
    - The other source is disabled, because a new version changes it, through the builder.
    - An MCP watch's Run box shows Source, Tool and Args in place of Script and Runtime.
11. **Servers are listed after install, when the Tools tab opens a version with none listed, and on Refresh.**
    - A failed listing keeps the tools last listed, so their switches stay in view.
    - Listing waits for the shorter of the watch's time limit and 60 s.
