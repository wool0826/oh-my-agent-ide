227. **An attachment chip is one line at one height: its name is cut in the middle and keeps its extension** (T-0128, option 1A of the T-0125 mock-up).
- `shared/middleName` cuts a name to 30 columns (Hangul counts two), about 60/40 between start and end, and keeps an extension of up to 5 characters. The full path stays in the chip's tooltip.
- Sent chips (`core.ts`, `userText`) now hold the name in a `.fn` span with the file icon, like the composer's. Before, the name sat bare in the link, so the one-line rule never applied and the bubble's `pre-wrap` and `overflow-wrap: anywhere` broke it over two or three lines.
- `.fchip` is 240px wide at most, `--control-sm` high and `nowrap`, whatever the bubble around it inherits.
- Rejected: file tiles with type and size (1B: taller messages, sizes not stored); extension badges with a "+N" (1C: the rest hidden behind a click).
