258. **Every icon-only button the audit found without a tooltip gets one, and a stepper's buttons get words for names** (T-0163, follows 163).
    - The three send buttons (chat, Worker, side question) had no tooltip in English: `index.html` gave them
      `aria-label="Send"`, and the code that sets the tooltip returns early when the name is already right. They now
      carry `data-i18n-tip="send"`, which sets the name and the tooltip together in both languages.
    - A stepper's buttons were named "-" and "+" (read aloud as "minus" or not at all) and had no tooltip: now
      "Decrease" / "Increase" (`set.stepDown`, `set.stepUp`). The account's "…" button shows its name as a tooltip.
    - Rejected: dropping the early return in `updateSendButton` (it is there so a redraw does not rebuild the button).
