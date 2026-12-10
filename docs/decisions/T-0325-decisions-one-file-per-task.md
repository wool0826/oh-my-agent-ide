# T-0325: Decisions in one file per task

1. **Each task records its decisions in `docs/decisions/T-xxxx-<slug>.md`; the old numbered list became one file per number** (follows the T-0321 report's proposal).
   - Why: every PR appended the next number to `docs/DECISIONS.md`, so two PRs open at once nearly always conflicted there, and each fix meant another full CI run.
   - Migrated: entries 1–400 (400 from #374, merged while this was open) are `NNNN-<slug>.md`, lines unchanged except relative links, which gained `../`. Numbered references (`follows 195`) still resolve by file name. The old section headings are a table in `README.md`.
   - `docs/DECISIONS.md` stays as a two-line pointer, so old links and habits land on the new folder, and a PR still appending to it conflicts instead of silently adding to a dead file.
   - New decisions are not numbered: a shared counter is what conflicted. They are referred to by task id.
   - `test/decisionDocs.test.ts` checks the file names, that each file's first line matches its name, and that `docs/DECISIONS.md` gets no entries.
   - Rejected: one file per old section (the latest section held 349 of 398 entries, so it would keep the conflict for anyone editing it); a generated index file (it would be one more shared file to conflict on; the sorted folder listing is the index); grouping the old entries by task (about 150 of them name no task).
