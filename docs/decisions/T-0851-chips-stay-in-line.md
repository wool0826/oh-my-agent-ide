# T-0851: Chips stay in the line with the marks around them

A line could break on both sides of a chip: a task chip was a box of its own (`inline-flex`), a Worker chip starts with
an icon that is one. A selection over such a box also copied a line break around the id.

1. **A chip is inline text, and the Worker's icon stands out of the line, in the chip's padding.** (follows T-0487, T-0688)
   - The browser's own rules then keep "(", ")" and a particle at the chip, in bold and across tags too.
   - Size and colours stay as they were.
2. **A chip and what touches it are one piece that does not break (`chipNames` in `src/shared/htmlText.ts`).**
   - For the case where a word is wider than its line or table column: the break then comes before the bracket.
   - At most 5 Korean letters and 4 marks in a row belong to it, so a long word cannot make a narrow window overflow.
   - One rule for task and Worker chips in messages, results and events. Not in status lines that give the title after
     the id, nor in Today's note, which makes its parts itself: those have point 1 only.
   - Rejected: a word joiner character around the chip, as it would be copied and searched.
3. **The title column of a titled list is 14em wide instead of 9.5em when a title in that list has a chip.**
   - Room for a short title with "(T-0837)" or a Worker with its step. Other lists stay as they were.
   - Rejected: a column as wide as its longest title, as each item is laid out on its own so that a copy reads as a list.
