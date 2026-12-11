# T-0329: No Skills button in the chat input bar

1. **The chat input bar has no Skills (lightning) button; skills are picked by typing `/`** (changes 366).
   - Removed: the `#chat-skills` button and its terminal-mode hide rule. The `skills-open` action, `openSkills()`, the skills list and the chips stay as they were.
   - Still reachable: `/` at a line's start lists the skills under the commands, and `/` at a word's start elsewhere lists the skills only. Only the button's own shortcut is gone: it put the `/` in for you and listed the skills only even at a line's start.
   - The skills e2e flow drives `skills-open` from a throwaway button, so the action stays covered. The Tab order check in the access flow now expects `+` and then the field. The chat, palette and rail screen pictures were updated.
   - Rejected: removing `openSkills()` and the action too. The task asked to keep the feature, and the action can be put back on a button or the palette without new code.
