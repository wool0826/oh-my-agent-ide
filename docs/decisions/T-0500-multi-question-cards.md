# T-0500: Decision cards with several questions

1. **`request_decision` takes `questions[]` (2–6), each with a key, options and its own `recommended`; the single-question form is unchanged.**
   - Follows the schema proposed in T-0485. `options` becomes optional. A call that gives neither `options` nor `questions` posts nothing and says so.
   - `refs[].question` ties a ref to a question by its key. A ref without a key but with an option goes to the first question that has that option. Any other ref stays on the card.
   - Left out: `partial` and a per-question `needs_user`. Partial answers are always allowed (an unanswered question reads `(no answer)`), and Away uses the card's own `needs_user`.

2. **The card keeps its questions and the step it shows (`parts`, `step`) on the stored decision.**
   - The inbox and the phone read the same step, and the state survives a restart.
   - Each pick or move is one IPC call (`decision:step`). Send is another (`decision:send`) and goes through the existing `userAnswer`.
   - Rejected: keeping the step in the renderer only. The phone and a restart would lose it.

3. **Option C, step by step: a tab per question plus a summary tab, the question shown, its options, and back / skip / rest recommended.**
   - A pick moves to the next question not yet answered after it, or to the summary. The summary lists every answer, with `—` for one left unanswered, and holds the send button (↵).
   - Number keys 1–N pick on the question shown, as on a single-question card. Enter sends from the summary.
   - The recommended option is the filled button with the star, as today. The pick so far has a 2px ring, never a fill (follows T-0366 and the selection rule).
   - "Rest recommended" fills only unanswered questions that have a recommendation. A question without one stays unanswered until it is picked.
   - The question list replaces the card's "what" line. The head shows `answered/total`.
   - An option's picture opens as a file. The shot viewer's "choose" button answers a whole single-question card, so it is not used here.

4. **The Dispatcher gets one `[Decision answer]` with one line per question.**
   - Format: `Answers:` followed by `<key> <question>: <answer>`. A line adds `(recommended: X)` when the pick differs from the recommendation, and reads `(no answer)` when left unanswered.
   - The chat log and the phone show the answers in one line: `L3 B · L4 —`.

5. **Telegram redraws the one message per step (follows T-0461).**
   - Buttons on a question step:
     - the step's options, `q:<id>:<q>:<n>`, with ⭐ on the recommended one and ✅ on the one picked;
     - ◀ back, ▶ skip, and ⭐ rest recommended.
   - Buttons on the summary: ◀ back and 📤 send.
   - The message lists every question with ✅ and its answer, and the current one in bold. This shows at both levels, since the buttons show only one step.
   - Each press is read against the stored card. An older message, or one sent before a restart, still works and becomes the message the answer settles. A press on a settled card only removes its buttons (`tg.r.handled`).
   - Rejected: pushing the desktop's step changes to the phone. The phone message is redrawn only when it is pressed.

6. **Away settles a card with several questions only when every unanswered question has a recommendation.**
   - Picks made before going away stay. Every other question takes its recommendation, and the card is stored with those answers.
   - When a question has no recommendation, the card waits for the user. It is never judged, since the judge picks one option and this card has none at the top level.
   - Follows T-0335: `needs_user` and risky text still hold the card.

7. **`update_decision` changes only the title and background of a card with several questions (follows T-0486).**
   - Changing options or `recommended` on such a card is refused, with a note to withdraw it and ask again.
   - Rejected: editing its questions in place. A half-answered card would then carry picks for questions that changed.
