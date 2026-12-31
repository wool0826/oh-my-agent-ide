# T-0882: One height for a PR's line

1. **Every part of a PR's line is as high as its chip, 24 px (`--control-sm`).**
   - The chip was 24, the Merge button 28 (`--ctl-row`, the size of `.btn-sm`) and the badges about 16 (the height of their text), each from a rule of its own.
   - One rule in `worker.css` now sets the height of the chip, the badges and the button in all its states, so a state that changes does not move the line.
   - The button's negative margins, which hid its extra height from the line, are gone.
   - Rejected: raising the chip to the button's 28, as the user asked for the chip's height.
2. **Merge on a PR is an exception to the 28 px of a button in a row (T-0433).**
   - It stands among chips, and 24 is still the least size to press.
