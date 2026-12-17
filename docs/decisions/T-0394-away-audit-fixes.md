# T-0394: Away fixes from the T-0387 audit

1. **The secret lock reads the commands as the shell reader parsed them, not the raw line** (T-0387 F2; follows 367).
   - Two read-only commands had stopped Workers for 18 and 4.5 minutes: `(set|` inside a quoted grep pattern read as
     `set` printing the environment (decision 494db45e), and the i18n key `acc.err.ollama.key` in a here-document read
     as a key file (1f47f070).
   - The reader now keeps a bare `env` (alone, with options or with only assignments) as a command, so `readsEnv` catches
     it and the raw-text `env|set` pattern is used only for a line the reader could not read.
   - File names and secret variables are looked for in each command's words, minus a search's pattern (`grep`, `rg`,
     `git grep`, `-e`), and in the line without its here-document bodies; a here-document fed to a shell is still read
     as commands, and a pattern naming a secret variable (`grep "$GITHUB_TOKEN"`) still locks. `*.key` now needs a
     one-part name (`server.key`), not a dotted key.
   - Rejected: masking every quoted string, which would hide `cat '.env'`.

2. **While away, a choice the Dispatcher would have asked about still goes on a card, with needs_user false** (F1).
   - In the 12-14 run the Dispatcher picked three mock-ups and merged two PRs without a card; the digest said "handled 0".
   - The system prompt and the `[Away]` line say to post each choice with `request_decision`, `needs_user: false`,
     `recommended` and the reason in `why`; it is settled at once. The digest row shows that reason instead of
     "Recommended option" when the card has one.
   - The return digest also lists the tasks that ended or were merged since the run began ("Tasks · N"), so the outcome
     of a choice made without a card still shows. Rejected: a new `record_decision` tool (the card already does it).

3. **A merge of the task's PR is asked about while away even with the merge rule switched off** (F3).
   - The user's Settings have `ask.merge` off, so auto mode's classifier refused `gh pr merge 409` and W-17 stopped with
     BLOCKED for four hours. While away the always-ask hook now asks about a merge, and the Away call keeps the merge
     rule, so the task's own PR with CI green is allowed and anything else waits for the user. Off-away behaviour is unchanged.

4. **When a usage limit lifts, what Away held during it is taken again** (F4).
   - Plans, Worker questions and Dispatcher cards held while every account was limited are retaken, as when Away is
     turned on; a timer fires a second after the first account is free, besides the half-minute check.
   - "Paused" now also covers every account being switched off or paused (F10), not only limited.

5. **A turn the user starts at the desk tells the Dispatcher they are here, and the window offers to turn Away off** (F5).
   - Away still ends only by the toggle or the timer: a reply from the desk does not mean the user stays.
   - The `[Away]` line for such a turn says Away is on but the user wrote this themselves; automatic turns keep the away
     line. The run records `here`, and the window shows one "Away is on" toast per run with a "Turn off" button.
   - Rejected: ending Away on any message (a quick answer from the desk would end a long absence).

6. **A judgment cut off by a restart or by Away ending is not lost** (F8, F9).
   - At start, a decision still marked "Dispatcher judging" is judged again (plan, question, Dispatcher card) or left to
     the user; when Away ends, the ones being judged are listed as waiting in the digest.

7. **Not changed: risk-word false positives (F6), the 24-turn cap (F7), the old AFK memory lines (F11).**
   - F6 and F7 change policy rather than fix a fault; F11 is the user's memory to edit.
