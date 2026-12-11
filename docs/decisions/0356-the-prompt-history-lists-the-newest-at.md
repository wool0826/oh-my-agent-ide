356. **The prompt history lists the newest at the bottom, beside the composer, so Up moves up the list** (follows 270).
    - Rows go oldest to newest top to bottom; the list opens on the newest (the bottom row) and scrolls it into view. Up goes up to older prompts and stops at the oldest; Down comes back, and past the newest the list closes as before (`historyRows`, `historyStep` in `shared/quickInput.ts`).
    - Why: the list sits over the composer, so with the newest on top each Up moved the choice down the screen.
    - Rejected: keeping newest first and flipping only the keys (Up would then step away from the composer for newer prompts), and changing the quick box's `recentStep` (it steps the text in place, with no list).
