# T-0393: Memory entries can be taken out, replaced and tidied

Fixes the medium and high findings of the memory audit T-0385 (M1, M2, M3, M4, M5, M7, I1, O1, O2).

1. **The Dispatcher takes a saved entry out with `forget` and changes one with `remember`'s `replaces` (M1).**
   - Both name the entry by a quote of it, as the digest or recall shows it (`shared/memoryEdit.ts findEntry`): the
     entry holding the quote word for word, else the one sharing most words both ways (at least 60%). A quote that
     fits several entries, or none, changes nothing and the tool says so.
   - Only rule files: preferences, repository notes, bot memory, notes. Decisions and task summaries are records.
   - The prompt says never to save a note that a rule was withdrawn: such notes were what kept withdrawn rules in the
     digest next to their withdrawal.
   - Rejected: an `until` date on entries. Rule 6 now keeps one-day instructions out (M3), and Tidy drops old ones.
2. **A save that repeats a saved rule adds nothing (M4).**
   - Repeat: each text has at least 80% of the other's words (`sameEntry`). The Dispatcher's tool answers with the
     saved entry and points at `replaces`.
   - A "Remember this?" card shows the saved entry most like it (`nearEntry`: half of one text's words in the other,
     either way, not a repeat) under a "Saved" label, and a Replace button saves the card in that entry's place.
     Save still adds it. When the entry is gone meanwhile, Replace adds it.
3. **Tidy on the Memory view works on preferences.md and repos/*.md as it does on a bot's memory (M7, M2).**
   - An icon button in the editor's action row. The model's shorter file goes into the editor, not to disk: the
     user reads it and saves it with the existing Save, or puts the text back with Undo. Nothing is applied by itself.
   - Its prompt adds: drop an entry a later one withdraws and the withdrawal itself, drop instructions for one day,
     task or session, keep every other rule even when old.
   - Not held to the digest budget (the bot tidy is): the user's own rules are not cut to fit it.
   - Rejected for now: the bot tab's side-by-side diff. It would change the Memory view's layout; it needs a mock-up.
4. **Rule 6 keeps instructions for today, one task or "until …" out of memory (M3).**
5. **A decision answer is not saved when the card linked mock-ups or reports, or the answer only puts off or cancels
   (M5).**
   - A pick among linked mock-ups fits that task; the task summary keeps its result.
   - Put-off answers: cancel, wait, later, not now, skip and the Korean words. "hold" stays a real answer ("Push the
     tag? → hold"). Old lines with such answers go by the launch clean-up, backed up as before.
6. **Saving a card no longer starts a fresh Dispatcher session; the next message carries "[Memory updated]" (I1).**
   - A fresh session sends the whole conversation again without the prompt cache. Saved cards now queue a line each
     (at most 20 are listed) that goes with the next message; a fresh session drops them, its digest has them.
   - Editing a file in the Memory view still refreshes, only when the file is in the digest (preferences, repos).
7. **Recall ranks lines of a withdrawn entry after every other line (O1).**
   - An entry is withdrawn when a later entry of the same file says revoked, withdrawn, no longer applies, 철회 or
     similar and shares half its words (`withdrawnLines`). It stays findable, last.
8. **The advisor and the away judge share one list of what they never decide (O2).**
   - `RISKY_ACTIONS` in `shared/awayMode.ts`: force push, deleting data or branches with unmerged work, spending money,
     sending content outside the repository, making something public, security-sensitive changes. The advisor adds
     that a past answer on such a question is no basis.
9. **The user's stored memory was cleaned once, by hand, with backups (T-0393 only).**
   - Copies of the three files went to `data/backups/memory-*-T-0393-*.md` first; the memory repository's commit keeps
     the old text too.
   - preferences.md: the two withdrawn minimal-change rules, the AFK on and off pair, the 2026-11-24 one-day rule, the
     chat-reply rule marked "until implemented" (the feature exists), the squash rule the 2026-12-10 auto-merge rule
     covers, the second copy of the mock-up rule and the app's intro line went. The withdrawal itself became the
     rule it gave (Workers may use judgment on related improvements).
   - repos/oh-my-agent-ide.md: the DECISIONS.md numbering lesson (decisions are per-task files now).
   - decisions/2026-12.md: five one-off answers (test cards, put-off answers, a force-reset choice).
