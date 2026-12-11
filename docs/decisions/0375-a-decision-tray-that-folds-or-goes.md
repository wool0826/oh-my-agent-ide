375. **A decision tray that folds or goes takes its room under the conversation with it; no empty space is left** (T-0313, follows 360).
    - `roomFor` in `shared/trayRoom.ts` is now just the tray's height. When the tray folds or closes, `--tray-room` shrinks as the tray's height changes, so a thread scrolled to its end comes down with the tray's top edge and its last message stays just above the composer. The scroll listener that gave the kept room back only as the reader scrolled up is gone.
    - Why: decision 360 kept the room so nothing moved when the tray went, but a thread at its end then showed an empty band as high as the tray under its last message, which read as a layout bug.
    - Unchanged: the tray coming or growing still scrolls nothing (it covers the end of the conversation), and something new at the end still goes to the end above the tray.
    - Rejected: giving the room back only after the fold ends (the conversation would jump down in one step), and scrolling the thread for it (the same movement with an extra scroll).
    - Replaced by T-0330.
