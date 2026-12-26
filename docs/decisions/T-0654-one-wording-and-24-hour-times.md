# T-0654: One word for one state, 해요체 and 24-hour times

The user decided the three rules (Korean sentences in 해요체, 24-hour times, one word for one state). The choices below
are how they are kept.

1. **`hourMinute` in `src/shared/clockText.ts` is the only code that writes a time of day.**
   - "09:05" in every language, two digits. `clockText` and `fullClockText` use the same clock; the locale picks only the
     words of the day. `test/uiTone.test.ts` fails on an hour formatted anywhere else in `src`.
   - Rejected: a setting for 12 or 24 hours. The user asked for one form everywhere.
2. **Text that goes to a model keeps its own form.**
   - The Away line in `src/main/away.ts` still uses the system's time form; the test names it as the exception.
   - The first lines of a new `preferences.md` are 해요체 too: the user reads them in the Memory view. An existing file is
     not rewritten.
3. **The words of a state.**
   - Running / 실행 중, Needs your decision / 결정 필요, Queued / 대기, Done / 완료, Paused / 일시정지됨,
     Stopped / 중지됨, Failed / 실패. They are the same on the board, the Workers, the bots and Today; the test compares them.
   - Kept as separate keys: each area owns its texts, and a tab may need a short form (`board.askShort`).
4. **대기 is for tasks, 머지 대기열 for the merge queue.**
   - Both were "Queue" or 대기열, so "Queue 1" did not say which. The merge queue now always says merge.
5. **A step count is the number of finished steps.**
   - "1/3 · Write tests" is one step done and the second at work, as the progress bar shows. Some places counted the
     step at work, so one task showed 1/3 and 2/3 at once. The name after the count is still the step at work.
   - A screen reader still hears the position of each step in the list.
6. **A handed-out task that waits for the Dispatcher says so.**
   - It counted as "running" in the chat's hand-out card and as waiting elsewhere. It now has a state of its own, `asked`,
     with the words the Workers list uses.
7. **Remove / 삭제 for taking a repository out of the list.**
   - 등록 해제 was used for this alone. The confirmation still says that the folder stays.
