# T-0534: the mascot walks the floor, swings when held and falls when let go

1. **With roaming on it walks a floor along the window's bottom, up over the composer, instead of the window in 2D (changes T-0481 §1–§3).**
   - The floor is read from the layout each time it is placed: the side panels' bottom across the window, and the top
     of each composer near the bottom (`#chat-form`, the Worker composers, an open decision tray with it). Slopes
     32 px wide lead up and down; the walk follows the bends (`floorLine`, `floorWay` in `shared/mascotPath.ts`).
   - A seen panel laid over a composer (a narrow window) cuts that part out of the step; a folded panel
     (visibility hidden) does not count.
   - Why: the user drew this band. Standing on the composer means it never covers the field. So the keep-off list
     (composer, tray, Decisions, menus, a focused field), the 2D spot search and the route around boxes are gone.
   - A trip is still at most about 12 s of walking at the pack's speed, and at least half of that (T-0481 §3).
   - Unchanged: with roaming off it keeps to its home strip. After a drop it walks back home along the floor.
2. **Let go, it falls straight down to the floor under it, squashes a little on landing, and walks on 1.5–3 s later (changes T-0481 §4).**
   - The fall is under gravity (2600 px/s², 0.68 s from 600 px). Dropped below the floor (into the composer), it hops
     up in 160 ms.
   - The rest after a drop went from 15–30 s to 1.5–3 s, because the user asked for it to walk on after landing.
   - The kept drop spot is now only its place across the floor; the old 2D spots still read back.
3. **Held, it hangs from the grab point and swings like a damped pendulum, leaning away from how fast the pointer moves; it settles about 2 s after the pointer stops.**
   - `swing()` is a spring towards a lean of 0.03° per px/s of sideways speed (at most 40°). It is advanced on each
     pointer move by the events' own times, and on animation frames, so moves that reach the page together still
     swing it.
   - It turns round the grab point (`transform-origin`). Held below its middle it leans the other way.
4. **With reduced motion or at Still it does not swing, fall or squash: a drop puts it straight on the floor.**
5. **Walks and the fall go on from `animation.finished`, not `onfinish`.**
   - Why: the e2e window draws about one frame a second, so `onfinish` comes late. `finished` settles as soon as a
     flow finishes the animation early.
