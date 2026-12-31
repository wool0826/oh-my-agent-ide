# T-0877: Commands for work on the IDE itself

1. **Three commands: `/memory-tidy`, `/memory-compact` and `/status`.**
   - Chosen from what the user asked for again and again in past conversations: memory clean-up or compaction on three
     days, and the state of the work ("현황?", 13 times by T-0544).
   - Left out: app update, usage report and branch clean-up. No repeated request of the user's was found.
2. **A command is instructions in the app's code, told to the Dispatcher before the user's message.**
   - One file each in `src/shared/ideSkills/`; `ideSkills.ts` lists them and reads the name. Nothing is installed or
     copied, and `src/main/skills.ts` does not know them.
   - Rejected: SKILL.md files in the app's plugin. Workers would load them too, and the Dispatcher does not run them.
3. **`/name` as the message's first word is always the app's command; a skill of the same name is its chip.**
   - The list shows both, the command under Commands and the skill under its source.
   - `Dispatcher.send` reads the name, so the composer, the quick box and Telegram work alike. An automation's or a
     bot's message runs none.
   - A command answers no message: it takes no quote, no thread and no open card.
4. **Picking a command sends it at once, with the rest of the composer after its name.**
   - Follows `/compact`, which runs when picked. To add words, type them after the name.
5. **Memory is copied by the app before a command that changes it.**
   - The whole folder but `.git` goes to `data/backups/memory-<time>/`, each file read back and compared. When that
     fails, nothing is sent. Rejected: telling the agent to make the copy, which nothing would check.
   - The copies are not deleted by the app. They are small, and they are the way back.
6. **What is removed or reworded waits for the user's own answer on a card.**
   - `/memory-tidy` changes only what the card's answer allows; an answer given for the user while Away is not one.
   - `/memory-compact` starts a Worker's task after the card, as the Dispatcher cannot write the records itself.
     Its rules are those of T-0876, which was done by hand: about 230,000 characters became 50,000, and of 47 searches
     compared, 11 found their entry higher, 34 the same and 2 worse. What it learned is in them (searches chosen before
     the first draft, reverts checked in git, `.moved.md` left alone).
7. **On the phone `/status` stays the app's own answer.**
   - It needs no Dispatcher turn. The two memory commands reach the Dispatcher there without new code, as Telegram's
     command reader takes no name with a hyphen; `/help` lists them.
