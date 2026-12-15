# T-0368: Settings as thirteen flat categories under sidebar headings

The Dispatcher picked proposal A of the T-0363 mock-ups (flat categories, as in macOS System Settings) while the user
was away. These are the choices made while building it.

1. **Thirteen panes under four headings, and About alone at the end.**
   - AI: Accounts, Ollama, Models. Work: Workers, Permissions, Folders & tools. App: General, Display, Notifications,
     Voice. Connections: Memory, Integrations. Then About, after a gap and without a heading.
   - The list, its order, its icons and its headings are one table in `src/shared/settingsPanes.ts`; the window, the
     search and the command palette read it. The palette now lists every pane (Voice was missing).
   - The window keeps its frame: one list, one pane at a time, the same search. Only where a setting lives changed.
   - Rejected: summary rows that open sub-pages (B) and one long page with an outline (C), as in the T-0363 report.

2. **A setting keeps its control id and its saved key; only its pane changed.**
   - Every pane is still drawn at once and the form reads controls by id, so nothing in the settings file, the
     `settings:save` patch or the main process changed.
   - General lost 28 of its 32 rows: status, updates and diagnostics went to About; home folder, days kept, editor,
     terminal and the two shell rows to Folders & tools; keep awake to Workers; the "always ask" rules to Permissions;
     the GitHub host and Jira to Integrations. Models gave Workers at once, the slot time and self-review to Workers.
     Notifications gave Telegram to Integrations and put its sounds in a group. Memory gave the two claude.ai rows to
     Integrations.
   - Usage warnings stay with Accounts (its OS notification too): they are about accounts, not about notifications.

3. **Ollama servers have a pane of their own; they are still accounts** (follows T-0365, 5).
   - Its pane holds the servers' cards, the models they offer with each model's context, and the form that adds a
     server (name, address, API key, test). Accounts lists sign-ins only and its sign-in choice no longer has Ollama.
   - Both panes count towards the one limit of 4: a pane with no card shows how many of the 4 are used.
   - The mock-up's "use for" pickers and its context size choice are not built. An agent's model is picked in Models,
     where Ollama models are listed since T-0365, and the app does not set a server's context (T-0365, 3). A second
     picker for the same setting would be a second control with the same id.
   - The model list names the server only when there are several (`serverModels`).

4. **In English the folders pane is "Folders & tools".**
   - The window's way back to the work screen is already called "Workspace", and two things with one name sat on one
     screen. Korean keeps 작업 공간 next to 작업 화면.

5. **Links into Settings open the pane that now holds what they are about.**
   - "See tools" of the first-run checklist opens About (the status), and a missing editor opens Folders & tools.
   - An unknown pane name opens the first pane (`cleanPane`), never an empty window.
   - About carries a dot while a tool the app needs is missing, as Accounts does while no account is registered: the
     gear's dot used to lead to the pane that opened; now it leads to the last one.
   - Telegram's messages that say where to turn something on say "Settings > Integrations".

6. **A search hides a heading with no pane left under it.**
   - `groupsShown` in the shared module; the groups are `role="group"` named by their heading.
