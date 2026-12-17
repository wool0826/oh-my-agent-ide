# T-0398: UI audit T-0384 sections 5–7 and accessibility (motion, icons, components)

1. **A sidebar column changes in one step: a closing panel fades and slides out first, then its column closes (A3).**
   - `.win` no longer transitions `grid-template-columns`. Closing adds `.panel-out-side` or `.panel-out-ins` (one hold a side), which holds the old columns for
     `--dur-slow` (a 0s transition with a token delay) while the panel fades and slides by `--space-16`; opening gives
     the column at once and the panel slides in. The thread, xterm and board reflow once instead of on every frame.
   - Rejected: animating the panels with the grid kept (the cause of the jank), and a JS-staged grid change (more
     moving parts than the delayed transition).
2. **The view tabs move with the left sidebar by a compositor slide, not a margin animation (A11).**
   - `applyPanels` measures `#views` before and after a sidebar change and plays a `translate` from the old place
     (`slideFrom` in `ui/motion.ts`). Only a real sidebar change slides: resizes (`rz-still`) and other redraws do not.
3. **Scripted motion reads the CSS tokens through one helper (A4, A6, A10, A14).**
   - `ui/motion.ts` holds `ms`, `ease`, `still`, `scrollMotion`, `slideFrom` and `fold`; the parsing rule is
     `durationMs` in `shared/motion.ts`. `ui/sidebar.ts` re-exports `ms` so existing imports keep working.
   - The swipe and memo delete close a row with the same `fold` (height and block padding, token easing). A row that
     closes up has to change the layout under it; it is now one property set on one element, and the swipe's red side
     shows by a `clip-path` instead of a width.
   - The sidebar blink lasts three `--dur-attention` pulses, the side-anim and panel timers follow `--dur-slow`, the
     "copied" mark holds `--dur-hold` (a new 1500ms token, kept under reduced motion because it is a wait).
4. **Under reduced motion `--dur-spin` and `--dur-attention` are 0 too, and the dead `[data-motion="reduced"]` path is
   gone (A5, A15).**
   - Every spin and pulse stops through its token, so a new looping animation cannot miss a rule. No setting ever set
     `data-motion`; it is removed from the app, the token generator and the spec.
5. **Every transition and animation takes a `--dur-*` and an `--ease-*` token; `test/motion.test.ts` fails otherwise
   (A7, A8, A9, A13).**
   - `linear` is allowed for spins and shimmers, `0s` for instant switches. The voice pulses and shimmer and the typing
     dots' delays are `--dur-attention` arithmetic; the 0.6s voice pulse is now the same calm beat as the others.
   - Decorative motion (glide pill, usage bars, step roll and pop) is `--dur-slow` instead of `--dur-glide`. A roll
     that arrives during another one replaces it (the stepper element is drawn anew), so they never stack.
6. **Layout-property transitions on single controls became colour, fade or scale (A12).**
   - The two-step delete changes width in one step and only fades and recolours; the voice download bar scales;
     a sized decision tray takes its height in one step (held while it closes) and only its rows move, bottom-anchored.
7. **Accessibility fixes follow the report's proposals (X1–X7).**
   - X1 needed no change: the terminal input's focus already shows as the dock's edge (T-0169), and a ring on its row
     as well is what that decision removed. The palette search shows focus on its row's bottom line; picked memo cards are `role="button"`, automation and
     script cards `role="group"` named by their title (no `aria-expanded`: ARIA 1.2 does not allow it on a group); the shell card's "Again" and the text "Reply"
     are buttons; settings rows whose value is a path or status are labelled groups instead of `<label for>` a span;
     the quick window's send button is named in the app's language (no native `title`: the app bans it, and the quick
     window has no tooltip layer).
   - X7: a unit test keeps `--text-disabled` as the text colour of disabled controls only.
8. **One shape means one thing: `shared/iconRoles.ts` names the view icons and the aliases (I1–I11, I14–I21).**
   - `VIEW_ICON` is the icon of each view wherever it shows (toolbar, palette, empty states); Memory is a brain and
     the board a kanban square, so neither shares a shape with another meaning. Sleep is a power mark, not a moon.
   - An old id that meant the same as another (`s-pencil`, `e-check`, `g-done`, `g-err`, …) is an alias in
     `ICON_ALIAS`, drawn from its target, so a shape is never drawn twice; `test/iconRoles.test.ts` keeps it so.
   - Delete is always the bin, cancelling a task always `e-cancel`, a ✕ only closes. Going somewhere in the app is
     the arrow; leaving the app (a file, a URL, claude.ai) is `s-external`.
   - The new shapes (board, brain, power, external, repeat, grip) come from Lucide 0.460, the set the sprite is
     drawn in. Rejected: new shapes of our own (a second style).
9. **Icon sizes are tokens: `--icon-2xs`, `--icon-xs`, `--icon-chev` next to the existing ones (I13).**
   - A ✕ is `--icon-2xs` in a chip, `--icon-xs` in a row and `--icon-sm` in a dialog head. A chevron is a
     `--icon-chev` square, turned with `rotate`; a `<use>` svg has no shape ratio of its own, so `width: auto` would
     stretch it to 300px.
   - The step and plan marks take their colour from `--c` instead of stroke overrides.
   - I12 kept the ✓ and ▸ glyphs inside the sidebar's step tooltip: a tooltip is plain text and has no icons.
10. **A task's colour comes from one rule, `shared/taskTone.ts` (C3).**
    - Running is accent, waiting ask, failed danger (not when stopped), queued and blocked warning, an open PR its own
      tone, done success, on the status pill, the summary and the compare view alike.
11. **Menus, popovers and lists share one keyboard rule (C4, C5, C8, C14).**
    - Menus wrap with the arrows and take Home and End (`menuKeys` on `rovingIndex`); a list in a panel stops at its
      ends (`listStep`). The rows of the left sidebar, Bots and Memory are one Tab stop with the arrows among them
      (`ui/rove.ts`) instead of a Tab stop each.
    - The colour picker closes like any popover (`watchPop`) and is a step of the Escape chain; Ctrl/Cmd+W still
      closes Settings with it (T-0323).
12. **Two-step buttons lapse and take Escape the same way (C2).**
    - `ui/sure.ts` holds the one pending ask: it lapses after `SURE_MS` (the toast action's time), and Escape or a
      press elsewhere takes it back. A dialog stays for what cannot be undone and has more to say.
    - The look of the four "sure" variants is left as is; merging it is a redesign (see the report).
13. **One markup helper per control, in `ui/core.ts` (C1, C9, C10, C11, C13, C17, C19, C20).**
    - `errLine` (alert mark, danger text, announced), `iconButton` (label = tooltip, a `.btn` size or a component's
      class), `closeBtn`, `ddTrigger`, `spinner`, `switchHtml`/`checkHtml`; `dlgHead` takes a class for the shot
      viewer; the sleep countdown is a sticky toast. An error is never in the warning tone.
    - Each helper keeps the place's current class where the looks still differ, so this PR changes no layout; the
      size and shape merges (icon button sizes, close buttons, dropdown triggers) are left for a mock-up.
14. **Fields, segments, empty states and colour classes say what they mean (C6, C12, C15, C16, C18, C22).**
    - A one-of choice is a `radiogroup` of `radio`s everywhere (no `aria-pressed` groups); an invalid field is
      `aria-invalid` in danger, a warning `.is-warning`; search fields are one `.search` capsule.
    - Big empty states are one rule; small "none" lines are tertiary caption. `.c-*` colour classes are named by
      meaning (`c-error`, `c-run`, …), not hue. A bot's error band wraps its text instead of hiding it in a tooltip.
    - C7 (the Bot tabs' underline) and C21 (link-like text buttons) already behave like the others; their look is a
      redesign and waits for a mock-up.
