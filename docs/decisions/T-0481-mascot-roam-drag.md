# T-0481: the mascot roams the window and can be dragged

1. **With roaming on it walks the window in 2D; Roam over chat became Roam the window (`mascotWander`), on by default (changes T-0435 §13–15).**
   - Chosen: the room is the window under the top strip; it starts at home (or where it was last dropped) and walks
     from spot to spot, up and down as well as across. The chat visits, the band above the composer and the fade
     between home and band are gone. With roaming off it keeps to its home strip as before.
   - Why a new key: settings.json keeps every key, so a new default under `mascotRoam` would never reach an existing
     install, and the old switch meant something else (visits to the chat). The old key is dropped on load.
   - Rejected: always roaming with no switch (some want it out of the way); keeping the chat-only band.
2. **Its box keeps off the composer, the decision tray, the sidebar's Decisions, dialogs, menus, the open popover and a focused text field.**
   - Spots are picked so its box (plus 8 px) covers none of them, and the way there goes round them through their
     corners (shortest way over a small visibility graph); when one comes over it, it walks off at once.
   - Of 16 candidate spots it takes the one with the least text or controls under it (five probe points), so it
     prefers empty places.
3. **A trip is at most about 12 s of walking at the pack's own `speed`, and at least half of that or 45% of the window.**
   - Why: at the window's size a slow pack (14 px/s) needed 50 s to cross it; capping the trip by time keeps every
     pack's speed and still makes slow packs move often.
4. **Drag and drop: past 5 px a press is a drag, below it a click; the drop stays 15–30 s before it walks on.**
   - While held it shows idle (no pack has a held state yet), follows the pointer at its grab offset, is kept inside
     the window, and bounces a little on the drop (not at Still or with reduced motion). Touch and pen drag too
     (`touch-action: none` on the sprite only); the layer stays click-through.
   - With roaming on the drop spot is kept in `localStorage` as fractions of the window and used at the next start;
     with roaming off it walks home after its rest.
5. **Over the sprite the pointer is going for the mascot; only reaching past it (within 32 px) makes it see-through.**
   - Why: see-through on hover made it impossible to grab when something clickable was under it.
