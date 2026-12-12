# T-0346: A bot's Memory tab, Tidy and the nightly tidy (option 3, #29)

1. **Every bot has a Memory tab, a trigger bot too; its label carries the file's share of the budget (`108%`).**
   - The tab shows Used against the budget (`1,626/1,500`, the warning colour when over, as the footer since T-0339), Tidied, the Nightly switch and Tidy, then the file, numbered.
   - The file's icon button goes to the Memory view with the file picked, as the footer's link does, so editing stays in one place.
   - Why: every bot has a memory file (T-0317); a trigger bot's runs are told it too.
2. **Tidy asks the model for the file in at most 70% of the budget and shows it as a diff beside the file, with Reject and Apply.**
   - The rules for a usable answer are in `shared/memoryTidy.ts` (`cleanTidy`): the file's own heading first (a missing or changed one is put back), no code fence, and it must be shorter and keep at least one entry. Otherwise the tab says why (`Nothing to tidy`, `Tidy not shorter`, `Tidy left no entries`).
   - Also refused: a text still over the budget (`Tidy still over budget`) and one with a link the file did not have (`Tidy added a link`). The model reads the runs' untrusted text, and the nightly tidy applies it unread.
   - Rejected: allowing only `- ` lines. A file may hold short paragraphs a user wrote in the Memory view.
   - 70%, not 100%, so the next few entries do not take it over the budget again at once.
   - One call with no tools, like the Away judge, on the helper model, counted as the Dispatcher's spend. The file is fenced as untrusted data: the bot's runs wrote it.
   - Rejected: cutting the oldest entries without a model (`fitNewest`). The runs already only see the newest; a tidy is useful because it merges and summarises. Fake agents use that cut, so e2e needs no model.
3. **Apply writes the proposal only when the file still says what it was made from; otherwise `Memory changed since the tidy · Tidy again`.**
   - A run may add an entry while the proposal is open, and Apply must not lose it.
   - Nothing is written for a bot removed or renamed during the tidy, so a removed bot's file does not come back. A file with CRLF line ends keeps them.
   - The memory repository commits the change (`tidied: bot <name>`), so the old text can be recovered there.
4. **The Nightly switch tidies the file by itself, once a day from 3 AM local time, only while it is over the budget, and applies it without asking.**
   - Off by default. "Nightly" is the first 10-minute check from 3 AM, so a computer that was off at night tidies in the morning.
   - A day's try counts whether it was applied or not (`triedAt`): a failing model is not called every 10 minutes. No free account, or a file a run added to during the call, is not a try: the next check tries again.
   - It is applied by the same check as Apply (the file unchanged since the tidy started).
   - Why without asking: a nightly switch that leaves a card each morning would just be Tidy. The memory repository's history keeps every earlier text.
5. **The tab's state (Nightly, Tidied, last try) is on the bot (`Bot.memory`); a proposal lives only in the window until Reject, Apply or a reload.**
   - Rejected: keeping proposals in main. A stale one would be refused by Apply anyway, and asking again is one click.
