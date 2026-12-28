# T-0727: the Worker context limit as a setting

The user asked for a setting that allows 256K, with 175K as the default (changes T-0530, rule 1). These are the choices
made on the way.

1. **Six sizes in segments: 150K, 175K, 256K, 400K, 600K, 967K.**
   - 967K is a 1M window less the 33K Claude Code keeps free. A stored value goes to the nearest size, one that cannot be read to 175K.
   - 150K is the lowest: it stays well above the compaction before a new task (100K, and 20K of growth) and leaves a freshly compacted Worker (43K to 68K) more than 80K.
   - Rejected: a stepper. From 175K to 967K takes too many presses, and 256K is on no even step.
2. **A new size reaches an open Worker with its next message between turns.**
   - Claude Code reads the window only when it starts; a change sent to a running process did nothing (tried with the bundled version). So the process is replaced and resumes the conversation, as for the Artifact tools (T-0531).
   - A turn under way and background work are never ended for it. The restart keeps the tools it had, so the prompt cache still serves a large context.
3. **The limit on screen is the one that holds.**
   - A Worker at work, or waiting for its background work, shows the limit of the process it runs in; an idle one shows the picked size at once.
   - A Claude model with a smaller window: Claude Code is asked once per process for the model's own window, and the limit is that less the reserve (167K of 200K). Rejected: a list of models and their windows in the app.
   - Codex compacts by its own rule: its Workers show their context without a limit or a ring.
4. **Ollama Workers keep 175K, or their model's smaller context, whatever is picked.**
   - The request leaves them as they are. With a context under 100K or an unknown one no limit is shown: Claude Code does not read a window that small, so none holds.
