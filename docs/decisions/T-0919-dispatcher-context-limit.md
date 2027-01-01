# T-0919: the Dispatcher context limit as a setting

The user asked to set the Dispatcher's context size too (follows T-0727). These are the choices made on the way.

1. **The Worker's sizes with the Dispatcher's own default: 150K, 200K, 256K, 400K, 600K, 967K.**
   - 200K is where the Dispatcher was compacted after a turn until now. One list and one clean-up make both settings (`shared/context.ts`).
2. **The picked size is where it is compacted after a turn; its window is 50K more.**
   - 50K is the room of the default (200K in a 250K window), so a turn under way is compacted by Claude Code 17K past the picked size and never before it.
   - At 967K the window is the largest a model has (1M), so both come at 967K.
   - Rejected: compacting only in the middle of a turn, as a Worker. The default would no longer be today's behaviour.
3. **A new size holds from the next message between turns, as for a Worker.**
   - The compaction after a turn reads the setting as the turn ends. The process is replaced with the next message and resumes the conversation.
   - Rejected: a fresh session, as after a change of model. It costs the prompt cache for nothing.
4. **The meter in the composer goes by the size at which it is really compacted.**
   - It showed the 250K window; the default is now shown as 200K, the value in Settings.
   - A model with a smaller window, Ollama and Codex follow the Worker's rules: the smaller limit, the default size, no limit.
5. **The row stands below the Worker's in Settings > Workers, named "Dispatcher context limit".**
   - The Worker's row keeps its name.
