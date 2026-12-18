# T-0456: livelier mascot wandering

1. **A stroll pauses 2.5–8 s, and one in three only 0.6–1.8 s so walks chain into a longer trip (follows T-0435).**
   - Was: 6–20 s every time (mean 13 s, about 4 walks a minute). Now: mean 3.9 s, about 12 walks a minute.
   - Why: the user asked for it to move around more; the short pauses add uneven rhythm so it does not tick like a clock.
   - Rejected: a fixed shorter pause (mechanical); a pause under 0.6 s (reads as frantic).
2. **Each walk goes at least 45% of the floor away when it can, to either side.**
   - Was: at least a third. Mean trip is now 66% of the floor (was 59%), half to each side.
   - Walk speed still comes from the pack's `walk.speed`; the floor and its edges are unchanged.
3. **With roaming on, chat visits come every 2–5 minutes for 45–90 seconds (follows T-0435 §13).**
   - Was: every 3–8 minutes for 30–60 seconds.
   - Roaming stays off by default: it puts the mascot over the chat, which the task keeps as it is. Motion already
     defaults to Full, so no setting default changes.
