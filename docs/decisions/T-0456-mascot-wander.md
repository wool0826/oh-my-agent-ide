# T-0456: livelier mascot wandering

1. **A stroll pauses 2.5–8 s, and one in three only 0.6–1.8 s so walks chain into a longer trip (follows T-0435).**
   - Was: 6–20 s every time (mean 13 s). Now: mean 3.9 s, so the wait between walks is about a third.
   - Why: the user asked for it to move around more; the short pauses add uneven rhythm so it does not tick like a clock.
   - Rejected: a fixed shorter pause (mechanical); a pause under 0.6 s (reads as frantic).
2. **Each walk goes at least 45% of the floor away, to either side.**
   - A first pick nearer than that moves to the side with more room, between 45% away and that edge.
   - Was: at least a third, and the fallback could still land 20% away. Mean trip is now 63% of the floor (was 59%),
     never under 45%, half to each side.
   - Walk speed still comes from the pack's `walk.speed`; the floor and its edges are unchanged.
3. **With roaming on, chat visits come every 2–5 minutes for 45–90 seconds (follows T-0435 §13).**
   - Was: every 3–8 minutes for 30–60 seconds.
   - Roaming stays off by default: it puts the mascot over the chat, which the task keeps as it is. Motion already
     defaults to Full, so no setting default changes.
