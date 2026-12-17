# T-0405: the resource monitor's Worker glyph

1. **A Worker group's glyph is the Worker's own state glyph, as in the sidebar (follows T-0390).**
   - Cause: the popover and Monitor drew every Worker group with the running glyph (`ic('run')`, the spinning ring).
     A Worker's session process stays open after its task, so an idle Worker was still listed, and still spun.
   - Now the sidebar's `workerIcon` (state from shared/workerState.ts): the ring spins only while the Worker runs; idle, done, asking and failed
     Workers get their still glyphs. Reduced motion already stops `.k-run` (styles.css).
   - The redraw key of the popover and Monitor holds each Worker's state, so a glyph changes when a Worker starts or
     stops, without a new reading.
   - Rejected: hiding idle Workers' groups; their processes still use memory, which the monitor is for.
2. **Fake readings list every Worker that has had a task and is not archived, not only running ones.**
   - As for real: the session stays after the task. Without it the idle case could not be tested end to end.
   - The Monitor's visual baselines now show two Worker rows.
