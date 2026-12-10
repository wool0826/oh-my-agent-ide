# Decisions made during implementation

What was agreed with the user during design was followed as is. The files here are the choices made while
implementing. To change one, refer to it by its number or task id.

## One file per task

Each task writes its decisions to a file of its own, so PRs running side by side never edit the same file:

- **Name:** `T-xxxx-<slug>.md`, the task id and a few lowercase words joined by `-`, for example
  `T-0325-decisions-one-file-per-task.md`.
- **Content:** a `# T-xxxx: <topic>` heading, then the decisions as a numbered list, each a one-line rule in bold
  followed by short bullets: what was chosen, why this way, and what was rejected.
- **References:** an earlier decision by its task id (`follows T-0325`), or by number for the numbered ones below
  (`follows 195`). When a later task changes an earlier decision, it says so in its own file; earlier files are
  not rewritten.
- **A later PR of the same task** adds to that task's file once the first is merged; while the first is still
  open, it starts a file with another slug.

`test/decisionDocs.test.ts` checks the names and headings.

## Numbered decisions (1 to 399)

Until T-0325 the decisions were one numbered list in `docs/DECISIONS.md`. Each entry is now `NNNN-<slug>.md`,
with its number and text unchanged (368 was never used). Their old sections:

| Numbers | Section |
|---|---|
| 1–6 | Storage and layout |
| 7–13 | Agents |
| 14–18 | Questions, permissions, answering on the user's behalf |
| 19–23 | Accounts and usage |
| 24–28 | Compaction, archiving, notifications, PRs |
| 29–33 | UI |
| 34–35 | Packaging |
| 36–50 | Round 3 (0.2.0) |
| 51–399 | Round 4: ideas from other agent IDEs ([survey](../RESEARCH-agent-ides.md)) |
