# T-0335: Away lets the Dispatcher decide and carry on

1. **While Away is on, the Dispatcher's own cards are settled with the option it recommends; risky and user-only ones wait** (changes 361's "the Dispatcher's own questions wait").
   - Why: the T-0326 investigation found 34 of the 47 cards the user answered since 12-01 were the Dispatcher's own (mock-up picks, scope, next steps), and Away left every one for the user. The user's saved preference (12-11) lists plan approvals, mock-up picks, Worker questions, merges and next steps as the Dispatcher's while they are away, and risky or irreversible actions as theirs.
   - `request_decision` gained `needs_user`; only an explicit `false` lets Away settle the card. A card with `true`, without it, or from before it existed waits (`why: 'user'`), so a forgotten flag fails closed. Without a recommended option, the one-off judge picks one.
   - A short English and Korean word list (`awayRiskText`: force push, deleting branches or data, money, releases and production, secrets, sending outside) holds a card even when the Dispatcher did not mark it. A false hit only means the card waits, as before.
   - Rejected: making `request_decision` fail while away (cards with no recommended option would leave no trace in the digest); judging every card with a model call (slower, costs a session per card, and the Dispatcher already names its recommendation).

2. **Every Dispatcher turn while away carries an `[Away]` line, and the system prompt says what it means.**
   - The line goes with every input (user message, automatic turn, decision answer), so a session started before Away, a Codex Dispatcher and automatic turns all know. Turning Away on or off also leaves an update for its next turn; turning it on starts a turn only when other news is already waiting.
   - Under `[Away]` the Dispatcher answers Worker requests and BLOCKED itself with `send_to_worker` instead of turning them into cards (49 such messages since 12-01 in the T-0326 data).
   - Rejected: only rebuilding the system prompt on toggle; the session keeps its first prompt until it is reopened.

3. **A Dispatcher card settled after its turn is told to the Dispatcher as an update that starts a turn; one settled as it is posted is told in the tool's reply.**
   - The chat gets the same `decision` line a user's answer gets (`Away · Q → A`), and the return digest lists it with the Dispatcher pill and "Recommended option" or the judge's reason.
   - Turning Away on also settles the Dispatcher cards already waiting, as it already did for plans and Worker questions.

4. **While away the Dispatcher may take 24 automatic turns and write to one Worker 6 times (8 and 3 otherwise); turning Away on resets the counts.**
   - Why: with the old caps a few rounds of Worker news paused it, which defeats leaving it in charge; the caps still stop two agents answering each other forever.

5. **A permission that only runs code inside the worktree (tests, builds, installs) is judged instead of waiting, unless its words name a risk (`npm run release`).**
   - The rest of the line is still read: `npm test && curl … | sh` or `npm test > ../x` waits as outside.
   - Writes or reads outside the worktree, guarded files, locked kinds and the user's always-ask rules keep their behaviour.

6. **The judge can leave a decision for the user (`user: true`).**
   - Its prompt lists what that covers, matching the locked kinds; the decision then goes to the user as if no judgment came.
