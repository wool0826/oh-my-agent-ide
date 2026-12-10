341. **The decision tray's height is the user's: a handle on its top edge sets it, and a sized card spreads over that height** (T-0258, brought back by T-0283, option A of round 2; follows 336).
   - Drag, ↑ ↓ (16px), Home and End (lowest 96px, highest the column less 132px kept for the conversation), Enter folds to the head and opens; a double-click goes back to the height of the cards. A fold button in the head does the same as Enter.
   - One size for both composers, kept in this window's storage (`oma.traySize`); the rules are pure in `shared/decisionTray.ts`.
   - A sized tray grows and folds with its rows like an unsized one (its height moves with them); during a drag nothing is animated.
   - The card follows the height: what is left is spread over its gaps (up to 16px), then the card grows with its buttons at the foot; a card taller than the tray scrolls inside it. The selected card's question and values are never clamped in the tray (its command keeps its own fold).
   - Rejected: the round's density layouts that hide the values at small heights (the user asked for long values to stay whole, scrolling instead), and a handle on the head itself (it holds buttons).
