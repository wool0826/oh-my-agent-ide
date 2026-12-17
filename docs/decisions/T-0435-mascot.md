# T-0435: the mascot

Built from the plan the user approved in T-0432 (six PRs). These are the choices the plan left open.

1. **Pack checks return codes, and only some of them stop an import.**
   - `src/shared/mascot.ts` returns `{ code, file, vars, warn }`; the window words each code from i18n, so main never
     builds a user-visible sentence.
   - A blank frame, a wrong sheet or strip size, a missing file, no alpha, no licence file or a pack over the limits stops
     it. Paint in unused cells, paint at a cell's edge and feet off the baseline are warnings: the art still plays.
   - Rejected: refusing on every finding. Image AIs rarely land the baseline to the pixel, and a pack that plays a
     little off is better than none.
2. **The sheet may be wider or taller than the template, in whole cells.**
   - The art template is 8 × 9 cells, but a pack with fewer states or more columns is fine as long as every row it names
     fits. The error names the size it expected.
3. **Worried means a Worker stopped by an error in the last 10 minutes that the user has not looked at since.**
   - The same rule as the sidebar's "Stopped with an error" (`lastFailed`), limited to fresh ones, so an old failure does
     not keep the mascot worried all day. A lost session (`error`) stays until it is seen.
   - Clicking the mascot counts as seeing it.
4. **The art template lives in `docs/mascot/`.**
   - `ART-SPEC.md` (in English, for image AIs), the JSON Schema, a filled example and the grid templates (SVG and PNG).
     A unit test checks that the example passes the same rules the app uses.
5. **Import picks a zip or a folder's `mascot.json` in one file dialog.**
   - On Windows and Linux one dialog cannot take both a file and a folder, so picking the manifest stands for its
     folder. Rejected: two import buttons.
   - Zips are read with `fflate` (MIT, no dependencies): entry paths are checked and the sizes summed before anything is
     inflated. A zip of the folder itself (one top folder) works too.
6. **Packs are checked once and the result kept until an import or a removal.**
   - The pixel checks read the whole sheet; doing them on each `mascot:list` would cost a decode per pack each time
     Settings opens. A replaced pack gets a new `rev`, which the window puts in its URLs.
7. **`oma-mascot://<id>/<file>` serves only files a checked manifest names.**
   - Not the licence, not stray files, not a pack whose checks failed. The id `placeholder` is reserved for the
     built-in pack, which ships under `assets/mascot/placeholder/` and is copied to `dist/mascot/` by `build.mjs`.
8. **The mascot hides while Settings is open.**
   - Settings covers the sidebar where it lives; a change made there shows when Settings closes. Rejected: a live
     preview inside Settings, which would need a second player.
9. **No Sound row.**
   - The plan left sounds and Rive out of this work; a switch for something that plays nothing would mislead. The
     manifest keeps its `sounds` field so packs made now stay valid.
10. **Clicking an alerting mascot scrolls to the decisions and never folds the sidebar.**
    - It calls the rail's `jumpTo('dec')` with folding off: the rail button of the section already marked folds the
      panel, which would hide the mascot the user just clicked.
11. **The mood comes from the app state only; a one-shot's `then` does not override it.**
    - After cheer, poke or yawn the mascot goes back to what the app state says (idle, work, alert, ...). A `then` that
      held another state would disagree with the sidebar until the next update.
12. **The first full state and every update touching tasks, workers, decisions, away, accounts, sleep or settings
    refresh the mascot.**
    - Other updates (chat lines, usage readings) cannot change its mood, so they cost nothing. A 60 s tick puts it to
      sleep when nothing happens.
13. **Roaming is off by default; on, the mascot visits the band above the composer every 3–8 minutes for 30–60 seconds.**
    - Chosen: a `mascotRoam` setting (Settings › Display, between Pack and Size); the visit times come from `roamVisit`.
    - Why: the plan keeps the chat for reading; an opt-in visit is enough to make it feel alive.
    - Rejected: living on the band all the time.
14. **The band exists only on the Chat view; with no home (sidebar folded, short window) and roaming on, it stands there.**
    - Chosen: home first, band on a visit or when there is no home; off when neither fits.
    - Rejected: following the user to other views.
15. **Between home and band it fades out and in; it never walks across the window.**
    - Why: a walk over the thread would cross the text being read.
16. **It keeps out of the way on the band.**
    - Typing in the composer: see-through and click-through for 2 s.
    - The pointer within 32 px of it with something clickable under it: the same for 0.8 s.
    - The thread scrolling: out, placed again 600 ms after the scrolling stops.
    - Its floor is 4 px above the composer (or the decision tray), and it keeps to the widest gap the messages and the
      jump button leave. In the empty chat, the empty state's own items count, not its full-height box.
17. **A click with nothing pending opens a status bubble: the sidebar's four counts, then Hide and Mascot settings.**
    - Chosen: the shared popover (`openPop`); a count row jumps to its section without folding the sidebar
      (follows decision 10); Hide saves `mascot: false`.
    - Rejected: a custom speech-bubble element (another popup to keep accessible).
18. **Animated WebP, APNG and GIF states are decoded once into a strip and played by the sheet player.**
    - Chosen: Chromium's `ImageDecoder` reads the frames. They are drawn side by side into one PNG strip (an object URL) at the pack's frame size, and played with `steps(n)` at the file's average rate.
    - Why: one player means pause, a held last frame, one-shots, Still and reduced motion all work the same, and a frame costs no paint.
    - Rejected: showing the `<img>` as is, because it cannot be paused, held or played once.
    - Uneven frame delays become even.
19. **A strip keeps at most 32 frames, spread evenly over the run; a run longer than 10 s or a file that will not decode stops the import.**
    - The 32-frame limit matches the PNG strip limit and keeps the strip under 4096 px wide at 128 px frames.
    - The rules are in `shared/mascot.ts` (`stripFrames`, `stripTiming`).
    - A frame larger than 1024 px a side, or more frames than 10 s can hold, stops the import before the frames are
      decoded (`animPrecheck`), so one file cannot use a lot of memory or time.
20. **The window checks animated files right after main imports the pack, and removes the pack when one fails.**
    - Why: main has no decoder for these formats; the window does.
    - Replacing a pack with one that fails this check leaves neither, and the built-in pack shows.
21. **The mascot scheme allows CORS reads from the app's own page only, and the CSP allows `connect-src oma-mascot:` and `img-src blob:`.**
    - `fetch` is the only way to hand the bytes to `ImageDecoder`. The scheme still serves only files that a checked manifest names.
    - The page is a `file:` page (Origin `null`); that origin is echoed back. `*` was rejected: any other page could read the packs.
    - Strips are decoded once per pack revision; reading the pack list again keeps the strips of packs that did not change.
22. **A Lottie state is cut once into a strip by lottie-web's light canvas player, then played like an animated image.**
    - Same 32 frames and 10 s limits, same player. A Lottie costs nothing per frame once cut, which keeps the idle CPU budget.
    - Playing Lottie live in the overlay was rejected: it redraws vectors every frame.
    - The frames are cut only after the player says it is loaded (embedded images load on their own), within 5 s.
      A player script that fails to load is tried again next time; the file is not taken as broken.
23. **The light canvas build (`lottie_light_canvas.min.js`, lottie-web 5.13.0, MIT) is copied to `dist/renderer/lottie.js` and loaded with a script tag the first time a pack needs it.**
    - It is the only build without `eval` and expressions, so the CSP stays `script-src 'self'`.
    - It is not bundled into `app.js`, so a window without a Lottie pack never loads it. Its notice is in `THIRD_PARTY_NOTICES.md`.
24. **Main refuses a Lottie file with expressions (`x` strings) or outside files (assets not embedded as `data:`, fonts with a path) at import (`checkLottie` in shared).**
    - The JSON check needs no decoder, so it runs with the other pack checks and gives its own message.
    - The window checks again before it cuts the file, in case a pack was copied in by hand.
    - Frames are counted as lottie-web counts them (whole frames from `ip`, at least one), the rate is at most 120 fps
      and the JSON at most 64 levels deep, so a tiny file cannot ask for millions of frames.
