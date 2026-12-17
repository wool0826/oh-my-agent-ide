# T-0407: the resource chip shows CPU and memory

1. **The chip shows `CPU 35%  MEM 20G`: a small label and a value each; its sparkline is gone (follows T-0390).**
   - Memory is the amount in use, in at most four characters (`bytesShort`: `612M`, `3.4G`, `20G`), as the task's
     example; the percent stays in the popover and the chip's label.
   - The labels are `--fs-micro` and the gaps `--space-4`, so the chip still fits the strip at the default window
     with the left sidebar open (128px of 134px there).
   - Rejected: keeping the CPU sparkline (about 40px more, so the chip would hide at the default size); an icon for
     memory (the icon set has none); `메모리` in Korean (wider than the fixed width allows; `CPU` is not translated either).
2. **The chip's width is measured from its widest values (`100%`, `999M`) in the font in use, not guessed in `ch`.**
   - Cause of the monitor flow failing on every Windows CI run since #416: the guessed width fell short in the
     runner's font, so the chip was `cut` at 1440px with room to spare.
   - It is measured again when fonts load. The `ch` width in styles.css stays only as the first frame's fallback.
   - The flow now also checks 1280px with the left sidebar folded: the tab names and the whole chip.
