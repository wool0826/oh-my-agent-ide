# T-0467: the usage chip's "+N" end

1. **The "+N" count after the rings ends 12px from the chip's edge.**
   - `.ucount` gets `padding-right: var(--space-8)`; with the strip's own `--space-4` that is the `--space-12` end the
     text chips (`.uchip`, `.uwarn`) have. A ring sits well 4px from the pill's curve, text does not.
   - Only the count moves: with every account on (no count) the chip keeps its size and the rings their places.
   - Rejected: a larger padding for the whole strip (it would push the rings off the curve in the 1-2 account chips).
